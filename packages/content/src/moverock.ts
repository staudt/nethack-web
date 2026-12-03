// Pushing boulders. ref: src/hack.c moverock(), moverock_core(), dopush(), cannot_push(),
// cannot_push_msg(), could_move_onto_boulder()
//
// Ported subset: the hero on foot, floating or riding (her steed pushes: "Your pony moves the
// boulder."), in a very small form (too small to push, she squeezes onto it), a giant form (m29
// step 6: "With little effort", she maneuvers over a boulder that won't move, and the "Step over"
// offer stands for the `m` prefix: actions.ts) or a Passes_walls form (she walks onto it: no
// tunneling forms chewing it), there are no iron bars or buried zombies (a rolling boulder trap rolls the boulder away:
// rollboulder.ts; a land mine goes off: landmine.ts; a teleporter sends it to a random spot, a
// level teleporter to another level: objmigrate.ts). A shop's boulder pushed to his door or free
// spot goes on her bill, back in comes off it, out of the shop is stolen (m29 step 4). In
// Sokoban a boulder does not roll diagonally and squeezing past one costs Luck.
import { deaf } from './deafstate';
import { youHear } from './hear';
import {
  DIRS,
  cellIndex,
  cellRules,
  getLevel,
  getPlayer,
  heroBlind,
  inBounds,
  inventoryOf,
  itemsAt,
  sortedIds,
  trapAt,
  type Ctx,
  type Dir,
  type Entity,
  type Level,
  type Msg,
  type Pos,
  type Trap,
  reindex,
  inRooms,
  levelIdFor,
} from '@nh/core';
import { P, hasProp } from './props';
import { costlySpot, eshkOf, isShopType, onbill, shopKeeper } from './eshk';
import { migrateObj } from './objmigrate';
import { rloco } from './rloco';
import { addtobill, findObjowner, stolenValue, subfrombill } from './shk';
import { levelAtDepth, randomTeleportLevel } from './teleport';
import { boulderAt, boulderSlotFree, feelObjects, rememberedBoulder } from './boulder';
import { boulderFlooreffects, boulderHitsPool } from './flooreffects';
import { buryObjs } from './bury';
import { isSokoban, maybeFinishSokoban, sokobanGuilt } from './sokoban';
import { nhData } from './items';
import { xnameOf } from './objnam';
import { canSpotMon, monNam, yMonnam } from './perception';
import { uSteed } from './steedstate';
import { mapInvisible, unmapInvisible } from './invis';
import { invWeight } from './stats';
import { T } from './terrain';
import { TRAP, rlocTo, seetrap } from './trap';
import { mnextoPos } from './generation';
import { isRiderCorpse, reviveCorpseLate } from './rider';
import { goodposMon } from './teleport';
import { exercise } from './exercise';
import { flying, isMtrapped, isPit, levitating, uLocomotion } from './trapstate';
import { heroForm, uPassesWalls, uThrowsRocks } from './upoly';
import { verysmall } from './mondata';
import { disturbBuriedZombies } from './zombify';
import { OPT, optBool } from './opt';
import { autopickTestobj } from './itemactions';

/**
 * A boulder pushed onto a rolling boulder trap rolls away (rollboulder.ts, which sits above
 * trap.ts and this module's importers, hands it in at registration).
 */
type RollingPush = (ctx: Ctx, trap: Trap, from: Pos, dx: number, dy: number, what: Msg) => void;
let rollingPush: RollingPush | null = null;
export function setRollingPush(fn: RollingPush): void {
  rollingPush = fn;
}

/**
 * A boulder pushed onto a land mine may set it off (landmine.ts, above trap.ts, hands it in at
 * registration); false when it did not go off.
 */
type LandminePush = (ctx: Ctx, trap: Trap, boulder: Entity, what: Msg) => boolean;
let landminePush: LandminePush | null = null;
export function setLandminePush(fn: LandminePush): void {
  landminePush = fn;
}

/** ref: include/weight.h WT_SQUEEZABLE_INV */
const WT_SQUEEZABLE_INV = 850;

/**
 * Whether the hero carries so little that she can squeeze onto a boulder's square.
 * ref: src/hack.c squeezeablylightinvent(): no inventory at all, or `inv_weight() <= -850`
 */
const squeezeablyLightInvent = (ctx: Ctx): boolean => {
  const hero = getPlayer(ctx.state);
  return (
    inventoryOf(ctx.state, hero.id).length === 0 ||
    invWeight(ctx.state, ctx.defs, hero.id) <= -WT_SQUEEZABLE_INV
  );
};

