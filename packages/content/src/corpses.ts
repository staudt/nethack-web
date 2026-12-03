// Corpses: when a killed monster leaves one, and how corpses rot away.
// ref: src/mon.c xkilled(), corpse_chance(), make_corpse(); src/mkobj.c start_corpse_timeout()
import {
  getPlayer,
  rnl,
  type Ctx,
  type DefId,
  type EntityId,
  type Json,
  type ModApi,
  type MonsterDef,
} from '@nh/core';
import { oname } from './artistate';
import { buryAnObj } from './bury';
import { extractBuried } from './buriedstate';
import { mswallowerOf } from './engulfstate';
import { hungerData } from './hunger';
import { encumberMsg } from './itemactions';
import { mkcorpse, mkgold, mksobj, rne } from './items';
import { isMplayer, isRider, isUnicorn } from './mondata';
import { levelSpecificNocorpse } from './graveyard';
import { GLASS_GEMS } from './gem';
import { isGolem } from './golem';
import { luckOf } from './luck';
import { xnameOf } from './objnam';
import { ZOMBIFY_MON, zombieForm } from './zombify';
import { globOf } from './globstate';
import { makeGlob } from './glob';
import { corpseNorevive, saveMtraits, type OMonst } from './omonst';

/** ref: include/hack.h ROT_AGE: a corpse rots away at this age (turns) */
export const ROT_AGE = 250;

/** ref: include/hack.h TAINT_AGE: age when a corpse becomes tainted */
export const TAINT_AGE = 100;

/**
 * The corpse a zombie, mummy or vampire leaves: its living race. ref: src/mon.c
 * undead_to_corpse() (make_corpse()'s vampire case: an old human corpse too)
 */
const UNDEAD_TO_CORPSE: Readonly<Record<string, DefId>> = {
  'nh:vampire': 'nh:human',
  'nh:vampire_lord': 'nh:human',
  'nh:kobold_zombie': 'nh:kobold',
  'nh:kobold_mummy': 'nh:kobold',
  'nh:dwarf_zombie': 'nh:dwarf',
  'nh:dwarf_mummy': 'nh:dwarf',
  'nh:gnome_zombie': 'nh:gnome',
  'nh:gnome_mummy': 'nh:gnome',
  'nh:orc_zombie': 'nh:orc',
  'nh:orc_mummy': 'nh:orc',
  'nh:elf_zombie': 'nh:elf',
  'nh:elf_mummy': 'nh:elf',
  'nh:human_zombie': 'nh:human',
  'nh:human_mummy': 'nh:human',
  'nh:giant_zombie': 'nh:giant',
  'nh:giant_mummy': 'nh:giant',
  'nh:ettin_zombie': 'nh:ettin',
  'nh:ettin_mummy': 'nh:ettin',
};

/** The monster type whose corpse an undead one stands for. ref: src/mon.c undead_to_corpse() */
export const undeadToCorpse = (mon: DefId): DefId => UNDEAD_TO_CORPSE[mon] ?? mon;

/** ref: include/mondata.h bigmonst() */
const bigmonst = (def: MonsterDef): boolean =>
  def.size === 'large' || def.size === 'huge' || def.size === 'gigantic';

/** ref: src/rnd.c rnz(): a number around `i`, widely spread, geometric in feel */
export function rnz(ctx: Pick<Ctx, 'state' | 'rng'>, i: number): number {
  const lvl = getPlayer(ctx.state).c.experience?.level ?? 1;
  let x = i;
  let tmp = 1000;
  tmp += ctx.rng.rn2(1000);
  tmp *= rne(ctx.rng, 4, lvl);
  if (ctx.rng.rn2(2)) {
    x *= tmp;
    x = Math.trunc(x / 1000);
  } else {
    x *= 1000;
    x = Math.trunc(x / tmp);
  }
  return x;
}

/**
 * A gas spore (any monster with an AT_BOOM attack) exploding as it dies: explode.ts registers it
 * (it sits above mondeath.ts, which calls in here). `byHero`: C's `!context.mon_moving`.
 */
