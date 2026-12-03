// Monsters throwing and shooting missiles at the hero, and the helpers shared with the hero's own
// throwing (ammo, launchers, breaking).
// ref: src/mthrowu.c thitu(), drop_throw(), monmulti(), monshoot(), ohitmon(), m_throw(), thrwmu(),
// linedup(); src/weapon.c select_rwep(); src/dothrow.c should_mulch_missile(), omon_adj()
import { isGreased } from './greasestate';
import { deaf } from './deaf';
import { youHear } from './hear';
import { addUcreamed } from './creamed';
import { poisoned } from './attrib';
import { isPoisonableObj, isPoisoned } from './poisonstate';
import { resists } from './mresist';
import { isRogueLevel } from './levelflags';
import { monHatesSilver } from './chamstate';
import { isSwallowed } from './engulfstate';
import {
  DIRS,
  cellRules,
  getPlayer,
  inBounds,
  inventoryOf,
  isVisible,
  shownId,
  type AttackDef,
  type Ctx,
  type DefId,
  type Dir,
  type Entity,
  type EntityId,
  type MonsterDef,
  type Msg,
  type ObjectDef,
  type Pos,
  type PosComponent,
  rnl,
} from '@nh/core';
import { heroForm } from './upoly';
import { dmgval, dmgvalSized, hitval, hitvalVs, monsterIdAt, type HitvalVs } from './combat';
import { monTouchArtifact, specAbon } from './artifact';
import { monFloorEffects } from './align';
import { flooreffects } from './flooreffects';
import { downGateLate, shipObjectLate } from './objmigrate';
import { stopOccupation } from './eat';
import { gazemu, mdamageu } from './mhitu';
import { cursetxt } from './mcastu';
import { M_SEEN, cvtAdtypToMseenres, mSeenres, monstseesu, monstunseesu } from './musestate';
import {
  addToInventory,
  mksobj,
  placeOnFloor,
  removeFromInventory,
  splitStack,
  weight,
} from './items';
import { heroSees, minvent, monFlag, monWep, monWield, whichArmor } from './mongear';
import { edogOf, type Edog } from './dog';
import { isMinion } from './emin';
import { isFleeing } from './monflee';
import { couldseeMon } from './apparxy';
import { clearPath } from './clearpath';
import { mondied } from './mhitm';
import { doname, xnameOf } from './objnam';
import { calcCapacity, findAc, findMac } from './stats';
import { monNam, someMonNam } from './perception';
import { luckOf, uState } from './luck';
import { HARD_GEMS } from './gem';
import { ammoAndLauncher, isAmmo, isLauncher, isMissile, matchingLauncher } from './quiver';
import { greatestErosion } from './material';
import { buzzFrom, type Ray } from './buzz';
import { M_ATTK, canBlnd } from './adtyping';
import {
  isCancelled,
  mblinded,
  mcansee,
  mspecUsed,
  setMblinded,
  setMspecUsed,
  storedMux,
} from './mstate';
import { P, hasProp, makeBlinded, maybeHalfPhys, timeoutLeft } from './props';
import { exercise } from './exercise';
import { isMplayer, nonliving as nonlivingDef, throwsRocks } from './mondata';
import { BOULDER, blockersOf } from './boulder';
import {
  formHatesBlessings,
  formHatesSilver,
  heroHatesSilver,
  isSilver,
  silverSearsByMissile,
  silverSearsYou,
} from './silver';
import { isPole } from './skills';
import { canseemon } from './invis';
import { isShade, shadeMiss } from './shade';
import { potionhit } from './potionhit';
import { roleIs } from './urole';

const BLINDING_VENOM: DefId = 'nh:splash_of_blinding_venom';
const CREAM_PIE: DefId = 'nh:cream_pie';
const ACID_VENOM: DefId = 'nh:splash_of_acid_venom';

/** ref: include/hack.h BOLT_LIM */
const BOLT_LIM = 8;
/** ref: include/hack.h SLT_ENCUMBER: Burdened */
const SLT_ENCUMBER = 1;

const say = (ctx: Ctx, key: string, params?: Record<string, Msg | string | number>): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** ref: src/hacklib.c dist2() */
const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

const distmin = (ax: number, ay: number, bx: number, by: number): number =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));

// ---------------------------------------------------------------------------------------------
// classifying objects

// is_launcher(), is_ammo(), is_missile(), matching_launcher(), ammo_and_launcher() live in the
// leaf quiver.ts (wish.ts's autoquiver needs them without this module's imports)
export { ammoAndLauncher, isAmmo, isLauncher, isMissile, matchingLauncher };

/** ref: include/mondata.h MZ_TINY 0 .. MZ_HUGE 4, MZ_GIGANTIC 7 */
const SIZE: Record<MonsterDef['size'], number> = {
  tiny: 0,
  small: 1,
  medium: 2,
  large: 3,
  huge: 4,
  gigantic: 7,
};
const MZ_MEDIUM = 2;

/**
 * ref: src/dothrow.c omon_adj(): size, sleeping, immobility and the object's own hit bonus (+6
 * for a boulder, +2 for a heavy iron ball that is not her attached one: `isUball`).
 * (`mon_notices`, which may wake a frozen target, is not ported: no monster is ever frozen.)
 */
export function omonAdj(
  mon: Entity,
  mdef: MonsterDef,
  obj: Entity,
  odef: ObjectDef,
  isUball = false,
  vs: HitvalVs = {},
): number {
  let tmp = SIZE[mdef.size] - MZ_MEDIUM; // -2..+5
  if (mon.c.monster?.asleep) tmp += 2;
  if (mdef.speed === 0) tmp += 4; // immobile
  if (odef.class === 'ball') {
    if (!isUball) tmp += 2;
  } else if (odef.boulder === true) tmp += 6;
  else if (odef.class === 'weapon' || odef.class === 'gem')
    tmp += hitval(obj, odef, mdef, undefined, vs);
  return tmp;
}

/**
 * Whether a missile that hit (or was fired) breaks. Only ammo and missiles break.
 * ref: src/dothrow.c should_mulch_missile(): `chance = 3 + greatest_erosion - spe`;
 * `chance > 1 ? rn2(chance) : !rn2(4)`; a blessed one survives 1 in 3 (monsters) or `!rnl(4)`
 * (the hero, so Luck helps); flint survives half of the time.
 */
export function shouldMulchMissile(ctx: Ctx, obj: Entity, monMoving: boolean): boolean {
  const it = obj.c.item;
  const def = ctx.defs.object(obj.def);
  if (!it || !(isAmmo(def) || isMissile(def)) || obj.def === 'nh:boomerang' || def.magic)
    return false;
  const chance = 3 + greatestErosion(obj) - it.spe;
  let broken = chance > 1 ? ctx.rng.rn2(chance) !== 0 : ctx.rng.rn2(4) === 0;
  if (
    it.buc === 'blessed' &&
    (monMoving ? ctx.rng.rn2(3) === 0 : rnl(ctx.rng, 4, luckOf(ctx.state)) === 0)
  )
    broken = false;
  // flint and hard gems do not break easily (ref: `GEM_CLASS && oc_tough || FLINT`)
  if ((obj.def === 'nh:flint_stone' || HARD_GEMS.has(obj.def)) && ctx.rng.rn2(2) === 0)
    broken = false;
  return broken;
}

// ---------------------------------------------------------------------------------------------
// the hero is hit

/**
 * A missile may hit the hero. Returns true on a hit. `tlev` is the pseudo-level (to-hit).
 * ref: src/mthrowu.c thitu(): `u.uac + tlev <= rnd(20)` misses; a miss by 2 or more is "misses
 * you", a nearer one "almost hit"; a hit costs `dam` hit points. Not ported: blindness, acid,
 * poison, passes_rocks. Silver sears a Hate_silver hero. Acid venom: "It burns!", or no damage
 * with acid resistance ("It doesn't seem to hurt you."). A potion (scattered by an explosion)
 * breaks on her (potionhit()) and is gone.
 */
