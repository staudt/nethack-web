// m33: repeat counts as content sees them (a leaf: core only). Core's `count` action repeats a
// command; `ctx.multi()` is C's `gm.multi` while it does.
// ref: src/cmd.c parse(); src/allmain.c moveloop_core(), interrupt_multi()
import type { Ctx, GameState } from '@nh/core';

/** C's `context.run || context.travel`: her occupation is a run or travel. */
export function runningOrTravelling(state: Readonly<GameState>): boolean {
  const occ = state.occupation?.action;
  return occ?.type === 'mod' && (occ.action === 'nh:run' || occ.action === 'nh:travel');
}

/**
 * Stops a counted command (not a run or travel) with `key` ("You are in full health."): HP or
 * energy regeneration reached the maximum. ref: src/allmain.c interrupt_multi() (Norep: a plain
 * message; flags.verbose is always on)
 */
export function interruptMulti(
  ctx: Pick<Ctx, 'multi' | 'interrupt' | 'emit' | 'state'>,
  key: string,
): void {
  if (ctx.multi() > 0 && !runningOrTravelling(ctx.state)) {
    ctx.interrupt();
    ctx.emit({ type: 'msg', key });
  }
}
