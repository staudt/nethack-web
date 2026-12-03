// Dragging the ball and chain: the chain follows her, the ball is dragged behind it, and a thrown
// ball pulls her after it. ref: src/ball.c move_bc(), drag_ball(), drop_ball()
//
// The record and its reads are ballstate.ts's; putting the ball and chain on and off the map
// between levels is ball.ts's; falling down the stairs or a trap door with them is dragdown.ts's.
// Feeling them while blind (the remembered glyphs of move_bc()'s and drop_ball()'s Blind
// branches, u.bc_felt) is not modelled (m35 Q5): the seeing hero's branch moves them, which
// leaves them where the blind one's would. Regions (in_out_region()) never refuse the move here.
import {
  getLevel,
  getPlayer,
  inBounds,
  inventoryOf,
  reindex,
  trapAt,
  type Ctx,
  type Entity,
  type Level,
  type Msg,
  type Pos,
} from '@nh/core';
import {
  BC_BALL,
  BC_CHAIN,
  ballCarried,
  bcOrder,
  ballOwt,
  setDragFns,
  uball,
  uchain,
  type DragResult,
} from './ballstate';
import { placeObject } from './items';
import { maybeUnhideAt } from './hide';
import { dbonU, monsterIdAt } from './combat';
import { hmonThrownHit, missileMsg } from './hmon';
import { dmgval } from './dmgval';
import { omonAdj } from './mthrowu';
import { findMac, nearCapacity } from './stats';
import { luckOf } from './luck';
import { maybeHalfPhys, ringBonus } from './props';
import { isPool } from './liquid';
import { T, isObstructedId, terrainIdAt } from './terrain';
import { isHole, isPit, levitating, setUtrap, utrap } from './trapstate';
import { deltrap } from './trap';
import { fillPit } from './flooreffects';
import { LEFT_SIDE, RIGHT_SIDE, setWoundedLegs } from './legs';
import { losehp } from './hp';
import { riding } from './steedstate';
import { isVampshifter } from './chamstate';
import { monNam } from './perception';
import { xnameOf } from './objnam';

/** ref: include/hack.h SLT_ENCUMBER (burdened) */
const SLT_ENCUMBER = 1;

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const dist2 = (x0: number, y0: number, x1: number, y1: number): number =>
  (x0 - x1) * (x0 - x1) + (y0 - y1) * (y0 - y1);
const distmin = (x0: number, y0: number, x1: number, y1: number): number =>
  Math.max(Math.abs(x0 - x1), Math.abs(y0 - y1));

type Spoteffects = (ctx: Ctx, from: Pos) => void;
let spoteffectsFn: Spoteffects | null = null;

/** actions.ts hands down spoteffects() (it sits above this module). */
export function setDragSpoteffects(fn: Spoteffects): void {
  spoteffectsFn = fn;
}

/**
 * IS_CHAIN_ROCK(): the chain cannot lie on rock, a wall, a tree, iron bars or a closed (or
 * locked) door; off the map counts as rock. ref: src/ball.c drag_ball()
 */
function chainRock(ctx: Ctx, level: Level, x: number, y: number): boolean {
  if (!inBounds(level, x, y)) return true;
  const id = terrainIdAt(level, x, y);
  if (isObstructedId(id)) return true;
  const door = id === undefined ? undefined : ctx.defs.terrain(id).door;
  return door === 'closed' || door === 'locked';
}

/** Lifted by move_bc(before) and not yet put down (C keeps no such flag: it never lifts twice). */
let lifted = false;
/** u.bc_order as move_bc(before) saw it when nothing moves (which of the two was on top). */
let savedOrder: 'differ' | 'chain' | 'ball' = 'differ';

/** remove_object() and maybe_unhide_at(): the object leaves its square. */
function lift(ctx: Ctx, e: Entity): void {
  const p = e.c.pos;
  if (!p) return;
  delete e.c.pos;
  reindex(ctx.state, e);
  maybeUnhideAt(ctx, p.level, p.x, p.y);
}