export function thitu(
  ctx: Ctx,
  tlev: number,
  dam: number,
  obj: Entity,
  nth: { key: string } | null,
): boolean {
  const hero = getPlayer(ctx.state);
  const uac = findAc(ctx.state, ctx.defs, hero.id);
  // a stack (scattered) is named with its count and no article: "You are hit by 2 pears."
  const stack = (obj.c.item?.quantity ?? 1) > 1;
  const name = stack ? doname(ctx.state, ctx.defs, obj) : xnameOf(ctx.state, ctx.defs, obj);
  const dieroll = ctx.rng.rnd(20);
  const k = nth ? '_nth' : '';
  const p: Record<string, Msg | string | number> = nth ? { obj: name, nth } : { obj: name };
  if (uac + tlev <= dieroll) {
    if (uac + tlev <= dieroll - 2) say(ctx, `mthrow.miss${stack && !nth ? '_pl' : k}`, p);
    else say(ctx, `mthrow.almost${k}`, p);
    return false;
  }
  // ref: src/zap.c exclam()
  say(ctx, `${dam <= 4 ? 'mthrow.hit' : 'mthrow.hit_hard'}${k}`, p);
  const isAcid = obj.def === ACID_VENOM;
  if (isAcid && hasProp(hero, P.ACID_RES)) {
    say(ctx, 'mthrow.acid_no_hurt');
    monstseesu(ctx, M_SEEN.acid);
    return true;
  }
  if (ctx.defs.object(obj.def).class === 'potion') {
    // "an explosion which scatters objects might hit hero with one (potions deliberately thrown
    // at hero are handled by m_throw)": potionhit() uses it up
    potionhit(ctx, 'hero', obj, 'other');
    return true;
  }
  // extra damage already applied by dmgval()
  if (isSilver(ctx, obj) && heroHatesSilver(ctx)) {
    silverSearsYou(ctx);
    exercise(ctx, 'con', false);
  }
  if (isAcid) {
    say(ctx, 'mthrow.acid_burns');
    monstunseesu(ctx, M_SEEN.acid);
  }
  mdamageu(ctx, dam, `@${obj.def}`); // losehp(dam, killer_xname(obj), KILLED_BY)
  exercise(ctx, 'str', false);
  return true;
}

// ---------------------------------------------------------------------------------------------
// the flight

type ClearFn = (x1: number, y1: number, x2: number, y2: number) => boolean;

/** One shot of a volley, and who shot it. */
interface Shot {
  i: number;
  n: number;
  /** The shooter is seen by the hero (so a volley numbers its missiles). */
  seen: boolean;
  /** thrwmm()'s gm.marcher and gm.mtarget: the archer and the monster it aims at */
  archer?: { id: EntityId; target: EntityId };
}

const ordKey = (i: number): { key: string } => ({ key: `throw.ord.${i}` });

/**
 * The missile stops and lands (or breaks). ref: src/mthrowu.c drop_throw(): after a hit it
 * breaks per should_mulch_missile(); venom and cream pies always break (no eggs are thrown); a
 * boulder fills a pit or hole there (flooreffects(); `monMoving` is C's context.mon_moving, false
 * only for a rolling boulder the hero set off); down the stairs or a seen hole (ship_object());
 * into water or lava (flooreffects()). Not ported: passive_obj().
 */
function dropThrow(
  ctx: Ctx,
  objId: EntityId,
  ohit: boolean,
  level: string,
  x: number,
  y: number,
  monMoving = true,
) {
  const obj = ctx.state.entities[String(objId)];
  if (!obj?.c.item) return;
  // venom and cream pies always break
  if (
    ctx.defs.object(obj.def).class === 'venom' ||
    obj.def === CREAM_PIE ||
    (ohit && shouldMulchMissile(ctx, obj, true))
  )
    ctx.remove(objId);
  else if (
    level === ctx.state.currentLevel &&
    downGateLate(ctx, x, y) &&
    shipObjectLate(ctx, obj, x, y)
  )
    return; // down the stairs or a hole (ship_object())
  else if (level === ctx.state.currentLevel && flooreffects(ctx, obj, x, y, 'fall', { monMoving }))
    return;
  else {
    monFloorEffects(ctx, obj, { level, x, y }); // flooreffects(): an altar in sight
    placeOnFloor(ctx, objId, level, x, y);
  }
}

/**
 * A missile in flight hits a monster that is in its way. Returns true when it has stopped.
 * ref: src/mthrowu.c ohitmon(): `5 + find_mac + omon_adj` against rnd(20); hits do dmgval() and
 * may kill (the kill is not credited to the hero, unless `opts.onKill` says otherwise: a rolling
 * boulder from a trap she knew). A negative `range` (a rolling boulder) never drops it on a
 * miss. Acid venom burns (not an acid resistant monster), blinding venom blinds (can_blnd()).
 * Silver sears a silver-hater; a potion breaks on it (potionhit()); a poisoned missile does
 * rnd(6) more or (1 in 30) kills. The monster an archer aims at (thrwmm()'s marcher/mtarget,
 * `opts.archer`) is hit more easily by a high-level archer (its level above 5) and by an artifact
 * launcher (spec_abon()). Not ported: mimics, eggs.
 */
export function ohitmon(
  ctx: Ctx,
  monId: EntityId,
  objId: EntityId,
  range: number,
  at: PosComponent,
  flush: () => void,
  opts: {
    onKill?: (mon: Entity) => void;
    monMoving?: boolean;
    archer?: { id: EntityId; target: EntityId };
  } = {},
): boolean {
  const mon = ctx.state.entities[String(monId)];
  const obj = ctx.state.entities[String(objId)];
  const m = mon?.c.monster;
  if (!mon || !m || !obj?.c.item) return false;
  const mdef = ctx.defs.monster(mon.def);
  const odef = ctx.defs.object(obj.def);
  const vis = isVisible(ctx.state, cellOf(ctx, at));
  const missile = xnameOf(ctx.state, ctx.defs, obj);
  let tmp =
    5 +
    findMac(ctx.state, ctx.defs, monId) +
    omonAdj(mon, mdef, obj, odef, false, hitvalVs(ctx, mon));
  // High level monsters will be more likely to hit. This check applies only if this monster is
  // the target the archer was aiming at.
  const marcher = opts.archer ? ctx.state.entities[String(opts.archer.id)] : undefined;
  if (marcher?.c.monster && opts.archer?.target === monId) {
    if (marcher.c.monster.level > 5) tmp += marcher.c.monster.level - 5;
    const launcher = monWep(ctx, marcher.id);
    if (launcher?.c.item?.artifact !== undefined) tmp += specAbon(ctx, launcher, monId);
  }
  if (tmp < ctx.rng.rnd(20)) {
    if (vis) {
      flush();
      say(ctx, 'throw.miss', { missile, mon: monNam(ctx, mon) });
    }
    if (!range) {
      dropThrow(
        ctx,
        objId,
        false,
        at.level,
        mon.c.pos?.x ?? at.x,
        mon.c.pos?.y ?? at.y,
        opts.monMoving,
      );
      return true;
    }
    return false;
  }
  if (odef.class === 'potion') {
    // ref: ohitmon(): a potion breaks on it (`seemimic()`: no mimic is ever hit here)
    m.asleep = false;
    flush();
    potionhit(ctx, mon, obj, 'other');
    return true;
  }
  let damage = dmgval(ctx.rng, obj, odef, mdef);
  const acid = obj.def === ACID_VENOM;
  if (acid && mdef.resists.includes('acid')) damage = 0;
  m.asleep = false;
  if (vis) {
    flush();
    say(ctx, damage <= 4 ? 'throw.hit' : 'throw.hit_hard', { missile, mon: monNam(ctx, mon) });
  }
  // a poisoned missile: rnd(6) more, or 1 time in 30 deadly, unless the monster resists
  if (isPoisoned(ctx.state, obj) && isPoisonableObj(obj, odef)) {
    if (resists(ctx, mon, 'poison')) {
      if (vis) say(ctx, 'mhitm.poison_no_effect', { mon: monNam(ctx, mon) });
    } else if (ctx.rng.rn2(30)) {
      damage += ctx.rng.rnd(6);
    } else {
      if (vis) say(ctx, 'mhitm.poison_deadly');
      damage = mon.c.hp?.cur ?? damage;
    }
  }
  if (vis) {
    // the extra silver damage is dmgval()'s
    if (odef.material === 'silver' && monHatesSilver(ctx, mon)) silverSearsByMissile(ctx, mon);
    if (acid)
      say(ctx, mdef.resists.includes('acid') ? 'mthrow.mon_unaffected' : 'mthrow.acid_burns_mon', {
        mon: monNam(ctx, mon),
      });
  }
  const hp = mon.c.hp;
  if (hp) hp.cur -= damage;
  // blinding venom does 0 damage, but verify that the target is still alive anyway
  if (
    hp &&
    hp.cur >= 1 &&
    canBlnd(ctx, null, mon, obj.def === BLINDING_VENOM ? 'spit' : 'weapon', obj)
  ) {
    if (vis && mcansee(ctx, monId))
      say(ctx, obj.def === CREAM_PIE ? 'mthrow.mon_blinded_pie' : 'mthrow.mon_blinded_venom', {
        mon: monNam(ctx, mon),
      });
    setMblinded(ctx, monId, mblinded(ctx, monId) + ctx.rng.rnd(25) + 20);
  }
  if (!hp || hp.cur < 1) {
    if (vis) {
      const nonliving = nonlivingDef(mdef);
      say(ctx, nonliving ? 'mthrow.mon_destroyed' : 'mthrow.mon_killed', { mon: monNam(ctx, mon) });
    }
    // ref: src/mthrowu.c ohitmon() -> monkilled(): a corpse may be left
    if (opts.onKill) opts.onKill(mon);
    else mondied(ctx, monId);
  }
  dropThrow(ctx, objId, true, at.level, at.x, at.y, opts.monMoving);
  return true;
}

