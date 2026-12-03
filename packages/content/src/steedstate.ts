// The steed: the monster the hero rides. ref: include/you.h u.usteed, u.urideturns, u.ugallop;
// include/youprop.h Flying, Swimming (`u.usteed && is_flyer()`, `is_swimmer()`)
//
// A leaf (core only). C takes the ridden monster off the map (remove_monster()) and keeps it in
// `u.usteed`, its mx,my kept equal to the hero's. Here the steed stays an ordinary monster entity
// (inventory, edog, timers, ids) with no `pos` while ridden, its id in `modData.nh.steed`, so every
// monster-at-a-square lookup misses it as C's m_at() does, and it goes wherever she goes (stairs,
// falls, teleports) because it has no square to leave behind. Every read of the steed goes through
// this module (m28 Q1), so the representation can change here alone.
//
// The dismount (steed.ts) is late-bound: the modules below steed.ts that throw her off (mondeath,
// dog, and later trap, drown, levitation, mhitu, polyself, breakarm, fumble) call
// dismountSteed() from here.
import {
  getPlayer,
  reindex,
  type Ctx,
  type Entity,
  type EntityId,
  type GameState,
  type PosComponent,
} from '@nh/core';

/**
 * Why she leaves the saddle (C's DISMOUNT_*): by choice (#ride), fell, thrown, knocked (by
 * knockback), poly (her form or the steed's can no longer ride),
 * engulfed (plucked off), generic (no message: the steed died or left), bones (she has died and
 * her level is being saved: the steed steps off her square). ref: include/hack.h DISMOUNT_*
 */
export type DismountReason =
  'bychoice' | 'fell' | 'thrown' | 'knocked' | 'poly' | 'engulfed' | 'generic' | 'bones';

/**
 * `modData.nh.steed`: the steed's id (u.usteed), the riding turns toward the next skill
 * exercise (u.urideturns), the gallop's turns left (u.ugallop) and the steed's is_flyer() and
 * is_swimmer() bits, cached at mount and when it changes shape so Flying and Swimming can be read
 * from the state alone (m28 Q10). `umoved` is C's u.umoved for the action in progress, kept only
 * while she rides (its one reader is the speed she gets from the steed): cleared before each
 * command, set when her move changed her square.
 */
