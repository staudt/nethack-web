// Monster paralysis, stun, confusion, speed and the spellcasting delay. ref: include/monst.h
// mcanmove/mfrozen, mstun, mconf, mspec_used; src/mon.c m_calcdistress() (the mfrozen countdown),
// src/monmove.c dochug() (un-stunning and unconfusing), mon_regen() (HP and the mspec_used
// countdown);
// src/worn.c mon_adjust_speed(); src/wizard.c aggravate()
//
// MonsterComponent is core's, so the content mod keeps them in `modData.nh`:
// `mfrozen: { [monsterId]: turns }` exists while the monster cannot move (mcanmove = 0), and
// `mstun: { [monsterId]: true }` while it is stunned, `mconf: { [monsterId]: true }` while it is
// confused, `mspeed: { [monsterId]: 'slow' | 'fast' }`
// while its speed is adjusted (permspeed MSLOW/MFAST; no speed boots, so mspeed = permspeed),
// `mspecUsed: { [monsterId]: turns }` while it cannot cast (or use another special ability),
// `mcan: { [monsterId]: true }` once it is cancelled (ref: zap.c cancel_monst(); undone only for a
// shapeshifter changing form, newcham()),
// `mblinded: { [monsterId]: turns }` while it cannot see (mcansee = 0; 0 turns is permanent,
// C's `!mcansee && !mblinded`), `minvis` (invis.ts), `mux: { [monsterId]: [x, y] }` (mux/muy, kept
// by apparxy.ts setApparxy() while the monster cannot see the hero), `mrevived: { [monsterId]: true }`
// once it came back from a corpse, `mwandexp: { [monsterId]: true }` once it has zapped an attack
// wand (muse.c), `mgenmklev: { [monsterId]: true }` when it was made with its level (C's
// `mgenmklev`, makemon()'s `in_mklev`: mm_aggression() keeps two level-made monsters apart),
// `mseenres: { [monsterId]: bits }` the hero's resistances it has seen (C's
// `seen_resistance`, M_SEEN_* bits; musestate.ts), `mstrat: { [monsterId]: MStrat }` its
// strategy (C's `mstrategy`: the wait bits, STRAT_APPEARMSG, the covetous strategy and its goal),
// `cham: { [monsterId]: defId }` a shapeshifter's true kind (chamstate.ts), `mfemale:
// { [monsterId]: true }` a female amorous demon (gender.ts).
import {
  getPlayer,
  sortedIds,
  type Ctx,
  type Entity,
  type EntityId,
  type Json,
  type ModApi,
} from '@nh/core';
import { canseemon } from './invis';
import { monNam } from './perception';
import { thiefdead } from './nomul';
import { strayWorms, wormgone } from './wormstate';
import { inWTower } from './levelflags';
import { chamOf } from './chamstate';
import { isSteed, withSteedAt } from './steedstate';

type Table = { [k: string]: Json };

const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

type Key =
  | 'mfrozen'
  | 'mstun'
  | 'mconf'
  | 'mspeed'
  | 'mspecUsed'
  | 'mcan'
  | 'mblinded'
  | 'minvis'
  | 'mux'
  | 'mundetected'
  | 'mappear'
  | 'mrevived'
  | 'mwandexp'
  | 'mgenmklev'
  | 'mseenres'
  | 'mflee'
  | 'mstrat'
  | 'iswiz'
  | 'cham'
  | 'mfemale'
  | 'mintrinsics'
  | 'ebones';

function table(ctx: Pick<Ctx, 'state'>, key: Key, create: boolean): Table | null {
  const md = ctx.state.modData;
  let root = md['nh'];
  if (!isObj(root)) {
    if (!create) return null;
    root = {};
    md['nh'] = root;
  }
  let t = root[key];
  if (!isObj(t)) {
    if (!create) return null;
    t = {};
    root[key] = t;
  }
  return t;
}

/** `!mtmp->mcanmove`: paralyzed or asleep for a number of turns. */
export function isFrozen(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  return typeof table(ctx, 'mfrozen', false)?.[String(id)] === 'number';
}

/** `mtmp->mfrozen` (0 when it can move) */
export function frozenTime(ctx: Pick<Ctx, 'state'>, id: EntityId): number {
  const v = table(ctx, 'mfrozen', false)?.[String(id)];
  return typeof v === 'number' ? v : 0;
}