const cellOf = (ctx: Ctx, p: PosComponent): number => {
  const level = ctx.state.levels[p.level];
  return level ? p.y * level.width + p.x : -1;
};

/** Whether the cell stops a missile: outside the map, a wall or rock, or a closed door. */
function flightBlocked(ctx: Ctx, level: string, x: number, y: number): boolean {
  const lv = ctx.state.levels[level];
  if (!lv || !inBounds(lv, x, y)) return true;
  const t = ctx.defs.terrain(lv.palette[lv.cells[y * lv.width + x] ?? 0] as DefId);
  return !t.passable || t.door === 'closed' || t.door === 'locked';
}

/**
 * One missile leaves the monster's stack and flies `range` cells in direction (dx, dy).
 * ref: src/mthrowu.c m_throw(). A cursed one may misfire in a random direction; it stops at a
 * wall or closed door, at the first monster it hits, at the hero (hit or miss), or when its
 * range is used up (a miss lands on the hero's square). Venom: blinding venom blinds her
 * (to-hit 8, no damage), acid venom burns; a potion always breaks on her (potionhit()), or on a
 * monster it hits, and lands whole when it misses. Not ported: iron bars, sinks, tethered
 * weapons, eggs, pies, poison; a shade it would not hurt lets it pass (shade_miss()).
 */
function mThrow(
  ctx: Ctx,
  monId: EntityId,
  dxIn: number,
  dyIn: number,
  rangeIn: number,
  stackId: EntityId,
  shot: Shot,
): void {
  const mon = ctx.state.entities[String(monId)];
  const stack = ctx.state.entities[String(stackId)];
  const mpos = mon?.c.pos;
  const hero = getPlayer(ctx.state);
  if (!mon || !mpos || !stack?.c.item) return;
  let dx = dxIn;
  let dy = dyIn;
  let range = rangeIn;

  // take one missile out of the monster's inventory (unwielding it if it was the weapon); spat
  // venom is not in its inventory (OBJ_FREE)
  const objId = stack.c.item.quantity > 1 ? splitStack(ctx, stackId, 1) : stackId;
  removeFromInventory(ctx, objId);
  const obj = ctx.state.entities[String(objId)];
  if (!obj?.c.item) return;
  const odef = ctx.defs.object(obj.def);
  const name = xnameOf(ctx.state, ctx.defs, obj);

  let x = mpos.x;
  let y = mpos.y;
  const level = mpos.level;

  if ((obj.c.item.buc === 'cursed' || isGreased(ctx.state, obj.id)) && ctx.rng.rn2(7) === 0) {
    if (shot.seen) {
      if (isAmmo(odef)) say(ctx, 'mthrow.misfires', { mon: monNam(ctx, mon) });
      else say(ctx, 'mthrow.slips', { mon: monNam(ctx, mon), obj: name });
    }
    dx = ctx.rng.rn2(3) - 1;
    dy = ctx.rng.rn2(3) - 1;
    if (!dx && !dy) {
      dropThrow(ctx, objId, false, level, x, y);
      return;
    }
  }
  if (flightBlocked(ctx, level, x + dx, y + dy)) {
    dropThrow(ctx, objId, false, level, x, y);
    return;
  }

  const lv = ctx.state.levels[level];
  const path: Pos[] = [];
  let emitted = false;
  // the animation is shown before the first message of the flight, and once
  const flush = (): void => {
    if (emitted || path.length === 0) return;
    emitted = true;
    ctx.emit({ type: 'projectile', g: shownId(ctx.state, obj.def), path: [...path] });
  };
  const nth = shot.n > 1 && shot.seen ? ordKey(shot.i) : null;
  let mesgGiven = false;

  while (range-- > 0) {
    x += dx;
    y += dy;
    if (lv && isVisible(ctx.state, y * lv.width + x)) path.push({ x, y });

    const other = monsterIdAt(ctx, { x, y }, level);
    const hpos = hero.c.pos;
    const om = other === null ? undefined : ctx.state.entities[String(other)];
    // (a shade's line comes after the flight so far)
    if (om && isShade(ctx.defs.monster(om.def))) flush();
    if (om && shadeMiss(ctx, mon, om, obj, true, true)) {
      // if it is a shade and the missile passes harmlessly through it, skip it in order to
      // keep going
    } else if (other !== null) {
      if (
        ohitmon(
          ctx,
          other,
          objId,
          range,
          { level, x, y },
          flush,
          shot.archer ? { archer: shot.archer } : {},
        )
      ) {
        flush();
        return;
      }
    } else if (hpos && hpos.level === level && hpos.x === x && hpos.y === y) {
      stopOccupation(ctx);
      // ref: src/mthrowu.c u_catch_thrown_obj(): 1 in (100 - Dex, 20 less for a Monk or a
      // Rogue) when able to move; not venom, nor what would burden her more than Burdened (a
      // boulder): `calc_capacity(otmp->owt) <= SLT_ENCUMBER`
      const dex = hero.c.attributes?.dex ?? 10;
      const deft = roleIs(ctx.state, 'monk') || roleIs(ctx.state, 'rogue');
      const venom = odef.class === 'venom';
      if (
        !venom &&
        hero.c.helpless === undefined &&
        calcCapacity(ctx.state, ctx.defs, hero.id, weight(ctx.defs, obj, ctx.state)) <=
          SLT_ENCUMBER &&
        ctx.rng.rn2(100 - dex - (deft ? 20 : 0)) === 0
      ) {
        flush();
        say(ctx, 'mthrow.catch', { obj: name });
        addToInventory(ctx, hero.id, objId);
        return;
      }
      flush();
      if (odef.class === 'potion') {
        potionhit(ctx, 'hero', obj, 'mon_thrown');
        return;
      }
      let hit: boolean;
      if (obj.def === BLINDING_VENOM || obj.def === CREAM_PIE) {
        hit = thitu(ctx, 8, 0, obj, nth);
      } else {
        // ref: m_throw(): to-hit is 8 + spe + 3 - distance (at least -4) (+1 for big heroes:
        // no); damage is dmgval(), at least 1
        const mdist = distmin(hpos.x, hpos.y, mpos.x, mpos.y);
        let hitv = 3 - mdist;
        if (hitv < -4) hitv = -4;
        hitv += 8 + obj.c.item.spe;
        let dam = dmgvalSized(
          ctx.rng,
          obj,
          odef,
          false,
          formHatesSilver(ctx),
          heroForm(ctx)?.id === 'nh:wood_golem',
          {
            blessHater: formHatesBlessings(ctx),
          },
        );
        if (dam < 1) dam = 1;
        if (obj.def !== ACID_VENOM) dam = maybeHalfPhys(ctx.state, dam);
        const lifesaving = hasProp(hero, P.LIFESAVED); // oldumort = u.umortality
        hit = thitu(ctx, hitv, dam, obj, nth);
        // a poisoned missile poisons her (Str, or hit points); if the hit's damage triggered
        // life-saving, poison is limited to attribute loss
        if (
          hit &&
          isPoisoned(ctx.state, obj) &&
          isPoisonableObj(obj, odef) &&
          !ctx.state.gameOver
        ) {
          const saved = lifesaving && !hasProp(hero, P.LIFESAVED);
          poisoned(ctx, null, 'str', `@${obj.def}`, saved ? 0 : 10, true);
        }
      }
      mesgGiven = true;
      let blindinc = 0;
      if (hit && canBlnd(ctx, null, hero, obj.def === BLINDING_VENOM ? 'spit' : 'weapon', obj)) {
        blindinc = ctx.rng.rnd(25);
        if (obj.def === CREAM_PIE)
          say(ctx, hasProp(hero, P.BLINDED) ? 'mthrow.sticky_face' : 'mthrow.creamed');
        // venom in the eyes
        else say(ctx, hasProp(hero, P.BLINDED) ? 'mthrow.eyes_sting' : 'mthrow.venom_blinds');
      }
      if (hit) {
        dropThrow(ctx, objId, true, level, hpos.x, hpos.y);
        if (blindinc) {
          // (at the end of m_throw())
          addUcreamed(ctx.state, blindinc);
          makeBlinded(ctx, timeoutLeft(ctx.state, hero, P.BLINDED) + blindinc, false);
          if (!hasProp(hero, P.BLINDED)) say(ctx, 'mthrow.vision_clears');
        }
        return;
      }
    }

    // ref: m_throw(): `forcehit = !rn2(5)` is rolled at every step (it matters for iron bars)
    ctx.rng.rn2(5);
    if (!range || flightBlocked(ctx, level, x + dx, y + dy)) {
      // end of path or blocked: it drops here
      const seeHere = lv ? isVisible(ctx.state, y * lv.width + x) : false;
      const hereIsHero = hero.c.pos?.x === x && hero.c.pos?.y === y;
      if (shot.n > 1 && (!mesgGiven || !hereIsHero) && seeHere) {
        flush();
        say(ctx, 'mthrow.lands_miss', { obj: name, nth: ordKey(shot.i) });
      }
      dropThrow(ctx, objId, false, level, x, y);
      flush();
      return;
    }
  }
  flush();
}