/** IS_OBSTRUCTED(): rock, walls, trees, secret doors and corridors (iron bars are not). */
function obstructed(ctx: Ctx, level: Level, x: number, y: number): boolean {
  if (!inBounds(level, x, y)) return true;
  const id = level.palette[level.cells[cellIndex(level, x, y)] ?? 0] ?? T.stone;
  const t = ctx.defs.terrain(id);
  return id !== T.iron_bars && !t.passable && t.door === undefined;
}

/**
 * Whether the hero can move onto a square holding boulders: a Passes_walls form; not riding; a
 * giant form unless that is a diagonal squeeze between rock to (sx, sy) (orthogonal when the
 * square is not given: C's travel reads a stale u.dx); a very small form; else only carrying
 * almost nothing. ref: src/hack.c could_move_onto_boulder()
 */
export function couldMoveOntoBoulder(ctx: Ctx, sx?: number, sy?: number): boolean {
  // can if able to phaze through rock (must be poly'd, so not riding)
  if (uPassesWalls(ctx)) return true;
  // can't when riding
  if (uSteed(ctx.state) !== null) return false;
  // can if a giant, unless doing so allows hero to pass into a diagonal squeeze at the same time
  if (uThrowsRocks(ctx)) {
    const hp = getPlayer(ctx.state).c.pos;
    if (sx === undefined || sy === undefined || !hp) return true;
    const level = getLevel(ctx.state, hp.level);
    return (
      sx === hp.x ||
      sy === hp.y ||
      !(obstructed(ctx, level, hp.x, sy) && obstructed(ctx, level, sx, hp.y))
    );
  }
  // can if tiny (implies carrying very little else couldn't move at all)
  const form = heroForm(ctx);
  if (form && verysmall(form)) return true;
  // can squeeze to spot if carrying extremely little, otherwise can't
  return squeezeablyLightInvent(ctx);
}

/**
 * Rushing and running (not the Shift run) stop in front of a boulder the hero cannot squeeze
 * onto, unless she is blind or hallucinating; travel too. mention_walls says "A boulder blocks
 * your path."
 * ref: src/hack.c test_move() `context.run >= 2 && !(Blind || Hallucination) &&
 * !could_move_onto_boulder()`
 */
export function boulderStops(ctx: Ctx, run: number, to: Pos): boolean {
  const hero = getPlayer(ctx.state);
  const stops =
    run >= 2 &&
    boulderAt(ctx, ctx.state.currentLevel, to.x, to.y) !== null &&
    !heroBlind(ctx.defs, ctx.state) &&
    !hasProp(hero, P.HALLUC) &&
    !couldMoveOntoBoulder(ctx, to.x, to.y);
  if (stops && optBool(ctx, OPT.mentionWalls))
    ctx.emit({ type: 'msg', key: 'move.boulder_blocks' });
  return stops;
}

/** ref: src/do_name.c surface(): "ground" in corridors, "floor" in rooms and doorways */
const surfaceKey = (level: Level, x: number, y: number): string =>
  level.palette[level.cells[cellIndex(level, x, y)] ?? 0] === T.corr
    ? '@surface.ground'
    : '@surface.floor';

const monsterAt = (ctx: Ctx, level: Level, x: number, y: number): Entity | null => {
  for (const id of sortedIds(ctx.state)) {
    const e = ctx.state.entities[String(id)];
    const p = e?.c.pos;
    if (
      e?.c.monster &&
      id !== ctx.state.playerId &&
      p?.level === level.id &&
      p.x === x &&
      p.y === y
    )
      return e;
  }
  return null;
};

/**
 * "You try to move the boulder, but in vain." ("Your pony tries to move the boulder, but
 * cannot."). ref: src/hack.c cannot_push_msg()
 */
function cannotPushMsg(ctx: Ctx, what: Msg): void {
  const steed = uSteed(ctx.state);
  if (steed)
    ctx.emit({
      type: 'msg',
      key: 'boulder.steed_cannot',
      params: { mon: yMonnam(ctx, steed), what },
    });
  else ctx.emit({ type: 'msg', key: 'boulder.in_vain', params: { what } });
}

/**
 * The push failed: a giant form maneuvers over the boulder ("However, you maneuver over it and
 * could pick it up."; with autopickup taking it "However, you easily pick it up."); else the
 * hero squeezes onto the boulder's square if she can (couldMoveOntoBoulder()); either is 'moved'
 * (cheating in Sokoban), else she stays ('blocked'). ref: src/hack.c cannot_push() (a giant form
 * cannot ride, so never "You aren't skilled enough to push aside the boulder from your pony.")
 */