/**
 * Before she moves (`before`) the chain and the ball (unless she carries it) are picked up off
 * the map; after, they go down where drag_ball() said, the one that moved (or was on top when
 * nothing moved) on top. ref: src/ball.c move_bc() (the seeing hero's branch)
 */
export function moveBc(ctx: Ctx, before: boolean, d: DragResult): void {
  const chain = uchain(ctx.state);
  const ball = uball(ctx.state);
  if (!chain || !ball) return;
  if (before) {
    if (lifted || !chain.c.pos) return;
    // neither ball nor chain is moving: remember which was on top
    if (!d.control) savedOrder = bcOrder(ctx.state);
    lift(ctx, chain);
    if (!ballCarried(ctx.state)) lift(ctx, ball);
    lifted = true;
    return;
  }
  if (!lifted) return;
  lifted = false;
  const level = getPlayer(ctx.state).c.pos?.level;
  if (level === undefined) return;
  const onFloor = !ballCarried(ctx.state);
  if (d.control & BC_CHAIN || (!d.control && savedOrder === 'chain')) {
    // the chain moved, or nothing moved and the chain was on top
    if (onFloor) placeObject(ctx, ball.id, level, d.ballx, d.bally);
    placeObject(ctx, chain.id, level, d.chainx, d.chainy); // chain on top
  } else {
    placeObject(ctx, chain.id, level, d.chainx, d.chainy);
    if (onFloor) placeObject(ctx, ball.id, level, d.ballx, d.bally); // ball on top
  }
}

/**
 * The dragged ball hits a monster on the chain's square: `-2 + Luck + AC + omon_adj()` against
 * a d20, then hmon(HMON_DRAGGED) (dmgval() of the ball, its weight's `rnd(4 * wt)`, the damage
 * bonuses), else "The heavy iron ball misses the newt.". ref: src/ball.c drag_ball()
 */
function dragHit(ctx: Ctx, victim: Entity, ball: Entity): void {
  const m = victim.c.monster;
  if (!m) return;
  const mdef = ctx.defs.monster(victim.def);
  const odef = ctx.defs.object(ball.def);
  const dieroll = ctx.rng.rnd(20);
  const tmp =
    -2 +
    luckOf(ctx.state) +
    findMac(ctx.state, ctx.defs, victim.id) +
    omonAdj(victim, mdef, ball, odef, true);
  const missile = xnameOf(ctx.state, ctx.defs, ball);
  if (tmp >= dieroll) {
    let dmg = dmgval(
      ctx.rng,
      ball,
      odef,
      mdef,
      isVampshifter(ctx, victim),
      undefined,
      ballOwt(ctx.state, ball, odef.weight),
    );
    // hmon_hitmon_dmg_recalc(): u.udaminc and the Str bonus
    if (dmg > 0) dmg += ringBonus(ctx.state, 'nh:ring_of_increase_damage');
    dmg += dbonU(ctx);
    hmonThrownHit(ctx, victim, dmg < 1 ? 1 : dmg, missile);
  } else missileMsg(ctx, 'throw.miss', { i: 1, n: 1 }, missile, { mon: monNam(ctx, victim) });
}

/**
 * She is about to move to (x, y) (or teleport there): the chain follows when it must (into the
 * best square between her and the ball, never into rock), and when the ball is out of reach it
 * is dragged: the ball to the chain's square and the chain to hers (between them), at the cost of
 * two more moves (`causeDelay`). Returns null when the move is refused: burdened beyond
 * burdened, "You cannot carry all that and also drag the heavy iron ball."; the chain in water,
 * a pit or a hole, "You are jerked back by the iron ball!" (the ball may hit a monster there; she
 * lands on the chain's square, the ball is dragged onto it and spoteffects() runs) or, floating,
 * "You feel a tug from the iron ball." (the trap is seen) and the drag goes on. The ball and
 * chain are off the map until moveBc(false) when a result is returned. `allowDrag`: false when
 * teleporting (the special cases a step may not take). ref: src/ball.c drag_ball()
 */
