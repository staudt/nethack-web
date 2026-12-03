import { slipperyIceFumbling } from './fumble';
import { exerciseSteed, stucksteed } from './steedmove';
import { dismountSteed, riding, setUmoved } from './steedstate';
import { checkLeashFrom, nextToU } from './leashstate';
import { uinwater } from './uinwater';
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
  inventoryOf,
  type ActionDef,
  type DefId,
  type Offer,
  type Ctx,
  type ModApi,
  type Dir,
  type Entity,
  type Level,
  type LevelId,
  type Msg,
  type PlayerAction,
  type Pos,
  type TerrainDef,
  rnl,
  trapAt,
  reindex,
} from '@nh/core';
import { isPool, mInAir, monLiquidOk } from './liquid';
import { mApType, seemimic } from './mimicstate';
import { stumbleOntoMimic } from './mimic';
import { heroAttack, monsterIdAt } from './combat';
import { escapeFromStickyMon, impairedDir, ustuck } from './hackmove';
import { airTurbulence, maybeAdjustHeroBubble, waterTurbulence } from './bubbles';
import { digests, engulfingU, isSwallowed, uswallow } from './engulfstate';
import { lookHere } from './itemactions';
import { maybeSmudgeEngr } from './engr';
import { askReallyAttack, attackChecksUnseen, bloodthirsty, needsAttackConfirm } from './peaceful';
import { artiOf, uWieldArt } from './artistate';
import { mapInvisible, markedUnseen, unmapInvisible } from './invis';
import { monflee } from './monflee';
import { clearWaitMask, isFrozen, setStoredMux, storedMux } from './mstate';
import { canSpotMon, monNam, sensemon } from './perception';
import { hidesUnder, isHider, isUndetected, setUndetected } from './hidestate';
import { ceilingKey } from './read';
import { hardHelmet } from './material';
import { findAc } from './stats';
import { mdamageu } from './mhitu';
import { mnextoPos } from './generation';
import { dealWithOvercrowding } from './overcrowd';
import { heroPostmoveEffect } from './gascloud';
import { wormCross } from './worm';
import { mAt } from './wormstate';
import { epriOf } from './epri';
import { eshkOf } from './eshk';
import { P, hasProp, maybeHalfPhys, protFromShapeChangers, wornIn } from './props';
import { losehp } from './hp';
import { selftouch } from './stonetouch';
import { T, isSdoorId, setTerrain, surfaceKey, terrainIdAt } from './terrain';
import { cvtSdoorToDoor, isWaterLevel } from './levelflags';
import { isPick } from './mdig';
import { questDescentBlocked } from './questgate';
import { isLadder, ladderArrival } from './ladder';
import { markStairsTraversed, noteStairsArrival } from './stairs';
import { luckOf } from './luck';
import { meating } from './dog';
import { goodposMon } from './teleport';
import { minliquid } from './minliquid';
import {
  TRAP,
  climbPit,
  findTrapAt,
  intoTrap,
  mintrap,
  plunge,
  seenHoleHere,
  spotTrap,
  trapToConfirm,
  trapmove,
} from './trap';
import {
  flying,
  isMtrapped,
  isPit,
  levitating,
  setMtrapped,
  uInPit,
  uLocomotion,
  utrap,
} from './trapstate';
import {
  endLevitationAtWill,
  floatingAbove,
  levitationEndsAtWill,
  resumeLevitation,
  sinkSpot,
} from './levitation';
import { HERE } from './priority';
import { checkSpecialRoom } from './rooms';
import { BOULDER, boulderAt, feelObjects, rememberedBoulder, sokobanBoulder } from './boulder';
import { STATUE, rememberedStatue, statueAt } from './statuestate';
import { isSokoban } from './sokoban';
import { couldMoveOntoBoulder, moverock } from './moverock';
import { invWeight, nearCapacity, weightCap } from './stats';
import { enterEndgame } from './endgame';
import { recbranchMapseen } from './mapseen';
import { escapeDungeon } from './endstate';
import { mysteriousForce } from './mysteryforce';
import { closedDoorMove, doopenIndir } from './door';
import { fightWeb } from './web';
import { nohands, verysmall } from './mondata';
import { heroForm, uPassesWalls, uThrowsRocks } from './upoly';
import { heroStealthy } from './stealth';
import { disturbBuriedZombies } from './zombify';
import { currMonLoad } from './mongear';
import { pooleffects, swimMoveDanger } from './drown';
import { VIBRATING_SQUARE, invocationMessage } from './invocation';
import { askGehennomGate, enterGehennomGate } from './gehennom';
import { exercise } from './exercise';
import { regDamg, visibleRegionAt } from './region';
import { OPT, optBool, paranoid } from './opt';
import {
  countGoesOn,
  countInterrupted,
  safeWaitReason,
  safeWaitRefuses,
  type NullCmd,
} from './donull';
import { paranoidQuery } from './paranoid';
import {
  ballWelded,
  ballreleaseLate,
  bcUnplaced,
  dragDownLate,
  punished,
  type DragResult,
} from './ballstate';
import { dragBall, moveBc, setDragSpoteffects } from './drag';
import { placebc, unplacebc } from './ball';
import { nomul } from './nomul';

/** The `_float`/`_fly` suffix of a u_locomotion() message, '' when she steps. */
const uLoco = (ctx: Ctx): string => {
  const l = uLocomotion(ctx);
  return l ? `_${l}` : '';
};

function playerAt(ctx: Ctx): Pos {
  const pos = getPlayer(ctx.state).c.pos;
  if (!pos) throw new Error('Player has no position');
  return { x: pos.x, y: pos.y };
}

/** The direction from `from` to an adjacent cell, or null if not adjacent (or the same cell). */
function dirTo(from: Pos, to: Pos): Dir | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.max(Math.abs(dx), Math.abs(dy)) !== 1) return null;
  return DIR_LIST.find((d) => DIRS[d].x === dx && DIRS[d].y === dy) ?? null;
}

/**
 * A monster the hero won't attack by walking into it: with safe_pet on, peaceful (pets are too),
 * seen, and she is not confused, hallucinating or stunned. ref: include/display.h is_safemon()
 */
export function isSafemon(ctx: Ctx, mon: Entity): boolean {
  const hero = getPlayer(ctx.state);
  return (
    optBool(ctx, OPT.safePet) &&
    mon.c.monster?.peaceful === true &&
    canSpotMon(ctx, mon) &&
    !hasProp(hero, P.CONFUSION) &&
    !hasProp(hero, P.HALLUC) &&
    !hasProp(hero, P.STUNNED)
  );
}

/**
 * The hero moves (or swings a pick) into a monster. A safemon is not attacked: 1 time in 7 it is
 * in the way ("You stop.  Your little dog is in the way!", a pet flees), one that cannot move
 * "doesn't seem to move!", otherwise null (the caller goes on: swapping places, digging). Any
 * other monster is attacked, after "Really attack?" for a peaceful one in view (answered by
 * `handler` with `{ victim }`). Returns the energy used.
 * ref: src/uhitm.c do_attack(), attack_checks()
 */
export function doAttack(ctx: Ctx, vmon: Entity, handler: DefId, hit?: Pos): number | null {
  // Intelligent chaotic weapons (Stormbringer) want blood
  if (isSafemon(ctx, vmon) && !uWieldArt(ctx.state, 'nh:stormbringer')) {
    // ref: src/uhitm.c do_attack(): walking into a pet or peaceful monster you can see does
    // not attack it; 1 time in 7 (always when she is punished) it is in the way, and one that
    // can't move doesn't
    const tame = (vmon.c.monster?.tame ?? 0) > 0;
    const named = { mon: `@${vmon.def}` };
    if (punished(ctx.state) || ctx.rng.rn2(7) === 0) {
      if (tame) monflee(ctx, vmon.id, ctx.rng.rnd(6), false, false);
      ctx.emit({
        type: 'msg',
        key: tame ? 'dog.in_the_way' : 'dog.in_the_way_peaceful',
        params: named,
      });
      ctx.interrupt(); // end_running()
      return NORMAL_SPEED;
    }
    const vdef = ctx.defs.monster(vmon.def);
    if (
      vmon.c.monster?.asleep ||
      isFrozen(ctx, vmon.id) ||
      (vdef.speed === 0 && ctx.rng.rn2(6) !== 0)
    ) {
      ctx.emit({ type: 'msg', key: 'dog.doesnt_move', params: { mon: monNam(ctx, vmon) } });
      ctx.interrupt();
      return NORMAL_SPEED;
    }
    return null;
  }
  // ref: src/uhitm.c attack_checks(): "if you're close enough to attack, alert any waiting
  // monster"; "Wait!  There's something there you can't see!" (at bhitpos: a long worm's tail
  // square)
  clearWaitMask(ctx, vmon.id);
  const at = hit ?? vmon.c.pos;
  if (at && attackChecksUnseen(ctx, vmon, at.x, at.y)) {
    ctx.interrupt(); // domove(): nomul(0) before attacking a monster that is not safe
    return NORMAL_SPEED;
  }
  // ref: src/uhitm.c attack_checks(): "Really attack the dwarf?" for a peaceful monster in view
  if (needsAttackConfirm(ctx, vmon.id)) {
    askReallyAttack(ctx, vmon.id, handler, {
      victim: vmon.id,
      ...(at ? { at: { x: at.x, y: at.y } } : {}),
    });
    return 0;
  }
  return heroAttack(ctx, vmon.id, at, bloodthirsty(ctx, vmon.id));
}

/**
 * Nothing to fight at `to` (a forced fight, or walking into a remembered `I` with no monster
 * there): the `I` goes, and "You harmlessly attack a boulder." (the hero learns it is there:
 * map_object()), "You harmlessly attack the wall." or "You attack thin air.". Under water no
 * boulder is found, and what is not water is "nothing" ("an air bubble" on the Plane of Water):
 * she can't reach out far enough to tell the terrain. The move is spent.
 * ref: src/hack.c domove_fight_empty()
 */