/** `mtmp->mfrozen = n` for a monster already unable to move (n > 0). */
export function setMfrozen(ctx: Pick<Ctx, 'state'>, id: EntityId, n: number): void {
  const t = table(ctx, 'mfrozen', true);
  if (t && n > 0) t[String(id)] = n;
}

/** ref: src/mhitm.c paralyze_monst(): mcanmove = 0, mfrozen = min(amt, 127) */
export function paralyzeMonst(ctx: Pick<Ctx, 'state'>, id: EntityId, amt: number): void {
  const t = table(ctx, 'mfrozen', true);
  if (t && amt > 0) t[String(id)] = Math.min(amt, 127);
  clearStrat(ctx, id, 'waitForU'); // `mon->mstrategy &= ~STRAT_WAITFORU`
}

/**
 * A monster's strategy (C's `mstrategy`): `waitForU` (STRAT_WAITFORU: it does nothing until it
 * sees the hero or is hurt), `close` (STRAT_CLOSE: until she comes next to it), `appearMsg`
 * (STRAT_APPEARMSG: its next arrival in view says "suddenly appears"), and for a covetous monster
 * the strategy tactics() follows (`strat`: STRAT_HEAL, or STRAT_PLAYER/GROUND/MONSTR with the
 * wanted item's flag in `want`; absent is STRAT_NONE) and its goal (`goal`: mgoal, absent is
 * 0,0). ref: include/monst.h mstrategy, mgoal
 */
export interface MStrat {
  waitForU?: true;
  close?: true;
  appearMsg?: true;
  strat?: 'heal' | 'player' | 'ground' | 'monstr';
  want?: string;
  goal?: { x: number; y: number };
}
type StratBit = 'waitForU' | 'close' | 'appearMsg';

/** The monster's strategy (an empty one when it has none). */
export function mstratOf(ctx: Pick<Ctx, 'state'>, id: EntityId): Readonly<MStrat> {
  const v = table(ctx, 'mstrat', false)?.[String(id)];
  return isObj(v) ? (v as MStrat) : {};
}

/** Replaces the monster's strategy (an empty one drops the entry). */
export function setMstrat(ctx: Pick<Ctx, 'state'>, id: EntityId, s: MStrat): void {
  const empty = Object.keys(s).length === 0;
  const t = table(ctx, 'mstrat', !empty);
  if (!t) return;
  if (empty) delete t[String(id)];
  else t[String(id)] = s as unknown as Json;
}

/** `mstrategy |= bits` */
export function setStrat(ctx: Pick<Ctx, 'state'>, id: EntityId, ...bits: StratBit[]): void {
  if (bits.length === 0) return;
  const s = { ...mstratOf(ctx, id) };
  for (const b of bits) s[b] = true;
  setMstrat(ctx, id, s);
}

/** `mstrategy &= ~bits` */
export function clearStrat(ctx: Pick<Ctx, 'state'>, id: EntityId, ...bits: StratBit[]): void {
  const cur = mstratOf(ctx, id);
  if (!bits.some((b) => cur[b])) return;
  const s = { ...cur };
  for (const b of bits) delete s[b];
  setMstrat(ctx, id, s);
}

/** `mstrategy &= ~STRAT_WAITMASK`: a waiting monster is prodded into action. */
export const clearWaitMask = (ctx: Pick<Ctx, 'state'>, id: EntityId): void =>
  clearStrat(ctx, id, 'waitForU', 'close');

/** `(mstrategy & STRAT_WAITMASK) != 0` */
export function stratWaiting(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  const s = mstratOf(ctx, id);
  return s.waitForU === true || s.close === true;
}

/** `mtmp->mfrozen = 0; mtmp->mcanmove = 1;` */
export function unfreezeMonst(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = table(ctx, 'mfrozen', false);
  if (t) delete t[String(id)];
}

/** `mtmp->mrevived`: brought back from a corpse (revive()); a unicorn's horn may crumble. */
export function isMrevived(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  return table(ctx, 'mrevived', false)?.[String(id)] === true;
}

/** ref: src/zap.c revive(): `mtmp->mrevived = 1` */
export function setMrevived(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = table(ctx, 'mrevived', true);
  if (t) t[String(id)] = true;
}

/** `mtmp->mstun` */
export function isMStunned(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  return table(ctx, 'mstun', false)?.[String(id)] === true;
}

export function setMStunned(ctx: Pick<Ctx, 'state'>, id: EntityId, on: boolean): void {
  if (on) {
    const t = table(ctx, 'mstun', true);
    if (t) t[String(id)] = true;
  } else {
    const t = table(ctx, 'mstun', false);
    if (t) delete t[String(id)];
  }
}