function cannotPush(
  ctx: Ctx,
  otmp: Entity,
  sx: number,
  sy: number,
  nopick: boolean,
): 'moved' | 'blocked' {
  if (uThrowsRocks(ctx)) {
    const canpickup = boulderSlotFree(ctx, getLevel(ctx.state));
    const willpickup =
      canpickup && optBool(ctx, OPT.autopickup) && !nopick && autopickTestobj(ctx, otmp);
    ctx.emit({
      type: 'msg',
      key: willpickup
        ? 'boulder.easily_pickup'
        : canpickup
          ? 'boulder.maneuver_pickup'
          : 'boulder.maneuver',
    });
    // similar to dropping everything and squeezing onto a Sokoban boulder's spot, moving to same
    // breaks the Sokoban rules because on next step you could go past it without pushing it to
    // plug a pit or hole
    sokobanGuilt(ctx);
    return 'moved';
  }
  if (couldMoveOntoBoulder(ctx, sx, sy)) {
    ctx.emit({ type: 'msg', key: 'boulder.squeeze' });
    sokobanGuilt(ctx);
    return 'moved';
  }
  return 'blocked';
}

/**
 * Moves the boulder from (sx, sy) to (rx, ry), with "With great effort you move the boulder."
 * ("With little effort" for a giant form, which does not exercise Strength) unless the hero has
 * kept pushing this same boulder: the message comes for a different boulder than the last one
 * pushed, or after 2 turns without pushing it; riding, "Your pony moves the boulder." and no
 * Strength exercise. A shop's boulder (`costly`: it lay on a costly spot) pushed
 * off the shop floor (to the door or his free spot) goes on her bill; an unpaid one pushed back
 * onto it comes off; an unpaid one fully out of the shop is stolen. ref: src/hack.c dopush()
 */
function dopush(
  ctx: Ctx,
  level: Level,
  otmp: Entity,
  what: Msg,
  s: { x: number; y: number },
  r: { x: number; y: number },
  costly: boolean,
): void {
  const nh = nhData(ctx);
  const moves = ctx.state.turn;
  if (nh.bldrpush?.oid !== otmp.id) nh.bldrpush = { oid: otmp.id, time: moves + 1 };
  const givemesg = moves > nh.bldrpush.time + 2 || moves < nh.bldrpush.time;
  const steed = uSteed(ctx.state);
  if (!steed) {
    const easypush = uThrowsRocks(ctx);
    if (givemesg)
      ctx.emit({
        type: 'msg',
        key: easypush ? 'boulder.push_easy' : 'boulder.push',
        params: { what },
      });
    if (!easypush) exercise(ctx, 'str', true);
  } else if (givemesg)
    ctx.emit({
      type: 'msg',
      key: 'boulder.steed_moves',
      params: { mon: yMonnam(ctx, steed), what },
    });
  nh.bldrpush.time = moves;
  // ref: dopush() movobj(): "Move the boulder *after* the message." (an `I` there goes first)
  unmapInvisible(ctx, r.x, r.y);
  otmp.c.pos = { level: level.id, x: r.x, y: r.y };
  reindex(ctx.state, otmp);
  if (otmp.c.item) otmp.c.item.placed = ctx.state.seq++;
  if (heroBlind(ctx.defs, ctx.state)) {
    feelObjects(ctx, level, r.x, r.y);
    feelObjects(ctx, level, s.x, s.y);
  }
  // maybe adjust bill if boulder was pushed across shop boundary; normally otmp->unpaid would not
  // apply because otmp isn't in hero's inventory, but addtobill() sets it and subfrombill()
  // clears it
  const unpaid = otmp.c.item?.unpaid === true;
  if (costly && !costlySpot(ctx, r.x, r.y)) {
    // pushing from inside shop to its boundary (or free spot)
    addtobill(ctx, otmp, false, false, false);
  } else if (!costly && costlySpot(ctx, r.x, r.y) && unpaid) {
    // this can happen if hero pushes boulder from farther inside shop into shop's free spot
    // (which will add it to the bill), then teleports or Passes_walls to doorway (without
    // exiting the shop), and then pushes the boulder from the free spot back into the shop
    const room = inRooms(level, r.x, r.y).find((i) => isShopType(level.rooms[i]?.type));
    const shk = room === undefined ? null : shopKeeper(ctx, level.id, room);
    if (shk !== null && onbill(ctx, otmp.id, shk)) subfrombill(ctx, otmp, shk);
  } else if (unpaid) {
    // once the boulder is fully out of the shop, so that it's impossible to change your mind
    // and push it back in without leaving and triggering Kops, switch it to stolen_value
    const shk = findObjowner(ctx, otmp, s.x, s.y);
    const e = shk === null ? null : eshkOf(ctx, shk);
    if (e && !inRooms(level, r.x, r.y).includes(e.shoproom))
      stolenValue(ctx, otmp, s.x, s.y, true, false);
  }
}