export type DeathExplosion = (
  ctx: Ctx,
  def: MonsterDef,
  at: { level: string; x: number; y: number },
  byHero: boolean,
  swallower: EntityId | null,
) => void;
let deathExplosion: DeathExplosion | null = null;

/** Registers the AT_BOOM explosion (explode.ts, at load time). */
export function setDeathExplosion(fn: DeathExplosion): void {
  deathExplosion = fn;
}

/**
 * Whether a killed monster leaves a corpse. ref: src/mon.c corpse_chance(): big monsters always
 * do, as do golems, player monsters and the Riders; others with chance 1/(2 + (rare) + (tiny)).
 * Not ported: liches, shopkeepers, cloned monsters. (The gas spore's explosion and
 * LEVEL_SPECIFIC_NOCORPSE are checked first by the callers: graveyardNocorpse().)
 */
export function corpseChance(ctx: Ctx, def: MonsterDef): boolean {
  if (bigmonst(def) || isGolem(def) || isMplayer(def) || isRider(def)) return true;
  const tmp = 2 + (def.frequency < 2 ? 1 : 0) + (def.size === 'tiny' ? 1 : 0);
  return ctx.rng.rn2(tmp) === 0;
}

/** gm.mswallower, while it is an engulfer that still exists */
function swallowerOf(ctx: Ctx): EntityId | null {
  const id = mswallowerOf();
  const e = id === null ? undefined : ctx.state.entities[String(id)];
  if (!e?.c.monster) return null;
  return ctx.defs.monster(e.def).attacks.some((a) => a.at === 'engulf') ? (id as EntityId) : null;
}

/**
 * corpse_chance() for a monster swallowed whole by `magr` (C's `was_swallowed`): a gas spore
 * explodes inside it (and leaves nothing), else the usual chance. The caller makes no corpse; a
 * digesting pet takes the nourishment. ref: src/mon.c corpse_chance()
 */
export function corpseChanceSwallowed(
  ctx: Ctx,
  def: MonsterDef,
  at: { level: string; x: number; y: number },
  magr: EntityId,
): boolean {
  if (def.attacks.some((a) => a.at === 'boom')) {
    deathExplosion?.(ctx, def, at, false, magr);
    return false;
  }
  if (graveyardNocorpse(ctx, def, at.level)) return false;
  return corpseChance(ctx, def);
}

/**
 * corpse_chance()'s LEVEL_SPECIFIC_NOCORPSE: an undead dying on a graveyard level leaves no corpse
 * 2 times in 3. A lich is left out: corpse_chance() turns it to dust before asking (the dust is not
 * ported; a lich leaves no corpse anyway). ref: src/mon.c corpse_chance()
 */
function graveyardNocorpse(ctx: Ctx, def: MonsterDef, levelId: string): boolean {
  return def.glyph.ch !== 'L' && levelSpecificNocorpse(ctx, def, levelId);
}

/** What make_corpse() reads of the dead monster, taken before it was removed. */
export interface DeadMon {
  /** `mtmp->mrevived` */
  revived: boolean;
  /** Its name when the hero saw it die (canseemon()) and it was revived, else null. */
  seen: string | null;
  /** C's `gz.zombify`: a zombie maker killed it bare-handed (its corpse rises as a zombie). */
  zombify?: boolean;
  /** CORPSTAT_BURIED: its corpse is buried where it is made (xkilled()'s `burycorpse`). */
  bury?: boolean;
  /** Its gender for the corpse (make_corpse()'s CORPSTAT_FEMALE/CORPSTAT_MALE); none without. */
  gender?: 0 | 1 | 2;
  /** m32: its given name, which the corpse takes (make_corpse()'s `oname(MGIVENNAME)`). */
  name?: string;
  /** m34: its traits, when the corpse keeps them (mkcorpstat()'s `mtmp`: omonst.ts). */
  traits?: OMonst;
}