/** `mtmp->mux, mtmp->muy` as kept between moves, or null. */
export function storedMux(ctx: Pick<Ctx, 'state'>, id: EntityId): { x: number; y: number } | null {
  const v = table(ctx, 'mux', false)?.[String(id)];
  return Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number'
    ? { x: v[0], y: v[1] }
    : null;
}

export function setStoredMux(
  ctx: Pick<Ctx, 'state'>,
  id: EntityId,
  p: { x: number; y: number } | null,
): void {
  if (p) {
    const t = table(ctx, 'mux', true);
    if (t) t[String(id)] = [p.x, p.y];
  } else {
    const t = table(ctx, 'mux', false);
    if (t) delete t[String(id)];
  }
}

/** `mtmp->mconf` */
export function isMConfused(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  return table(ctx, 'mconf', false)?.[String(id)] === true;
}

export function setMConfused(ctx: Pick<Ctx, 'state'>, id: EntityId, on: boolean): void {
  if (on) {
    const t = table(ctx, 'mconf', true);
    if (t) t[String(id)] = true;
  } else {
    const t = table(ctx, 'mconf', false);
    if (t) delete t[String(id)];
  }
}

/** A monster's speed adjustment (mspeed): MSLOW, MFAST or normal (null). */
export type MSpeed = 'slow' | 'fast' | null;

export function mspeed(ctx: Pick<Ctx, 'state'>, id: EntityId): MSpeed {
  const v = table(ctx, 'mspeed', false)?.[String(id)];
  return v === 'slow' || v === 'fast' ? v : null;
}

export function setMspeed(ctx: Pick<Ctx, 'state'>, id: EntityId, v: MSpeed): void {
  if (v) {
    const t = table(ctx, 'mspeed', true);
    if (t) t[String(id)] = v;
  } else {
    const t = table(ctx, 'mspeed', false);
    if (t) delete t[String(id)];
  }
}

/**
 * ref: src/worn.c mon_adjust_speed() for +1 / -1: MSLOW and MFAST cancel each other; the change
 * is told when seen, and `seen` runs then (a wand's learnwand()). -3 is petrification: intrinsic
 * speed is taken away (normal speed is not reduced) and "<mon> is slowing down." is told. -4 is
 * green slime: intrinsic speed is taken away quietly.
 */
export function monAdjustSpeed(
  ctx: Ctx,
  mon: Entity,
  adjust: 1 | -1 | -3 | -4,
  seen: () => void = () => undefined,
): void {
  const old = mspeed(ctx, mon.id);
  if (adjust === -4) {
    if (old === 'fast') setMspeed(ctx, mon.id, null);
    return; // give_msg = FALSE
  }
  const petrify = adjust === -3;
  const now = petrify
    ? old === 'fast'
      ? null
      : old
    : adjust > 0
      ? old === 'slow'
        ? null
        : 'fast'
      : old === 'fast'
        ? null
        : 'slow';
  setMspeed(ctx, mon.id, now);
  const def = ctx.defs.monster(mon.def);
  if (petrify) {
    if (def.speed > 0 && !isFrozen(ctx, mon.id) && !mon.c.monster?.asleep && canseemon(ctx, mon))
      ctx.emit({ type: 'msg', key: 'stone.mon_slowing', params: { mon: monNam(ctx, mon) } });
    return;
  }
  if (
    now !== old &&
    def.speed > 0 &&
    !isFrozen(ctx, mon.id) &&
    !mon.c.monster?.asleep &&
    canseemon(ctx, mon)
  ) {
    // fast to slow (skipping the intermediate state) or vice versa
    const much = old !== null && now !== null ? { key: 'zap.much' } : '';
    ctx.emit({
      type: 'msg',
      key: adjust > 0 || now === 'fast' ? 'zap.mon_faster' : 'zap.mon_slower',
      params: { mon: monNam(ctx, mon), much },
    });
    seen();
  }
}

/** `mtmp->mspec_used`: turns before it can cast a spell again (0 when it can). */
export function mspecUsed(ctx: Pick<Ctx, 'state'>, id: EntityId): number {
  const v = table(ctx, 'mspecUsed', false)?.[String(id)];
  return typeof v === 'number' ? v : 0;
}

export function setMspecUsed(ctx: Pick<Ctx, 'state'>, id: EntityId, n: number): void {
  if (n > 0) {
    const t = table(ctx, 'mspecUsed', true);
    if (t) t[String(id)] = n;
  } else {
    const t = table(ctx, 'mspecUsed', false);
    if (t) delete t[String(id)];
  }
}