/**
 * "You push the boulder and suddenly it disappears!" ("Your pony pushes ...").
 * ref: src/hack.c rock_disappear_msg()
 */
function rockDisappearMsg(ctx: Ctx, what: Msg): void {
  const steed = uSteed(ctx.state);
  if (steed)
    ctx.emit({
      type: 'msg',
      key: 'boulder.steed_disappears',
      params: { mon: yMonnam(ctx, steed), what },
    });
  else ctx.emit({ type: 'msg', key: 'boulder.disappears', params: { what } });
}

/**
 * A Rider's corpse where a boulder is about to land revives first: a monster standing there is
 * moved to the nearest free spot, "You sense movement on the other side." (`msg`) is said, and the
 * revived Rider is moved off the spot when it cannot stay there. True when one revived.
 * ref: src/hack.c revive_nasty() (the Wizard's corpse does not revive here: revive.ts)
 */
export function reviveNasty(
  ctx: Ctx,
  level: Level,
  x: number,
  y: number,
  msg: string | null,
): boolean {
  let revived = false;
  for (const otmp of itemsAt(ctx.defs, ctx.state, level.id, x, y)) {
    if (!isRiderCorpse(otmp)) continue;
    // move any living monster already at that location
    const mtmp = monsterAt(ctx, level, x, y);
    if (mtmp) {
      const cc = mnextoPos(ctx, level, null, { x, y }, ctx.defs.monster(mtmp.def));
      if (cc) rlocTo(ctx, mtmp, cc.x, cc.y, false);
    }
    if (msg) ctx.emit({ type: 'msg', key: msg });
    revived = reviveCorpseLate(ctx, otmp);
  }
  // this location might not be safe, if not, move revived monster
  if (revived) {
    const mtmp = monsterAt(ctx, level, x, y);
    if (mtmp && !goodposMon(ctx, level, x, y, mtmp.id)) {
      const cc = mnextoPos(ctx, level, mtmp.id, { x, y });
      if (cc) rlocTo(ctx, mtmp, cc.x, cc.y, false);
    }
  }
  return revived;
}

/**
 * The hero walks into a square holding boulders, direction `dir`: each boulder there is pushed
 * one square on (the second one is "the next boulder"). 'moved' means the hero then steps onto
 * the vacated square (one move); 'blocked' means she stays and no time passes, as test_move()
 * returning FALSE. `nopick` is C's `m<dir>` (the "Step over" offer): a giant form steps onto the
 * boulder's square ("You step over a boulder here."), a form that could move onto it squeezes
 * there, anyone else is told "There is a boulder in your way." (nothing is pushed).
 * ref: src/hack.c moverock(), moverock_core()
 */