function fightEmpty(ctx: Ctx, level: Level, to: Pos): number {
  const inb = inBounds(level, to.x, to.y);
  const under = uinwater(ctx);
  let boulder = inb && !under ? boulderAt(ctx, level.id, to.x, to.y) : null;
  // if a statue is displayed at the target location, the hero is attacking it
  if (inb && !under && rememberedStatue(ctx.state, level.id, cellIndex(level, to.x, to.y)))
    boulder = statueAt(ctx, level.id, to.x, to.y);
  unmapInvisible(ctx, to.x, to.y); // "about to become known empty -- remove 'I' if present"
  if (boulder) {
    feelObjects(ctx, level, to.x, to.y);
    ctx.emit({
      type: 'msg',
      key: 'fight.harmless_obj',
      // ansimpleoname(): "a boulder", "a statue" (no monster: minimal_xname())
      params: { what: { key: ctx.defs.object(boulder.def).nameKey } },
    });
    ctx.interrupt();
    return NORMAL_SPEED;
  }
  const solid =
    !inBounds(level, to.x, to.y) ||
    !cellRules(level, ctx.defs).passable[level.cells[cellIndex(level, to.x, to.y)] ?? 0];
  if (under && inb && !isPool(ctx, level, to.x, to.y)) {
    const bubble = isWaterLevel(ctx.state, level) && terrainIdAt(level, to.x, to.y) === T.air;
    ctx.emit({
      type: 'msg',
      key: solid ? 'fight.harmless_what' : 'fight.attack_what',
      params: { what: bubble ? '@fight.air_bubble' : '@fight.nothing' },
    });
  } else if (solid) {
    const id = inBounds(level, to.x, to.y)
      ? level.palette[level.cells[cellIndex(level, to.x, to.y)] ?? 0]
      : undefined;
    ctx.emit({
      type: 'msg',
      key: 'fight.harmless',
      params: { what: `@${id ? ctx.defs.terrain(id).nameKey : 'nh:stone'}` },
    });
  } else ctx.emit({ type: 'msg', key: 'fight.thin_air' });
  ctx.interrupt();
  return NORMAL_SPEED;
}

/**
 * The hero and the pet (or peaceful monster) trade squares, unless it can't fit (diagonally, or
 * onto the boulder she stands on) or a trap is in the way. ref: src/hack.c domove_swap_with_pet()
 * (no pits yet)
 */
function swapWithPet(ctx: Ctx, mon: Entity, from: Pos, to: Pos, dir: Dir): number {
  const tame = (mon.c.monster?.tame ?? 0) > 0;
  const def = ctx.defs.monster(mon.def);
  const hero = getPlayer(ctx.state);
  const level = getLevel(ctx.state);
  const rules = cellRules(level, ctx.defs);
  const diagonal = DIRS[dir].x !== 0 && DIRS[dir].y !== 0;
  const badRock = (x: number, y: number): boolean => {
    if (!inBounds(level, x, y)) return true;
    if (sokobanBoulder(ctx, level, x, y)) return true; // bad_rock(): Sokoban boulders
    const t = level.cells[cellIndex(level, x, y)] ?? 0;
    return !rules.passable[t] && !rules.closedDoor[t];
  };
  const stop = (key: string): number => {
    ctx.emit({ type: 'msg', key, params: { mon: `@${mon.def}` } });
    ctx.interrupt(); // nomul(0)
    return 0; // didn't move after all
  };
  if (diagonal && def.id === 'nh:grid_bug') return stop('dog.cant_diagonal');
  // can't swap places when pet won't fit there with the boulder (she stands on one as a giant,
  // a tiny or wall-walking form, or squeezed there)
  if (
    boulderAt(ctx, level.id, from.x, from.y) &&
    !(
      verysmall(def) &&
      (inventoryOf(ctx.state, mon.id).length === 0 || currMonLoad(ctx, mon.id) <= 600)
    )
  )
    return stop('dog.wont_fit_spot');
  if (
    diagonal &&
    badRock(to.x, from.y) &&
    badRock(from.x, to.y) &&
    (def.size === 'large' || def.size === 'huge' || def.size === 'gigantic')
  )
    return stop('dog.wont_fit');
  // ref: domove_swap_with_pet(): a peaceful monster caught in a trap can't move out of it, and
  // won't be displaced onto a trapped square
  const trapped = isMtrapped(ctx, mon.id) ? trapAt(level, to.x, to.y) : undefined;
  if (!trapped) setMtrapped(ctx, mon.id, false);
  else {
    const named = { mon: `@${mon.def}`, trap: `@${trapped.def}` };
    const key = trapped.seen ? 'dog.cant_move_out' : 'dog.cant_move_out_an';
    trapped.seen = true; // feeltrap()
    ctx.emit({ type: 'msg', key, params: named });
    ctx.interrupt();
    return 0;
  }
  // ref: domove_swap_with_pet(): a peaceful monster won't be displaced into water or lava it
  // can't take (goodpos()) or onto a trapped square, and temple priests and shopkeepers not at
  // all (mundisplaceable())
  const undisplaceable = epriOf(ctx, mon.id) !== null || eshkOf(ctx, mon.id) !== null;
  if (
    !monLiquidOk(ctx, level, from.x, from.y, def, mInAir(ctx, mon)) ||
    trapAt(level, from.x, from.y) ||
    undisplaceable
  ) {
    if (tame) return stop('dog.doesnt_want_swap');
    ctx.emit({
      type: 'msg',
      key: 'dog.doesnt_want_swap_peaceful',
      params: { mon: monNam(ctx, mon) },
    });
    ctx.interrupt(); // nomul(0)
    return 0;
  }
  const mp = mon.c.pos;
  const hp = hero.c.pos;
  if (!mp || !hp) return 0;
  mp.x = from.x;
  mp.y = from.y;
  hp.x = to.x;
  hp.y = to.y;
  reindex(ctx.state, mon);
  reindex(ctx.state, hero);
  ctx.emit({ type: 'moved', id: hero.id, from, to });
  ctx.emit({ type: 'moved', id: mon.id, from: to, to: from });
  heroPostmoveEffect(ctx, from); // ref: domove_core(): m_postmove_effect(&gy.youmonst)
  ctx.emit({
    type: 'msg',
    key: tame ? 'dog.swap' : 'dog.swap_peaceful',
    params: { mon: `@${mon.def}` },
  });
  heroTread(ctx, to);
  checkLeashFrom(ctx, from.x, from.y); // ref: domove_core(): check_leash(u.ux0, u.uy0)
  invocationMessage(ctx); // ref: domove_core(): invocation_message() before spoteffects()
  putBackBc(ctx); // ref: domove_core(): `if (Punished) move_bc(0, ...)` before spoteffects()
  // ref: src/hack.c spoteffects(): pooleffects() first, then the room, the things, the trap
  if (pooleffects(ctx, true, from) || ctx.state.gameOver) return NORMAL_SPEED;
  checkSpecialRoom(ctx, false, from);
  sinkSpot(ctx);
  if (ctx.state.gameOver) return NORMAL_SPEED;
  lookHere(ctx);
  spotTrap(ctx);
  return NORMAL_SPEED;
}

/**
 * While swallowed every move attacks the engulfer (no stun or confusion roll, no escape roll);
 * null when she is not swallowed. ref: src/hack.c domove_core(): `if (u.uswallow) { u.dx = u.dy
 * = 0; x = u.ustuck->mx, y = u.ustuck->my; mtmp = u.ustuck; }` then do_attack()
 */
function attackEngulfer(ctx: Ctx): number | null {
  const sw = uswallow(ctx);
  const mon = sw ? ctx.state.entities[String(sw.mon)] : undefined;
  if (!mon) return null;
  const cost = doAttack(ctx, mon, 'nh:move') ?? heroAttack(ctx, mon.id);
  ctx.interrupt(); // no running or travelling on inside it
  return cost;
}

/**
 * The hero cannot take the stairs while held or swallowed: "You are engulfed, and cannot go
 * down." (the move is spent). ref: src/do.c u_stuck_cannot_go() (no sticky hero: no polymorph)
 */
function uStuckCannotGo(ctx: Ctx, updn: 'up' | 'down'): boolean {
  const id = ustuck(ctx);
  if (id === null) return false;
  const mon = ctx.state.entities[String(id)];
  const sw = uswallow(ctx);
  ctx.emit({
    type: 'msg',
    key: 'stairs.stuck',
    params: {
      how: {
        key: !sw
          ? 'stairs.stuck.held'
          : mon && digests(ctx.defs.monster(mon.def))
            ? 'stairs.stuck.swallowed'
            : 'stairs.stuck.engulfed',
      },
      dir: { key: `stairs.stuck.${updn}` },
    },
  });
  return true;
}

/**
 * Fight: attack whatever is in that direction, even a pet or a peaceful monster (still asking
 * "Really attack?" for a peaceful one), or a seen web there (cut or punch through it).
 * ref: src/cmd.c the F prefix (context.forcefight), src/hack.c domove_fight_web(),
 * domove_fight_empty()
 */
