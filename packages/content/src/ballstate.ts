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