export interface SteedState {
  id: EntityId;
  rideTurns?: number;
  gallop?: number;
  flyer?: true;
  swimmer?: true;
  umoved?: true;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** The steed's record, or null when she is not riding. */
export function steedState(state: Readonly<GameState>): Readonly<SteedState> | null {
  const nh = state.modData['nh'];
  const s = isObj(nh) ? nh['steed'] : undefined;
  return isObj(s) && typeof s['id'] === 'number' ? (s as unknown as SteedState) : null;
}

/** The steed's record for writing, or null. */
export function steedStateRw(ctx: Pick<Ctx, 'state'>): SteedState | null {
  return steedState(ctx.state) as SteedState | null;
}

/** u.usteed's id, or null. */
export const steedId = (state: Readonly<GameState>): EntityId | null =>
  steedState(state)?.id ?? null;

/** u.usteed: the ridden monster, or null (none, or it is gone: a dead steed is no steed). */
export function uSteed(state: Readonly<GameState>): Entity | null {
  const id = steedId(state);
  const e = id === null ? undefined : state.entities[String(id)];
  return e?.c.monster ? e : null;
}

/** `mtmp == u.usteed` */
export const isSteed = (state: Readonly<GameState>, id: EntityId): boolean => steedId(state) === id;

/** ref: include/youprop.h Riding (`u.usteed != 0`): she is in the saddle. */
export const riding = (state: Readonly<GameState>): boolean => steedId(state) !== null;

/** u.umoved while riding: her last command moved her (or tried to pull her out of lava). */
export const steedMoved = (state: Readonly<GameState>): boolean =>
  steedState(state)?.umoved === true;

/** `u.umoved = TRUE` (kept only while riding). ref: src/hack.c domove_core(), trapmove() */
export function setUmoved(ctx: Pick<Ctx, 'state'>): void {
  const s = steedStateRw(ctx);
  if (s) s.umoved = true;
}

/** `u.umoved = FALSE` before each command. ref: src/allmain.c moveloop_core() */
export function clearUmoved(ctx: Pick<Ctx, 'state'>): void {
  const s = steedStateRw(ctx);
  if (s) delete s.umoved;
}

/**
 * `svc.context.mv`: she is in the middle of a multi-turn move (running or travelling), when a
 * galloping steed goes faster. ref: include/context.h context.mv
 */
export function multiTurnMove(state: Readonly<GameState>): boolean {
  const occ = state.occupation?.action;
  return occ?.type === 'mod' && (occ.action === 'nh:run' || occ.action === 'nh:travel');
}

/** ref: include/skills.h P_BASIC */
const P_BASIC = 2;

/**
 * `u.usteed && P_SKILL(P_RIDING) < P_BASIC`: a restricted or unskilled rider cannot reach the
 * floor from the saddle. Reads the skill table (`modData.nh.skills`, skills.ts skillLevel())
 * directly so the floor-reach test stays a leaf. ref: src/engrave.c can_reach_floor()
 */
export function unskilledRider(state: Readonly<GameState>): boolean {
  if (!riding(state)) return false;
  const nh = state.modData['nh'];
  const skills = isObj(nh) ? nh['skills'] : undefined;
  const lv = isObj(skills) ? skills['riding'] : undefined;
  return (typeof lv === 'number' ? lv : 0) < P_BASIC;
}

/** Starts riding (`u.usteed = mtmp`, the cached bits) or stops (`u.usteed = 0`, u.ugallop = 0). */
export function setSteed(ctx: Pick<Ctx, 'state'>, s: SteedState | null): void {
  const md = ctx.state.modData;
  let nh = md['nh'];
  if (!isObj(nh)) {
    if (s === null) return;
    nh = {};
    md['nh'] = nh;
  }
  const r = nh as Record<string, unknown>;
  if (s === null) delete r['steed'];
  else r['steed'] = { ...s };
}

/**
 * Where the monster is: its own square, or for the steed (which has none) the hero's, as C keeps
 * `u.usteed->mx,my` equal to `u.ux,u.uy` (u_on_newpos()). Undefined for any other monster off
 * the map (migrating).
 */
export function monPos(state: Readonly<GameState>, mon: Entity): PosComponent | undefined {
  if (mon.c.pos) return mon.c.pos;
  if (!isSteed(state, mon.id)) return undefined;
  const p = getPlayer(state).c.pos;
  return p ? { ...p } : undefined;
}

/**
 * Runs `fn` with the steed standing on the hero's square (C's `mx,my == u.ux,u.uy`), for the few
 * calls that need its coordinates (a monster attacking it, a trap or a potion hitting it, its
 * meal at her square). The square is lent only if the steed has none; afterwards it is taken back
 * if the steed still exists and is still her steed, wherever it stands (a ridden steed has no
 * square: a teleport of the steed inside `fn` takes her along, rloc()'s `tele()`, and leaves the
 * lent square behind). Nested calls lend nothing.
 * The lent square is visible to monster-at-a-square lookups while `fn` runs. A steed killed inside
 * `fn` leaves its corpse and things on her square, as in C.
 */
export function withSteedAt<T>(ctx: Pick<Ctx, 'state'>, fn: () => T): T {
  const steed = uSteed(ctx.state);
  const hp = getPlayer(ctx.state).c.pos;
  if (!steed || steed.c.pos || !hp) return fn();
  steed.c.pos = { ...hp };
  reindex(ctx.state, steed);
  try {
    return fn();
  } finally {
    const s = ctx.state.entities[String(steed.id)];
    if (s?.c.monster && s.c.pos && isSteed(ctx.state, s.id)) delete s.c.pos;
  }
}

type Dismount = (ctx: Ctx, reason: DismountReason, knock?: { x: number; y: number }) => void;
let dismountFn: Dismount | null = null;

/** steed.ts hands down dismount_steed() (it sits above the modules that call it). */
export function setDismountSteed(fn: Dismount): void {
  dismountFn = fn;
}

/**
 * She leaves the saddle (nothing happens when she is not riding). A steed that is gone (dead,
 * genocided) is handled as C's DEADMONSTER(): she stays where she is. `knock`: the direction
 * she is knocked in ('knocked': C's u.dx, u.dy). ref: src/steed.c dismount_steed()
 */
export function dismountSteed(
  ctx: Ctx,
  reason: DismountReason,
  knock?: { x: number; y: number },
): void {
  if (riding(ctx.state)) dismountFn?.(ctx, reason, knock);
}