/**
 * A monster throws one object of the stack toward (dx, dy), at most `range` squares: muse.c's
 * hurled potions. ref: src/mthrowu.c m_throw()
 */
export function mThrowOne(
  ctx: Ctx,
  monId: EntityId,
  dx: number,
  dy: number,
  range: number,
  stackId: EntityId,
): void {
  const mon = ctx.state.entities[String(monId)];
  if (!mon) return;
  mThrow(ctx, monId, dx, dy, range, stackId, { i: 1, n: 1, seen: canseemon(ctx, mon) });
}

// ---------------------------------------------------------------------------------------------
// choosing and shooting

/**
 * ref: src/weapon.c rwep[]: the missiles a monster throws, best first. Entries a table lacks
 * are skipped by the lookup (the ya and silver arrow are shot from the yumi or any bow).
 */
const RWEP: readonly string[] = [
  'nh:dwarvish_spear',
  'nh:silver_spear',
  'nh:elven_spear',
  'nh:spear',
  'nh:orcish_spear',
  'nh:javelin',
  'nh:shuriken',
  'nh:ya',
  'nh:silver_arrow',
  'nh:elven_arrow',
  'nh:arrow',
  'nh:orcish_arrow',
  'nh:crossbow_bolt',
  'nh:silver_dagger',
  'nh:elven_dagger',
  'nh:dagger',
  'nh:orcish_dagger',
  'nh:knife',
  'nh:flint_stone',
  'nh:rock',
  'nh:loadstone',
  'nh:luckstone',
  'nh:dart',
  'nh:cream_pie',
];

/** ref: src/weapon.c select_rwep() `case P_BOW:` and friends: launchers in order of preference */
const LAUNCHERS: Record<string, readonly string[]> = {
  bow: ['nh:yumi', 'nh:elven_bow', 'nh:bow', 'nh:orcish_bow'],
  sling: ['nh:sling'],
  crossbow: ['nh:crossbow'],
};

export interface RangedChoice {
  /** The missile to throw or shoot; null when the monster has none it can use. */
  obj: Entity | null;
  /** The launcher to wield for it; null when it needs none (`&hands_obj`). */
  propellor: Entity | null;
}

/** ref: src/weapon.c pwep[]: the polearms (and the lance) a monster applies, best first */
const PWEP: readonly string[] = [
  'nh:halberd',
  'nh:bardiche',
  'nh:spetum',
  'nh:bill_guisarme',
  'nh:voulge',
  'nh:ranseur',
  'nh:guisarme',
  'nh:glaive',
  'nh:lucern_hammer',
  'nh:bec_de_corbin',
  'nh:fauchard',
  'nh:partisan',
  'nh:lance',
];

/** ref: include/hack.h MON_POLE_DIST: how far (distance squared) monsters can use pole-weapons */
export const MON_POLE_DIST = 5;

/**
 * The monster's best ranged attack. ref: src/weapon.c select_rwep(): a polearm first when
 * `poleRange` (the hero, where it thinks she is, within distance squared 13 of a square she
 * could see: the caller's test), which it must wield (it is its own propellor; strong monsters
 * without a shield only for the two-handed ones, not a welded other weapon); then the first of
 * rwep[] it carries whose launcher (if any) it also has; sling stones before darts. A
 * silver-hater picks no silver polearm. A Kop's cream pies come first, then a giant's boulders
 * (throws_rocks()). Not ported: throw-and-return aklys (monsters never throw them), cockatrice
 * eggs. It never throws an artifact, and passes over one that would not let it touch it.
 */