/** `mtmp->mcan`: the monster has been cancelled (no special attacks, spells or passives). */
export function isCancelled(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  return table(ctx, 'mcan', false)?.[String(id)] === true;
}

/** `mtmp->mcan = 1` */
export function setCancelled(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = table(ctx, 'mcan', true);
  if (t) t[String(id)] = true;
}

/** `mtmp->mcan = 0`: a cancelled shapeshifter about to change form. ref: src/mon.c newcham() */
export function setUncancelled(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = table(ctx, 'mcan', false);
  if (t) delete t[String(id)];
}

/** `mtmp->mcansee`: the monster can see (it is not blinded). */
export function mcansee(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  return typeof table(ctx, 'mblinded', false)?.[String(id)] !== 'number';
}

/** `mtmp->mblinded`: turns of blindness left (0 when it can see, or when blind for good). */
export function mblinded(ctx: Pick<Ctx, 'state'>, id: EntityId): number {
  const v = table(ctx, 'mblinded', false)?.[String(id)];
  return typeof v === 'number' ? v : 0;
}

/**
 * `mcansee = 0, mblinded = turns` (at most 127, C's 7-bit field); 0 turns blinds it for good.
 * ref: src/uhitm.c mhitm_ad_blnd()
 */
export function setMblinded(ctx: Pick<Ctx, 'state'>, id: EntityId, turns: number): void {
  const t = table(ctx, 'mblinded', true);
  if (t) t[String(id)] = Math.max(0, Math.min(turns, 127));
}

/** `mcansee = 1, mblinded = 0` */
export function unblindMonst(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = table(ctx, 'mblinded', false);
  if (t) delete t[String(id)];
}

/**
 * Wakes the monsters of the hero's level, waiting ones too (and no "suddenly appears" for them);
 * a paralysed one moves again 1 time in 5. Those on the other side of the Wizard's Tower's walls
 * from her sleep on. ref: src/wizard.c aggravate()
 */
export function aggravate(ctx: Ctx): void {
  const hp = getPlayer(ctx.state).c.pos;
  const level = hp?.level;
  const lev = level !== undefined ? ctx.state.levels[level] : undefined;
  const inTower = !!hp && inWTower(ctx.state, lev, hp.x, hp.y);
  for (const id of sortedIds(ctx.state)) {
    const e = ctx.state.entities[String(id)];
    const m = e?.c.monster;
    const p = e?.c.pos;
    if (!e || !m || !p || p.level !== level) continue;
    if (inWTower(ctx.state, lev, p.x, p.y) !== inTower) continue;
    clearStrat(ctx, id, 'waitForU', 'appearMsg');
    m.asleep = false;
    if (isFrozen(ctx, id) && !ctx.rng.rn2(5)) unfreezeMonst(ctx, id);
  }
}

const KEYS: readonly Key[] = [
  'mfrozen',
  'mstun',
  'mconf',
  'mspeed',
  'mspecUsed',
  'mcan',
  'mblinded',
  'minvis', // invis.ts
  'mux', // apparxy.ts
  'mundetected', // hidestate.ts
  'mappear', // mimicstate.ts
  'mrevived',
  'mwandexp', // musestate.ts
  'mgenmklev',
  'mseenres', // musestate.ts
  'mflee', // monflee.ts (its end-of-turn pruning misses a death in the turn the game ends)
  'mstrat',
  'iswiz', // wizstate.ts
  'cham', // chamstate.ts
  'mfemale', // gender.ts
  'mintrinsics', // mresist.ts
  'ebones', // bones.ts
];

/** `mtmp->mwandexp`: the monster has zapped an attack wand before. ref: include/monst.h */
export function hasWandExp(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  return table(ctx, 'mwandexp', false)?.[String(id)] === true;
}

export function setWandExp(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = table(ctx, 'mwandexp', true);
  if (t) t[String(id)] = true;
}

/** `mtmp->mgenmklev`: the monster was made while its level was being made. ref: include/monst.h */
export function isMgenmklev(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  return table(ctx, 'mgenmklev', false)?.[String(id)] === true;
}

/** ref: src/makemon.c makemon(): `mtmp->mgenmklev = gi.in_mklev` */
export function setMgenmklev(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = table(ctx, 'mgenmklev', true);
  if (t) t[String(id)] = true;
}