export function moverock(ctx: Ctx, dir: Dir, nopick = false): 'moved' | 'blocked' {
  const hero = getPlayer(ctx.state);
  const hp = hero.c.pos;
  if (!hp) return 'blocked';
  const level = getLevel(ctx.state, hp.level);
  const rules = cellRules(level, ctx.defs);
  const { x: dx, y: dy } = DIRS[dir];
  const sx = hp.x + dx;
  const sy = hp.y + dy;
  const rx = hp.x + 2 * dx; // boulder destination position
  const ry = hp.y + 2 * dy;
  let firstboulder = true;
  for (let otmp = boulderAt(ctx, level.id, sx, sy); otmp; otmp = boulderAt(ctx, level.id, sx, sy)) {
    if (heroBlind(ctx.defs, ctx.state) && !rememberedBoulder(ctx, level, sx, sy)) {
      ctx.emit({ type: 'msg', key: 'boulder.feels_like' });
      feelObjects(ctx, level, sx, sy); // map_object()
      ctx.interrupt(); // nomul(0)
      return 'blocked';
    }
    // otmp->next_boulder: xname() says "next boulder" for every boulder after the first
    const name = xnameOf(ctx.state, ctx.defs, otmp);
    const what: Msg = firstboulder ? name : { key: 'boulder.next', params: { name } };
    firstboulder = false;
    ctx.interrupt(); // nomul(0)

    // using m<dir> towards an adjacent boulder steps over/onto it if poly'd into a giant or
    // squeezes under/beside it if small/light enough but is a no-op in other circumstances
    if (nopick) {
      if (heroBlind(ctx.defs, ctx.state)) feelObjects(ctx, level, sx, sy); // feel_location()
      const loco = uLocomotion(ctx);
      if (uThrowsRocks(ctx)) {
        // step to boulder's spot without pushing it; might be levitating or flying
        ctx.emit({ type: 'msg', key: `boulder.step_over${loco ? `_${loco}` : ''}` });
        sokobanGuilt(ctx);
        return 'moved';
      }
      if (couldMoveOntoBoulder(ctx, sx, sy)) {
        ctx.emit({
          type: 'msg',
          key: flying(ctx) ? 'boulder.squeeze_over' : 'boulder.squeeze_against',
        });
        sokobanGuilt(ctx);
        return 'moved';
      }
      // (C uses a move when this taught her of the boulder: here she already knew of it)
      ctx.emit({ type: 'msg', key: 'boulder.in_your_way' });
      return 'blocked';
    }

    // "You don't have enough leverage to push the boulder." (no squeezing past it either)
    if (levitating(ctx)) {
      if (heroBlind(ctx.defs, ctx.state)) feelObjects(ctx, level, sx, sy); // feel_location()
      ctx.emit({ type: 'msg', key: 'boulder.no_leverage', params: { what } });
      return 'blocked';
    }
    // "You're too small to push that boulder." (then squeezes onto it)
    const form = heroForm(ctx);
    if (form && verysmall(form) && !uSteed(ctx.state)) {
      if (heroBlind(ctx.defs, ctx.state)) feelObjects(ctx, level, sx, sy);
      ctx.emit({ type: 'msg', key: 'boulder.too_small', params: { what } });
      return cannotPush(ctx, otmp, sx, sy, nopick);
    }

    const t = inBounds(level, rx, ry) ? (level.cells[cellIndex(level, rx, ry)] ?? 0) : -1;
    const tdef = t < 0 ? null : ctx.defs.terrain(level.palette[t] ?? T.stone);
    // IS_OBSTRUCTED(): rock, walls, secret doors and corridors (no iron bars exist)
    const obstructed = !tdef || (!tdef.passable && tdef.door === undefined);
    // no diagonal push into a doorway that holds a door (doorless_door() is a doorway or a
    // broken door: no intactDoor)
    const diagonalDoor = dx !== 0 && dy !== 0 && rules.intactDoor[t] === true;
    if (obstructed || diagonalDoor || boulderAt(ctx, level.id, rx, ry)) {
      cannotPushMsg(ctx, what);
      return cannotPush(ctx, otmp, sx, sy, nopick);
    }
    // "KMH -- Sokoban doesn't let you push boulders diagonally"
    if (isSokoban(level) && dx !== 0 && dy !== 0) {
      if (heroBlind(ctx.defs, ctx.state)) feelObjects(ctx, level, sx, sy);
      ctx.emit({
        type: 'msg',
        key: 'boulder.wont_roll_diagonally',
        params: { what, surface: surfaceKey(level, sx, sy) },
      });
      return cannotPush(ctx, otmp, sx, sy, nopick);
    }
    if (reviveNasty(ctx, level, rx, ry, 'boulder.sense_movement')) return 'blocked';
    const ttmp = trapAt(level, rx, ry);
    const costly = costlySpot(ctx, sx, sy);
    const mtmp = monsterAt(ctx, level, rx, ry);
    // a monster there blocks the boulder, unless it is trapped in a pit there (the boulder falls
    // in on it); no noncorporeal monster exists
    if (mtmp && !(isMtrapped(ctx, mtmp.id) && ttmp && isPit(ttmp.def))) {
      // deliver_part1: the monster was seen, or heard
      let part1 = true;
      if (canSpotMon(ctx, mtmp)) {
        ctx.emit({
          type: 'msg',
          key: 'boulder.mon_other_side',
          params: { mon: monNam(ctx, mtmp) },
        });
      } else {
        youHear(ctx, 'boulder.hear_monster', { what });
        part1 = !deaf(ctx.state);
        mapInvisible(ctx, rx, ry);
      }
      // flags.verbose: "Perhaps that's why you cannot move it." ("why your pony cannot"), or
      // for a deaf hero who learned nothing "You cannot move the boulder."
      const steed = uSteed(ctx.state);
      if (steed)
        ctx.emit({
          type: 'msg',
          key: part1 ? 'boulder.perhaps_steed' : 'boulder.steed_cannot_move',
          params: { mon: yMonnam(ctx, steed), what },
        });
      else
        ctx.emit({
          type: 'msg',
          key: part1 ? 'boulder.perhaps' : 'boulder.cannot_move',
          params: { what },
        });
      return cannotPush(ctx, otmp, sx, sy, nopick);
    }
    if (rules.closedDoor[t]) {
      cannotPushMsg(ctx, what);
      return cannotPush(ctx, otmp, sx, sy, nopick);
    }
    // at this point the boulder should be able to move: rumbling disturbs buried zombies
    disturbBuriedZombies(ctx, sx, sy);
    if (boulderHitsPool(ctx, otmp, rx, ry, true)) continue;
    if (ttmp && ttmp.def === TRAP.landmine && landminePush?.(ctx, ttmp, otmp, what)) {
      // the blast breaks the boulder apart or scatters it (into the new pit: fill_pit())
      return boulderAt(ctx, level.id, sx, sy) ? 'blocked' : 'moved';
    }
    if (ttmp && isPit(ttmp.def)) {
      // the boulder falls into the pit; the other boulders stay where they are. "vision kludge
      // to get messages right": the pit counts as seen unless the hero is blind
      // (flooreffects() always fills a pit, so C's place_object() fallback never runs)
      boulderFlooreffects(ctx, otmp, rx, ry, 'fall', true);
      return boulderAt(ctx, level.id, sx, sy) ? 'blocked' : 'moved';
    }
    if (ttmp && (ttmp.def === TRAP.hole || ttmp.def === TRAP.trapdoor)) {
      // the boulder plugs the hole; the other boulders stay where they are
      const trapdoor = ttmp.def === TRAP.trapdoor;
      if (heroBlind(ctx.defs, ctx.state))
        ctx.emit({ type: 'msg', key: 'boulder.kerplunk', params: { what } });
      else
        ctx.emit({
          type: 'msg',
          key: trapdoor ? 'boulder.plugs_trapdoor' : 'boulder.plugs_hole',
          params: { what, surface: surfaceKey(level, rx, ry) },
        });
      ctx.removeTrap(level.id, { x: rx, y: ry }); // deltrap()
      maybeFinishSokoban(ctx, level.id);
      ctx.remove(otmp.id); // useupf(otmp, 1L)
      buryObjs(ctx, rx, ry);
      return boulderAt(ctx, level.id, sx, sy) ? 'blocked' : 'moved';
    }
    if (ttmp && ttmp.def === TRAP.rolling && rollingPush) {
      // the boulder continues until it reaches one of the trap's launch spots or the edge
      rollingPush(ctx, ttmp, { x: sx, y: sy }, dx, dy, what);
      return boulderAt(ctx, level.id, sx, sy) ? 'blocked' : 'moved';
    }
    if (ttmp && (ttmp.def === TRAP.tele || ttmp.def === TRAP.levelTele)) {
      // a level teleporter picks the current level 20% of the time (always in a single-level
      // branch or the endgame): it does not work, and the boulder is pushed onto it
      let dest: string | null = null;
      if (ttmp.def === TRAP.levelTele) {
        const newlev = randomTeleportLevel(ctx, level);
        if (newlev !== level.depth) dest = levelIdFor(ctx.state, levelAtDepth(ctx, level, newlev)); // get_level()
      }
      if (ttmp.def === TRAP.tele || dest !== null) {
        rockDisappearMsg(ctx, what);
        if (dest === null) rloco(ctx, otmp);
        else {
          // add_to_migration() with MIGR_RANDOM: it lies at a random spot of that level when she
          // gets there (objmigrate.ts)
          if (costly) stolenValue(ctx, otmp, rx, ry, !ttmp.seen, false);
          migrateObj(ctx, otmp, dest, 'random');
        }
        seetrap(ttmp);
        return boulderAt(ctx, level.id, sx, sy) ? 'blocked' : 'moved';
      }
    }
    // other traps do not affect a boulder
    dopush(ctx, level, otmp, what, { x: sx, y: sy }, { x: rx, y: ry }, costly);
  }
  return 'moved';
}
