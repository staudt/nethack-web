// The hero's conducts: how many times she broke each voluntary challenge (C's u.uconduct,
// `modData.nh.conduct`, a counter absent = 0). A leaf (core only), so that any module can
// count. The counters change nothing in play except where C reads them (a chaotic's wraith
// sacrifice, the smell of stone to flesh, the first #turn); #conduct and the end of the game
// show them (doconduct.ts). ref: include/you.h struct u_conduct
import type { Ctx, GameState } from '@nh/core';

/** The thirteen counters (hf_reserved1 and the reserved slots are not kept). */
export type Conduct =
  | 'unvegetarian'
  | 'unvegan'
  | 'food'
  | 'gnostic'
  | 'weaphit'
  | 'killer'
  | 'literate'
  | 'polypiles'
  | 'polyselfs'
  | 'wishes'
  | 'wisharti'
  | 'sokocheat'
  | 'pets';

type Counters = Partial<Record<Conduct, number>>;

const counters = (state: Readonly<GameState>): Counters | undefined =>
  (state.modData['nh'] as { conduct?: Counters } | undefined)?.conduct;

/** u.uconduct.<c> */
export const conductOf = (state: Readonly<GameState>, c: Conduct): number =>
  counters(state)?.[c] ?? 0;

/**
 * u.uconduct.<c> += n; returns the old count, as C's `if (!u.uconduct.x++)` reads it (0: this
 * was the first time).
 */
export function bumpConduct(ctx: Pick<Ctx, 'state'>, c: Conduct, n = 1): number {
  const nh = (ctx.state.modData['nh'] ??= {}) as { conduct?: Counters };
  const conduct = (nh.conduct ??= {});
  const old = conduct[c] ?? 0;
  conduct[c] = old + n;
  return old;
}

/** u.uconduct.<c> = n (check_leash()'s and known_hitum()'s restored counts). */
export function setConduct(ctx: Pick<Ctx, 'state'>, c: Conduct, n: number): void {
  const nh = (ctx.state.modData['nh'] ??= {}) as { conduct?: Counters };
  const conduct = (nh.conduct ??= {});
  if (n) conduct[c] = n;
  else {
    delete conduct[c];
    if (Object.keys(conduct).length === 0) delete nh.conduct;
  }
}