const fight: ActionDef = {
  id: 'nh:fight',
  labelKey: 'action.nh:fight',
  handles: 'mod',
  offer(ctx, target) {
    // swallowed: her own square offers to attack the engulfer (any direction does)
    const sw = uswallow(ctx);
    if (sw) {
      const mon = ctx.state.entities[String(sw.mon)];
      return target.kind === 'self' && mon
        ? [
            {
              action: { type: 'mod', action: 'nh:fight', args: { dir: 'n' } },
              labelKey: 'action.attack',
              params: { target: `@${mon.def}` },
              priority: HERE,
            },
          ]
        : [];
    }
    if (target.kind !== 'cell') return [];
    const dir = dirTo(playerAt(ctx), target.pos);
    if (!dir) return [];
    const seen = ctx.query.describe(target.pos).entities.find((e) => ctx.defs.isMonster(e.def));
    // a remembered, unseen monster: fight it (walking into the `I` does the same)
    if (!seen && markedUnseen(ctx, target.pos.x, target.pos.y))
      return [
        {
          action: { type: 'mod', action: 'nh:fight', args: { dir } },
          labelKey: 'action.nh:fight',
          params: { target: '@pronoun.it' },
        },
      ];
    // a boulder the hero knows of: "You harmlessly attack a boulder." (walking pushes it); a
    // statue: "You harmlessly attack a statue." (walking steps onto it)
    const lvl = getLevel(ctx.state);
    const statueShown =
      inBounds(lvl, target.pos.x, target.pos.y) &&
      rememberedStatue(ctx.state, lvl.id, cellIndex(lvl, target.pos.x, target.pos.y));
    if (!seen && (statueShown || rememberedBoulder(ctx, lvl, target.pos.x, target.pos.y)))
      return [
        {
          action: { type: 'mod', action: 'nh:fight', args: { dir } },
          labelKey: 'action.nh:fight',
          params: { target: `@${statueShown ? STATUE : BOULDER}` },
        },
      ];
    // a seen web: cut through it (walking would step into it)
    const web = seen ? undefined : trapAt(getLevel(ctx.state), target.pos.x, target.pos.y);
    if (web?.def === TRAP.web && web.seen)
      return [
        {
          action: { type: 'mod', action: 'nh:fight', args: { dir } },
          labelKey: 'action.nh:fight',
          params: { target: `@${TRAP.web}` },
        },
      ];
    if (!seen) return [];
    const mon = ctx.state.entities[String(seen.id)];
    // only worth a separate entry where walking would not attack
    if (!mon || !isSafemon(ctx, mon)) return [];
    return [
      {
        action: { type: 'mod', action: 'nh:fight', args: { dir } },
        labelKey: 'action.nh:fight',
        params: { target: `@${seen.def}` },
      },
    ];
  },
  perform(ctx, action) {
    const raw = action.type === 'mod' ? (action.args as { dir?: unknown } | undefined)?.dir : null;
    const want = DIR_LIST.find((d) => d === raw);
    if (!want) return 0;
    const swallowed = attackEngulfer(ctx);
    if (swallowed !== null) return swallowed;
    if (airTurbulence(ctx)) return NORMAL_SPEED;
    slipperyIceFumbling(ctx); // check slippery ice
    const want2 = impairedDir(ctx, want);
    if (want2 === null) return NORMAL_SPEED;
    // turbulence might alter your actual destination
    const dir = waterTurbulence(ctx, want2, DIRS[want2]);
    if (dir === null) return NORMAL_SPEED;
    const from = playerAt(ctx);
    const to = { x: from.x + DIRS[dir].x, y: from.y + DIRS[dir].y };
    const level = getLevel(ctx.state);
    const victim = monsterIdAt(ctx, to, level.id);
    if (victim === null) {
      // ref: domove_fight_web()
      if (fightWeb(ctx, level, to.x, to.y)) {
        ctx.interrupt();
        return NORMAL_SPEED;
      }
      return fightEmpty(ctx, level, to);
    }
    if (needsAttackConfirm(ctx, victim)) {
      askReallyAttack(ctx, victim, 'nh:move', { victim, at: { x: to.x, y: to.y } });
      return 0;
    }
    // ref: src/mon.c wakeup(): a forced fight brings a hiding monster out
    setUndetected(ctx, victim, false);
    const cost = heroAttack(ctx, victim, to, bloodthirsty(ctx, victim));
    // ref: src/uhitm.c do_attack() atk_done: a forced fight at a monster she can't spot that
    // lives on leaves the `I` where she struck
    const vmon = ctx.state.entities[String(victim)];
    if (
      vmon?.c.monster &&
      !canSpotMon(ctx, vmon) &&
      !markedUnseen(ctx, to.x, to.y) &&
      !engulfingU(ctx, victim)
    )
      mapInvisible(ctx, to.x, to.y);
    return cost;
  },
};

const move: ActionDef = {
  id: 'nh:move',
  labelKey: 'action.move',
  handles: 'move',
  offer(ctx, target) {
    if (target.kind !== 'cell' || isSwallowed(ctx)) return [];
    const from = playerAt(ctx);
    const dir = dirTo(from, target.pos);
    if (!dir) return [];
    const level = getLevel(ctx.state);
    // A visible monster there turns the move into an attack (allowed diagonally through doors),
    // or a swap of places with a pet or peaceful monster (is_safemon); `nh:fight` offers the
    // attack on those.
    const seen = ctx.query.describe(target.pos).entities.find((e) => ctx.defs.isMonster(e.def));
    if (seen) {
      const mon = ctx.state.entities[String(seen.id)];
      return [
        {
          action: { type: 'move', dir },
          labelKey:
            mon && isSafemon(ctx, mon) && !uWieldArt(ctx.state, 'nh:stormbringer')
              ? 'action.swap'
              : 'action.attack',
          params: { target: `@${seen.def}` },
        },
      ];
    }
    // walking into a remembered `I` fights it: `nh:fight` offers that
    if (markedUnseen(ctx, target.pos.x, target.pos.y)) return [];
    // a door the hero knows gets `nh:open` (and kick) instead, so a tap never bumps into it
    // unasked; one she doesn't know (blind) she walks into, which opens it
    const check = checkStep(level, cellRules(level, ctx.defs), from, dir);
    const known = ctx.query.describe(target.pos).terrain === T.door_closed;
    if (!check.ok && (check.reason !== 'closedDoor' || known)) return [];
    // walking into a boulder the hero knows of pushes it
    const offer: Offer = rememberedBoulder(ctx, level, target.pos.x, target.pos.y)
      ? { action: { type: 'move', dir }, labelKey: 'action.push' }
      : { action: { type: 'move', dir }, labelKey: 'action.move', params: { dir: `@dir.${dir}` } };
    return [offer];
  },
  perform(ctx, action: PlayerAction) {
    if (action.type !== 'move') throw new Error('nh:move can only perform move actions');
    return domove(ctx, action.dir, false);
  },
  // The answer to "Really attack?" (yes attacks), "Really step onto that trap?" or "Really step
  // into the water?" (yes steps); anything else costs nothing (context.move = 0).
  answer(ctx, value, raw) {
    const data = raw as {
      victim?: unknown;
      trapDir?: unknown;
      at?: unknown;
      region?: unknown;
    } | null;
    if (value !== true) return 0;
    const trapDir = DIR_LIST.find((d) => d === data?.trapDir);
    // after the cloud's question, the trap's and the water's may still come
    if (trapDir) return walk(ctx, trapDir, data?.region === true ? 'region' : true);
    const victim = data?.victim;
    if (typeof victim !== 'number') return 0;
    if (!ctx.state.entities[String(victim)]?.c.monster) return 0;
    const at = data?.at as { x?: unknown; y?: unknown } | undefined;
    const hit =
      at && typeof at.x === 'number' && typeof at.y === 'number' ? { x: at.x, y: at.y } : undefined;
    return heroAttack(ctx, victim, hit);
  },
};

/**
 * Moving with the `m` prefix into a monster she can spot (or a remembered `I`) only bumps it and
 * uses the move: a disguised mimic is stumbled onto, a peaceful one gets "Pardon me, dog.", any
 * other "You move right into the jackal."; true when that happened.
 * ref: src/hack.c domove_bump_mon()
 */
function bumpMon(ctx: Ctx, mon: Entity, to: Pos): boolean {
  if (!canSpotMon(ctx, mon) && !markedUnseen(ctx, to.x, to.y)) return false;
  if (mApType(ctx, mon.id) !== null && !protFromShapeChangers(ctx.state) && !sensemon(ctx, mon))
    stumbleOntoMimic(ctx, mon);
  else if (mon.c.monster?.peaceful && !hasProp(getPlayer(ctx.state), P.HALLUC))
    ctx.emit({ type: 'msg', key: 'move.pardon_me', params: { mon: monNam(ctx, mon) } });
  else ctx.emit({ type: 'msg', key: 'move.right_into', params: { mon: monNam(ctx, mon) } });
  ctx.interrupt();
  return true;
}

/**
 * The hero moves in direction `dir`: an attack on a monster there, else walk(). `nopick` is C's
 * `m` prefix (the "Step over" offer): a monster she spots there is only bumped, no trap, cloud
 * or water question is asked, and a boulder there is stepped over, not pushed (moverock()).
 * ref: src/hack.c domove(), domove_core()
 */
function domove(ctx: Ctx, wantDir: Dir, nopick: boolean): number {
  const player = getPlayer(ctx.state);
  const pos = player.c.pos;
  if (!pos) throw new Error('Player has no position');
  const level = getLevel(ctx.state, pos.level);
  const from = { x: pos.x, y: pos.y };
  const swallowed = attackEngulfer(ctx);
  if (swallowed !== null) return swallowed;
  // ref: src/hack.c domove_core(): air_turbulence() on the Plane of Air,
  // slippery_ice_fumbling(), impaired_movement() picks a random direction when stunned (and the
  // move is lost if none is found), water_turbulence() in water, then escape_from_sticky_mon()
  if (airTurbulence(ctx)) return NORMAL_SPEED;
  slipperyIceFumbling(ctx);
  const want = impairedDir(ctx, wantDir);
  if (want === null) return NORMAL_SPEED;
  const dir = waterTurbulence(ctx, want, DIRS[want]);
  if (dir === null) return NORMAL_SPEED;
  const d = DIRS[dir];
  const to = { x: from.x + d.x, y: from.y + d.y };
  if (inBounds(level, to.x, to.y) && escapeFromStickyMon(ctx, to)) return NORMAL_SPEED;
  // ref: src/hack.c domove(): a monster at the target is attacked before test_move() is
  // consulted, so attacks work diagonally through doorways. (domove_core's "don't attack if
  // running" check belongs to travel/run, which is a different action.)
  const victim = monsterIdAt(ctx, to, pos.level);
  const vmon = victim === null ? undefined : ctx.state.entities[String(victim)];
  // ref: domove_core(): `if (mtmp && domove_bump_mon(mtmp, glyph)) return;`
  if (nopick && vmon && bumpMon(ctx, vmon, to)) return NORMAL_SPEED;
  // ref: src/hack.c domove_attackmon_at(): "only attack if we know it's there ... or if it
  // hides_under, in which case we call do_attack() to print the Wait! message"; a ceiling
  // hider she does not sense is walked under (spoteffects() drops it on her)
  let displaceu = false;
  if (
    vmon &&
    (!isUndetected(ctx, vmon.id) || sensemon(ctx, vmon) || hidesUnder(ctx.defs.monster(vmon.def)))
  ) {
    // target monster might decide to switch places with you...
    displaceu = displacerSwaps(ctx, level, vmon, from, to);
    // if not displacing, try to attack; note that it might evade
    if (!displaceu) {
      const cost = doAttack(ctx, vmon, 'nh:move', to);
      if (cost !== null) return cost;
    }
  } else if (!vmon && markedUnseen(ctx, to.x, to.y)) {
    // ref: src/hack.c domove_fight_empty(): "remembered an 'I' && didn't use a move command"
    return fightEmpty(ctx, level, to);
  }
  // the `m` prefix asks nothing (avoid_trap_andor_region() and swim_move_danger() skip it)
  // (a displacer swap asks no trap or cloud question and needs no steed: C's `!displaceu` block)
  if (displaceu) return walk(ctx, dir, true, nopick, true);
  return nopick ? walk(ctx, dir, true, true) : walk(ctx, dir, false);
}

