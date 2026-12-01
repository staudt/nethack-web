// C's `hero_seq`: a number that changes with each move the hero makes. A leaf (core only), so the
// stethoscope and the shop code can both use it.
// ref: src/allmain.c moveloop_core() `hero_seq = moves << 3`, `hero_seq++`
import { getPlayer, type Ctx } from '@nh/core';

/** The turn and the hero's movement points left (both change with each move she makes). */
export function heroSeq(ctx: Pick<Ctx, 'state'>): [number, number] {
  return [ctx.state.turn, getPlayer(ctx.state).c.actor?.energy ?? 0];
}

/** heroSeq() as one number (the movement points modulo 4096 below the turn). */
export function heroSeqNum(ctx: Pick<Ctx, 'state'>): number {
  const [turn, energy] = heroSeq(ctx);
  return turn * 4096 + (((energy % 4096) + 4096) % 4096);
}