export function selectRwep(ctx: Ctx, monId: EntityId, poleRange = false): RangedChoice {
  const mon = ctx.state.entities[String(monId)];
  const none: RangedChoice = { obj: null, propellor: null };
  if (!mon) return none;
  const mdef = ctx.defs.monster(mon.def);
  const items = minvent(ctx, monId);
  // oselect(): the first of the type it can touch safely (an artifact may refuse it)
  const find = (id: string): Entity | null =>
    items.find((o) => o.def === id && monTouchArtifact(ctx, o, monId)) ?? null;
  const mwep = monWep(ctx, monId);
  const weldedWep = mwep?.c.item?.buc === 'cursed';
  const noWeaponWanted = monFlag(ctx, 'nowep', monId);

  // pies are first choice for Kops
  if (mdef.glyph.ch === 'K') {
    const pie = find(CREAM_PIE);
    if (pie) return { obj: pie, propellor: null };
  }
  // ...boulders for giants
  if (throwsRocks(mdef)) {
    const boulder = find(BOULDER);
    if (boulder) return { obj: boulder, propellor: null };
  }

  // "Select polearms first; they do more damage and aren't expendable. But don't pick one if
  // monster's weapon is welded, because then we'd never have a chance to throw non-wielding
  // missiles."
  const mweponly = weldedWep && noWeaponWanted;
  if (poleRange) {
    const strong = mdef.flags.includes('strong') && whichArmor(ctx, monId, 'shield') === null;
    for (const id of PWEP) {
      if (!ctx.defs.isObject(id as DefId)) continue;
      const od = ctx.defs.object(id as DefId);
      if (!(strong || !od.weapon?.bimanual)) continue;
      if (od.material === 'silver' && monHatesSilver(ctx, mon)) continue;
      const o = find(id);
      if (o && (o === mwep || !mweponly)) return { obj: o, propellor: o }; // force it to wield
    }
  }

  for (const id of RWEP) {
    // shooting gems from slings; this goes just before the darts
    if (id === 'nh:dart' && !mdef.flags.includes('jewels')) {
      const sling = find('nh:sling');
      if (sling) {
        const gem = items.find(
          (o) =>
            ctx.defs.object(o.def).class === 'gem' &&
            (o.def !== 'nh:loadstone' || o.c.item?.buc !== 'cursed'),
        );
        if (gem) return { obj: gem, propellor: sling };
      }
    }
    if (!ctx.defs.isObject(id as DefId)) continue;
    const od = ctx.defs.object(id as DefId);
    let launcher: Entity | null = null;
    let usable = true;
    if (isAmmo(od)) {
      for (const lid of LAUNCHERS[od.weapon?.skill ?? ''] ?? []) {
        launcher = find(lid);
        if (launcher) break;
      }
      usable = launcher !== null;
    }
    // a welded weapon that is not the launcher rules out missiles that need a free hand
    if ((isAmmo(od) || isMissile(od)) && mwep && weldedWep && noWeaponWanted && mwep !== launcher)
      usable = false;
    if (!usable) continue;
    // a loadstone is thrown only when it is not cursed (C walks the whole inventory for one)
    const o =
      id === 'nh:loadstone'
        ? (items.find((e) => e.def === id && e.c.item?.buc !== 'cursed') ?? null)
        : find(id);
    if (!o) continue;
    // Don't throw a cursed weapon-in-hand or an artifact
    if (o.c.item?.artifact !== undefined || (o === mwep && weldedWep)) continue;
    return { obj: o, propellor: launcher };
  }
  return none;
}

/** ref: src/mthrowu.c monmulti(): the number of missiles in a volley */
function monmulti(ctx: Ctx, monId: EntityId, otmp: Entity, mwep: Entity | null): number {
  const mon = ctx.state.entities[String(monId)];
  const it = otmp.c.item;
  if (!mon || !it) return 1;
  const mdef = ctx.defs.monster(mon.def);
  const odef = ctx.defs.object(otmp.def);
  const wdef = mwep ? ctx.defs.object(mwep.def) : null;
  let multishot = 1;
  if (it.quantity > 1 && (isAmmo(odef) ? matchingLauncher(odef, wdef) : odef.class === 'weapon')) {
    // Assumes lords are skilled, princes are expert
    if (mdef.flags.includes('prince')) multishot += 2;
    else if (mdef.flags.includes('lord')) multishot++;
    // fake players treated as skilled (regardless of role limits)
    else if (isMplayer(mdef)) multishot++;
    // Elven craftsmanship makes for light, quick bows
    if (otmp.def === 'nh:elven_arrow' && it.buc !== 'cursed') multishot++;
    if (
      mwep?.def === 'nh:elven_bow' &&
      ammoAndLauncher(odef, wdef) &&
      mwep.c.item?.buc !== 'cursed'
    )
      multishot++;
    // 1/3 of launcher enchantment (rounddiv)
    const spe = mwep?.c.item?.spe ?? 0;
    if (ammoAndLauncher(odef, wdef) && spe > 1) multishot += Math.trunc((spe + 1) / 3);
    multishot = ctx.rng.rnd(multishot);
    // racial bonus
    if (
      (mdef.flags.includes('elf') &&
        otmp.def === 'nh:elven_arrow' &&
        mwep?.def === 'nh:elven_bow') ||
      (mdef.flags.includes('orc') &&
        otmp.def === 'nh:orcish_arrow' &&
        mwep?.def === 'nh:orcish_bow') ||
      (mdef.flags.includes('gnome') &&
        otmp.def === 'nh:crossbow_bolt' &&
        mwep?.def === 'nh:crossbow')
    )
      multishot++;
  }
  if (it.quantity < multishot) multishot = it.quantity;
  if (multishot < 1) multishot = 1;
  return multishot;
}

/**
 * The monster throws or shoots `otmp` toward `to` (where it thinks the hero is, or the square of
 * the monster `target` it aims at), in line at distance `dm`. ref: src/mthrowu.c monshoot():
 * announces "N arrows" or "an arrow" (" at the jackal" for a target monster) when seen, then one
 * m_throw per missile.
 */
function monshoot(
  ctx: Ctx,
  monId: EntityId,
  otmp: Entity,
  mwep: Entity | null,
  dm: number,
  to: Pos,
  target?: EntityId,
): void {
  const mon = ctx.state.entities[String(monId)];
  const mpos = mon?.c.pos;
  const hpos = to;
  const it = otmp.c.item;
  if (!mon || !mpos || !it) return;
  const odef = ctx.defs.object(otmp.def);
  const wdef = mwep ? ctx.defs.object(mwep.def) : null;
  const multishot = monmulti(ctx, monId, otmp, mwep);
  const seen = heroSees(ctx, mpos);
  const targ = target === undefined ? undefined : ctx.state.entities[String(target)];
  if (seen) {
    const shoots = ammoAndLauncher(odef, wdef);
    const at = targ ? '_at' : '';
    const trg = targ ? { target: someMonNam(ctx, targ) } : {};
    if (multishot > 1) {
      say(ctx, `${shoots ? 'mthrow.shoots_n' : 'mthrow.throws_n'}${at}`, {
        mon: monNam(ctx, mon),
        n: multishot,
        item: xnameOf(ctx.state, ctx.defs, otmp),
        ...trg,
      });
    } else {
      const one = { ...otmp, c: { ...otmp.c, item: { ...it, quantity: 1 } } };
      say(ctx, `${shoots ? 'mthrow.shoots' : 'mthrow.throws'}${at}`, {
        mon: monNam(ctx, mon),
        item: xnameOf(ctx.state, ctx.defs, one),
        ...trg,
      });
    }
  }
  const archer = target === undefined ? {} : { archer: { id: monId, target } };
  const dx = Math.sign(hpos.x - mpos.x);
  const dy = Math.sign(hpos.y - mpos.y);
  for (let i = 1; i <= multishot; i++) {
    // the stack may have merged away if the shooter died in between (it cannot yet: no passives)
    if (!ctx.state.entities[String(otmp.id)]?.c.item) break;
    mThrow(ctx, monId, dx, dy, dm, otmp.id, { i, n: multishot, seen, ...archer });
    if (!ctx.state.entities[String(monId)]) break; // the shooter died
  }
}

/**
 * Whether the hero is in line with the monster: same row, column or diagonal, closer than
 * BOLT_LIM, and the monster's square in her line of sight. ref: src/mthrowu.c linedup() (no
 * boulders in this port, so only the clear path counts)
 */
export function linedUp(mon: Pos, hero: Pos, clear: ClearFn): boolean {
  const tbx = hero.x - mon.x;
  const tby = hero.y - mon.y;
  if (tbx === 0 && tby === 0) return false;
  if (
    (tbx === 0 || tby === 0 || Math.abs(tbx) === Math.abs(tby)) &&
    distmin(tbx, tby, 0, 0) < BOLT_LIM
  )
    return clear(hero.x, hero.y, mon.x, mon.y);
  return false;
}

/**
 * A monster uses its ranged weapon against the hero (it is not next to her). It first wields
 * the launcher it needs (that takes its move); then, if the hero is lined up, it throws or
 * shoots. If she is moving away it only does so with a chance that falls with distance.
 * ref: src/mthrowu.c thrwmu(). `clear` is the line-of-sight test; `prevHero` is where the monster
 * last saw her (the hero's u.ux0/u.uy0), or null; `aim` is where it thinks she is (mux/muy:
 * lined_up() and the throw go there), by default her square.
 * Returns true when the monster used its move to wield something.
 */