/**
 * The displacer beast she walks into may swap places with her instead of being attacked (half
 * the time, when it knows where she is, can move and is not eating or trapped, she is not
 * trapped, held or riding, the diagonal is not a tight squeeze or a grid bug's, and it fits on
 * her square). Where the monster thinks she is is its kept guess when it has one (C's mux/muy
 * are kept only while it cannot see her here), else her square. ref: src/hack.c
 * domove_attackmon_at() (inert until the displacer beast's row exists: m37)
 */
function displacerSwaps(ctx: Ctx, level: Level, mon: Entity, from: Pos, to: Pos): boolean {
  if (mon.def !== 'nh:displacer_beast' || ctx.rng.rn2(2)) return false;
  const mux = storedMux(ctx, mon.id) ?? from;
  const diagonal = to.x !== from.x && to.y !== from.y;
  return (
    mux.x === from.x &&
    mux.y === from.y &&
    !(mon.c.monster?.asleep ?? false) &&
    !isFrozen(ctx, mon.id) && // !helpless(mtmp)
    meating(ctx, mon.id) === 0 &&
    !isMtrapped(ctx, mon.id) &&
    utrap(ctx) === null &&
    ustuck(ctx) === null &&
    !riding(ctx.state) &&
    !(
      diagonal &&
      (heroForm(ctx)?.id === 'nh:grid_bug' || // NODIAG(u.umonnum)
        (badRock(ctx, level, to.x, from.y) && badRock(ctx, level, from.x, to.y)))
    ) &&
    goodposMon(ctx, level, from.x, from.y, mon.id, true) // GP_ALLOW_U
  );
}

/**
 * The displacer beast takes her old square as she steps onto its: "The displacer beast swaps
 * places with you..." ("Something" when she noticed nothing there), then water and traps act on
 * it (she gets no credit or blame), then she arrives as on any step. ref: src/hack.c
 * domove_core() `if (displaceu)`
 */
function displacerSwap(
  ctx: Ctx,
  level: Level,
  mon: Entity,
  from: Pos,
  to: Pos,
  nopick: boolean,
): number {
  const mp = mon.c.pos;
  if (!mp) return 0;
  const noticed = canSpotMon(ctx, mon) || markedUnseen(ctx, to.x, to.y);
  mp.x = from.x;
  mp.y = from.y;
  reindex(ctx.state, mon);
  ctx.emit({ type: 'moved', id: mon.id, from: to, to: from });
  // monst still knows where hero is
  if (storedMux(ctx, mon.id)) setStoredMux(ctx, mon.id, to);
  ctx.emit({
    type: 'msg',
    key: noticed ? 'move.swaps_with_you' : 'move.something_swaps_with_you',
    ...(noticed ? { params: { mon: monNam(ctx, mon) } } : {}),
  });
  if (!canSpotMon(ctx, mon)) mapInvisible(ctx, from.x, from.y);
  // monster chose to swap places; hero doesn't get any credit or blame if something bad
  // happens to it
  if (!minliquid(ctx, mon)) mintrap(ctx, mon.id);
  return stepTo(ctx, level, from, to, nopick);
}

/**
 * The `m` prefix (C's `context.nopick`) as an action: domove() with nopick. A monster she spots
 * there is only bumped ("Pardon me, watchman." / "You move right into the jackal."), no trap,
 * cloud or water question is asked, nothing is picked up and a boulder is stepped over by a giant
 * ("You step over a boulder here."). Offered only where it differs from a plain move (Q7): a
 * peaceful or tame monster she sees ("Move into the watchman": no swap, no "Really attack?"),
 * a giant's known boulder with no monster seen ("Step over the boulder": walking into it pushes
 * it), and known objects there while autopickup is on ("Step there without picking up"). The
 * app's `m` prefix sends it for any direction. ref: src/cmd.c do_reqmenu(); src/hack.c
 * domove_core() `context.nopick`, domove_bump_mon(); src/hack.c moverock_core()
 */
const movem: ActionDef = {
  id: 'nh:movem',
  labelKey: 'action.nh:movem',
  handles: 'mod',
  offer(ctx, target) {
    if (target.kind !== 'cell' || isSwallowed(ctx)) return [];
    const from = playerAt(ctx);
    const dir = dirTo(from, target.pos);
    if (!dir) return [];
    const level = getLevel(ctx.state);
    const { x, y } = target.pos;
    const offer = (labelKey: string, params?: Offer['params']): Offer[] => [
      {
        action: { type: 'mod', action: 'nh:movem', args: { dir } },
        labelKey,
        ...(params ? { params } : {}),
      },
    ];
    const seen = ctx.query.describe(target.pos).entities.find((e) => ctx.defs.isMonster(e.def));
    if (seen) {
      const mon = ctx.state.entities[String(seen.id)];
      return mon?.c.monster?.peaceful === true && canSpotMon(ctx, mon)
        ? offer('action.nh:movem', { target: `@${seen.def}` })
        : [];
    }
    if (markedUnseen(ctx, x, y)) return [];
    if (!checkStep(level, cellRules(level, ctx.defs), from, dir).ok) return [];
    if (rememberedBoulder(ctx, level, x, y))
      return uThrowsRocks(ctx) && couldMoveOntoBoulder(ctx, x, y)
        ? offer('action.nh:stepover')
        : [];
    if (optBool(ctx, OPT.autopickup) && ctx.query.describe(target.pos).objects.length > 0)
      return offer('action.nh:movem.nopick');
    return [];
  },
  perform(ctx, action) {
    const raw = action.type === 'mod' ? (action.args as { dir?: unknown } | undefined)?.dir : null;
    const dir = DIR_LIST.find((d) => d === raw);
    return dir ? domove(ctx, dir, true) : 0;
  },
};

/**
 * The cloud at `to` she must confirm walking into ('@gascloud.kind.poison' or '.vapor'), or null:
 * not while blind, stunned, confused or hallucinating; only from outside any cloud, or from a
 * harmless one into poison gas. ref: src/hack.c avoid_trap_andor_region() (ParanoidTrap, on by
 * default; the `m` prefix and running are not told apart here)
 */
function cloudToConfirm(ctx: Ctx, level: LevelId, from: Pos, to: Pos): string | null {
  const h = getPlayer(ctx.state);
  if ([P.BLINDED, P.STUNNED, P.CONFUSION, P.HALLUC].some((p) => hasProp(h, p))) return null;
  const newreg = visibleRegionAt(ctx.state, level, to.x, to.y);
  if (!newreg) return null;
  const oldreg = visibleRegionAt(ctx.state, level, from.x, from.y);
  // if moving from one region into another, only ask for confirmation if the one potentially
  // being entered inflicts damage (poison gas) and the one being exited doesn't (vapor)
  if (oldreg && !(regDamg(newreg) > 0 && regDamg(oldreg) === 0)) return null;
  return regDamg(newreg) > 0 ? '@gascloud.kind.poison' : '@gascloud.kind.vapor';
}

/** ref: include/weight.h WT_TOOMUCH_DIAGONAL */
export const WT_TOOMUCH_DIAGONAL = 600;

/**
 * Rock or wall the hero cannot pass (IS_OBSTRUCTED(), out of the map counts too); boulders count
 * only in Sokoban. ref: src/hack.c bad_rock() for a hero who cannot tunnel
 */
export function badRock(ctx: Ctx, level: Level, x: number, y: number): boolean {
  if (!inBounds(level, x, y)) return true;
  if (sokobanBoulder(ctx, level, x, y)) return true;
  const id = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
  if (id === undefined) return true;
  const t = ctx.defs.terrain(id);
  return !t.passable && t.door === undefined;
}

/**
 * The hero steps in direction `dir` (no attack): the confirmation for a gas cloud, a seen trap or
 * known water, escaping a bear trap, swapping with a pet, then test_move(). `confirmed` is
 * 'region' once "Step into that poison gas cloud?" was answered yes, true once "Really step onto
 * that bear trap?" or "Really step into the water?" was.
 * ref: src/hack.c domove_core() avoid_trap_andor_region(), trapmove(), test_move(),
 * swim_move_danger() (asked before trapmove() here: DEVIATIONS "Water"), spoteffects()
 */