/** `mtmp->seen_resistance` (0 when nothing seen). ref: include/monst.h */
export function seenResOf(ctx: Pick<Ctx, 'state'>, id: EntityId): number {
  const v = table(ctx, 'mseenres', false)?.[String(id)];
  return typeof v === 'number' ? v : 0;
}

/** Sets `seen_resistance` (0 drops the entry). */
export function setSeenRes(ctx: Pick<Ctx, 'state'>, id: EntityId, bits: number): void {
  const t = table(ctx, 'mseenres', bits !== 0);
  if (!t) return;
  if (bits === 0) delete t[String(id)];
  else t[String(id)] = bits;
}

/** clone_mon()'s `*m2 = *mon`: the clone starts with the original's conditions. */
export function copyMState(ctx: Pick<Ctx, 'state'>, from: EntityId, to: EntityId): void {
  for (const k of KEYS) {
    if (k === 'mundetected') continue; // ref: src/makemon.c clone_mon(): `m2->mundetected = 0`
    if (k === 'mappear') continue; // only puddings are cloned, never a disguised mimic
    if (k === 'ebones') continue; // clone doesn't have mextra
    const t = table(ctx, k, false);
    const v = t?.[String(from)];
    if (t && v !== undefined) t[String(to)] = v;
  }
}

type Wizdeadorgone = (ctx: Pick<Ctx, 'state' | 'rng'>) => void;
/** wizdeadorgone(): harass.ts registers it at load (it sits far above this leaf) */
let wizdeadorgoneHook: Wizdeadorgone | null = null;
export function setWizdeadorgone(fn: Wizdeadorgone): void {
  wizdeadorgoneHook = fn;
}

/**
 * Forgets the states of a monster that died or left the game; for the Wizard of Yendor (or his
 * clone) wizdeadorgone() first. ref: src/mon.c m_detach()
 */
export function forgetMState(ctx: Pick<Ctx, 'state' | 'remove' | 'rng'>, id: EntityId): void {
  // death handling for the Wizard needs to take place even if he is leaving the dungeon alive
  // rather than dying
  if (table(ctx, 'iswiz', false)?.[String(id)] === true) wizdeadorgoneHook?.(ctx);
  thiefdead(ctx, id); // ref: src/mon.c m_detach(): `if (mtmp->m_id == gs.stealmid) thiefdead()`
  wormgone(ctx, id); // ref: src/mon.c m_detach(): `if (mtmp->wormno) wormgone(mtmp)`
  for (const k of KEYS) {
    const t = table(ctx, k, false);
    if (t) delete t[String(id)];
  }
}

/** ref: include/mondata.h regenerates(): M1_REGEN */
const regenerates = (ctx: Pick<Ctx, 'defs'>, mon: Entity): boolean =>
  ctx.defs.monster(mon.def).flags.includes('regen');

/**
 * HP go up by `amt`; past the maximum, the maximum goes up by at most `overheal` (0: never past
 * it). Returns the HP gained. ref: src/mon.c healmon()
 */
export function healmon(mon: Entity, amt: number, overheal = 0): number {
  const hp = mon.c.hp;
  if (!hp || amt <= 0) return 0;
  const old = hp.cur;
  if (hp.cur + amt > hp.max + overheal) {
    hp.max += overheal;
    hp.cur = hp.max;
  } else {
    hp.cur += amt;
    if (hp.cur > hp.max) hp.max = hp.cur;
  }
  return hp.cur - old;
}

/**
 * Monster hit point regeneration, once a turn for the monsters on the hero's level: 1 HP on the
 * turns divisible by 20, every turn for a regenerator (imps, quasits, vampire bats...). C's
 * `moves` is the turn that is ending (mcalcdistress() runs before `moves++`; this hook runs
 * after the port's turn counter went up). ref: src/monmove.c mon_regen() (its mspec_used
 * countdown is below; no meating digestion: `digest_meal` is FALSE here), called from
 * src/mon.c m_calcdistress() (its minliquid() check for immobile monsters is in registerMState())
 */
export function monRegen(ctx: Pick<Ctx, 'state' | 'defs'>, id: EntityId): void {
  const mon = ctx.state.entities[String(id)];
  if (!mon?.c.monster) return;
  if ((ctx.state.turn - 1) % 20 === 0 || regenerates(ctx, mon)) healmon(mon, 1);
}

/**
 * Hit points a monster left behind on another level regained meanwhile: `imv` turns, or
 * `imv / 20` for a non-regenerator. ref: src/dog.c mon_catchup_elapsed_time() "recover lost hit
 * points"
 */