export function thrwmu(
  ctx: Ctx,
  monId: EntityId,
  clear: ClearFn,
  prevHero: Pos | null,
  aim?: Pos,
): boolean {
  const mon = ctx.state.entities[String(monId)];
  const hero = getPlayer(ctx.state);
  const mpos = mon?.c.pos;
  const hpos = hero.c.pos;
  if (!mon || !mpos || !hpos) return false;
  const tpos = aim ?? hpos;

  // select_rwep(): `dist2(mx, my, mux, muy) <= 13 && couldsee(mx, my)` allows a polearm
  const poleRange = dist2(mpos, tpos) <= 13 && clear(hpos.x, hpos.y, mpos.x, mpos.y);
  // "Rearranged beginning so monsters can use polearms not in a line": wield first
  if (!monFlag(ctx, 'nowep', monId) || !monWep(ctx, monId)) {
    const { propellor } = selectRwep(ctx, monId, poleRange);
    if (propellor && monWield(ctx, monId, propellor)) return true;
  }

  const { obj } = selectRwep(ctx, monId, poleRange);
  if (!obj) return false;

  const odef = ctx.defs.object(obj.def);
  if (isPole(odef)) {
    if (obj !== monWep(ctx, monId)) return false; // polearm must be wielded
    // MON_POLE_DIST encompasses knight's move range: two spots away provided it's not on a
    // straight diagonal; adjacent it "bashes with" instead of thrusting
    const rang = dist2(mpos, tpos);
    if (rang > MON_POLE_DIST || !clear(hpos.x, hpos.y, mpos.x, mpos.y)) return false;
    if (canseemon(ctx, mon)) {
      // mswings_verb(): pierce-only weapons thrust (dual-purpose ones would randomize)
      const verb = rang <= 2 ? 'bashes' : odef.weapon?.kind === 'pierce' ? 'thrusts' : 'swings';
      say(ctx, `mthrow.pole_${verb}`, {
        mon: monNam(ctx, mon),
        item: xnameOf(ctx.state, ctx.defs, obj),
      });
    }
    let dam = dmgvalSized(
      ctx.rng,
      obj,
      odef,
      false,
      formHatesSilver(ctx),
      heroForm(ctx)?.id === 'nh:wood_golem',
      {
        blessHater: formHatesBlessings(ctx),
      },
    );
    let hitv = 3 - distmin(hpos.x, hpos.y, mpos.x, mpos.y);
    if (hitv < -4) hitv = -4;
    // (the hero is never a big monster here)
    hitv += 8 + (obj.c.item?.spe ?? 0);
    if (dam < 1) dam = 1;
    thitu(ctx, hitv, maybeHalfPhys(ctx.state, dam), obj, null);
    stopOccupation(ctx);
    return false;
  }

  // If you are coming toward the monster, the monster should try to soften you up with
  // missiles. If you are going away, you are probably hurt or running. Give chase, but if you
  // are getting too far away, throw.
  const retreating =
    prevHero !== null &&
    distmin(hpos.x, hpos.y, mpos.x, mpos.y) > distmin(prevHero.x, prevHero.y, mpos.x, mpos.y);
  if (!linedUp(mpos, tpos, clear)) return false;
  if (retreating && ctx.rng.rn2(BOLT_LIM - distmin(mpos.x, mpos.y, tpos.x, tpos.y)) !== 0)
    return false;

  monshoot(ctx, monId, obj, monWep(ctx, monId), distmin(mpos.x, mpos.y, tpos.x, tpos.y), tpos);
  stopOccupation(ctx);
  return false;
}

// ---------------------------------------------------------------------------------------------
// breath and spit

/** ref: src/mthrowu.c breathwep[] (the hallucinatory rnd_hallublast() is not ported) */
export const BREATH_RAY: Readonly<Partial<Record<AttackDef['ad'], Ray>>> = {
  magm: 'magic_missile',
  fire: 'fire',
  cold: 'cold',
  slee: 'sleep',
  elec: 'lightning',
  drst: 'poison_gas',
  acid: 'acid',
  disn: 'death', // a disintegration blast (ZT_BREATH(ZT_DEATH))
};

/** ref: src/mondata.c get_atkdam_type() rnd_breath_typ[] */
const RND_BREATH_TYP: readonly AttackDef['ad'][] = [
  'magm',
  'fire',
  'cold',
  'slee',
  'disn',
  'elec',
  'drst',
  'acid',
];

/** AD_RBRE's random breath type, else the attack's own. ref: src/mondata.c get_atkdam_type() */
export function getAtkdamType(ctx: Pick<Ctx, 'rng'>, ad: AttackDef['ad']): AttackDef['ad'] {
  return ad === 'rbre' ? (RND_BREATH_TYP[ctx.rng.rn2(RND_BREATH_TYP.length)] ?? ad) : ad;
}

const sgn = (n: number): -1 | 0 | 1 => (n > 0 ? 1 : n < 0 ? -1 : 0);

/** The direction from (0, 0) toward (tbx, tby), which linedUp() has made a straight line. */
function dirToward(tbx: number, tby: number): Dir {
  const dx = sgn(tbx);
  const dy = sgn(tby);
  const d = (Object.keys(DIRS) as Dir[]).find((k) => DIRS[k].x === dx && DIRS[k].y === dy);
  if (!d) throw new Error('dirToward: no direction');
  return d;
}

/**
 * Where the attacker aims: the hero's square or the target monster's, if the target is lined up
 * (m_lined_up(): for the hero C's mux/muy, `aim`, where the attacker thinks she is).
 */
function linedTarget(
  ctx: Ctx,
  mon: Entity,
  targetId: EntityId,
  clear: ClearFn,
  aim?: Pos,
): Pos | null {
  const mpos = mon.c.pos;
  const tpos0 = ctx.state.entities[String(targetId)]?.c.pos;
  if (!mpos || !tpos0 || tpos0.level !== mpos.level) return null;
  const tpos = targetId === ctx.state.playerId && aim ? aim : tpos0;
  return linedUp(mpos, tpos, clear) ? { x: tpos.x, y: tpos.y } : null;
}

/**
 * A monster breathes at the hero or at another monster (`targetId`) when it is lined up: a
 * cancelled one only coughs; otherwise 2 times in 3, while its breath is not used up
 * (`mspec_used`), "The winter wolf cub breathes frost!" and a ray of the attack's type with the
 * attack's dice (dobuzz() with BZ_M_BREATH). Afterwards the breath is used up for 8..25 turns
 * (always against a monster, 1 time in 3 against the hero), and a sleep breath that will put
 * the hero to sleep waits rnd(20) more. Returns true when the attack counts as a hit.
 * AD_RBRE (the Chromatic Dragon) picks its type first (get_atkdam_type()).
 * One that has seen her resist the breath's type or reflect does not bother (a hit for the caller).
 * A pet (not a minion) that breathed gets 10 turns hungrier.
 * ref: src/mthrowu.c breamm(), breamu()
 */
export function breamm(
  ctx: Ctx,
  monId: EntityId,
  atk: AttackDef,
  targetId: EntityId,
  clear: ClearFn,
  aim?: Pos,
): boolean {
  const mon = ctx.state.entities[String(monId)];
  const mpos = mon?.c.pos;
  if (!mon || !mpos) return false;
  const typ = getAtkdamType(ctx, atk.ad);
  const utarget = targetId === ctx.state.playerId;
  const tpos = linedTarget(ctx, mon, targetId, clear, aim);
  if (!tpos) return true;
  if (isCancelled(ctx, monId)) {
    if (!deaf(ctx.state)) {
      if (heroSees(ctx, mpos)) say(ctx, 'mthrow.coughs', { mon: monNam(ctx, mon) });
      else youHear(ctx, 'mthrow.hear_cough');
    }
    return false;
  }
  // if we've seen the actual resistance, don't bother, or if we're close by and they reflect,
  // just jump the player
  if (
    utarget &&
    (mSeenres(ctx, monId, cvtAdtypToMseenres(typ)) || mSeenres(ctx, monId, M_SEEN.refl))
  )
    return true;
  if (mspecUsed(ctx, monId) || !ctx.rng.rn2(3)) return false;
  const ray = BREATH_RAY[typ];
  if (!ray) return true; // impossible("Breath weapon %d used")
  if (heroSees(ctx, mpos))
    say(ctx, 'mthrow.breathes', { mon: monNam(ctx, mon), breath: { key: `mthrow.breath.${ray}` } });
  buzzFrom(ctx, ray, atk.n, { x: mpos.x, y: mpos.y }, dirToward(tpos.x - mpos.x, tpos.y - mpos.y), {
    by: 'breath',
    mon: monId,
  });
  ctx.interrupt(); // nomul(0)
  // breath runs out sometimes. Also, give monster some cunning; don't breath if the target fell
  // asleep.
  if (ctx.state.entities[String(monId)]?.c.monster) {
    if (!utarget || !ctx.rng.rn2(3)) setMspecUsed(ctx, monId, 8 + ctx.rng.rn2(18));
    if (utarget && ray === 'sleep' && !hasProp(getPlayer(ctx.state), P.SLEEP_RES))
      setMspecUsed(ctx, monId, mspecUsed(ctx, monId) + ctx.rng.rnd(20));
    // If this is a pet, it'll get hungry. Minions and spell beings won't hunger. Hunger effects
    // will catch up next move.
    const dog = petEdog(ctx, monId);
    if (dog && dog.hungrytime >= 10) dog.hungrytime -= 10;
  }
  return true;
}