function walk(
  ctx: Ctx,
  dir: Dir,
  confirmed: boolean | 'region',
  nopick = false,
  displaceu = false,
): number {
  const player = getPlayer(ctx.state);
  const pos = player.c.pos;
  if (!pos) throw new Error('Player has no position');
  // ref: domove_core(): not attacking an animal, so we try to move: a steed asleep or paralyzed
  // will not go ("Your pony won't move!"; the move is spent)
  if (!confirmed && stucksteed(ctx, false)) {
    ctx.interrupt(); // nomul(0)
    return NORMAL_SPEED;
  }
  const level = getLevel(ctx.state, pos.level);
  const from = { x: pos.x, y: pos.y };
  const to = { x: from.x + DIRS[dir].x, y: from.y + DIRS[dir].y };
  const check = checkStep(level, cellRules(level, ctx.defs), from, dir);
  // ref: domove_core(): `if (ParanoidTrap) avoid_trap_andor_region()`, each question a
  // paranoid_query(ParanoidConfirm, ...)
  const trapBit = paranoid(ctx, 'trap');
  const yes = paranoid(ctx, 'Confirm');
  if (!confirmed && check.ok && trapBit) {
    // ref: avoid_trap_andor_region(): "treat entering a visible gas cloud region like entering a
    // trap", asked first; only into a cloud from outside one, or from vapor into poison gas
    const cloud = cloudToConfirm(ctx, pos.level, from, to);
    if (cloud) {
      paranoidQuery(
        ctx,
        yes,
        { id: 'region-confirm', key: `gascloud.confirm${uLoco(ctx)}`, params: { kind: cloud } },
        'nh:move',
        { trapDir: dir, region: true },
      );
      ctx.interrupt(); // nomul(0)
      return 0;
    }
  }
  if (confirmed !== true && check.ok) {
    const t = trapBit ? trapToConfirm(ctx, to) : null;
    if (t) {
      paranoidQuery(
        ctx,
        yes,
        {
          id: 'trap-confirm',
          // "Really float into..." while levitating (u_locomotion("step"))
          key: `${intoTrap(t.def) ? 'trap.confirm_into' : 'trap.confirm_onto'}${uLoco(ctx)}`,
          params: { trap: `@${t.def}` },
        },
        'nh:move',
        { trapDir: dir },
      );
      ctx.interrupt(); // nomul(0)
      return 0;
    }
    // ref: swim_move_danger(): with ParanoidSwim (on by default) or into a wall of liquid C
    // refuses and the `m` prefix steps in; here she is asked (as the trap question: typed with
    // ParanoidConfirm); without it she steps into water or lava
    const water = swimMoveDanger(ctx, to, paranoid(ctx, 'swim'));
    if (water) {
      paranoidQuery(
        ctx,
        yes,
        { id: 'swim-confirm', key: `liquid.confirm${uLoco(ctx)}`, params: { water: `@${water}` } },
        'nh:move',
        { trapDir: dir },
      );
      ctx.interrupt(); // nomul(0)
      return 0;
    }
  }
  // ref: domove(): `if (u.utrap) { if (!trapmove(x, y, trap)) return; }` -- the move is spent;
  // once free, reset_utrap(TRUE) "might resume levitation". The trap at the destination lets her
  // step from a pit into the next one (3.6's domove(); 3.7 passes NULL: DEVIATIONS)
  const wasLevitating = levitating(ctx);
  if (!trapmove(ctx, dir, trapAt(level, to.x, to.y))) {
    resumeLevitation(ctx, wasLevitating);
    ctx.interrupt();
    return NORMAL_SPEED;
  }
  if (check.ok) {
    // ref: src/hack.c test_move(): a diagonal squeeze between rock, walls or Sokoban boulders
    // when carrying more than 600 (cant_squeeze_thru() case 2), or at all in Sokoban (case 3;
    // the hero is never too big)
    const diagonal = DIRS[dir].x !== 0 && DIRS[dir].y !== 0;
    if (diagonal && badRock(ctx, level, from.x, to.y) && badRock(ctx, level, to.x, from.y)) {
      const amt =
        invWeight(ctx.state, ctx.defs, player.id) + weightCap(ctx.state, ctx.defs, player.id);
      const key =
        amt > WT_TOOMUCH_DIAGONAL
          ? 'move.carrying_too_much'
          : isSokoban(level)
            ? 'move.cannot_pass'
            : null;
      if (key) {
        ctx.emit({ type: 'msg', key });
        ctx.interrupt();
        return 0;
      }
    } else if (diagonal && wormCross(ctx, level.id, from.x, from.y, to.x, to.y)) {
      // ref: test_move(): "consecutive long worm segments are at <ux,y> and <x,uy>"
      const worm = mAt(ctx.state, level.id, from.x, to.y);
      if (worm)
        ctx.emit({ type: 'msg', key: 'worm.in_your_way', params: { mon: monNam(ctx, worm) } });
      ctx.interrupt();
      return 0;
    }
    // ref: test_move(): `if (sobj_at(BOULDER, x, y) && (Sokoban || !Passes_walls)) ...
    // moverock() < 0 -> return FALSE`: a boulder that won't move keeps the hero in place and
    // takes no time; a wall-walking form walks onto it outside Sokoban
    if (
      boulderAt(ctx, level.id, to.x, to.y) &&
      (isSokoban(level) || !uPassesWalls(ctx)) &&
      moverock(ctx, dir, nopick) === 'blocked'
    ) {
      ctx.interrupt();
      return 0;
    }
  }
  const victim = monsterIdAt(ctx, to, pos.level);
  const vmon = victim === null ? undefined : ctx.state.entities[String(victim)];
  // a peaceful worm's tail square: she does not trade places with it (DEVIATIONS.md "Long worms")
  const vp = vmon?.c.pos;
  if (vmon && vp && (vp.x !== to.x || vp.y !== to.y)) {
    ctx.interrupt();
    return 0;
  }
  if (check.ok) {
    // ref: domove_core(): `if (Punished) if (!drag_ball(x, y, ...)) return;` -- a refused drag
    // (too much to carry, jerked back by the ball) spends the move
    let drag: DragResult | null = null;
    if (punished(ctx.state) && !bcUnplaced(ctx.state)) {
      drag = dragBall(ctx, to.x, to.y, true);
      if (!drag) return NORMAL_SPEED;
    }
    pendingBc = drag;
    const cost = stepOnto(ctx, level, vmon, from, to, dir, nopick, displaceu);
    putBackBc(ctx); // a swap that did not happen
    // delay next move because of ball dragging; must come after we finished picking up, in
    // spoteffects() (nomul(-2), "dragging an iron ball", no message when it ends)
    if (drag?.causeDelay && !ctx.state.gameOver)
      return cost + nomul(ctx, 2, 'helpless.dragging_ball', null);
    return cost;
  }
  if (underwaterObstacle(ctx, level, to, check.reason)) return 0;
  // ref: test_move(): closed_door() is tested before the diagonal rule, so a closed door is
  // opened (or bumped) diagonally too
  if (check.reason === 'diagonalDoor') {
    const tid = terrainIdAt(level, to.x, to.y);
    const door = tid === undefined ? undefined : ctx.defs.terrain(tid).door;
    if (door === 'closed' || door === 'locked') return closedDoorMove(ctx, from, to);
  }
  switch (check.reason) {
    case 'closedDoor':
    case 'lockedDoor':
      // ref: src/hack.c test_move() closed_door(): flags.autoopen -> src/lock.c doopen_indir()
      return closedDoorMove(ctx, from, to);
    case 'blocked':
    case 'diagonalDoor': {
      const id = level.palette[level.cells[cellIndex(level, to.x, to.y)] ?? 0];
      const t = id === undefined ? undefined : ctx.defs.terrain(id);
      // ref: test_move(): autodig into rock or a wall while wielding a pick (not running, not
      // with the `m` prefix): use_pick_axe2() in that direction
      if (t && !t.passable && t.door === undefined && t.id !== T.iron_bars && !nopick) {
        const dug = autodig(ctx, dir);
        if (dug !== null) return dug;
      }
      // ref: src/hack.c domove() context.move = 0; nothing is printed without mention_walls
      if (t && optBool(ctx, OPT.mentionWalls)) mentionWall(ctx, level, from, t);
      if (id !== undefined) ctx.emit({ type: 'blocked', pos: to, terrain: id });
      return 0;
    }
    case 'bounds':
      // ref: src/hack.c move_out_of_bounds() (mention_walls)
      if (optBool(ctx, OPT.mentionWalls)) {
        let { x: dx, y: dy } = DIRS[dir];
        // only as far as possible diagonally if in very corner; otherwise just report whichever
        // of the cardinal directions has reached its limit
        if (dx && dy) {
          if (inBounds(level, from.x + dx, from.y)) dx = 0;
          else if (inBounds(level, from.x, from.y + dy)) dy = 0;
        }
        const d = DIR_LIST.find((k) => DIRS[k].x === dx && DIRS[k].y === dy) ?? dir;
        ctx.emit({ type: 'msg', key: 'move.as_far_as_possible', params: { dir: `@dir.${d}` } });
      }
      ctx.interrupt(); // nomul(0)
      return 0;
  }
}

/**
 * The step itself once test_move() passed: the tentative move trains riding, then she swaps with
 * a displacer beast or a pet (or peaceful) in the way, or steps onto the square.
 * ref: src/hack.c domove_core()
 */
function stepOnto(
  ctx: Ctx,
  level: Level,
  vmon: Entity | undefined,
  from: Pos,
  to: Pos,
  dir: Dir,
  nopick: boolean,
  displaceu: boolean,
): number {
  // ref: domove_core(): the tentative move of the hero plus steed trains riding ("if move
  // attempt ends up being blocked, should training count?")
  exerciseSteed(ctx);
  // test_move() still applies: no swapping diagonally through a doorway
  if (vmon && displaceu)
    return smudged(ctx, level, from, to, displacerSwap(ctx, level, vmon, from, to, nopick));
  if (vmon && isSafemon(ctx, vmon))
    return smudged(ctx, level, from, to, swapWithPet(ctx, vmon, from, to, dir));
  return smudged(ctx, level, from, to, stepTo(ctx, level, from, to, nopick));
}

/** drag_ball()'s decision for the step in progress, put down by putBackBc(). */
let pendingBc: DragResult | null = null;

/**
 * The ball and chain lifted by drag_ball() go down where it said, once she has moved (or the
 * swap failed). ref: src/hack.c domove_core() `if (Punished) move_bc(0, bc_control, ...)`
 */
function putBackBc(ctx: Ctx): void {
  const d = pendingBc;
  pendingBc = null;
  if (d) moveBc(ctx, false, d);
}

/**
 * mention_walls on a refused step: "You cannot pass through the bars.", "It's solid stone.",
 * "It's a wall." (the terrain as the map shows it: a secret door is a wall), or the doorway
 * diagonals. ref: src/hack.c test_move() (mode == DO_MOVE && flags.mention_walls)
 */
function mentionWall(ctx: Ctx, level: Level, from: Pos, t: TerrainDef): void {
  const say = (key: string, params?: Msg['params']): void =>
    ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });
  if (!t.passable && t.door === undefined) {
    if (t.id === T.iron_bars) return say('move.bars');
    const shown = t.looksLike !== undefined ? ctx.defs.terrain(t.looksLike) : t;
    if (shown.nameKey === 'terrain.stone') return say('move.solid_stone');
    return say('move.its', { what: `@${shown.nameKey}` });
  }
  // a diagonal into a doorway with a door, or out of one
  const fid = level.palette[level.cells[cellIndex(level, from.x, from.y)] ?? 0];
  const fromDoor = fid !== undefined && ctx.defs.terrain(fid).door !== undefined;
  say(t.door === undefined && fromDoor ? 'move.diagonal_out_doorway' : 'move.diagonal_doorway');
}