/** The grown-up dragons whose scales a dead one may leave (`<colour>_dragon_scales`). */
const SCALY_DRAGONS: ReadonlySet<DefId> = new Set(
  ['gray', 'gold', 'silver', 'red', 'white', 'orange', 'black', 'blue', 'green', 'yellow'].map(
    (c): DefId => `nh:${c}_dragon`,
  ),
);

/**
 * The objects make_corpse() leaves besides the corpse: a grown-up dragon's scales 1 time in 3
 * (1 in 20 when it had been revived; uncursed, +0), a long worm's tooth, a unicorn's horn (which
 * crumbles to dust half the time when the unicorn had been revived).
 * ref: src/mon.c make_corpse() PM_GRAY_DRAGON .. PM_YELLOW_DRAGON, PM_LONG_WORM, PM_*_UNICORN
 */
function corpseExtras(
  ctx: Ctx,
  def: MonsterDef,
  at: { level: string; x: number; y: number },
  dead: DeadMon,
): void {
  // "Make dragon scales.  This assumes that the order of the dragons is the same as the order of
  // the scales.": `mksobj_at(num, x, y, FALSE, FALSE)`, spe 0, neither cursed nor blessed
  if (SCALY_DRAGONS.has(def.id)) {
    if (!ctx.rng.rn2(dead.revived ? 20 : 3))
      mksobj(ctx, ctx.defs.object(`${def.id}_scales`), { at, init: false });
    return;
  }
  // ref: make_corpse() PM_LONG_WORM: `mksobj_at(WORM_TOOTH, x, y, TRUE, FALSE)`
  if (def.id === 'nh:long_worm') {
    mksobj(ctx, ctx.defs.object('nh:worm_tooth'), { at, init: true });
    return;
  }
  if (!isUnicorn(def)) return;
  if (dead.revived && ctx.rng.rn2(2)) {
    if (dead.seen)
      ctx.emit({ type: 'msg', key: 'unicorn.horn_crumbles', params: { mon: dead.seen } });
  } else mksobj(ctx, ctx.defs.object('nh:unicorn_horn'), { at, init: true });
  // (a revived unicorn's horn is `degraded_horn`: only poly_obj() reads it, see DEVIATIONS.md)
}

type GolemStatue = (ctx: Ctx, mon: DefId, at: { level: string; x: number; y: number }) => void;
let golemStatue: GolemStatue | null = null;

/** mkobj.ts hands down the statue maker (it sits above this module). */
export function setGolemStatue(fn: GolemStatue): void {
  golemStatue = fn;
}

/**
 * What a golem leaves instead of a corpse: iron chains (d(2,6)), glass gems (d(2,4) of
 * rn2(NUM_GLASS_GEMS)), 50..69 rocks, a statue of a stone golem, d(2,4) quarterstaffs, small
 * shields, clubs, elven spears or boomerangs, rn2(3) leashes, bullwhips or grappling hooks, d(2,4)
 * leather armors, leather cloaks or saddles, 200 - rnl(101) gold, rnd(4) blank scrolls. The
 * port has no iron chain, boomerang or grappling hook: their rolls are drawn and nothing is made
 * (DEVIATIONS.md "Golems"). False for anything else (straw and flesh golems
 * included: the default corpse rules). ref: src/mon.c make_corpse() PM_*_GOLEM
 */
