// Pushing boulders. ref: src/hack.c moverock(), moverock_core(), dopush(), cannot_push(),
// cannot_push_msg(), could_move_onto_boulder()
//
// Ported subset: the hero is a human on foot, floating or riding (her steed pushes: "Your pony
// moves the boulder."; no very small or giant forms, Passes_walls, the `m` prefix or tunneling),
// there are no iron bars or buried zombies (a rolling boulder trap rolls the boulder away:
// rollboulder.ts; a land mine goes off: landmine.ts; a teleporter sends it to a random spot, a
// level teleporter to another level: objmigrate.ts). A shop's boulder pushed to his door or free
// spot goes on her bill, back in comes off it, out of the shop is stolen (m29 step 4). In
// Sokoban a boulder does not roll diagonally and squeezing past one costs Luck.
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
import { boulderAt, feelObjects, rememberedBoulder } from './boulder';
import { boulderFlooreffects, boulderHitsPool } from './flooreffects';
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
import { isMtrapped, isPit, levitating } from './trapstate';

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

/**
 * Whether the hero can move onto a square holding boulders: only on foot, carrying almost
 * nothing. ref: src/hack.c could_move_onto_boulder() (no Passes_walls, giant or tiny forms)
 */
export const couldMoveOntoBoulder = (ctx: Ctx): boolean =>
  // can't when riding
  uSteed(ctx.state) === null && squeezeablyLightInvent(ctx);

/**
 * Rushing and running (not the Shift run) stop in front of a boulder the hero cannot squeeze
 * onto, unless she is blind or hallucinating; travel too. Nothing is said without mention_walls.
 * ref: src/hack.c test_move() `context.run >= 2 && !(Blind || Hallucination) &&
 * !could_move_onto_boulder()`
 */
export function boulderStops(ctx: Ctx, run: number, to: Pos): boolean {
  const hero = getPlayer(ctx.state);
  return (
    run >= 2 &&
    boulderAt(ctx, ctx.state.currentLevel, to.x, to.y) !== null &&
    !heroBlind(ctx.defs, ctx.state) &&
    !hasProp(hero, P.HALLUC) &&
    !couldMoveOntoBoulder(ctx)
  );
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
 * The push failed: the hero squeezes onto the boulder's square if she carries almost nothing
 * ('moved'; cheating in Sokoban), else she stays ('blocked'). ref: src/hack.c cannot_push()
 * (no giant forms)
 */
function cannotPush(ctx: Ctx): 'moved' | 'blocked' {
  if (couldMoveOntoBoulder(ctx)) {
    ctx.emit({ type: 'msg', key: 'boulder.squeeze' });
    sokobanGuilt(ctx);
    return 'moved';
  }
  return 'blocked';
}

/**
 * Moves the boulder from (sx, sy) to (rx, ry), with "With great effort you move the boulder."
 * unless the hero has kept pushing this same boulder: the message comes for a different boulder
 * than the last one pushed, or after 2 turns without pushing it; riding, "Your pony moves the
 * boulder." and no Strength exercise. A shop's boulder (`costly`: it lay on a costly spot) pushed
 * off the shop floor (to the door or his free spot) goes on her bill; an unpaid one pushed back
 * onto it comes off; an unpaid one fully out of the shop is stolen. ref: src/hack.c dopush()
 * (easypush only applies while polymorphed, when exercise() does nothing)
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
    if (givemesg) ctx.emit({ type: 'msg', key: 'boulder.push', params: { what } });
    exercise(ctx, 'str', true);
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
 * returning FALSE. ref: src/hack.c moverock(), moverock_core()
 */
export function moverock(ctx: Ctx, dir: Dir): 'moved' | 'blocked' {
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

    // "You don't have enough leverage to push the boulder." (no squeezing past it either)
    if (levitating(ctx)) {
      if (heroBlind(ctx.defs, ctx.state)) feelObjects(ctx, level, sx, sy); // feel_location()
      ctx.emit({ type: 'msg', key: 'boulder.no_leverage', params: { what } });
      return 'blocked';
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
      return cannotPush(ctx);
    }
    // "KMH -- Sokoban doesn't let you push boulders diagonally"
    if (isSokoban(level) && dx !== 0 && dy !== 0) {
      if (heroBlind(ctx.defs, ctx.state)) feelObjects(ctx, level, sx, sy);
      ctx.emit({
        type: 'msg',
        key: 'boulder.wont_roll_diagonally',
        params: { what, surface: surfaceKey(level, sx, sy) },
      });
      return cannotPush(ctx);
    }
    if (reviveNasty(ctx, level, rx, ry, 'boulder.sense_movement')) return 'blocked';
    const ttmp = trapAt(level, rx, ry);
    const costly = costlySpot(ctx, sx, sy);
    const mtmp = monsterAt(ctx, level, rx, ry);
    // a monster there blocks the boulder, unless it is trapped in a pit there (the boulder falls
    // in on it); no noncorporeal monster exists
    if (mtmp && !(isMtrapped(ctx, mtmp.id) && ttmp && isPit(ttmp.def))) {
      if (canSpotMon(ctx, mtmp)) {
        ctx.emit({
          type: 'msg',
          key: 'boulder.mon_other_side',
          params: { mon: monNam(ctx, mtmp) },
        });
      } else {
        ctx.emit({ type: 'msg', key: 'boulder.hear_monster', params: { what } });
        mapInvisible(ctx, rx, ry);
      }
      // flags.verbose: "Perhaps that's why you cannot move it." ("why your pony cannot";
      // deliver_part1 is always set: the monster was seen, or heard as the hero is never Deaf)
      const steed = uSteed(ctx.state);
      if (steed)
        ctx.emit({
          type: 'msg',
          key: 'boulder.perhaps_steed',
          params: { mon: yMonnam(ctx, steed) },
        });
      else ctx.emit({ type: 'msg', key: 'boulder.perhaps' });
      return cannotPush(ctx);
    }
    if (rules.closedDoor[t]) {
      cannotPushMsg(ctx, what);
      return cannotPush(ctx);
    }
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
      ctx.remove(otmp.id); // useupf(otmp, 1L); nothing is buried here (bury_objs())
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
          migrateObj(ctx, otmp, dest);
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