/**
 * autodig: walking into rock or a wall while wielding a pick-axe or mattock digs there, unless
 * she is running or travelling; null when it does not apply (the dig action's swing otherwise).
 * ref: src/hack.c test_move() `flags.autodig && !context.run && !context.nopick && uwep &&
 * is_pick(uwep)` -> use_pick_axe2(uwep)
 */
function autodig(ctx: Ctx, dir: Dir): number | null {
  if (!optBool(ctx, OPT.autodig) || ctx.state.occupation !== null) return null;
  const w = wornIn(ctx.state, ctx.state.playerId, 'weapon');
  if (!w || !isPick(ctx.defs.object(w.def))) return null;
  const dig = ctx.defs.actions.find((a) => a.id === 'nh:dig');
  return dig
    ? dig.perform(ctx, { type: 'mod', action: 'nh:dig', args: { item: w.id, dir } })
    : null;
}

/**
 * test_move() under water: a wall, rock, tree or iron bars and a closed door (she cannot open it
 * from the water) are "There is an obstacle there."; a doorway diagonally "You can't move
 * diagonally into an intact doorway." (said under water even without mention_walls). True when
 * the move is refused here (no time passes). ref: src/hack.c test_move()
 */
function underwaterObstacle(
  ctx: Ctx,
  level: Level,
  to: Pos,
  reason: 'bounds' | 'blocked' | 'closedDoor' | 'lockedDoor' | 'diagonalDoor',
): boolean {
  if (!uinwater(ctx) || uPassesWalls(ctx) || reason === 'bounds') return false;
  const rules = cellRules(level, ctx.defs);
  const t = level.cells[cellIndex(level, to.x, to.y)] ?? 0;
  const closed = rules.closedDoor[t] === true || rules.lockedDoor[t] === true;
  if (reason === 'diagonalDoor' && !closed) {
    ctx.emit({ type: 'msg', key: 'move.diagonal_doorway' });
  } else {
    ctx.emit({ type: 'msg', key: 'move.obstacle' });
  }
  ctx.interrupt();
  return true;
}

/** ref: include/weight.h WT_ELF */
const WT_ELF = 800;

/**
 * "Your tread on the ground may disturb the slumber of nearby zombies": not levitating, flying
 * or stealthy, in a form weighing at least half an elf (unpolymorphed she always does).
 * ref: src/hack.c domove_core()
 */
function heroTread(ctx: Ctx, at: Pos): void {
  if (levitating(ctx) || flying(ctx) || heroStealthy(ctx)) return;
  if ((heroForm(ctx)?.weight ?? WT_ELF) < WT_ELF / 2) return;
  disturbBuriedZombies(ctx, at.x, at.y);
}

/**
 * The hero steps from `from` onto `to` (test_move() passed); `nopick` (the `m` prefix) skips
 * autopickup and the look. ref: src/hack.c domove()
 */
function stepTo(ctx: Ctx, level: Level, from: Pos, to: Pos, nopick = false): number {
  const player = getPlayer(ctx.state);
  const pos = player.c.pos;
  if (!pos) throw new Error('Player has no position');
  pos.x = to.x;
  pos.y = to.y;
  reindex(ctx.state, player);
  ctx.emit({ type: 'moved', id: player.id, from, to });
  // ref: domove_core(): m_postmove_effect(&gy.youmonst): her form's trail on u.ux0, u.uy0
  heroPostmoveEffect(ctx, from);
  heroTread(ctx, to);
  checkLeashFrom(ctx, from.x, from.y); // ref: domove_core(): check_leash(u.ux0, u.uy0)
  invocationMessage(ctx); // ref: domove_core(): invocation_message() before spoteffects()
  putBackBc(ctx); // ref: domove_core(): `if (Punished) move_bc(0, ...)` before spoteffects()
  spoteffects(ctx, from, nopick);
  return NORMAL_SPEED;
}

/**
 * What she finds on the square she now stands on, having come from `from`: water first (when
 * she crawls out or is saved the rest is skipped), the room, a sink while levitating, then the
 * objects and the trap ("If not a pit, pickup before triggering trap. If pit, trigger trap
 * before pickup."), then a monster dropping from the ceiling. `nopick`: the `m` prefix.
 * ref: src/hack.c spoteffects(TRUE)
 */
export function spoteffects(ctx: Ctx, from: Pos, nopick = false): void {
  if (pooleffects(ctx, true, from) || ctx.state.gameOver) return;
  checkSpecialRoom(ctx, false, from); // ref: src/hack.c spoteffects() (before the pickup and trap)
  sinkSpot(ctx); // ref: spoteffects(): a sink under her while she levitates (dosinkfall())
  if (ctx.state.gameOver) return;
  const p = getPlayer(ctx.state).c.pos;
  if (!p) return;
  const t = trapAt(getLevel(ctx.state, p.level), p.x, p.y);
  if (t && isPit(t.def)) {
    spotTrap(ctx, from);
    if (!ctx.state.gameOver) lookHere(ctx, nopick);
  } else {
    lookHere(ctx, nopick); // ref: src/hack.c spoteffects() -> pickup(1) -> check_here()
    spotTrap(ctx); // ref: spoteffects() -> dotrap()
  }
  if (!ctx.state.gameOver) fallingMonster(ctx);
}

/**
 * After a walk (or a run's step) that moved her: the square she left and the one she is on now
 * get smudged, and on the Plane of Water her bubble may follow her. A level change on the way (C
 * defers it) smudges the square she stepped onto.
 * ref: src/hack.c domove(): `domove_succeeded & (DOMOVE_RUSH | DOMOVE_WALK)` ->
 * maybe_smudge_engr(), maybe_adjust_hero_bubble()
 */
function smudged(ctx: Ctx, level: Level, from: Pos, to: Pos, cost: number): number {
  const p = getPlayer(ctx.state).c.pos;
  // ref: domove_core(): `if (u.ux0 != u.ux || u.uy0 != u.uy) u.umoved = TRUE` (kept while riding)
  if (p && (p.level !== level.id || p.x !== from.x || p.y !== from.y)) setUmoved(ctx);
  if (!p || ctx.state.gameOver) return cost;
  const here = p.level === level.id ? p : to;
  if (here.x === from.x && here.y === from.y) return cost; // she did not move
  maybeSmudgeEngr(ctx, level, from.x, from.y, here.x, here.y);
  maybeAdjustHeroBubble(ctx, to.x - from.x, to.y - from.y);
  return cost;
}

/**
 * She stepped under a monster hiding on the ceiling: it comes out and wakes; a piercer "suddenly
 * drops from the ceiling!": its blow glances off a hard helmet, misses when `AC + 3 <= rnd(20)`,
 * else hits for 4d6 (a tame one just greets her); anything else jumps near her (tame),
 * is surprised and turns hostile (peaceful) or "attacks you by surprise!". It then moves next
 * to her (mnexto(); with no room, deal_with_overcrowding()). ref: src/hack.c spoteffects() (no
 * Half_physical_damage source exists)
 */
function fallingMonster(ctx: Ctx): void {
  if (isSwallowed(ctx)) return;
  const here = playerAt(ctx);
  const level = getLevel(ctx.state);
  const id = monsterIdAt(ctx, here, level.id);
  const mon = id === null || id === ctx.state.playerId ? undefined : ctx.state.entities[String(id)];
  const m = mon?.c.monster;
  if (!mon || !m) return;
  setUndetected(ctx, mon.id, false);
  m.asleep = false;
  const def = ctx.defs.monster(mon.def);
  const ceiling = { key: ceilingKey(ctx, level, here.x, here.y) };
  const tame = (m.tame ?? 0) > 0;
  const say = (key: string, params?: Msg['params']): void =>
    ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });
  if (def.glyph.ch === 'p') {
    say('hide.drops_from_ceiling', { mon: monNam(ctx, mon), ceiling });
    const helm = wornIn(ctx.state, ctx.state.playerId, 'helm');
    if (tame) {
      // jumps to greet you, not attack
    } else if (helm && hardHelmet(ctx.defs.object(helm.def))) {
      say('hide.glances_off', { helm: '@polyarm.helm' });
    } else if (findAc(ctx.state, ctx.defs, ctx.state.playerId) + 3 <= ctx.rng.rnd(20)) {
      say('hide.almost_hit_falling', { mon: `@${mon.def}` });
    } else {
      say('hide.hit_falling', { mon: `@${mon.def}` });
      mdamageu(ctx, ctx.rng.d(4, 6), `@${mon.def}`, mon);
    }
  } else if (tame) say('hide.jumps_near', { mon: monNam(ctx, mon), ceiling });
  else if (m.peaceful) {
    const unseen = hasProp(getPlayer(ctx.state), P.BLINDED) && !sensemon(ctx, mon);
    say(unseen ? 'hide.you_surprise_something' : 'hide.you_surprise', { mon: monNam(ctx, mon) });
    m.peaceful = false;
  } else say('hide.attacks_by_surprise', { mon: monNam(ctx, mon) });
  if (ctx.state.gameOver) return;
  // mnexto(mtmp, RLOC_NOMSG): have to move the monster
  const to = mnextoPos(ctx, level, mon.id, here);
  if (to) {
    const p = mon.c.pos;
    if (!p) return;
    const from = { x: p.x, y: p.y };
    mon.c.pos = { level: level.id, x: to.x, y: to.y };
    reindex(ctx.state, mon);
    ctx.emit({ type: 'moved', id: mon.id, from, to });
  } else dealWithOvercrowding(ctx, mon);
}

/**
 * Open an adjacent door the hero knows as closed, in any of the eight directions: the roll may
 * fail ("The door resists!"); a locked one offers her unlocking tool.
 * ref: src/lock.c doopen(), doopen_indir()
 */
