// Riding: #ride, getting on a saddled pet and getting off it, where she lands, and the steed's
// own turn. ref: src/steed.c can_ride(), doride(), mount_steed(), landing_spot(),
// dismount_steed(), maybewakesteed(); src/dog.c keepdogs() (the steed); src/botl.c bl_ride
//
// The steed is a monster with no square while she rides it (steedstate.ts, m28 Q1): mounting takes
// it off the map (C's remove_monster()) and moves her onto its square; dismounting puts it back on
// her square and moves her next to it. Its own turn runs at the end of the turn (m28 Q2); the speed
// she gets from it is stats.ts heroMovement(), Flying and Swimming from it trapstate.ts flying() and
// uwater.ts swimming(), her Stealth stealth.ts, the stuck steed and the riding skill steedmove.ts
// (m28 step 2). Saddles: saddle.ts (can_saddle(), can_ride(), put_saddle_on_mon(), poly_steed())
// and saddling.ts (use_saddle(), loot_mon()); kicking it kick_steed() (from dokick.ts), jousting
// combat.ts joust(); the hazards that throw her off come with steps 5 and 6 (DEVIATIONS "Pets").
// Not ported: the polearm `unweapon` switch (C's "You begin bashing monsters with your ..." is
// not ported for anyone), C's
// `Punished` (no ball and chain), the wizard's "Force the mount to
// succeed?" question inside #ride (the wizard mod offers `wiz:ride` instead, m28 Q6).
import { isGreased } from './greasestate';
import {
  DIRS,
  DIR_LIST,
  NORMAL_SPEED,
  cellIndex,
  cellRules,
  checkStep,
  getLevel,
  getPlayer,
  inBounds,
  reindex,
  trapAt,
  type ActionDef,
  type Ctx,
  type Dir,
  type Entity,
  type EntityId,
  type Json,
  type Level,
  type ModApi,
  type MonsterDef,
  type Msg,
  type Offer,
  type Pos,
  type PromptOption,
} from '@nh/core';
import {
  clearUmoved,
  dismountSteed,
  isSteed,
  multiTurnMove,
  riding,
  setDismountSteed,
  setSteed,
  steedState,
  steedStateRw,
  uSteed,
  withSteedAt,
  type DismountReason,
} from './steedstate';
import { restoreCham } from './chamstate';
import { monMovement } from './mcalcmove';
import { steedTurn } from './dogmove';
import { canRide, canSaddle } from './saddle';
import { heroStealthy } from './stealth';
import {
  cantDrown,
  humanoid,
  isBig,
  isFloater,
  isFlyer,
  isSwimmer,
  likesLava,
  slithy,
  throwsRocks,
  verysmall,
} from './mondata';
import { P, hasProp, maybeHalfPhys, timeoutLeft, wornIn } from './props';
import { heroForm } from './upoly';
import { raceMonId } from './race';
import { legsInNoShape, healLegs, setWoundedLegs, BOTH_SIDES } from './legs';
import { invWeight, nearCapacity, weightCap } from './stats';
import { isUndetected } from './hidestate';
import { mappearance } from './mimicstate';
import { mAt } from './wormstate';
import { wormCross } from './worm';
import { uswallow, ustuck } from './engulfstate';
import {
  flying,
  isMtrapped,
  levAtWill,
  levitating,
  setMtrapped,
  uLocomotion,
  utrap,
} from './trapstate';
import { uinwater } from './uwater';
import { wornSaddle } from './items';
import { touchPetrifies } from './stonestate';
import { instapetrify } from './stonetouch';
import { isMinion } from './emin';
import { monNameKey } from './gender';
import { monNam } from './perception';
import { roleIs } from './urole';
import { mUnleash, mleashed } from './leashstate';
import { isMetallic, greatestErosion } from './material';
import { losehp } from './hp';
import { frozenTime, isFrozen, setMfrozen, unfreezeMonst } from './mstate';
import { helpless } from './shk';
import { setMeating } from './dog';
import { mdropSpecialObjs, monkilled } from './mondeath';
import { mgivenname, msgParam, givenNameParam } from './mname';
import { boulderAt, sokobanBoulder } from './boulder';
import { isSokoban, sokobanGuilt } from './sokoban';
import { grounded, isPool, isLava } from './liquid';
import { surfaceKey } from './terrain';
import { killedByHero } from './buzz';
import { adjalign } from './luck';
import { mnextoPos } from './generation';
import { canseemon, mintrap, rlocMon, rlocTo, teleds } from './trap';
import { floatDown } from './levitation';
import { encumberMsg } from './itemactions';
import { mhe, mhis, pronounGender, SELF } from './pronoun';
import { punished } from './ballstate';

export const RIDE_ID = 'nh:ride';

/** ref: include/hack.h SLT_ENCUMBER (Burdened): `near_capacity() > SLT_ENCUMBER` is Stressed+ */
const SLT_ENCUMBER = 1;
/** ref: include/global.h MAXULEV */
const MAXULEV = 30;

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const hero = (ctx: Pick<Ctx, 'state'>): Entity => getPlayer(ctx.state);

/** gy.youmonst.data: her form, else her race's monster. */
function heroDef(ctx: Pick<Ctx, 'state' | 'defs'>): MonsterDef {
  return heroForm(ctx) ?? ctx.defs.monster(raceMonId(ctx.state));
}

