// m33: the role-play options' game state (C's u.uroleplay). `pauper` and `nudist` are new-game
// options (options.ts) read where C reads them; the nudist conduct is kept apart in
// `modData.nh.nudist` (true while she has worn no armor; absent otherwise), as C clears
// u.uroleplay.nudist when armor is worn while the option itself cannot change in play. A leaf.
// ref: include/you.h struct u_roleplay; src/options.c optfn_boolean() (pauper implies nudist);
// src/worn.c setworn()
import type { Ctx, GameState } from '@nh/core';

/** u.uroleplay.nudist: she started as a nudist (or a pauper) and has never worn armor. */
export const isNudist = (state: Readonly<GameState>): boolean =>
  (state.modData['nh'] as { nudist?: boolean } | undefined)?.nudist === true;

/** At new game: the `nudist` option, or `pauper` (which implies it). */
export function startNudist(ctx: Pick<Ctx, 'state'>): void {
  ((ctx.state.modData['nh'] ??= {}) as { nudist?: boolean }).nudist = true;
}

/** Armor worn: the conduct is broken. ref: src/worn.c setworn() `u.uroleplay.nudist = FALSE` */
export function breakNudist(state: GameState): void {
  const nh = state.modData['nh'] as { nudist?: boolean } | undefined;
  if (nh?.nudist) delete nh.nudist;
}