const open: ActionDef = {
  id: 'nh:open',
  labelKey: 'action.open',
  handles: 'mod',
  offer(ctx, target) {
    if (target.kind !== 'cell') return [];
    const dir = dirTo(playerAt(ctx), target.pos);
    if (!dir) return [];
    const form = heroForm(ctx);
    if (form && nohands(form)) return [];
    // what the hero knows: a locked door looks closed (and so does a mimic posing as one)
    const seen = ctx.query.describe(target.pos);
    if (seen.terrain !== T.door_closed && !seen.entities.some((e) => e.def === T.door_closed))
      return [];
    return [
      {
        action: { type: 'mod', action: 'nh:open', args: { dir } },
        labelKey: 'action.open',
        priority: HERE,
      },
    ];
  },
  perform(ctx, action) {
    const raw = action.type === 'mod' ? (action.args as { dir?: unknown } | undefined)?.dir : null;
    const dir = DIR_LIST.find((d) => d === raw);
    if (!dir) return 0;
    const from = playerAt(ctx);
    return doopenIndir(ctx, { x: from.x + DIRS[dir].x, y: from.y + DIRS[dir].y });
  },
};

const wait: ActionDef = {
  id: 'nh:wait',
  labelKey: 'action.wait',
  handles: 'wait',
  offer: (_ctx, target) =>
    target.kind === 'self' ? [{ action: { type: 'wait' }, labelKey: 'action.wait' }] : [],
  // ref: src/do.c donull(): safe_wait refuses next to a hostile; a count repeats it as C's
  // timed occupation "waiting"
  perform(ctx) {
    if (countInterrupted(ctx, 'wait') || safeWaitRefuses(ctx, 'wait')) return 0;
    countGoesOn(ctx, 'wait');
    return NORMAL_SPEED;
  },
};

/** Terrain def under the hero. */
function terrainUnderHero(ctx: Ctx): TerrainDef {
  const pos = playerAt(ctx);
  const level = getLevel(ctx.state);
  const id = level.palette[level.cells[cellIndex(level, pos.x, pos.y)] ?? 0];
  if (id === undefined) throw new Error('Hero stands on unknown terrain');
  return ctx.defs.terrain(id);
}

/** The branch stairs the hero stands on, if any. ref: src/stairs.c stairway_at() (tolev in another dungeon) */
function branchUnderHero(ctx: Ctx): Level['branch'] {
  const pos = playerAt(ctx);
  const b = getLevel(ctx.state).branch;
  return b && b.pos.x === pos.x && b.pos.y === pos.y ? b : null;
}

export { setTerrain };

const search: ActionDef = {
  id: 'nh:search',
  labelKey: 'action.search',
  handles: 'search',
  offer: (_ctx, target) =>
    target.kind === 'self' ? [{ action: { type: 'search' }, labelKey: 'action.search' }] : [],
  // ref: src/detect.c dosearch(): safe_wait refuses next to a hostile; a count repeats it as
  // C's timed occupation "searching"
  perform(ctx) {
    if (countInterrupted(ctx, 'search') || safeWaitRefuses(ctx, 'search')) return 0;
    doSearch(ctx);
    countGoesOn(ctx, 'search');
    return NORMAL_SPEED;
  },
};

function doSearch(ctx: Ctx): void {
  ctx.emit({ type: 'searched' });
  dosearch0(ctx, false);
}

/**
 * "Wait anyway" / "Search anyway": C's `m.` and `ms` (iflags.menu_requested skips safe_wait),
 * offered on herself only while safe_wait would refuse the plain one.
 * ref: src/do.c cmd_safety_prevention()
 */
const anyway = (cmd: NullCmd): ActionDef => {
  const id = cmd === 'wait' ? 'nh:waitanyway' : 'nh:searchanyway';
  return {
    id,
    labelKey: `action.${id}`,
    handles: 'mod',
    offer: (ctx, target) =>
      target.kind === 'self' && safeWaitReason(ctx) !== null
        ? [{ action: { type: 'mod', action: id }, labelKey: `action.${id}` }]
        : [],
    perform(ctx) {
      if (cmd === 'search') doSearch(ctx);
      return NORMAL_SPEED;
    },
  };
};

/**
 * An explicit search finds a monster next to her that she can't spot, or one hiding there (it
 * comes out): "You feel an unseen monster!" and the `I` when she still can't spot it, else "You
 * find a rock piercer." (unless she senses it). 1 when found (the search ends there), -1 when the
 * `I` already marks it (the square is skipped), 0 otherwise; a disguised mimic is always found
 * ("You find a giant mimic."). ref: src/detect.c mfind0() (no eels or warning)
 */
function mfind0(ctx: Ctx, mon: Entity, x: number, y: number): number {
  let found: boolean;
  if (mApType(ctx, mon.id) !== null) {
    seemimic(ctx, mon.id);
    found = true;
  } else {
    found = !canSpotMon(ctx, mon);
    const def = ctx.defs.monster(mon.def);
    if (isUndetected(ctx, mon.id) && (isHider(def) || hidesUnder(def))) {
      setUndetected(ctx, mon.id, false);
      found = true;
    }
  }
  if (!found) return 0;
  const spot = canSpotMon(ctx, mon);
  // "Found invisible monster in square which already has 'I' in it."
  if (!spot && markedUnseen(ctx, x, y)) return -1;
  exercise(ctx, 'wis', true);
  if (!spot) {
    mapInvisible(ctx, x, y);
    ctx.emit({ type: 'msg', key: 'search.unseen_monster' });
  } else if (!sensemon(ctx, mon)) {
    const tame = (mon.c.monster?.tame ?? 0) > 0;
    ctx.emit({
      type: 'msg',
      key: tame ? 'hide.you_find_pet' : 'hide.you_find',
      params: { mon: monNam(ctx, mon) },
    });
  }
  return 1;
}

const LENSES: DefId = 'nh:lenses';

/**
 * The search bonus: a wielded artifact that searches adds its enchantment, worn lenses 2 while
 * she can see; at most 5. ref: src/detect.c dosearch0() `fund`
 */
export function searchFund(ctx: Ctx): number {
  const h = getPlayer(ctx.state);
  const uwep = wornIn(ctx.state, h.id, 'weapon');
  let fund = uwep && artiOf(uwep)?.spfx.includes('search') ? (uwep.c.item?.spe ?? 0) : 0;
  // JDS: lenses help searching
  if (wornIn(ctx.state, h.id, 'blindfold')?.def === LENSES && !hasProp(h, P.BLINDED)) fund += 2;
  return Math.min(fund, 5);
}

/**
 * Searches the 3x3 around the hero (explicitly, or automatically each turn with Searching:
 * `aflag`). ref: src/detect.c dosearch0(): x outer, y inner; hidden doors and passages are found
 * unless `rnl(7 - fund)` (see searchFund()). Luck counts.
 */
function dosearch0(ctx: Ctx, aflag: boolean): void {
  const here = playerAt(ctx);
  const level = getLevel(ctx.state);
  const fund = searchFund(ctx);
  for (let x = here.x - 1; x <= here.x + 1; x++) {
    for (let y = here.y - 1; y <= here.y + 1; y++) {
      if (!inBounds(level, x, y) || (x === here.x && y === here.y)) continue;
      const id = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
      if (isSdoorId(id)) {
        if (rnl(ctx.rng, 7 - fund, luckOf(ctx.state)) !== 0) continue;
        // ref: cvt_sdoor_to_door(): the door keeps its doormask (closed or locked); on the Rogue
        // level a doorway
        setTerrain(level, x, y, cvtSdoorToDoor(level, id));
        exercise(ctx, 'wis', true);
        ctx.emit({ type: 'msg', key: 'search.found_door' });
      } else if (id === T.scorr) {
        if (rnl(ctx.rng, 7 - fund, luckOf(ctx.state)) !== 0) continue;
        setTerrain(level, x, y, T.corr);
        exercise(ctx, 'wis', true);
        ctx.emit({ type: 'msg', key: 'search.found_passage' });
      } else {
        // ref: dosearch0(): an explicit search finds an unseen monster (mfind0()), or forgets an
        // `I` with nothing there ("see if an invisible monster has moved"; blind, feel_location()
        // does the same)
        const mid = aflag ? null : monsterIdAt(ctx, { x, y }, level.id);
        const mon = mid === null ? undefined : ctx.state.entities[String(mid)];
        if (mon) {
          const found = mfind0(ctx, mon, x, y);
          if (found === -1) continue;
          if (found > 0) return;
        } else if (!aflag) unmapInvisible(ctx, x, y);
        // ref: dosearch0(): `(trap = t_at(x, y)) && !trap->tseen && !rnl(8)` -> find_trap()
        // a statue trap goes off instead of being found, and the search ends
        if (findTrapAt(ctx, level, x, y, () => rnl(ctx.rng, 8, luckOf(ctx.state))) === 'statue')
          return;
      }
    }
  }
}

/**
 * Searching (a ring of searching) searches every turn while the hero can act.
 * ref: src/allmain.c moveloop_core(): `if (Searching && multi >= 0) (void) dosearch0(1);`
 */
export function registerAutosearch(api: ModApi): void {
  api.on('endOfTurn', (ctx) => {
    const hero = getPlayer(ctx.state);
    if (ctx.state.gameOver || hero.c.helpless || !hasProp(hero, P.SEARCHING)) return;
    dosearch0(ctx, true);
  });
}