export function dragBall(ctx: Ctx, x: number, y: number, allowDrag: boolean): DragResult | null {
  const hero = getPlayer(ctx.state);
  const hp = hero.c.pos;
  const ball = uball(ctx.state);
  const chain = uchain(ctx.state);
  const cpos = chain?.c.pos;
  if (!hp || !ball || !chain || !cpos) {
    const at = hp ?? { x, y };
    return { control: 0, ballx: at.x, bally: at.y, chainx: at.x, chainy: at.y, causeDelay: false };
  }
  const level = getLevel(ctx.state, cpos.level);
  const u = { x: hp.x, y: hp.y };
  const carried = ballCarried(ctx.state);
  const bp = carried ? u : ball.c.pos ? { x: ball.c.pos.x, y: ball.c.pos.y } : u;
  const cp = { x: cpos.x, y: cpos.y };
  const r: DragResult = {
    control: 0,
    ballx: bp.x,
    bally: bp.y,
    chainx: cp.x,
    chainy: cp.y,
    causeDelay: false,
  };
  if (dist2(x, y, cp.x, cp.y) <= 2) {
    // nothing moved
    moveBc(ctx, true, r);
    return r;
  }
  const rock = (ax: number, ay: number): boolean => chainRock(ctx, level, ax, ay);
  // only need to move the chain?
  if (carried || distmin(x, y, bp.x, bp.y) <= 2) {
    r.control = BC_CHAIN;
    moveBc(ctx, true, r);
    if (carried) {
      // move chain only if necessary
      if (distmin(x, y, cp.x, cp.y) > 1) {
        r.chainx = u.x;
        r.chainy = u.y;
      }
      return r;
    }
    const inMiddle = (cx: number, cy: number): boolean =>
      distmin(x, y, cx, cy) <= 1 && distmin(cx, cy, bp.x, bp.y) <= 1;
    // Don't ever move the chain into solid rock. If we have to, then instead undo the move_bc()
    // and jump to the drag ball code.
    const alreadyInRock = rock(u.x, u.y) || rock(r.chainx, r.chainy) || rock(bp.x, bp.y);
    let skip = false;
    const skipToDrag = (): void => {
      r.chainx = cp.x;
      r.chainy = cp.y;
      moveBc(ctx, false, r);
      skip = true;
    };
    const d2 = dist2(x, y, bp.x, bp.y);
    if (d2 === 8) {
      // two spaces diagonal from ball, move chain in-between
      r.chainx = Math.trunc((bp.x + x) / 2);
      r.chainy = Math.trunc((bp.y + y) / 2);
      if (rock(r.chainx, r.chainy) && !alreadyInRock) skipToDrag();
    } else if (d2 === 5) {
      // player is distance 2/1 from ball; move chain to one of the two spaces between
      let tx: number, ty: number, tx2: number, ty2: number;
      if (Math.abs(x - bp.x) === 1) {
        tx = x;
        tx2 = bp.x;
        ty = ty2 = Math.trunc((bp.y + y) / 2);
      } else {
        tx = tx2 = Math.trunc((bp.x + x) / 2);
        ty = y;
        ty2 = bp.y;
      }
      const r1 = rock(tx, ty);
      const r2 = rock(tx2, ty2);
      const ud = dist2(u.x, u.y, bp.x, bp.y);
      if (r1 && !r2 && !alreadyInRock) {
        // avoid pathological cases if not teleporting
        if (
          allowDrag &&
          ((ud === 5 && dist2(x, y, tx, ty) === 1) || (ud === 4 && dist2(x, y, tx, ty) === 2))
        )
          skipToDrag();
        else {
          r.chainx = tx2;
          r.chainy = ty2;
        }
      } else if (!r1 && r2 && !alreadyInRock) {
        if (
          allowDrag &&
          ((ud === 5 && dist2(x, y, tx2, ty2) === 1) || (ud === 4 && dist2(x, y, tx2, ty2) === 2))
        )
          skipToDrag();
        else {
          r.chainx = tx;
          r.chainy = ty;
        }
      } else if (r1 && r2 && !alreadyInRock) {
        skipToDrag();
      } else {
        const da = dist2(tx, ty, cp.x, cp.y);
        const db = dist2(tx2, ty2, cp.x, cp.y);
        // find position closest to current position of chain
        if (da < db || (da === db && ctx.rng.rn2(2))) {
          r.chainx = tx;
          r.chainy = ty;
        } else {
          r.chainx = tx2;
          r.chainy = ty2;
        }
      }
    } else if (d2 === 4) {
      // ball is two spaces horizontal or vertical from player; move chain in-between *unless*
      // current chain position is OK
      if (!inMiddle(cp.x, cp.y)) {
        r.chainx = Math.trunc((x + bp.x) / 2);
        r.chainy = Math.trunc((y + bp.y) / 2);
        if (rock(r.chainx, r.chainy) && !alreadyInRock) skipToDrag();
      }
    } else if (d2 === 2 && dist2(x, y, cp.x, cp.y) === 4) {
      // ball is one space diagonal from player: "@ _ 0" moving southwest becomes "@_ 0"
      if (cp.y === y) r.chainx = bp.x;
      else r.chainy = bp.y;
      if (rock(r.chainx, r.chainy) && !alreadyInRock) skipToDrag();
    } else if (d2 <= 2) {
      // do nothing if possible; otherwise try to drag chain to player's old position; otherwise
      // use player's new position (they must have teleported, for this to happen)
      if (!inMiddle(cp.x, cp.y)) {
        if (inMiddle(u.x, u.y)) {
          r.chainx = u.x;
          r.chainy = u.y;
        } else {
          r.chainx = x;
          r.chainy = y;
        }
      }
    }
    if (!skip) return r;
  }

  // drag:
  const pid = ctx.state.playerId;
  if (nearCapacity(ctx.state, ctx.defs, pid) > SLT_ENCUMBER && dist2(x, y, u.x, u.y) <= 2) {
    say(
      ctx,
      inventoryOf(ctx.state, pid).length > 0 ? 'ball.cannot_carry_drag' : 'ball.cannot_drag',
    );
    ctx.interrupt(); // nomul(0)
    return null;
  }
  const typAt = (ax: number, ay: number): string | undefined => terrainIdAt(level, ax, ay);
  let t = null;
  const chainPool =
    isPool(ctx, level, cp.x, cp.y) &&
    // water not mere continuation of previous water
    (typAt(cp.x, cp.y) === T.pool ||
      !isPool(ctx, level, bp.x, bp.y) ||
      typAt(bp.x, bp.y) === T.pool);
  if (!chainPool) t = trapAt(level, cp.x, cp.y) ?? null;
  if (chainPool || (t && (isPit(t.def) || isHole(t.def)))) {
    if (levitating(ctx)) {
      say(ctx, 'ball.tug');
      if (t) t.seen = true;
    } else {
      say(ctx, 'ball.jerked_back');
      const vid = monsterIdAt(ctx, cp, level.id);
      const victim = vid === null ? undefined : ctx.state.entities[String(vid)];
      if (victim) dragHit(ctx, victim, ball);
      // now check again in case mon died
      if (monsterIdAt(ctx, cp, level.id) === null && !ctx.state.gameOver) {
        hp.x = cp.x;
        hp.y = cp.y;
        reindex(ctx.state, hero);
        ctx.emit({ type: 'moved', id: hero.id, from: u, to: { x: cp.x, y: cp.y } });
      }
      ctx.interrupt(); // nomul(0)
      r.control = BC_BALL;
      moveBc(ctx, true, r);
      r.ballx = cp.x;
      r.bally = cp.y;
      moveBc(ctx, false, r);
      // weirdness: you were dragged back on account of the ball falling into the pit, but if
      // you escape the pit, the ball is "on top of" the pit and does not hinder your movement
      // further
      if (!ctx.state.gameOver) spoteffectsFn?.(ctx, u);
      return null;
    }
  }
  r.control = BC_BALL | BC_CHAIN;
  moveBc(ctx, true, r);
  if (dist2(x, y, u.x, u.y) > 2) {
    // Awful case: we're still in range of the ball, so we thought we could only move the chain,
    // but it turned out that the target square for the chain was rock, so we had to drag it
    // instead. But we can't drag it either, because we teleported and are more than one square
    // from our old position. Revert to the teleport behavior.
    r.ballx = r.chainx = x;
    r.bally = r.chainy = y;
  } else {
    // Generally, chain moves to hero's previous location and ball moves to chain's previous
    // location, except that we try to keep the chain directly between the hero and the ball.
    let nx = u.x;
    let ny = u.y;
    if (dist2(x, y, cp.x, cp.y) === 4 && !rock(nx, ny)) {
      nx = Math.trunc((x + cp.x) / 2);
      ny = Math.trunc((y + cp.y) / 2);
      if (rock(nx, ny)) {
        // don't let chain move to inaccessible location
        nx = u.x;
        ny = u.y;
      }
    }
    r.ballx = cp.x;
    r.bally = cp.y;
    r.chainx = nx;
    r.chainy = ny;
  }
  r.causeDelay = true;
  return r;
}