/** Rock or wall she cannot pass; boulders only in Sokoban. ref: src/hack.c bad_rock() */
function badRock(ctx: Ctx, level: Level, x: number, y: number): boolean {
  if (!inBounds(level, x, y)) return true;
  if (sokobanBoulder(ctx, level, x, y)) return true;
  const id = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
  if (id === undefined) return true;
  const t = ctx.defs.terrain(id);
  return !t.passable && t.door === undefined;
}

/** ref: include/weight.h WT_TOOMUCH_DIAGONAL */
const WT_TOOMUCH_DIAGONAL = 600;

/**
 * Whether she could step from `from` to the adjacent `to`: the terrain (walls, doors, diagonals
 * through doorways), a tight diagonal squeeze, a long worm across the diagonal. ref: src/hack.c
 * test_move(TEST_MOVE), cant_squeeze_thru(&gy.youmonst)
 */
function testMove(ctx: Ctx, level: Level, from: Pos, to: Pos): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dir = DIR_LIST.find((d) => DIRS[d].x === dx && DIRS[d].y === dy);
  if (!dir) return false;
  if (!checkStep(level, cellRules(level, ctx.defs), from, dir).ok) return false;
  if (dx === 0 || dy === 0) return true;
  if (badRock(ctx, level, from.x, to.y) && badRock(ctx, level, to.x, from.y)) {
    // cant_squeeze_thru(): too big (1), carrying too much (2), Sokoban (3)
    const h = hero(ctx);
    if (isBig(heroDef(ctx))) return false;
    if (
      invWeight(ctx.state, ctx.defs, h.id) + weightCap(ctx.state, ctx.defs, h.id) >
      WT_TOOMUCH_DIAGONAL
    )
      return false;
    return !isSokoban(level);
  }
  return !wormCross(ctx, level.id, from.x, from.y, to.x, to.y);
}

/**
 * Trying to mount or saddle a sleeping or paralyzed steed wakes it: no longer asleep, a timed
 * paralysis halved and maybe broken ("The pony wakes up."); any meal it was eating ends.
 * ref: src/steed.c maybewakesteed()
 */
export function maybewakesteed(ctx: Ctx, steed: Entity): void {
  const m = steed.c.monster;
  if (!m) return;
  let frozen = frozenTime(ctx, steed.id);
  const wasimmobile = helpless(ctx, steed.id);
  m.asleep = false;
  if (frozen) {
    frozen = Math.trunc((frozen + 1) / 2); // half
    // might break out of timed sleep or paralysis
    if (!ctx.rng.rn2(frozen)) unfreezeMonst(ctx, steed.id);
    // didn't awake, but remaining duration is halved
    else setMfrozen(ctx, steed.id, frozen);
  }
  if (wasimmobile && !helpless(ctx, steed.id))
    say(ctx, 'steed.wakes_up', { mon: monNam(ctx, steed) });
  // regardless of waking, terminate any meal in progress
  setMeating(ctx, steed.id, 0);
}

/**
 * The killer of a slip: "slipped while mounting a saddled pony" ("... called Dobbin"), never
 * hallucinated. ref: mount_steed()'s x_monnam(ARTICLE_A, SUPPRESS_IT | SUPPRESS_INVISIBLE |
 * SUPPRESS_HALLUCINATION, TRUE)
 */
function slipKiller(ctx: Ctx, mon: Entity): string {
  const given = mgivenname(ctx.state, mon.id);
  const what =
    given === null
      ? { key: 'steed.saddled', params: { mon: `@${monNameKey(ctx, mon)}` } }
      : {
          key: 'steed.saddled_called',
          params: { mon: `@${monNameKey(ctx, mon)}`, name: givenNameParam(given) },
        };
  return `!@killer.steed.slipped|${msgParam(what, false)}`;
}

/**
 * Getting on `mon` (the monster at `at`, the square she chose; null: nobody there), in C's order:
 * already riding; hallucinating ("Maybe you should find a designated driver."); her wounded legs;
 * a form that won't fit on a saddle; Stressed or worse; "I see nobody there." (blind without
 * telepathy, a hidden or disguised monster); a long worm's tail; swallowed, held or trapped ("You
 * are stuck here for now.") or punished or a move she could not make ("You are unable to swing your leg
 * over."); not saddled; touching a cockatrice; not tame or a minion ("I think the pony would
 * mind."); a trapped steed; a non-Knight's mount costs a point of tameness ("The pony
 * resists!"); under water on a non-swimmer; a creature she cannot ride; levitating without control
 * on a steed that neither flies nor floats; rusty or corroded body armor; then the slip
 * (confused, fumbling, slippery fingers, wounded legs, a cursed or greased saddle, or `u.ulevel + mtame <
 * rnd(MAXULEV / 2 + 5)`: "You slip while trying to get on the pony." and rn1(5, 10) damage, or
 * levitating "The pony slips away from you."). `force` (the wizard's) skips the soft checks and
 * the messages. Success wakes the steed, takes it off the map and puts her on its square.
 * Returns whether she mounted. ref: src/steed.c mount_steed()
 */