/** The edog record of a tame monster that is not a minion (C's `mtame && !isminion`). */
function petEdog(ctx: Ctx, monId: EntityId): Edog | null {
  const m = ctx.state.entities[String(monId)]?.c.monster;
  if (!m || !((m.tame ?? 0) > 0) || isMinion(ctx.state, monId)) return null;
  return edogOf(ctx, monId);
}

/**
 * A monster spits venom at the hero or at another monster (`targetId`): a cancelled one gives a
 * dry rattle; lined up, it makes blinding venom (AD_BLND, AD_DRST) or acid venom and, 1 time in
 * (BOLT_LIM - distance), "The cobra spits venom!" and throws it (m_throw()) as far as the target.
 * Returns true when it spat; a pet (not a minion) that spat gets 5 turns hungrier.
 * ref: src/mthrowu.c spitmm(), spitmu()
 */
export function spitmm(
  ctx: Ctx,
  monId: EntityId,
  atk: AttackDef,
  targetId: EntityId,
  clear: ClearFn,
  aim?: Pos,
): boolean {
  const mon = ctx.state.entities[String(monId)];
  const mpos = mon?.c.pos;
  const hero = getPlayer(ctx.state);
  if (!mon || !mpos) return false;
  if (isCancelled(ctx, monId)) {
    const hpos = hero.c.pos;
    const d2 = hpos ? (hpos.x - mpos.x) ** 2 + (hpos.y - mpos.y) ** 2 : Infinity;
    if (!deaf(ctx.state) && d2 < BOLT_LIM * BOLT_LIM) {
      if (heroSees(ctx, mpos)) say(ctx, 'mthrow.dry_rattle', { mon: monNam(ctx, mon) });
      else youHear(ctx, 'mthrow.hear_dry_rattle');
    }
    return false;
  }
  const tpos = linedTarget(ctx, mon, targetId, clear, aim);
  if (!tpos) return false;
  const otyp = atk.ad === 'blnd' || atk.ad === 'drst' ? BLINDING_VENOM : ACID_VENOM;
  const otmp = mksobj(ctx, ctx.defs.object(otyp), { quantity: 1 });
  const dist = distmin(mpos.x, mpos.y, tpos.x, tpos.y);
  if (ctx.rng.rn2(BOLT_LIM - dist)) {
    ctx.remove(otmp); // obfree()
    return false;
  }
  const seen = heroSees(ctx, mpos);
  if (seen) say(ctx, 'mthrow.spits', { mon: monNam(ctx, mon) });
  mThrow(ctx, monId, sgn(tpos.x - mpos.x), sgn(tpos.y - mpos.y), dist, otmp, { i: 1, n: 1, seen });
  ctx.interrupt(); // nomul(0)
  // If this is a pet, it'll get hungry. Minions and spell beings won't hunger.
  const dog = petEdog(ctx, monId);
  if (dog && dog.hungrytime > 1) dog.hungrytime -= 5;
  return true;
}

/** ref: include/hack.h PET_MISSILE_RANGE2: the square of the distance within which pets shoot */
const PET_MISSILE_RANGE2 = 36;

/** clear_path() between two squares of the monster's level (m_lined_up() at a monster). */
function monLine(ctx: Ctx, levelId: string): ClearFn {
  const level = ctx.state.levels[levelId];
  if (!level) return () => false;
  const opaque = cellRules(level, ctx.defs).opaque;
  const blocked = blockersOf(ctx, levelId);
  return (x1, y1, x2, y2) => clearPath(level, opaque, x1, y1, x2, y2, blocked);
}

/**
 * A monster throws or shoots at another monster that is not next to it (mattackm()'s AT_WEAP at
 * a distance). It first wields the launcher it needs (that takes the attack); polearms are never
 * applied against monsters. Lined up with the target (a clear path, no boulders), it throws or
 * shoots (monshoot(), "The soldier shoots an arrow at the jackal!") when the target is not
 * fleeing, or one time in (BOLT_LIM - distance) when it is; ammo with its launcher only within
 * PET_MISSILE_RANGE2. The target is hit more easily by a high-level archer (ohitmon()).
 * Returns M_ATTK flags: HIT when it threw. ref: src/mthrowu.c thrwmm()
 */
export function thrwmm(ctx: Ctx, monId: EntityId, mtargId: EntityId): number {
  const mon = ctx.state.entities[String(monId)];
  const targ = ctx.state.entities[String(mtargId)];
  const mpos = mon?.c.pos;
  const tpos = targ?.c.pos;
  if (!mon?.c.monster || !targ?.c.monster || !mpos || !tpos || tpos.level !== mpos.level)
    return M_ATTK.MISS;
  // select_rwep()'s polearm range: `dist2(mx, my, mux, muy) <= 13 && couldsee(mx, my)`
  const hpos = getPlayer(ctx.state).c.pos;
  const aim = storedMux(ctx, monId) ?? hpos;
  const poleRange = !!aim && dist2(mpos, aim) <= 13 && couldseeMon(ctx, mon);
  // Polearms won't be applied by monsters against other monsters
  if (!monFlag(ctx, 'nowep', monId) || !monWep(ctx, monId)) {
    const { propellor } = selectRwep(ctx, monId, poleRange);
    // mon_wield_item resets weapon_check as appropriate
    if (propellor && monWield(ctx, monId, propellor)) return M_ATTK.MISS;
  }
  // Pick a weapon
  const { obj } = selectRwep(ctx, monId, poleRange);
  if (!obj) return M_ATTK.MISS;
  const odef = ctx.defs.object(obj.def);
  const mwep = monWep(ctx, monId); // wielded weapon
  if (!isPole(odef) && linedUp(mpos, tpos, monLine(ctx, mpos.level))) {
    const dm = distmin(mpos.x, mpos.y, tpos.x, tpos.y);
    const chance = Math.max(BOLT_LIM - dm, 1);
    if (!isFleeing(ctx, mtargId) || !ctx.rng.rn2(chance)) {
      const wdef = mwep ? ctx.defs.object(mwep.def) : null;
      if (ammoAndLauncher(odef, wdef) && dist2(mpos, tpos) > PET_MISSILE_RANGE2) return M_ATTK.MISS; // Out of range
      monshoot(ctx, monId, obj, mwep, dm, { x: tpos.x, y: tpos.y }, mtargId);
      ctx.interrupt(); // nomul(0)
      return M_ATTK.HIT;
    }
  }
  return M_ATTK.MISS;
}

/**
 * mattackm()'s attacks at a monster that is not next to the attacker: a weapon attack throws or
 * shoots (thrwmm()), a breath breathes (breamm()), a spit spits (spitmm()). Returns M_ATTK.HIT
 * when the attack counts as made ("we don't really know if we hit or not; pretend we did"), else
 * M_ATTK.MISS; mattackm() adds the deaths. ref: src/mhitm.c mattackm() (AT_WEAP at a distance,
 * AT_BREA, AT_SPIT)
 */