function golemDrop(
  ctx: Ctx,
  def: MonsterDef,
  at: { level: string; x: number; y: number },
): boolean {
  const make = (id: string | null): void => {
    if (id !== null) mksobj(ctx, ctx.defs.object(id as never), { at, init: true });
  };
  let num: number;
  switch (def.id) {
    case 'nh:iron_golem':
      num = ctx.rng.d(2, 6);
      while (num--) make(null); // IRON_CHAIN
      return true;
    case 'nh:glass_golem':
      num = ctx.rng.d(2, 4); // very low chance of creating all glass gems
      while (num--) make(GLASS_GEMS[ctx.rng.rn2(GLASS_GEMS.length)] ?? null);
      return true;
    case 'nh:clay_golem': {
      const n = ctx.rng.rn2(20) + 50;
      mksobj(ctx, ctx.defs.object('nh:rock'), { at, init: false, quantity: n });
      return true;
    }
    case 'nh:stone_golem':
      // mkcorpstat(STATUE, NULL, mdat, ...) without CORPSTAT_INIT
      golemStatue?.(ctx, def.id, at);
      return true;
    case 'nh:wood_golem':
      num = ctx.rng.d(2, 4);
      while (num--)
        make(
          ctx.rng.rn2(2)
            ? 'nh:quarterstaff'
            : ctx.rng.rn2(3)
              ? 'nh:small_shield'
              : ctx.rng.rn2(3)
                ? 'nh:club'
                : ctx.rng.rn2(3)
                  ? 'nh:elven_spear'
                  : null, // BOOMERANG
        );
      return true;
    case 'nh:rope_golem':
      num = ctx.rng.rn2(3);
      while (num-- > 0) make(ctx.rng.rn2(2) ? 'nh:leash' : ctx.rng.rn2(3) ? 'nh:bullwhip' : null); // GRAPPLING_HOOK
      return true;
    case 'nh:leather_golem':
      num = ctx.rng.d(2, 4);
      while (num--)
        make(
          ctx.rng.rn2(4) ? 'nh:leather_armor' : ctx.rng.rn2(3) ? 'nh:leather_cloak' : 'nh:saddle',
        );
      return true;
    case 'nh:gold_golem':
      // Good luck gives more coins
      mkgold(ctx, 200 - rnl(ctx.rng, 101, luckOf(ctx.state)), at);
      return true;
    case 'nh:paper_golem':
      num = ctx.rng.rnd(4);
      while (num--) make('nh:scroll_of_blank_paper');
      return true;
    default:
      return false;
  }
}

/**
 * m32: a named monster's corpse keeps its name ("kitten corpse named Tibbles"). Only the corpse:
 * the port names no golem's leavings (C names the last object a golem leaves).
 * ref: src/mon.c make_corpse() `if (has_mgivenname(mtmp)) obj = oname(obj, MGIVENNAME(mtmp), ...)`
 */
function nameCorpse(ctx: Ctx, id: EntityId, dead: DeadMon): void {
  const corpse = ctx.state.entities[String(id)];
  if (corpse && dead.name !== undefined) oname(ctx, corpse, dead.name);
}

/** m34: the corpse keeps the monster's traits (mkcorpstat()'s `save_mtraits()`). */
function corpseTraits(ctx: Ctx, id: EntityId, dead: DeadMon): void {
  if (dead.traits) saveMtraits(ctx, id, dead.traits);
}

/**
 * Leaves a corpse where the hero killed `def`, if the rules say so, and starts its rot timer.
 * ref: src/mon.c xkilled() ("corpse--none if hero was inside the monster"), make_corpse().
 * Returns the corpse (null when none was left). A zombie maker's kill (`dead.zombify`) gets a
 * zombify timer, a monster killed in a pit with a boulder about to fill it (`dead.bury`) has
 * its corpse buried at once; the corpse takes its gender (`dead.gender`). Not ported: the 1 in 6
 * random "treasure drop" (needs random object generation).
 */