export function mountSteed(
  ctx: Ctx,
  mon: Entity | null,
  force: boolean,
  at: Pos | null = null,
): boolean {
  const h = hero(ctx);
  // Sanity checks
  const cur = uSteed(ctx.state);
  if (cur) {
    say(ctx, 'steed.already_riding', { mon: monNam(ctx, cur) });
    return false;
  }
  // Is the player in the right form?
  if (hasProp(h, P.HALLUC) && !force) {
    say(ctx, 'steed.designated_driver');
    return false;
  }
  // While riding, Wounded_legs refers to the steed's legs; a hero with wounded legs can't mount
  // (the wizard's "Heal your legs?" is asked by wiz:ride before this)
  if (hasProp(h, P.WOUNDED_LEGS)) {
    legsInNoShape(ctx, 'legs.riding');
    return false;
  }
  const form = heroForm(ctx);
  if (form && (!humanoid(form) || verysmall(form) || isBig(form) || slithy(form))) {
    say(ctx, 'steed.wont_fit');
    return false;
  }
  if (!force && nearCapacity(ctx.state, ctx.defs, h.id) > SLT_ENCUMBER) {
    say(ctx, 'steed.too_much_stuff');
    return false;
  }
  // Can the player reach and see the monster?
  const ap = mon ? mappearance(ctx, mon.id) : null;
  if (
    !mon ||
    (!force &&
      ((hasProp(h, P.BLINDED) && !hasProp(h, P.TELEPAT)) ||
        isUndetected(ctx, mon.id) ||
        ap?.type === 'furniture' ||
        ap?.type === 'object'))
  ) {
    say(ctx, 'steed.nobody_there');
    return false;
  }
  const mp = mon.c.pos;
  const hp = h.c.pos;
  if (!mp || !hp) return false;
  if (mon.def === 'nh:long_worm' && at && (at.x !== mp.x || at.y !== mp.y)) {
    say(ctx, 'steed.worm_tail', { mon: monNam(ctx, mon) });
    return false;
  }
  const level = getLevel(ctx.state, hp.level);
  const held = uswallow(ctx) !== null || ustuck(ctx) !== null || utrap(ctx) !== null;
  const chained = punished(ctx.state);
  if (held || chained || !testMove(ctx, level, hp, mp)) {
    say(ctx, chained || !held ? 'steed.cant_swing_leg' : 'steed.stuck_here');
    return false;
  }
  // Is this a valid monster?
  const saddle = wornSaddle(ctx.state, mon.id);
  if (!saddle) {
    say(ctx, 'steed.not_saddled', { mon: monNam(ctx, mon) });
    return false;
  }
  const def = ctx.defs.monster(mon.def);
  if (touchPetrifies(def) && !hasProp(h, P.STONE_RES)) {
    say(ctx, 'steed.touch', { mon: monNam(ctx, mon) });
    instapetrify(ctx, `@killer.ston.riding.${monNameKey(ctx, mon)}`);
    if (ctx.state.gameOver) return false;
  }
  const m = mon.c.monster;
  if (!m?.tame || isMinion(ctx.state, mon.id)) {
    say(ctx, 'steed.would_mind', { mon: monNam(ctx, mon) });
    return false;
  }
  if (isMtrapped(ctx, mon.id)) {
    const t = trapAt(level, mp.x, mp.y);
    say(ctx, 'steed.trapped', {
      mon: monNam(ctx, mon),
      he: mhe(ctx, mon),
      trap: `@${t?.def ?? 'nh:pit'}`, // (C reads t_at() unchecked)
    });
    return false;
  }
  if (!force && !roleIs(ctx.state, 'knight')) {
    m.tame -= 1;
    if (m.tame === 0) {
      // no longer tame
      delete m.tame;
      const leashed = mUnleashIfLeashed(ctx, mon);
      say(ctx, leashed ? 'steed.resists_leash' : 'steed.resists', { mon: monNam(ctx, mon) });
      return false;
    }
  }
  if (!force && uinwater(ctx) && !isSwimmer(def)) {
    say(ctx, 'steed.underwater');
    return false;
  }
  if (!canSaddle(def) || !canRide(ctx, mon)) {
    say(ctx, 'steed.cant_ride');
    return false;
  }
  // Is the player impaired?
  if (!force && !isFloater(def) && !isFlyer(def) && levitating(ctx) && !levAtWill(ctx)) {
    say(ctx, 'steed.cannot_reach', { mon: monNam(ctx, mon) });
    return false;
  }
  const uarm = wornBodyArmor(ctx);
  if (!force && uarm && isMetallic(ctx.defs.object(uarm.def)) && greatestErosion(uarm)) {
    say(ctx, 'steed.armor_stiff', {
      rust: (uarm.c.item?.erosion?.e1 ?? 0) > 0 ? '@steed.rusty' : '@steed.corroded',
      mon: monNam(ctx, mon),
    });
    return false;
  }
  const ulevel = h.c.experience?.level ?? 1;
  if (
    !force &&
    (hasProp(h, P.CONFUSION) ||
      hasProp(h, P.FUMBLING) ||
      hasProp(h, P.GLIB) ||
      hasProp(h, P.WOUNDED_LEGS) ||
      saddle.c.item?.buc === 'cursed' ||
      isGreased(ctx.state, saddle.id) ||
      ulevel + m.tame < ctx.rng.rnd(Math.trunc(MAXULEV / 2) + 5))
  ) {
    if (levitating(ctx)) {
      say(ctx, 'steed.slips_away', { mon: monNam(ctx, mon) });
      return false;
    }
    say(ctx, 'steed.slip', { mon: monNam(ctx, mon) });
    losehp(ctx, maybeHalfPhys(ctx.state, ctx.rng.rn2(5) + 10), slipKiller(ctx, mon));
    return false;
  }
  // Success
  maybewakesteed(ctx, mon);
  if (!force) {
    if (levitating(ctx) && !isFloater(def) && !isFlyer(def))
      // Must have Lev_at_will at this point
      say(ctx, 'steed.floats_up', { mon: monNam(ctx, mon) });
    say(ctx, 'steed.mount', { mon: monNam(ctx, mon) });
    if (flying(ctx)) say(ctx, 'steed.take_flight', { mon: monNam(ctx, mon) });
  }
  const wasStealthy = heroStealthy(ctx);
  setSteed(ctx, {
    id: mon.id,
    ...(isFlyer(def) ? { flyer: true as const } : {}),
    ...(isSwimmer(def) ? { swimmer: true as const } : {}),
  });
  if (wasStealthy && !heroStealthy(ctx)) say(ctx, 'steed.not_stealthy');
  // remove_monster(): off the map (a departure: the entity index needs nothing)
  delete mon.c.pos;
  teleds(ctx, mp.x, mp.y, { allowDrag: true });
  return true;
}