// ref: src/do.c dodown()
const down: ActionDef = {
  id: 'nh:down',
  labelKey: 'action.down',
  handles: 'mod',
  offer: (ctx, target) =>
    target.kind !== 'self'
      ? []
      : levitationEndsAtWill(ctx)
        ? // `>` ends a blessed potion's or an invoked artifact's levitation (offered anywhere:
          // no feature needs a key)
          [
            {
              action: { type: 'mod', action: 'nh:down' },
              labelKey: 'action.stop_levitating',
              priority: HERE,
            },
          ]
        : terrainUnderHero(ctx).stairs === 'down' || seenHoleHere(ctx)
          ? [
              {
                action: { type: 'mod', action: 'nh:down' },
                labelKey: 'action.down',
                priority: HERE,
              },
            ]
          : [],
  perform(ctx) {
    // ref: dodown(): a steed asleep, paralyzed or eating will not go (no time)
    if (stucksteed(ctx, true)) return 0;
    // ref: dodown(): `HLevitation || ELevitation` (even when a bear trap blocks it): controlled
    // levitation ends, else "You are floating high above the stairs.", no time
    if (hasProp(getPlayer(ctx.state), P.LEVITATION)) {
      if (levitationEndsAtWill(ctx) && endLevitationAtWill(ctx)) return NORMAL_SPEED;
      // (surfaceKey() is "stairs" or "ladder" on them)
      const p = playerAt(ctx);
      floatingAbove(ctx, surfaceKey(ctx, getLevel(ctx.state), p.x, p.y));
      return 0;
    }
    // ref: dodown(): on a seen trap door or hole, `uescaped_shaft()` -> dotrap(TOOKPLUNGE)
    if (uStuckCannotGo(ctx, 'down')) return NORMAL_SPEED;
    const hole = terrainUnderHero(ctx).stairs === 'down' ? null : seenHoleHere(ctx);
    if (hole) {
      if (heldBackByPet(ctx)) return 0;
      return plunge(ctx, hole);
    }
    if (terrainUnderHero(ctx).stairs !== 'down') {
      const p = playerAt(ctx);
      const t = trapAt(getLevel(ctx.state), p.x, p.y);
      // ref: dodown(): autodig while wielding a pick digs down (use_pick_axe2())
      const w = wornIn(ctx.state, ctx.state.playerId, 'weapon');
      const dig = ctx.defs.actions.find((a) => a.id === 'nh:dig');
      if (optBool(ctx, OPT.autodig) && w && isPick(ctx.defs.object(w.def)) && dig)
        return dig.perform(ctx, {
          type: 'mod',
          action: 'nh:dig',
          args: { item: w.id, dir: 'down' },
        });
      // ref: dodown(): "You can't go down here%s.", " yet" on the vibrating square
      ctx.emit({
        type: 'msg',
        key: t?.def === VIBRATING_SQUARE ? 'stairs.cant_down_yet' : 'stairs.cant_down',
      });
      return 0;
    }
    // ref: dodown(): the Valley's gate to Gehennom asks first (no time unless she goes on)
    if (askGehennomGate(ctx, 'nh:down')) return 0;
    return goDownStairs(ctx);
  },
  answer(ctx, value) {
    // y_n("Are you sure you want to enter?") != 'y': ECMD_OK
    if (value !== true) return 0;
    enterGehennomGate(ctx);
    return goDownStairs(ctx);
  },
};

/** ref: dodown(), doup(): `if (!next_to_u())` "You are held back by your pet!" (no time) */
function heldBackByPet(ctx: Ctx): boolean {
  if (nextToU(ctx)) return false;
  ctx.emit({ type: 'msg', key: 'leash.held_back' });
  return true;
}

/** dodown() down the stairs she stands on. */
function goDownStairs(ctx: Ctx): number {
  if (heldBackByPet(ctx)) return 0;
  const level = getLevel(ctx.state);
  const p = playerAt(ctx);
  const onLadder = isLadder(terrainIdAt(level, p.x, p.y));
  // next_level(): the stairs she takes are traversed (even when goto_level() then refuses)
  markStairsTraversed(ctx, level, p.x, p.y);
  // Branch stairs lead to the branch stairs of the other dungeon (ref: goto_level() u_on_sstairs()).
  const branch = branchUnderHero(ctx);
  if (branch) {
    recbranchMapseen(ctx, branch.to); // goto_level(at_stairs)
    ctx.goToLevel(branch.to, 'branch');
    stairsFall(ctx, onLadder);
    noteStairsArrival(ctx, level);
    return NORMAL_SPEED;
  }
  // Arrive on the up stairs of the next level (ref: goto_level() u_on_newpos(xupstair)), or
  // from a ladder on its ladder up (stairway_find_from(&u.uz0, at_ladder))
  const to = { dungeon: level.dungeon, dlevel: level.dlevel + 1 };
  // goto_level(): Home 1's stairs down wait for the leader's word
  if (questDescentBlocked(ctx, to)) return NORMAL_SPEED;
  const ladder = onLadder ? ladderArrival(ctx, to, false) : null;
  ctx.goToLevel(to, ladder ?? 'up');
  stairsFall(ctx, onLadder);
  noteStairsArrival(ctx, level);
  return NORMAL_SPEED;
}

/**
 * Arriving down the stairs (or a ladder): flying, "You fly down the stairs." ("along the
 * ladder"); burdened or fumbling, "You fall down the stairs.": a rider falls off her steed (the
 * fall's own damage), else `rnd(3)` ("tumbling down a flight of stairs", "falling off a ladder"),
 * then a wielded cockatrice corpse is touched ("Falling, you touch ..."). Punished she always
 * falls: the ball drags her down (drag_down()) and, unless welded to her hand, she lets go of it
 * (ballrelease()); the ball and chain then go down at her feet (C places them after the fall:
 * here they come off the map for it).
 * ref: src/do.c goto_level() (at_stairs, down; no ordinary descent line)
 */
function stairsFall(ctx: Ctx, ladder: boolean): void {
  if (flying(ctx)) {
    ctx.emit({ type: 'msg', key: ladder ? 'stairs.fly_down_ladder' : 'stairs.fly_down' });
    return;
  }
  const h = getPlayer(ctx.state);
  const chained = punished(ctx.state);
  if (nearCapacity(ctx.state, ctx.defs, h.id) === 0 && !chained && !hasProp(h, P.FUMBLING)) return;
  ctx.emit({ type: 'msg', key: ladder ? 'stairs.fall_ladder' : 'stairs.fall' });
  if (chained) {
    unplacebc(ctx); // goto_level() places them only after the stairs
    dragDownLate(ctx);
    if (!ballWelded(ctx.state)) ballreleaseLate(ctx, false);
    if (ctx.state.gameOver) {
      placebc(ctx);
      return;
    }
  }
  stairsFallDamage(ctx, ladder);
  if (chained) placebc(ctx); // ref: goto_level(): `if (Punished) placebc()`
}

/**
 * Up the stairs (or a ladder) punished and not floating: "With great effort, you climb up the
 * stairs." ("fly up along the ladder"); the port has no verbose "You climb up the stairs." line.
 * ref: src/do.c goto_level() great_effort
 */
function greatEffort(ctx: Ctx, ladder: boolean): void {
  if (!punished(ctx.state) || levitating(ctx)) return;
  const fly = flying(ctx);
  ctx.emit({
    type: 'msg',
    key: `ball.great_effort${fly ? '_fly' : ''}${ladder ? '_ladder' : ''}`,
  });
}

/** The fall's damage and touch. ref: src/do.c goto_level() */
function stairsFallDamage(ctx: Ctx, ladder: boolean): void {
  if (riding(ctx.state))
    dismountSteed(ctx, 'fell'); // falling off steed has its own losehp() call
  else
    losehp(
      ctx,
      maybeHalfPhys(ctx.state, ctx.rng.rnd(3)),
      ladder ? '@killer.ladder_fall' : '@killer.stairs_tumble',
    );
  if (!ctx.state.gameOver) selftouch(ctx, 'stone.falling_you');
}

// ref: src/do.c doup()
const up: ActionDef = {
  id: 'nh:up',
  labelKey: 'action.up',
  handles: 'mod',
  offer: (ctx, target) =>
    target.kind !== 'self'
      ? []
      : uInPit(ctx)
        ? [
            {
              action: { type: 'mod', action: 'nh:up' },
              labelKey: 'action.climb_pit',
              priority: HERE,
            },
          ]
        : terrainUnderHero(ctx).stairs === 'up'
          ? [{ action: { type: 'mod', action: 'nh:up' }, labelKey: 'action.up', priority: HERE }]
          : [],
  perform(ctx) {
    // ref: doup(): "up" to get out of a pit... climb_pit(), ECMD_TIME
    if (uInPit(ctx)) {
      climbPit(ctx);
      return NORMAL_SPEED;
    }
    if (terrainUnderHero(ctx).stairs !== 'up') {
      ctx.emit({ type: 'msg', key: 'stairs.cant_up' });
      return 0;
    }
    if (stucksteed(ctx, true)) return 0;
    if (uStuckCannotGo(ctx, 'up')) return NORMAL_SPEED;
    const level = getLevel(ctx.state);
    // (on level 1 she is asked first)
    if ((level.dlevel > 1 || branchUnderHero(ctx)) && heldBackByPet(ctx)) return 0;
    const here = playerAt(ctx);
    // prev_level(): the stairs she takes are traversed
    markStairsTraversed(ctx, level, here.x, here.y);
    const branch = branchUnderHero(ctx);
    const onLadder = isLadder(terrainIdAt(level, here.x, here.y));
    if (branch) {
      recbranchMapseen(ctx, branch.to); // goto_level(at_stairs)
      ctx.goToLevel(branch.to, 'branch');
      greatEffort(ctx, onLadder);
      noteStairsArrival(ctx, level);
      return NORMAL_SPEED;
    }
    if (level.dlevel > 1) {
      // from a ladder, onto the ladder down there
      const to = { dungeon: level.dungeon, dlevel: level.dlevel - 1 };
      // the Amulet in Gehennom: the mysterious force (then no stairs or ladder to arrive on)
      const force = mysteriousForce(ctx, to);
      if (force.kind === 'stay') return NORMAL_SPEED;
      if (force.kind === 'down') {
        ctx.goToLevel(force.to, 'random');
        return NORMAL_SPEED;
      }
      const ladder = onLadder ? ladderArrival(ctx, to, true) : null;
      ctx.goToLevel(to, ladder ?? 'down');
      greatEffort(ctx, onLadder);
      noteStairsArrival(ctx, level);
      return NORMAL_SPEED;
    }
    // ref: doup(): ledger_no == 1 -> y_n("Beware, there will be no return!  Still climb?")
    ctx.ask(
      { id: 'leave-dungeon', kind: 'yn', key: 'stairs.leave_confirm', cancellable: true },
      'nh:up',
      null,
    );
    return 0;
  },
  answer(ctx, value) {
    // Anything but 'y' returns ECMD_OK: no message, no time.
    if (value !== true) return 0;
    if (heldBackByPet(ctx)) return 0;
    // ref: src/do.c doup() -> prev_level(): with the Amulet, goto_level(&earth_level) (DL1's up
    // stairs are the Planes' branch stairs); else done(ESCAPED)
    if (enterEndgame(ctx, true)) return NORMAL_SPEED;
    escapeDungeon(ctx);
    return 0;
  },
};

export const ACTIONS: readonly ActionDef[] = [
  move,
  fight,
  movem,
  open,
  wait,
  search,
  down,
  up,
  anyway('wait'),
  anyway('search'),
];

setDragSpoteffects(spoteffects);
