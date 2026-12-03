// Saved monster traits (C's `obj->oextra->omonst`, m34 Q1): a corpse or statue made from a live
// monster remembers it, so undead turning, stone to flesh and statue traps bring it back as it
// was (a pet tame, named, with its food memory). The snapshot is a content entity table keyed by
// the object's id, `modData.nh.omonst = { [itemId]: OMonst }`: the monster's kind, its core
// monster, hit point and actor components (never its position or inventory: C's omonst has no
// minvent) and its row in every per-monster table (bonestab.ts's `entity` tables, plus `edog`).
// A split stack copies it, a stack with one never merges, it goes with its object (pruned once
// a turn) and a bones file carries it (bonestab.ts `omonst`). A leaf over core and bonestab.ts:
// the tables are read and written raw, keyed by BONES_TABLES, so their owners are not imported.
// ref: src/mkobj.c save_mtraits(), get_mtraits(), copy_oextra(); src/zap.c montraits();
// src/read.c cant_revive(); src/invent.c mergable()
import type {
  Ctx,
  DefId,
  Entity,
  EntityId,
  GameState,
  Json,
  LevelId,
  MonsterComponent,
  MonsterDef,
} from '@nh/core';
import { BONES_TABLES, isTable, type Remap, type TableRule } from './bonestab';

/** The saved monster. ref: include/monst.h struct monst (as save_mtraits() keeps it) */
export interface OMonst {
  /** Its kind (`mnum`): its true form, as mondead() leaves it. */
  def: DefId;
  /** Its core components, without position and inventory. */
  c: {
    monster: MonsterComponent;
    hp?: { cur: number; max: number };
    actor?: { energy: number; speed: number };
  };
  /** Per-monster table -> that table's value for this monster (absent: it had no row). */
  rows: { [table: string]: Json };
}

type Table = { [k: string]: Json };

const OMONST = 'omonst';

/**
 * EDOG travels with the traits (C's mextra) though a bones file leaves pets' records behind
 * (bonestab.ts `edog: 'game'`: savebones() makes pets wild).
 */
const EXTRA_ROWS: readonly string[] = ['edog'];

/**
 * Not saved: `cham` (mondead() and monstone() put a shapeshifter in its true form with
 * `cham = NON_PM` first; a revived one is made as its kind is, which restore_cham() does in C).
 */
const NOT_SAVED: ReadonlySet<string> = new Set(['cham', OMONST]);

const isEntityRule = (r: TableRule | undefined): boolean =>
  r === 'entity' || (typeof r === 'object' && 'entity' in r);

/** The per-monster tables a snapshot holds, sorted. */
export function traitTables(): string[] {
  const ks = Object.keys(BONES_TABLES).filter(
    (k) => isEntityRule(BONES_TABLES[k]) && !NOT_SAVED.has(k),
  );
  return [...ks, ...EXTRA_ROWS].sort();
}

/** A plain deep copy (no shared references inside the state). */
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const nhRead = (state: Readonly<GameState>): Table | null => {
  const nh = state.modData['nh'];
  return isTable(nh) ? nh : null;
};