/** uarm: the worn body armor. */
const wornBodyArmor = (ctx: Ctx): Entity | null => wornIn(ctx.state, ctx.state.playerId, 'body');

/** m_unleash(mtmp, FALSE) when it is leashed; true if it was (mtmp->mleashed). */
function mUnleashIfLeashed(ctx: Ctx, mon: Entity): boolean {
  if (!mleashed(ctx, mon.id)) return false;
  mUnleash(ctx, mon, false);
  return true;
}

/** The eight squares around her, west first and clockwise (C's xdir[]/ydir[] order). */
const XDIR = [-1, -1, 0, 1, 1, 1, 0, -1] as const;
const YDIR = [0, -1, -1, -1, 0, 1, 1, 1] as const;

/**
 * Where she lands when she leaves the saddle: a square next to her that she could step to with
 * nobody on it, the nearest first (orthogonal before diagonal, ties broken at random). A
 * voluntary dismount unimpaired (not stunned, confused or fumbling) first avoids known traps and
 * boulders; an impaired one, or a knock out of the saddle, avoids boulders only; anything else
 * takes either. Knocked off in direction `knock`, that square and then the two beside it are
 * preferred. With `forceit`, enexto() as a last
 * resort. ref: src/steed.c landing_spot()
 */
function landingSpot(
  ctx: Ctx,
  reason: DismountReason,
  forceit: boolean,
  knock: Dir | null,
): Pos | null {
  const h = hero(ctx);
  const hp = h.c.pos;
  if (!hp) return null;
  const level = getLevel(ctx.state, hp.level);
  const tryv: { x: number; y: number }[] = [];
  const j0 = knock
    ? XDIR.findIndex((x, i) => x === DIRS[knock].x && YDIR[i] === DIRS[knock].y)
    : -1;
  let bestJ = -1;
  let clockwiseJ = -1;
  let counterclkJ = -1;
  if (reason === 'knocked' && j0 >= 0) {
    // we'll check preferred location first; if viable it'll be picked
    bestJ = j0;
    tryv[0] = { x: XDIR[j0] ?? 0, y: YDIR[j0] ?? 0 };
    // the two next best locations are checked second and third
    const i = ctx.rng.rn2(2);
    clockwiseJ = (j0 + 1) % 8;
    tryv[1 + i] = { x: XDIR[clockwiseJ] ?? 0, y: YDIR[clockwiseJ] ?? 0 };
    counterclkJ = (j0 + 8 - 1) % 8;
    tryv[2 - i] = { x: XDIR[counterclkJ] ?? 0, y: YDIR[counterclkJ] ?? 0 };
  }
  for (let j = 0; j < 8; ++j) {
    if (j === bestJ || j === clockwiseJ || j === counterclkJ) continue;
    // (C's `reason == DISMOUNT_POLY && NODIAG(u.umonnum) && (j % 1) != 0` never skips: j % 1 is 0)
    tryv.push({ x: XDIR[j] ?? 0, y: YDIR[j] ?? 0 });
  }
  const impaird = hasProp(h, P.STUNNED) || hasProp(h, P.CONFUSION) || hasProp(h, P.FUMBLING);
  const start =
    reason === 'bychoice' && !impaird
      ? 0
      : (reason === 'bychoice' && impaird) || reason === 'knocked'
        ? 1
        : 2;
  const you = heroDef(ctx);
  const rockThrower = throwsRocks(you);
  let viable = 0;
  let found = false;
  let minDistance = -1;
  let spot: Pos | null = null;
  for (let i = start; i <= 2 && !found; ++i) {
    for (let j = 0; j < tryv.length; ++j) {
      const t = tryv[j];
      if (!t) continue;
      const x = hp.x + t.x;
      const y = hp.y + t.y;
      if (!inBounds(level, x, y) || (x === hp.x && y === hp.y)) continue;
      if (
        accessible(ctx, level, x, y) &&
        !mAt(ctx.state, level.id, x, y) &&
        testMove(ctx, level, hp, { x, y })
      ) {
        ++viable;
        const distance = (x - hp.x) ** 2 + (y - hp.y) ** 2;
        if (
          minDistance < 0 || // no viable candidate yet
          (bestJ === -1 ? distance < minDistance : j < 3) || // or better than pending candidate
          (distance === minDistance && !ctx.rng.rn2(viable)) // or equally good, maybe substitute
        ) {
          // traps avoided on pass 0; boulders avoided on 0 and 1
          const tr = trapAt(level, x, y);
          const knTrap = i === 0 && !!tr && tr.seen && tr.def !== 'nh:vibrating_square';
          const boulder = i <= 1 && boulderAt(ctx, level.id, x, y) && !rockThrower;
          if (!knTrap && !boulder) {
            spot = { x, y };
            minDistance = distance;
            found = true;
            // best_j was not viable: 50:50 which of the next two came first
            if (bestJ !== -1 && j < 3) break;
          }
        }
      }
    }
  }
  // If we didn't find a good spot and forceit is on, try enexto().
  if (forceit && !found) spot = mnextoPos(ctx, level, null, hp, you);
  return spot;
}