export function xkilledCorpse(
  ctx: Ctx,
  def: MonsterDef,
  at: { level: string; x: number; y: number },
  byHero = false,
  dead: DeadMon = { revived: false, seen: null },
): EntityId | null {
  // ref: src/mon.c corpse_chance(): "Gas spores always explode upon death" (inside the monster
  // that swallowed it, gm.mswallower, when one did)
  if (def.attacks.some((a) => a.at === 'boom')) {
    deathExplosion?.(ctx, def, at, byHero, swallowerOf(ctx));
    return null;
  }
  if (graveyardNocorpse(ctx, def, at.level)) return null;
  const undead = UNDEAD_TO_CORPSE[def.id];
  // G_NOCORPSE stops only make_corpse()'s default case: golems leave their material, puddings
  // their glob
  if (
    undead === undefined &&
    !isGolem(def) &&
    globOf(def.id) === null &&
    def.genFlags.includes('nocorpse')
  )
    return null;
  if (!corpseChance(ctx, def)) return null;
  if (golemDrop(ctx, def, at)) return null;
  if (undead !== undefined) {
    // ref: make_corpse() zombies, mummies and vampires: their race's corpse, and an *OLD* one. The
    // ettin mummy leaves none (no ettin here).
    if (!ctx.defs.isMonster(undead)) return null;
    const id = mkcorpse(ctx, ctx.defs.monster(undead), { at, gender: dead.gender ?? 2 });
    const it = ctx.state.entities[String(id)]?.c.item;
    if (it) it.age = (it.age ?? 0) - (TAINT_AGE + 1);
    nameCorpse(ctx, id, dead);
    corpseTraits(ctx, id, dead);
    startCorpseTimeout(ctx, id, false, dead.zombify === true);
    return id;
  }
  // ref: make_corpse() PM_GRAY_OOZE..PM_BLACK_PUDDING: "expired puddings will congeal into a
  // large blob" (glob.ts; not named, never buried)
  if (globOf(def.id) !== null) return makeGlob(ctx, def.id, at);
  if (def.genFlags.includes('nocorpse')) return null; // a straw golem
  corpseExtras(ctx, def, at, dead);
  const id = mkcorpse(ctx, def, { at, gender: dead.gender ?? 2 });
  nameCorpse(ctx, id, dead);
  corpseTraits(ctx, id, dead);
  startCorpseTimeout(ctx, id, false, dead.zombify === true);
  // ref: make_corpse() default_1: CORPSTAT_BURIED buries it at once (bury_an_obj())
  const corpse = ctx.state.entities[String(id)];
  if (dead.bury && corpse) return buryAnObj(ctx, corpse) === 'gone' ? null : id;
  return id;
}

/**
 * Starts the timer that rots a corpse away. ref: src/mkobj.c start_corpse_timeout(): the
 * corpse's age counts toward ROT_AGE and the time varies by rnz(10) - 10 (rnz(25) - 25 for
 * level creation). Lizards and lichens never rot; Riders always revive, trolls may.
 */
export function startCorpseTimeout(
  ctx: Pick<Ctx, 'state' | 'rng' | 'schedule' | 'defs'>,
  id: number,
  inMklev = false,
  zombify = false,
): void {
  const it = ctx.state.entities[String(id)]?.c.item;
  if (!it) return;
  // lizards and lichen don't rot or revive
  if (it.corpseOf === 'nh:lizard' || it.corpseOf === 'nh:lichen') return;
  const rotAdjust = inMklev ? 25 : 10; // ref: gi.in_mklev ? 25 : 10
  const age = Math.max(ctx.state.turn, 1) - (it.age ?? 0);
  let when = age > ROT_AGE ? rotAdjust : ROT_AGE - age;
  when += rnz(ctx, rotAdjust) - rotAdjust;
  // ref: start_corpse_timeout(): a Rider always revives (rider_revival_time()); a troll revives
  // 1 time in TROLL_REVIVE_CHANCE for each age 2..TAINT_AGE (revive.ts 'nh:revive_mon'); a zombie
  // maker's kill (`gz.zombify`) of a kind with a zombie form rises as one in 5..19 turns
  // (revive.ts 'nh:zombify_mon') unless `norevive` (m34: a cancelled monster's traits, omonst.ts
  // corpseNorevive())
  if (isRider(it.corpseOf)) {
    ctx.schedule(riderRevivalTime(ctx, it.corpseOf ?? '', false), 'nh:revive_mon', { id });
    return;
  }
  if (it.corpseOf && trollCorpse(ctx, it.corpseOf)) {
    for (let a = 2; a <= TAINT_AGE; a++)
      if (!ctx.rng.rn2(TROLL_REVIVE_CHANCE)) {
        ctx.schedule(a, 'nh:revive_mon', { id });
        return;
      }
  } else if (
    zombify &&
    !corpseNorevive(ctx.state, id) &&
    it.corpseOf &&
    ctx.defs.isMonster(it.corpseOf) &&
    zombieForm(ctx, ctx.defs.monster(it.corpseOf)) !== null
  ) {
    ctx.schedule(5 + ctx.rng.rn2(15), ZOMBIFY_MON, { id }); // rn1(15, 5): 5..19
    return;
  }
  ctx.schedule(Math.max(when, 1), 'nh:rot_corpse', { id });
}