export function mattackmFar(ctx: Ctx, magrId: EntityId, mdefId: EntityId, atk: AttackDef): number {
  if (atk.at === 'weapon') return thrwmm(ctx, magrId, mdefId);
  const level = ctx.state.entities[String(magrId)]?.c.pos?.level;
  if (level === undefined) return M_ATTK.MISS;
  const clear = monLine(ctx, level);
  if (atk.at === 'breath')
    return breamm(ctx, magrId, atk, mdefId, clear) ? M_ATTK.HIT : M_ATTK.MISS;
  if (atk.at === 'spit') return spitmm(ctx, magrId, atk, mdefId, clear) ? M_ATTK.HIT : M_ATTK.MISS;
  return M_ATTK.MISS;
}

/**
 * The ray an AT_MAGC attack casts from afar, by its damage type (BZ_VALID_ADTYP() with
 * flash_types[]'s six named wand rays; no monster casts poison gas or acid).
 * ref: include/hack.h BZ_VALID_ADTYP(), BZ_OFS_AD()
 */
const BUZZ_RAY: Readonly<Partial<Record<AttackDef['ad'], Ray>>> = {
  magm: 'magic_missile',
  fire: 'fire',
  cold: 'cold',
  slee: 'sleep',
  disn: 'death',
  elec: 'lightning',
};

/** ref: src/mondata.c get_atkdam_type() rnd_breath_typ[]: AD_RBRE's random breath, in order */
const RND_BREATH: readonly AttackDef['ad'][] = [
  'magm',
  'fire',
  'cold',
  'slee',
  'disn',
  'elec',
  'drst',
  'acid',
];

/** ref: include/monattk.h DISTANCE_ATTK_TYPE(): spit, breath, spell or gaze */
export const distanceAttk = (at: AttackDef['at']): boolean =>
  at === 'spit' || at === 'breath' || at === 'magic' || at === 'gaze';

/**
 * The monster has a ranged attack (spit, breath, spell or gaze) whose damage it has not seen her
 * resist; a random breath (AD_RBRE) rolls its kind each time (rn2(8)).
 * ref: src/mhitu.c ranged_attk_available(); include/monattk.h DISTANCE_ATTK_TYPE();
 * src/mondata.c get_atkdam_type()
 */
export function rangedAttkAvailable(ctx: Ctx, monId: EntityId, def: MonsterDef): boolean {
  for (const a of def.attacks) {
    if (!distanceAttk(a.at)) continue;
    const typ = a.ad === 'rbre' ? (RND_BREATH[ctx.rng.rn2(RND_BREATH.length)] ?? a.ad) : a.ad;
    if (!mSeenres(ctx, monId, cvtAdtypToMseenres(typ))) return true;
  }
  return false;
}

/**
 * It wields a launcher and carries ammo for it (`inv`: its inventory when the caller has it).
 * ref: src/mthrowu.c m_has_launcher_and_ammo()
 */
export function mHasLauncherAndAmmo(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  monId: EntityId,
  inv: readonly Entity[] = inventoryOf(ctx.state, monId),
): boolean {
  const mwep = inv.find((o) => o.c.item?.equipped === 'weapon');
  const wdef = mwep ? ctx.defs.object(mwep.def) : null;
  if (!wdef || !isLauncher(wdef)) return false;
  return inv.some((o) => ammoAndLauncher(ctx.defs.object(o.def), wdef));
}

/** An AT_MAGC attack buzzmu() can cast from afar (C's ranged_attk_available() for AT_MAGC). */
export function buzzmuAvailable(ctx: Pick<Ctx, 'state'>, monId: EntityId, atk: AttackDef): boolean {
  return (
    atk.at === 'magic' &&
    BUZZ_RAY[atk.ad] !== undefined &&
    !mSeenres(ctx, monId, cvtAdtypToMseenres(atk.ad))
  );
}

/**
 * A monster casts its AT_MAGC ray attack at the hero from afar (Asmodeus's cone of cold): a
 * cancelled one, or one that has seen her resist it, only curses; lined up, 2 times in 3, "Asmodeus
 * zaps you with a bolt of cold!" and a monster spell ray of the attack's dice. Mage and clerical
 * spells are not cast from afar. Returns true when it cast (M_ATTK_HIT).
 * ref: src/mcastu.c buzzmu()
 */
export function buzzmu(
  ctx: Ctx,
  monId: EntityId,
  atk: AttackDef,
  clear: ClearFn,
  aim?: Pos,
): boolean {
  // don't print constant stream of curse messages for 'normal' spellcasting monsters at range
  const ray = BUZZ_RAY[atk.ad];
  const mon = ctx.state.entities[String(monId)];
  const mpos = mon?.c.pos;
  const hpos = getPlayer(ctx.state).c.pos;
  if (!ray || !mon || !mpos || !hpos) return false;
  if (isCancelled(ctx, monId) || mSeenres(ctx, monId, cvtAdtypToMseenres(atk.ad))) {
    cursetxt(ctx, mon, false, aim ?? { x: hpos.x, y: hpos.y });
    return false;
  }
  const tpos = linedTarget(ctx, mon, ctx.state.playerId, clear, aim);
  if (tpos && ctx.rng.rn2(3)) {
    ctx.interrupt(); // nomul(0)
    if (canseemon(ctx, mon))
      say(ctx, 'mcastu.zaps_you', { mon: monNam(ctx, mon), flash: `@zap.flash.${ray}` });
    buzzFrom(
      ctx,
      ray,
      atk.n,
      { x: mpos.x, y: mpos.y },
      dirToward(tpos.x - mpos.x, tpos.y - mpos.y),
      {
        by: 'spell',
      },
    );
    return true;
  }
  return false;
}

/**
 * A monster that is in range but not next to the hero makes the ranged part of its attacks, in
 * order: its (first) weapon attack becomes thrwmu() (not on the Rogue level: nothing is thrown or
 * fired there), a gaze gazemu(), a breath breamu(), a spit
 * spitmu(), a spell buzzmu(). Nothing while she is in the midst of a successful prayer (silently
 * at range). `aim` is where the monster thinks she is (mux/muy), by default her square.
 * ref: src/mhitu.c mattacku() with range2: `case AT_WEAP: if (!Is_rogue_level(&u.uz))
 * thrwmu(mtmp)`, `case AT_GAZE:
 * gazemu(mtmp, mattk)`, `case AT_BREA: breamu(mtmp, mattk)`, `case AT_SPIT: spitmu(mtmp, mattk)`,
 * `case AT_MAGC: buzzmu(mtmp, mattk)`
 */
export function mattackRanged(
  ctx: Ctx,
  monId: EntityId,
  clear: ClearFn,
  prevHero: Pos | null,
  aim?: Pos,
): void {
  const mon = ctx.state.entities[String(monId)];
  if (!mon) return;
  const def = ctx.defs.monster(mon.def);
  if (uState(ctx.state).uinvulnerable) return;
  // ref: src/mhitu.c mattacku(): if swallowed, she can only be affected by u.ustuck
  if (isSwallowed(ctx)) return;
  let threw = false;
  for (const a of def.attacks) {
    // counterattack against attack [i-1] might have been fatal
    if (!ctx.state.entities[String(monId)]?.c.monster) return;
    if (a.at === 'weapon' && !threw) {
      const here = mon.c.pos ? ctx.state.levels[mon.c.pos.level] : undefined;
      if (!isRogueLevel(here)) thrwmu(ctx, monId, clear, prevHero, aim);
      threw = true;
    } else if (a.at === 'gaze' && mon.def !== 'nh:medusa') {
      // (Medusa's gaze works through m_respond(): step 6)
      gazemu(ctx, mon, a);
    } else if (a.at === 'breath') {
      breamm(ctx, monId, a, ctx.state.playerId, clear, aim); // breamu()
    } else if (a.at === 'spit') {
      spitmm(ctx, monId, a, ctx.state.playerId, clear, aim); // spitmu()
    } else if (a.at === 'magic') {
      buzzmu(ctx, monId, a, clear, aim);
    }
    if (ctx.state.gameOver) return;
  }
}