/** ref: include/rm.h ACCESSIBLE(): a door of any kind, or passable dry floor (not water or lava) */
function accessible(ctx: Ctx, level: Level, x: number, y: number): boolean {
  const id = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
  if (id === undefined) return false;
  const t = ctx.defs.terrain(id);
  return t.door !== undefined || (t.passable && t.liquid === undefined);
}

/**
 * She leaves the saddle. By `reason`: thrown or fallen off ("You are thrown off of the pony!",
 * "You fall off of the pony!", "You float off..." levitating), which costs rn1(10, 10) hit points
 * ("riding accident") and wounds both legs for rn1(5, 5) more turns unless she levitates or flies;
 * poly ("You can no longer ride the pony."); engulfed (the engulfer says it) and generic (silent);
 * by choice, refused by a cursed saddle ("You can't.  The saddle seems to be cursed.") or with
 * nowhere to stand, else "You've been through the dungeon on a pony with no name." (+ "It felt
 * good to get out of the rain." hallucinating) or "You dismount Dobbin.". The steed's wounded legs
 * heal (wounded legs were its while she rode), her Stealth comes back ("You seem less noisy
 * now."), a trap she was in holds the steed instead, and the steed is put on her square (next to
 * it if an engulfer stands there): a grounded steed there falls into water or is pulled into lava
 * and dies of it (her kill, -1 alignment) unless it can live there; she moves to her landing spot
 * (Sokoban frowns on a boulder there), or the steed moves next to her if she has none, or it dies
 * if there is no room. She comes down to the floor (float_down()) except when engulfed. A steed
 * that is gone (it died: C's DEADMONSTER()) is not put back, and she stays put.
 * For bones (DISMOUNT_BONES: she has died) there are no messages and the steed moves next to her
 * square (anywhere when there is no room), leaving it for her ghost. ref: src/steed.c
 * dismount_steed()
 */