function nhTable(ctx: Pick<Ctx, 'state'>, key: string, create: boolean): Table | null {
  let nh = ctx.state.modData['nh'];
  if (!isTable(nh)) {
    if (!create) return null;
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  let t = nh[key];
  if (!isTable(t)) {
    if (!create) return null;
    t = {};
    nh[key] = t;
  }
  return t;
}

/**
 * The traits of `mon` as save_mtraits() keeps them: its kind (`def`, its true form when the caller
 * says so), its components and table rows; its hit point maximum at least its kind's level + 1
 * (a monster drained to death can live again) and its hit points between 0 and that.
 * ref: src/mkobj.c save_mtraits() (no `forget_temple_entry()`: a priest's traits are never used,
 * cant_revive() makes a zombie)
 */
export function mtraitsOf(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  mon: Readonly<Entity>,
  def: DefId = mon.def,
): OMonst {
  const m = mon.c.monster;
  const monster: MonsterComponent = m
    ? clone(m)
    : { level: 0, peaceful: false, asleep: false, lastHero: null };
  const t: OMonst = { def, c: { monster }, rows: {} };
  if (mon.c.hp) {
    const baselevel = ctx.defs.isMonster(def) ? ctx.defs.monster(def).level : 0;
    const hp = { ...mon.c.hp };
    if (hp.max <= baselevel) hp.max = baselevel + 1;
    if (hp.cur > hp.max) hp.cur = hp.max;
    if (hp.cur < 1) hp.cur = 0;
    t.c.hp = hp;
  }
  if (mon.c.actor) t.c.actor = { ...mon.c.actor };
  const nh = nhRead(ctx.state);
  if (nh)
    for (const k of traitTables()) {
      const tbl = nh[k];
      const v = isTable(tbl) ? tbl[String(mon.id)] : undefined;
      if (v !== undefined) t.rows[k] = clone(v);
    }
  return t;
}

/** Attaches the traits to a corpse or statue. ref: src/mkobj.c mkcorpstat() -> save_mtraits() */
export function saveMtraits(ctx: Pick<Ctx, 'state'>, obj: EntityId, t: Readonly<OMonst>): void {
  const tbl = nhTable(ctx, OMONST, true);
  if (tbl) tbl[String(obj)] = clone(t) as unknown as Json;
}

/** The object's saved traits (read-only), or null. ref: src/mkobj.c get_mtraits(obj, FALSE) */
export function getMtraits(state: Readonly<GameState>, obj: EntityId): Readonly<OMonst> | null {
  const tbl = nhRead(state)?.[OMONST];
  const v = isTable(tbl) ? tbl[String(obj)] : undefined;
  return isTable(v) && typeof v['def'] === 'string' && isTable(v['c'])
    ? (v as unknown as OMonst)
    : null;
}

/** ref: include/obj.h has_omonst() */
export const hasOmonst = (state: Readonly<GameState>, obj: EntityId): boolean =>
  getMtraits(state, obj) !== null;

/** A copy of the traits to work on. ref: src/mkobj.c get_mtraits(obj, TRUE) */
export function copyOfMtraits(state: Readonly<GameState>, obj: EntityId): OMonst | null {
  const t = getMtraits(state, obj);
  return t ? clone(t) : null;
}

/** The traits go (the table goes when empty). ref: src/mkobj.c free_omonst() */
export function freeOmonst(ctx: Pick<Ctx, 'state'>, obj: EntityId): void {
  const tbl = nhTable(ctx, OMONST, false);
  if (!tbl || tbl[String(obj)] === undefined) return;
  delete tbl[String(obj)];
  if (Object.keys(tbl).length === 0) delete (ctx.state.modData['nh'] as Table)[OMONST];
}

/** A split-off stack keeps a copy. ref: src/mkobj.c copy_oextra() (splitobj()) */
export function copyOmonst(ctx: Pick<Ctx, 'state'>, from: EntityId, to: EntityId): void {
  const t = getMtraits(ctx.state, from);
  if (t) saveMtraits(ctx, to, t);
}

/** Traits of objects that are gone, or no longer corpses or statues, are dropped. */
export function pruneOmonst(ctx: Pick<Ctx, 'state'>): void {
  const tbl = nhTable(ctx, OMONST, false);
  if (!tbl) return;
  for (const k of Object.keys(tbl).sort()) {
    const def = ctx.state.entities[k]?.def;
    if (def !== 'nh:corpse' && def !== 'nh:statue') delete tbl[k];
  }
  if (Object.keys(tbl).length === 0) delete (ctx.state.modData['nh'] as Table)[OMONST];
}

/**
 * C's `obj->norevive` as mkcorpstat() sets it for a monster's corpse: a cancelled monster's (not
 * a Rider's) corpse does not revive by itself ("twitches feebly"; undead turning overrides it).
 * Read from the traits rather than kept as a flag (the ice box's ice troll is uncancelled:
 * pickup.c's `OMONST(obj)->mcan = 0`). ref: src/mkobj.c mkcorpstat()
 */
export function corpseNorevive(state: Readonly<GameState>, obj: EntityId): boolean {
  const t = getMtraits(state, obj);
  return !!t && t.rows['mcan'] !== undefined && !RIDERS.includes(t.def);
}

/** The saved monster is no longer cancelled. ref: src/pickup.c `OMONST(obj)->mcan = 0` */
export function uncancelMtraits(ctx: Pick<Ctx, 'state'>, obj: EntityId): void {
  const t = getMtraits(ctx.state, obj) as OMonst | null;
  if (t) delete t.rows['mcan'];
}

/** ref: include/mondata.h is_rider() */
const RIDERS: readonly DefId[] = ['nh:death', 'nh:pestilence', 'nh:famine'];

/** ref: src/mondata.c dmgtype(ptr, AD_SEDU) || dmgtype(ptr, AD_SSEX) */
export const seducer = (def: Readonly<MonsterDef>): boolean =>
  def.attacks.some((a) => a.ad === 'sedu' || a.ad === 'ssex');

/**
 * Tables montraits() takes from the new monster rather than the saved one: where it last
 * believed her to be (mux), its weapon and gear checks, a worm's tail, the traps it has seen, its
 * fleeing, hiding and disguise; and its shapeshifting (restore_cham()).
 */
const FROM_NEW: ReadonlySet<string> = new Set([
  'cham',
  'gearchk',
  'mappear',
  'mflee',
  'mtrapseen',
  'mundetected',
  'mux',
  'nowep',
  'worms',
]);

/**
 * Tables montraits() clears: eating, trapped, frozen, blinded, stunned, confused, and
 * cancelled (a seducer stays cancelled: SYSOPT_SEDUCE is on).
 */
const CLEARED: ReadonlySet<string> = new Set([
  'mblinded',
  'mcan',
  'mconf',
  'meating',
  'mfrozen',
  'mstun',
  'mtrapped',
]);

/**
 * The saved monster replaces the new one `id` (made by the caller as the traits' kind): the
 * saved components and table rows are written over it, each row through its table's bones rule
 * with ids that still exist kept and levels and turns unchanged; position, the new monster's
 * FROM_NEW tables and its last sight of her stay; it is awake and the CLEARED tables are
 * cleared. `t` is the caller's copy (its level and hit points already settled).
 * ref: src/zap.c montraits() (from `mtmp2->mx = mtmp->mx` to replmon())
 */
export function applyMtraits(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  id: EntityId,
  t: Readonly<OMonst>,
): void {
  const mon = ctx.state.entities[String(id)];
  if (!mon?.c.monster) return;
  const lastHero = mon.c.monster.lastHero;
  mon.c.monster = { ...clone(t.c.monster), lastHero, asleep: false };
  if (t.c.hp) mon.c.hp = { ...t.c.hp };
  if (t.c.actor) mon.c.actor = { ...t.c.actor };
  const level: LevelId = mon.c.pos?.level ?? ctx.state.currentLevel;
  const remap: Remap = {
    id: (old) => (ctx.state.entities[String(old)] ? old : null),
    level: (old) => old,
    turn: (n) => n,
    from: level,
    to: level,
  };
  const keepMcan = ctx.defs.isMonster(t.def) && seducer(ctx.defs.monster(t.def));
  for (const k of traitTables()) {
    if (FROM_NEW.has(k)) continue;
    const tbl = nhTable(ctx, k, false);
    if (tbl) delete tbl[String(id)];
    if (CLEARED.has(k) && !(k === 'mcan' && keepMcan)) continue;
    const v = t.rows[k];
    if (v === undefined) continue;
    const rule = BONES_TABLES[k];
    const out =
      typeof rule === 'object' && 'entity' in rule ? rule.entity(clone(v), remap) : clone(v);
    if (out === null) continue;
    const dst = nhTable(ctx, k, true);
    if (dst) dst[String(id)] = out;
  }
}

/** Kinds cant_revive() makes a human zombie of. ref: src/read.c cant_revive() */
export const ZOMBIFIED: readonly DefId[] = [
  'nh:guard',
  'nh:high_priest',
  'nh:aligned_cleric',
  'nh:angel',
];

/**
 * What a corpse or statue of `def` comes back as instead of itself: a human zombie for a guard,
 * a priest or an Angel (and a shopkeeper when not `revival`), a doppelganger for a unique
 * monster without saved traits (from bones or a wish); null: itself.
 * ref: src/read.c cant_revive() (no long worm tail objects)
 */
export function cantRevive(
  def: Readonly<MonsterDef>,
  revival: boolean,
  traits: boolean,
): 'nh:human_zombie' | 'nh:doppelganger' | null {
  if (ZOMBIFIED.includes(def.id) || (def.id === 'nh:shopkeeper' && !revival))
    return 'nh:human_zombie';
  if (def.genFlags.includes('uniq') && !traits) return 'nh:doppelganger';
  return null;
}
