// The ball and chain: C's `uball`/`uchain` globals (W_BALL, W_CHAIN) and the heavy iron ball's
// own weight. ref: include/youprop.h Punished; include/decl.h uball, uchain; include/obj.h owt
//
// A leaf (core only). The ball and chain are ordinary item entities (m35 Q1): the ball is carried
// or lies on the floor, the chain lies on her chain square (it is never carried). Their ids are
// `modData.nh.punish = { ball, chain }`, and she is Punished while that record exists. C's
// OBJ_FREE (unplaced: swallowed, between levels) is "no `pos` and no carrier": the record is
// then their place of record (testkit's "exactly one place" invariant knows it). Every read goes
// through this module, so the representation can change here alone (the steed's m28 rule).
// `u.bc_order` is computed (bcOrder() from the pile's `placed` order), not stored.
import type { Ctx, Entity, EntityId, GameState, Json } from '@nh/core';

export const HEAVY_IRON_BALL = 'nh:heavy_iron_ball';
export const IRON_CHAIN = 'nh:iron_chain';
/** ref: include/weight.h WT_IRON_BALL_INCR: each "Your iron ball gets heavier." */
export const WT_IRON_BALL_INCR = 160;

/** `modData.nh.punish`: the attached ball and chain (bonestab 'game'). */
export interface PunishState {
  ball: EntityId;
  chain: EntityId;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

function nhOf(state: Readonly<GameState>): Record<string, unknown> | null {
  const nh = state.modData['nh'];
  return isObj(nh) ? nh : null;
}

/** The record, or null when she is not punished. */
export function punishState(state: Readonly<GameState>): Readonly<PunishState> | null {
  const p = nhOf(state)?.['punish'];
  return isObj(p) && typeof p['ball'] === 'number' && typeof p['chain'] === 'number'
    ? (p as unknown as PunishState)
    : null;
}

/** Sets or clears (null) the record. ref: src/worn.c setworn(obj, W_BALL / W_CHAIN) */
export function setPunishState(ctx: Pick<Ctx, 'state'>, p: PunishState | null): void {
  let nh = nhOf(ctx.state);
  if (p === null) {
    if (nh) delete nh['punish'];
    return;
  }
  if (!nh) {
    nh = {};
    ctx.state.modData['nh'] = nh as Json;
  }
  nh['punish'] = { ball: p.ball, chain: p.chain };
}

/** ref: include/youprop.h Punished (`uball != 0`) */
export const punished = (state: Readonly<GameState>): boolean => punishState(state) !== null;

const entityOf = (state: Readonly<GameState>, id: EntityId | undefined): Entity | null => {
  const e = id === undefined ? undefined : state.entities[String(id)];
  return e?.c.item ? e : null;
};

/** uball: the attached heavy iron ball, or null. */
export const uball = (state: Readonly<GameState>): Entity | null =>
  entityOf(state, punishState(state)?.ball);

/** uchain: the attached iron chain, or null. */
export const uchain = (state: Readonly<GameState>): Entity | null =>
  entityOf(state, punishState(state)?.chain);

/** `obj == uball` */
export const isUball = (state: Readonly<GameState>, id: EntityId): boolean =>
  punishState(state)?.ball === id;

/** `obj == uchain` */
export const isUchain = (state: Readonly<GameState>, id: EntityId): boolean =>
  punishState(state)?.chain === id;

/** `obj == uball || obj == uchain` */
export const isBallOrChain = (state: Readonly<GameState>, id: EntityId): boolean =>
  isUball(state, id) || isUchain(state, id);

/** carried(uball) */
export const ballCarried = (state: Readonly<GameState>): boolean =>
  uball(state)?.c.item?.carriedBy === state.playerId;

/**
 * C's `uchain->where == OBJ_FREE`: punished and the chain has no square (swallowed, between
 * levels).
 */
export function bcUnplaced(state: Readonly<GameState>): boolean {
  const c = uchain(state);
  return c !== null && c.c.pos === undefined;
}

/**
 * The stacking of the ball and chain: 'differ' unless both lie on one square, else which of the
 * two is higher in the pile ('chain': the chain is on top). ref: src/ball.c bc_order()
 */
export function bcOrder(state: Readonly<GameState>): 'differ' | 'chain' | 'ball' {
  const b = uball(state);
  const c = uchain(state);
  const bp = b?.c.pos;
  const cp = c?.c.pos;
  if (!b || !c || !bp || !cp || bp.level !== cp.level || bp.x !== cp.x || bp.y !== cp.y)
    return 'differ';
  return (c.c.item?.placed ?? 0) > (b.c.item?.placed ?? 0) ? 'chain' : 'ball';
}

/** The ball's `owt` beyond a fresh one's: `modData.nh.ballOwt[id]` (bonestab 'entity'). */
function ballOwtOf(state: Readonly<GameState>, id: EntityId): number | null {
  const t = nhOf(state)?.['ballOwt'];
  const v = isObj(t) ? t[String(id)] : undefined;
  return typeof v === 'number' ? v : null;
}

/**
 * A heavy iron ball's weight (obj->owt): the table's when it was made heavier, else `base` (the
 * object's oc_weight, 480). ref: src/mkobj.c weight() ("kludge for 'very' heavy iron ball")
 */
export const ballOwt = (state: Readonly<GameState>, ball: Entity, base = 480): number =>
  ballOwtOf(state, ball.id) ?? base;

/** Records a heavy iron ball's weight. */
export function setBallOwt(ctx: Pick<Ctx, 'state'>, id: EntityId, owt: number): void {
  let nh = nhOf(ctx.state);
  if (!nh) {
    nh = {};
    ctx.state.modData['nh'] = nh as Json;
  }
  let t = nh['ballOwt'];
  if (!isObj(t)) {
    t = {};
    nh['ballOwt'] = t;
  }
  (t as Record<string, number>)[String(id)] = owt;
}

type PlacebcFn = (ctx: Ctx) => void;
let placebcFn: PlacebcFn | null = null;

/** ball.ts hands down placebc() for the modules below it (engulf.ts's unstuck()). */
export function setPlacebc(fn: PlacebcFn): void {
  placebcFn = fn;
}

/** placebc() (ball.ts), late-bound. */
export const placebcLate = (ctx: Ctx): void => placebcFn?.(ctx);

/** ref: src/ball.c BC_BALL, BC_CHAIN (drag_ball()'s `bc_control` bits) */
export const BC_BALL = 1;
export const BC_CHAIN = 2;

/**
 * What drag_ball() decided for a move to (x, y): which of the two move (`control`), where they go
 * (`ballx`.. `chainy`, put down by moveBc() after the hero moved) and whether the drag costs her
 * two more moves (`causeDelay`). ref: src/ball.c drag_ball() (its out parameters)
 */
export interface DragResult {
  control: number;
  ballx: number;
  bally: number;
  chainx: number;
  chainy: number;
  causeDelay: boolean;
}

/**
 * The dragging functions for the modules below drag.ts and dragdown.ts (trap.ts, drown.ts,
 * hurtle.ts; actions.ts for dragdown.ts), registered at load (dragdown.ts's by index.ts).
 */
export interface DragFns {
  dragBall: (ctx: Ctx, x: number, y: number, allowDrag: boolean) => DragResult | null;
  moveBc: (ctx: Ctx, before: boolean, d: DragResult) => void;
  ballfall: (ctx: Ctx, ox?: { x: number; y: number }) => void;
  ballrelease: (ctx: Ctx, showmsg: boolean) => void;
  dragDown: (ctx: Ctx) => void;
  unplacebc: (ctx: Ctx) => void;
}
const dragFns: Partial<DragFns> = {};

/** drag.ts, dragdown.ts and ball.ts hand their functions down. */
export function setDragFns(fns: Partial<DragFns>): void {
  Object.assign(dragFns, fns);
}

/** drag_ball() (drag.ts), late-bound: null when the move is refused. */
export const dragBallLate = (
  ctx: Ctx,
  x: number,
  y: number,
  allowDrag: boolean,
): DragResult | null => (dragFns.dragBall ? dragFns.dragBall(ctx, x, y, allowDrag) : null);

/** move_bc() (drag.ts), late-bound. */
export const moveBcLate = (ctx: Ctx, before: boolean, d: DragResult): void =>
  dragFns.moveBc?.(ctx, before, d);

/** ballfall() (dragdown.ts), late-bound. */
export const ballfallLate = (ctx: Ctx, ox?: { x: number; y: number }): void =>
  dragFns.ballfall?.(ctx, ox);

/** ballrelease() (dragdown.ts), late-bound. */
export const ballreleaseLate = (ctx: Ctx, showmsg: boolean): void =>
  dragFns.ballrelease?.(ctx, showmsg);

/** drag_down() (dragdown.ts), late-bound. */
export const dragDownLate = (ctx: Ctx): void => dragFns.dragDown?.(ctx);

/** unplacebc() (ball.ts), late-bound. */
export const unplacebcLate = (ctx: Ctx): void => dragFns.unplacebc?.(ctx);

/**
 * C's `uball->where != OBJ_FREE`: punished and the ball is carried or lies on a square (not
 * between levels, not inside an engulfer).
 */
export function ballPlaced(state: Readonly<GameState>): boolean {
  const b = uball(state);
  return b !== null && (b.c.pos !== undefined || b.c.item?.carriedBy === state.playerId);
}

/**
 * welded(uball): she wields the cursed ball (will_weld(): a heavy iron ball is an erodeable
 * weapon); learns it is cursed. ref: src/wield.c welded()
 */
export function ballWelded(state: GameState): boolean {
  const it = uball(state)?.c.item;
  if (!it || it.carriedBy !== state.playerId || it.equipped !== 'weapon' || it.buc !== 'cursed')
    return false;
  it.known.buc = true;
  return true;
}

/** ball.ts's punishment functions for the modules below it (bury.ts). */
interface PunishFns {
  unpunish: (ctx: Ctx) => void;
  buriedBallToPunishment: (ctx: Ctx) => void;
}
const punishFns: Partial<PunishFns> = {};

/** ball.ts hands its functions down at load. */
export function setPunishFns(fns: Partial<PunishFns>): void {
  Object.assign(punishFns, fns);
}

/** unpunish() (ball.ts), late-bound. */
export const unpunishLate = (ctx: Ctx): void => punishFns.unpunish?.(ctx);

/** buried_ball_to_punishment() at her square (ball.ts), late-bound. */
export const buriedBallToPunishmentLate = (ctx: Ctx): void =>
  punishFns.buriedBallToPunishment?.(ctx);