function dismountSteedImpl(
  ctx: Ctx,
  reason: DismountReason,
  knockXY?: { x: number; y: number },
): void {
  // landing_spot()'s `xytod(u.dx, u.dy)` for DISMOUNT_KNOCKED
  const knock = knockXY
    ? (DIR_LIST.find((d) => DIRS[d].x === knockXY.x && DIRS[d].y === knockXY.y) ?? null)
    : null;
  const st = steedState(ctx.state);
  if (!st) return;
  const h = hero(ctx);
  const hp0 = h.c.pos;
  if (!hp0) return;
  const hp = { ...hp0 };
  const saveUtrap = utrap(ctx);
  let repairLegDamage = hasProp(h, P.WOUNDED_LEGS);
  let spot = landingSpot(ctx, reason, false, knock);
  const steedId = st.id;
  const mtmp = ctx.state.entities[String(steedId)];
  const alive = (): Entity | null => {
    const e = ctx.state.entities[String(steedId)];
    return e?.c.monster ? e : null;
  };
  // u.usteed = 0 for the Fly and Lev tests and u_locomotion()
  const saved = { ...st };
  setSteed(ctx, null);
  const ufly = flying(ctx);
  const ulev = levitating(ctx);
  const loco = uLocomotion(ctx);
  setSteed(ctx, saved);
  const name = mtmp?.c.monster ? monNam(ctx, mtmp) : '@pronoun.it';
  // Check the reason for dismounting
  const saddle = mtmp?.c.monster ? wornSaddle(ctx.state, steedId) : null;
  switch (reason) {
    case 'thrown':
    case 'knocked':
    case 'fell': {
      say(
        ctx,
        reason === 'thrown' ? 'steed.thrown_off' : `steed.fall_off${loco ? `_${loco}` : ''}`,
        { mon: name },
      );
      spot ??= landingSpot(ctx, reason, true, knock);
      if (!ulev && !ufly) {
        losehp(ctx, maybeHalfPhys(ctx.state, ctx.rng.rn2(10) + 10), '@killer.riding_accident');
        if (ctx.state.gameOver) return;
        setWoundedLegs(
          ctx,
          timeoutLeft(ctx.state, h, P.WOUNDED_LEGS) + ctx.rng.rn2(5) + 5,
          BOTH_SIDES,
        );
        repairLegDamage = false;
      }
      break;
    }
    case 'poly':
      say(ctx, 'steed.no_longer_ride', { mon: name });
      spot ??= landingSpot(ctx, reason, true, null);
      break;
    case 'engulfed': // caller displays message
      break;
    case 'bones': // hero has just died...
      break;
    case 'generic': // no messages, just make it so
      break;
    case 'bychoice':
    default: {
      const it = saddle?.c.item;
      if (it?.buc === 'cursed') {
        say(ctx, it.known.buc ? 'steed.saddle_cursed' : 'steed.saddle_seems_cursed');
        it.known.buc = true;
        return;
      }
      if (!spot) {
        say(ctx, 'steed.nowhere_to_stand');
        return;
      }
      if (mtmp && mgivenname(ctx.state, steedId) === null) {
        say(ctx, 'steed.no_name', { mon: `@${monNameKey(ctx, mtmp)}` });
        if (hasProp(h, P.HALLUC)) say(ctx, 'steed.out_of_rain');
      } else say(ctx, 'steed.dismount', { mon: name });
    }
  }
  // While riding, Wounded_legs refers to the steed's legs; after dismounting, it reverts to the
  // hero's legs.
  if (repairLegDamage) healLegs(ctx, 1);
  // Release the steed
  const wasStealthy = heroStealthy(ctx);
  setSteed(ctx, null); // (u.ugallop = 0 with it)
  if (heroStealthy(ctx) && !wasStealthy) say(ctx, 'steed.less_noisy');
  if (
    mtmp?.c.monster &&
    (saveUtrap?.type === 'beartrap' || saveUtrap?.type === 'pit' || saveUtrap?.type === 'web')
  )
    setMtrapped(ctx, steedId, true);
  const level = getLevel(ctx.state, hp.level);
  let steedcc: Pos = { x: hp.x, y: hp.y };
  // (the steed itself is there while withSteedAt() lends it her square: a steed changing shape)
  const there = mAt(ctx.state, level.id, hp.x, hp.y);
  if (there && there.id !== steedId && mtmp?.c.monster) {
    // hero's spot has a monster in it; hero must have been plucked from saddle as engulfer
    // moved into his spot; find nearest viable spot (as a flyer if none; any spot at last)
    const def = ctx.defs.monster(mtmp.def);
    steedcc =
      mnextoPos(ctx, level, null, hp, def) ??
      mnextoPos(ctx, level, null, hp, ctx.defs.monster('nh:bat')) ??
      mnextoPos(ctx, level, null, hp, ctx.defs.monster('nh:ghost')) ??
      steedcc;
  }
  if (mtmp?.c.monster) {
    // place_monster()
    mtmp.c.pos = { level: level.id, x: steedcc.x, y: steedcc.y };
    reindex(ctx.state, mtmp);
    // if for bones, there's no reason to place the hero; we want to make room for potential
    // ghost, so move steed
    if (reason === 'bones') {
      // move the steed to an adjacent square
      const cc = mnextoPos(ctx, level, steedId, hp, ctx.defs.monster(mtmp.def));
      if (cc) rlocTo(ctx, mtmp, cc.x, cc.y, false);
      else rlocMon(ctx, mtmp, false); // evidently no room nearby; move steed elsewhere
      return;
    }
    // Set hero's and/or steed's positions. Usually try moving the hero first.
    if (uswallow(ctx) === null && ustuck(ctx) === null && spot) {
      const mdat = ctx.defs.monster(mtmp.def);
      // The steed may drop into water/lava
      if (grounded(ctx, mdat)) {
        if (isPool(ctx, level, hp.x, hp.y)) {
          if (!uinwater(ctx))
            say(ctx, 'steed.falls_into', {
              mon: monNam(ctx, mtmp),
              surface: surfaceKey(ctx, level, hp.x, hp.y),
            });
          if (!cantDrown(mdat)) {
            killedByHero(ctx, mtmp);
            adjalign(ctx, -1);
          }
        } else if (isLava(ctx, level, hp.x, hp.y)) {
          say(ctx, 'steed.pulled_into_lava', { mon: monNam(ctx, mtmp) });
          if (!likesLava(mdat)) {
            killedByHero(ctx, mtmp);
            adjalign(ctx, -1);
          }
        }
      }
      // No need to move the player if the steed died.
      if (alive() && !ctx.state.gameOver) {
        // Keep steed here, move the player to the spot (teleds() clears u.utrap)
        teleds(ctx, spot.x, spot.y, { dismounting: true, allowDrag: true });
        if (boulderAt(ctx, level.id, spot.x, spot.y)) sokobanGuilt(ctx);
        // Put your steed in your trap
        if (saveUtrap && alive()) mintrap(ctx, steedId);
      }
    } else {
      // Couldn't move hero... try moving the steed.
      const cc = mnextoPos(ctx, level, steedId, hp);
      if (cc)
        rlocTo(ctx, mtmp, cc.x, cc.y, false); // Player stays put
      // Otherwise, steed goes bye-bye.
      else if (reason === 'bychoice') {
        // [un]#ride: hero gets credit/blame for killing steed
        killedByHero(ctx, mtmp);
        adjalign(ctx, -1);
      } else {
        // other dismount: kill former steed with no penalty
        monkilled(ctx, steedId, true);
      }
    }
  }
  if (ctx.state.gameOver) return;
  // usually return the hero to the surface
  if (reason !== 'engulfed' && reason !== 'bones') {
    floatDown(ctx, false, false, true);
    if (!ctx.state.gameOver) encumberMsg(ctx);
  }
}