export function catchUpRegen(ctx: Pick<Ctx, 'defs'>, mon: Entity, imv: number): void {
  healmon(mon, regenerates(ctx, mon) ? imv : Math.trunc(imv / 20));
}

/** were_change(): were.ts registers it at load (it sits far above this leaf) */
/** minliquid() (minliquid.ts sits above this module): true when the monster died */
let minliquidHook: ((ctx: Ctx, mon: Entity) => boolean) | null = null;
export function setMinliquidHook(fn: (ctx: Ctx, mon: Entity) => boolean): void {
  minliquidHook = fn;
}

let wereChangeHook: ((ctx: Ctx, mon: Entity) => void) | null = null;
export function setWereChange(fn: (ctx: Ctx, mon: Entity) => void): void {
  wereChangeHook = fn;
}

/** decide_to_shapeshift(): shapeshift.ts registers it at load (it sits far above this leaf) */
let shapeshiftHook: ((ctx: Ctx, mon: Entity) => void) | null = null;
export function setDecideToShapeshift(fn: (ctx: Ctx, mon: Entity) => void): void {
  shapeshiftHook = fn;
}

/**
 * The spellcasting delays and the paralysis timers count down once a turn (ref: m_calcdistress():
 * mon_regen()'s `if (mon->mspec_used) mon->mspec_used--;`, then `if (mtmp->mblinded &&
 * !--mtmp->mblinded) mtmp->mcansee = 1;` and `if (mtmp->mfrozen && !--mtmp->mfrozen)
 * mtmp->mcanmove = 1;`); entries of monsters that no longer exist go.
 */
export function registerMState(api: ModApi): void {
  api.on('endOfTurn', (ctx) => {
    // mon_regen()'s countdown, before decide_to_shapeshift() reads it and sets it again
    const countDown = (key: string): void => {
      const su = table(ctx, 'mspecUsed', false);
      const v = su?.[key];
      if (!su || v === undefined) return;
      if (typeof v !== 'number' || v - 1 <= 0) delete su[key];
      else su[key] = v - 1;
    };
    const counted = new Set<string>();
    for (const id of sortedIds(ctx.state)) {
      const e = ctx.state.entities[String(id)];
      // the steed she rides has no square but is on her level (C's fmon holds it)
      const steed = isSteed(ctx.state, id);
      if (!e?.c.monster || (e.c.pos?.level !== ctx.state.currentLevel && !steed)) continue;
      // ref: m_calcdistress(): "must check non-moving monsters once/turn in case they managed
      // to end up in water or lava" (not the steed: it is where she is)
      if (!steed && ctx.defs.monster(e.def).speed === 0 && minliquidHook?.(ctx, e)) continue;
      monRegen(ctx, id);
      countDown(String(id));
      counted.add(String(id));
      // possibly polymorph shapechangers and lycanthropes (the steed on her square)
      const change = (): void => {
        if (chamOf(ctx, id) !== null) shapeshiftHook?.(ctx, e);
        if (!ctx.state.entities[String(id)]?.c.monster) return;
        wereChangeHook?.(ctx, e);
      };
      if (steed) withSteedAt(ctx, change);
      else change();
    }
    // the others (on other levels, or dead) count down here as before
    const su = table(ctx, 'mspecUsed', false);
    if (su) for (const key of Object.keys(su).sort()) if (!counted.has(key)) countDown(key);
    const bl = table(ctx, 'mblinded', false);
    if (bl) {
      for (const id of sortedIds(ctx.state)) {
        const v = bl[String(id)];
        if (typeof v !== 'number' || v === 0) continue; // 0: blind for good
        if (v - 1 <= 0) delete bl[String(id)];
        else bl[String(id)] = v - 1;
      }
    }
    const t = table(ctx, 'mfrozen', false);
    if (t) {
      for (const id of sortedIds(ctx.state)) {
        const v = t[String(id)];
        if (typeof v !== 'number') continue;
        if (v - 1 <= 0) delete t[String(id)];
        else t[String(id)] = v - 1;
      }
    }
    for (const k of KEYS) {
      const tt = table(ctx, k, false);
      if (!tt) continue;
      for (const key of Object.keys(tt).sort())
        if (!ctx.state.entities[key]?.c.monster) delete tt[key];
    }
    // a worm removed by a path that did not call forgetMState() loses its tail here
    for (const w of strayWorms(ctx.state)) wormgone(ctx, w);
  });
}