/**
 * The thrown (or dropped) attached ball lies at (x, y), not her square: held in a pit, web, lava
 * or bear trap she is pulled out ("The ball pulls you out of the bear trap!": the web is
 * destroyed, the bear trap wounds a leg, `rn1(1000, 500)`, and on foot "Your left leg is
 * severely damaged." for 2), then she follows it: onto its square when it fell into water, a pit
 * or a hole there (not floating, no monster there), else to the square before it along the
 * throw (`dx`, `dy`); the chain comes to her square and spoteffects() runs where she lands.
 * ref: src/ball.c drop_ball()
 */
export function dropBall(ctx: Ctx, x: number, y: number, dx: number, dy: number): void {
  const hero = getPlayer(ctx.state);
  const hp = hero.c.pos;
  const chain = uchain(ctx.state);
  if (!hp || !chain || (x === hp.x && y === hp.y)) return;
  const level = getLevel(ctx.state, hp.level);
  const ut = utrap(ctx);
  if (ut && ut.type !== 'infloor') {
    switch (ut.type) {
      case 'pit':
        say(ctx, 'ball.pulls_out.pit');
        break;
      case 'web': {
        say(ctx, 'ball.pulls_out.web');
        say(ctx, 'ball.web_destroyed');
        const w = trapAt(level, hp.x, hp.y);
        if (w) deltrap(ctx, level.id, w);
        break;
      }
      case 'lava':
        say(ctx, 'ball.pulls_out.lava');
        break;
      case 'beartrap': {
        const side = ctx.rng.rn2(3) ? LEFT_SIDE : RIGHT_SIDE;
        say(ctx, 'ball.pulls_out.beartrap');
        setWoundedLegs(ctx, ctx.rng.rn2(1000) + 500, side);
        if (!riding(ctx.state)) {
          say(ctx, side === LEFT_SIDE ? 'ball.leg_damaged_left' : 'ball.leg_damaged_right');
          losehp(ctx, maybeHalfPhys(ctx.state, 2), '@killer.ball.beartrap_leg');
        }
        break;
      }
    }
    setUtrap(ctx, 0, ut.type); // reset_utrap(TRUE)
    if (ctx.state.gameOver) return;
    fillPit(ctx, hp.x, hp.y);
  }
  const from = { x: hp.x, y: hp.y };
  let to = { x: x - dx, y: y - dy };
  const t = trapAt(level, x, y);
  if (
    !levitating(ctx) &&
    monsterIdAt(ctx, { x, y }, level.id) === null &&
    !utrap(ctx) &&
    (isPool(ctx, level, x, y) || (t && (isPit(t.def) || isHole(t.def))))
  )
    to = { x, y };
  if (to.x !== from.x || to.y !== from.y) {
    hp.x = to.x;
    hp.y = to.y;
    reindex(ctx.state, hero);
    ctx.emit({ type: 'moved', id: hero.id, from, to });
  }
  // movobj(uchain, u.ux, u.uy)
  lift(ctx, chain);
  placeObject(ctx, chain.id, level.id, hp.x, hp.y);
  if (to.x !== from.x || to.y !== from.y) spoteffectsFn?.(ctx, from);
}

setDragFns({ dragBall, moveBc });