/**
 * She kicks her steed ("You kick the pony." comes first, from #kick). A sleeping or paralyzed one
 * wakes half the time ("He rouses himself!"), or a long paralysis is cut by 2 ("He stirs."), or
 * nothing ("He does not respond."; never for an indefinite paralysis). An awake one loses a point
 * of tameness (one no longer tame pulls free of its leash) and throws her off when it is no
 * longer tame or `u.ulevel + mtame < rnd(MAXULEV / 2 + 5)`; else it gallops for `rn1(20, 30)`
 * more turns ("The pony gallops!"), faster while she runs or travels (mcalcmove()).
 * ref: src/steed.c kick_steed()
 */
export function kickSteed(ctx: Ctx): void {
  const steed = uSteed(ctx.state);
  const m = steed?.c.monster;
  const st = steedStateRw(ctx);
  if (!steed || !m || !st) return;
  // [ALI] Various effects of kicking sleeping/paralyzed steeds
  if (helpless(ctx, steed.id)) {
    const he = mhe(ctx, steed); // drawn before the rn2(2), as C
    const canmove = !isFrozen(ctx, steed.id);
    const mfrozen = frozenTime(ctx, steed.id);
    if ((canmove || mfrozen) && !ctx.rng.rn2(2)) {
      if (canmove) m.asleep = false;
      else if (mfrozen > 2) setMfrozen(ctx, steed.id, mfrozen - 2);
      else unfreezeMonst(ctx, steed.id); // mfrozen = 0, mcanmove = 1
      if (helpless(ctx, steed.id)) say(ctx, 'steed.stirs', { he });
      else {
        // monverbself(): "He rouses himself!" ("They rouse themselves!" while hallucinating:
        // its own pronoun draw, so "She rouses himself" can happen, as C)
        const g = pronounGender(ctx, steed, { hallu: true });
        say(ctx, g === 3 ? 'steed.rouses.plural' : 'steed.rouses', { he, self: SELF[g] });
      }
    } else say(ctx, 'steed.does_not_respond', { he });
    return;
  }
  // Make the steed less tame and check if it resists
  if (m.tame) {
    m.tame -= 1;
    if (m.tame === 0) delete m.tame;
  }
  if (!m.tame && mleashed(ctx, steed.id))
    mUnleash(ctx, steed, {
      seen: canseemon(ctx, steed),
      name: monNam(ctx, steed),
      his: () => mhis(ctx, steed),
    });
  const ulevel = hero(ctx).c.experience?.level ?? 1;
  if (!m.tame || ulevel + m.tame < ctx.rng.rnd(Math.trunc(MAXULEV / 2) + 5)) {
    dismountSteed(ctx, 'thrown');
    return;
  }
  say(ctx, 'steed.gallops', { mon: monNam(ctx, steed) });
  st.gallop = (st.gallop ?? 0) + ctx.rng.rn2(20) + 30; // u.ugallop += rn1(20, 30)
}

/** The ride's direction prompt: the eight directions, herself, up and down (getdir()). */
const RIDE_DIRECTIONS: readonly PromptOption[] = [
  ...DIR_LIST.map((d) => ({ value: d, key: `dir.${d}` })),
  { value: 'self', key: 'zap.dir.self' },
  { value: 'up', key: 'zap.dir.up' },
  { value: 'down', key: 'zap.dir.down' },
];

/** A direction answer: one of the eight, herself, up or down (getdir()). */
function rideDir(value: Json): Dir | 'self' | 'up' | 'down' | undefined {
  if (value === 'self' || value === 'up' || value === 'down') return value;
  return DIR_LIST.find((d) => d === value);
}

/**
 * #ride: riding, she dismounts by choice (the turn is spent whatever happens); else she mounts
 * the monster in direction `dir` (herself, up and down name her own square), taking a turn only
 * when she gets on. ref: src/steed.c doride()
 */
export function doride(ctx: Ctx, dir: Dir | 'self' | 'up' | 'down'): number {
  if (riding(ctx.state)) {
    dismountSteed(ctx, 'bychoice');
    return NORMAL_SPEED;
  }
  const hp = hero(ctx).c.pos;
  if (!hp) return 0;
  const d = dir === 'self' || dir === 'up' || dir === 'down' ? { x: 0, y: 0 } : DIRS[dir];
  const level = getLevel(ctx.state, hp.level);
  const x = hp.x + d.x;
  const y = hp.y + d.y;
  if (!inBounds(level, x, y)) return 0; // ECMD_CANCEL
  return mountSteed(ctx, mAt(ctx.state, level.id, x, y), false, { x, y }) ? NORMAL_SPEED : 0;
}

/** The direction from her to an adjacent cell, or null. */
function adjacentDir(ctx: Ctx, pos: Pos): Dir | null {
  const hp = hero(ctx).c.pos;
  if (!hp) return null;
  return DIR_LIST.find((d) => DIRS[d].x === pos.x - hp.x && DIRS[d].y === pos.y - hp.y) ?? null;
}

/**
 * The saddled monster she sees on an adjacent cell (C's #ride target), or null.
 */