/**
 * The turns after which a Rider's corpse revives: "Riders have a 1/3 chance per turn of
 * reviving after 12, 6, or 3 turns. Always revive by 67." (Death after 6, a retry after 3).
 * ref: src/mkobj.c rider_revival_time()
 */
export function riderRevivalTime(ctx: Pick<Ctx, 'rng'>, corpseOf: string, retry: boolean): number {
  const minturn = retry ? 3 : corpseOf === 'nh:death' ? 6 : 12;
  let when = minturn;
  for (; when < 67; when++) if (!ctx.rng.rn2(3)) break;
  return when;
}

/** ref: include/hack.h TROLL_REVIVE_CHANCE: 1/37 for 50 turns, about 75% */
const TROLL_REVIVE_CHANCE = 37;
/** ref: start_corpse_timeout() `mons[body->corpsenm].mlet == S_TROLL` */
const trollCorpse = (ctx: Pick<Ctx, 'defs'>, mon: DefId): boolean =>
  ctx.defs.isMonster(mon) && ctx.defs.monster(mon).glyph.ch === 'T';

/**
 * Makes a corpse that of `mon`: its rot timer is stopped and started again for the new type.
 * ref: src/mkobj.c set_corpsenm() (obj_stop_timers(), start_corpse_timeout())
 */
export function setCorpsenm(
  ctx: Pick<Ctx, 'state' | 'rng' | 'schedule' | 'defs'>,
  id: number,
  mon: DefId,
  inMklev = false,
): void {
  const it = ctx.state.entities[String(id)]?.c.item;
  if (!it) return;
  // oeaten is the nutrition left: it keeps its share when a <foo> corpse becomes a <foo>
  // zombie's with a different cnutrit
  const old = it.corpseOf;
  if (it.eaten && old && ctx.defs.isMonster(old) && ctx.defs.isMonster(mon)) {
    const from = ctx.defs.monster(old).nutrition;
    const to = ctx.defs.monster(mon).nutrition;
    if (from && from !== to) it.eaten = Math.trunc((it.eaten * to) / from);
  }
  it.corpseOf = mon;
  ctx.state.timers = ctx.state.timers.filter(
    (t) =>
      !(
        (t.kind === 'nh:rot_corpse' || t.kind === 'nh:revive_mon' || t.kind === ZOMBIFY_MON) &&
        (t.data as { id?: unknown } | null)?.id === id
      ),
  );
  startCorpseTimeout(ctx, id, inMklev);
}

/** Called when a corpse rots away completely. ref: src/dig.c rot_corpse() */
export function rotCorpse(ctx: Ctx, data: Json): void {
  const id = (data as { id?: unknown } | null)?.id;
  if (typeof id !== 'number') return;
  const e = ctx.state.entities[String(id)];
  if (!e || e.def !== 'nh:corpse' || !e.c.item) return; // eaten, merged away or gone
  const carriedByHero = e.c.item.carriedBy === ctx.state.playerId;
  const v = hungerData(ctx).victual;
  if (carriedByHero) {
    // ref: src/dig.c rot_corpse(): "Your newt corpse rots away."
    ctx.emit({
      type: 'msg',
      key: 'corpse.rots_away',
      params: { item: xnameOf(ctx.state, ctx.defs, e) },
    });
  }
  // ref: src/eat.c food_disappears(): a meal on this corpse is over
  if (v && v.piece === id) {
    hungerData(ctx).victual = null;
    ctx.interrupt();
  }
  extractBuried(ctx, id); // a buried corpse rots away where it lies (rot_organic())
  ctx.remove(id);
  if (carriedByHero) encumberMsg(ctx);
}

export function registerCorpses(api: ModApi): void {
  api.defineTimer({ id: 'nh:rot_corpse', fire: rotCorpse });
}
