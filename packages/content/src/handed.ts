// The hero's handedness (C's `u.uhandedness`), drawn at game start as 5.0 does: 1 in 10 heroes
// are left-handed. Kept in `modData.nh.handed` (bonestab 'game'); a state without it reads as
// right-handed. A leaf (core only). Its readers: the boomerang's curve (boomerang.ts), the ring
// on her weapon hand (jewelry.ts, steal.ts, towel.ts), the inventory's hand texts (objnam.ts),
// "dominant right hand" (itemactions.ts), enlightenment (attributes.ts) and bones' asymmetrical
// weapons (itemactions.ts fixGhostlyObj()).
// ref: src/u_init.c u_init_misc(); include/you.h URIGHTY, ULEFTY, RING_ON_PRIMARY,
// RING_ON_SECONDARY
import type { Ctx, GameState, Json } from '@nh/core';

export type Handedness = 'right' | 'left';

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** Her handedness (right-handed unless the record says otherwise). */
export function handedness(state: Readonly<GameState>): Handedness {
  const nh = state.modData['nh'];
  return isObj(nh) && nh['handed'] === 'left' ? 'left' : 'right';
}

/** ref: include/you.h URIGHTY */
export const uRighty = (state: Readonly<GameState>): boolean => handedness(state) === 'right';
/** ref: include/you.h ULEFTY */
export const uLefty = (state: Readonly<GameState>): boolean => handedness(state) === 'left';

export function setHandedness(ctx: Pick<Ctx, 'state'>, h: Handedness): void {
  let nh = ctx.state.modData['nh'];
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh as Json;
  }
  (nh as Record<string, unknown>)['handed'] = h;
}

/**
 * "roughly based on distribution in human population": `rn2(10) ? RIGHT_HANDED : LEFT_HANDED`.
 * ref: src/u_init.c u_init_misc() (after her HP, Pw and alignment, before the kit)
 */
export function uInitHandedness(ctx: Pick<Ctx, 'state' | 'rng'>): void {
  setHandedness(ctx, ctx.rng.rn2(10) ? 'right' : 'left');
}

/** The ring slot of her weapon hand. ref: include/you.h RING_ON_PRIMARY */
export const primaryRingSlot = (state: Readonly<GameState>): 'ringL' | 'ringR' =>
  uLefty(state) ? 'ringL' : 'ringR';

/** The ring slot of her other hand. ref: include/you.h RING_ON_SECONDARY */
export const secondaryRingSlot = (state: Readonly<GameState>): 'ringL' | 'ringR' =>
  uLefty(state) ? 'ringR' : 'ringL';