export function saddledMonsterAt(ctx: Ctx, pos: Pos): { id: EntityId; shown: string } | null {
  if (!adjacentDir(ctx, pos)) return null;
  const seen = ctx.query.describe(pos).entities.find((e) => ctx.defs.isMonster(e.def));
  if (!seen || !wornSaddle(ctx.state, seen.id)) return null;
  return { id: seen.id, shown: seen.def };
}

const dirArg = (raw: unknown): Dir | null => DIR_LIST.find((d) => d === raw) ?? null;

/**
 * #ride (M-R): offered as "Ride the pony" on an adjacent saddled monster she sees and as
 * "Dismount" on herself while riding (m28 Q4); performed without a direction it asks "In what
 * direction?" as the command does.
 */
const rideAction: ActionDef = {
  id: RIDE_ID,
  labelKey: 'action.nh:ride',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (target.kind === 'self')
      return riding(ctx.state)
        ? [{ action: { type: 'mod', action: RIDE_ID }, labelKey: 'action.nh:dismount' }]
        : [];
    if (target.kind !== 'cell' || riding(ctx.state)) return [];
    const dir = adjacentDir(ctx, target.pos);
    const seen = dir ? saddledMonsterAt(ctx, target.pos) : null;
    if (!dir || !seen) return [];
    return [
      {
        action: { type: 'mod', action: RIDE_ID, args: { dir } },
        labelKey: 'action.nh:ride_mon',
        params: { target: `@${seen.shown}` },
      },
    ];
  },
  perform(ctx, action) {
    if (riding(ctx.state)) return doride(ctx, 'self');
    const dir = action.type === 'mod' ? dirArg((action.args as { dir?: unknown })?.dir) : null;
    if (dir) return doride(ctx, dir);
    ctx.ask(
      {
        id: 'ride-direction',
        kind: 'direction',
        key: 'zap.direction',
        options: [...RIDE_DIRECTIONS],
      },
      RIDE_ID,
      null,
    );
    return 0;
  },
  answer(ctx, value) {
    const dir = rideDir(value);
    if (dir === undefined) return 0; // no direction: ECMD_CANCEL
    return doride(ctx, dir);
  },
};

/**
 * The steed comes along on every level change, having no square to leave behind: C's keepdogs()
 * frees it from a trap, ends its meal and drops the Amulet and the other special objects it
 * carries where it stood (mdrop_special_objs()); mon_arrive() does not place it, but brings a
 * shapeshifter up to date (restore_cham()). ref: src/dog.c keepdogs(), mon_arrive() (the
 * u.usteed branches)
 */
function steedChangesLevel(ctx: Ctx, from: string, fromPos: { x: number; y: number }): void {
  const steed = uSteed(ctx.state);
  if (!steed) return;
  setMtrapped(ctx, steed.id, false); // escape trap
  setMeating(ctx, steed.id, 0); // terminate eating
  mdropSpecialObjs(ctx, steed.id, { level: from, x: fromPos.x, y: fromPos.y }); // drop Amulet
  // mon_arrive(): "in case Protection_from_shape_changers is different now" (a shapeshifter
  // steed back in its own shape goes through poly_steed())
  if (uSteed(ctx.state)) withSteedAt(ctx, () => restoreCham(ctx, steed));
}

/**
 * The steed's own turn, after the other monsters' (m28 Q2; C moves it in movemon() among them):
 * its movement from mcalcmove() (faster galloping while she runs or travels), then one move
 * (dogmove.ts steedTurn()) per NORMAL_SPEED of it. Conflict throws her off ("You are thrown off
 * of the pony!"). The gallop counts down first ("The pony stops galloping.").
 * ref: src/allmain.c moveloop_core() (`mtmp->movement += mcalcmove(mtmp, TRUE)`); src/mon.c
 * movemon_singlemon(); src/timeout.c nh_timeout() (u.ugallop)
 */
function steedOwnTurn(ctx: Ctx): void {
  const st = steedStateRw(ctx);
  const steed = uSteed(ctx.state);
  if (!st || !steed) return;
  if (st.gallop) {
    if (--st.gallop === 0) {
      delete st.gallop;
      say(ctx, 'steed.stops_galloping', { mon: monNam(ctx, steed) });
    }
  }
  const a = steed.c.actor;
  if (!a) return;
  a.energy += monMovement(ctx, steed.id, (st.gallop ?? 0) > 0 && multiTurnMove(ctx.state));
  while (a.energy >= NORMAL_SPEED) {
    a.energy -= NORMAL_SPEED;
    const r = steedTurn(ctx, steed.id);
    if (r === 'thrown') dismountSteed(ctx, 'thrown');
    if (r !== 'done' || ctx.state.gameOver || !isSteed(ctx.state, steed.id)) return;
  }
}

export function registerSteed(api: ModApi): void {
  setDismountSteed(dismountSteedImpl);
  api.defineAction(rideAction);
  // ref: src/botl.c bl_ride: "Ride" while she is in the saddle
  api.defineStatus({
    id: 'nh:riding',
    field: 'ride',
    value: (state) => (riding(state) ? 1 : null),
  });
  api.on('levelChange', (ctx, c) => {
    if (c.from !== null && c.fromPos !== null) steedChangesLevel(ctx, c.from, c.fromPos);
  });
  // u.umoved = FALSE before each command (kept only while riding)
  api.on('beforeAction', (ctx) => {
    clearUmoved(ctx);
    return 'continue';
  });
  api.on('endOfTurn', steedOwnTurn);
}
