// Unaware: the hero asleep, fainted or knocked out. A leaf (core only), so the message helpers
// (hear.ts, deaf.ts) can ask it without importing the modules that make her helpless.
// ref: src/hack.c unconscious(); include/youprop.h Unaware
import { getPlayer, type Ctx } from '@nh/core';

/** Asleep, fainted or knocked out. ref: src/hack.c unconscious() (Unaware) */
export function unaware(ctx: Pick<Ctx, 'state'>): boolean {
  const r = getPlayer(ctx.state).c.helpless?.reasonKey;
  return r === 'helpless.asleep' || r === 'helpless.fainted' || r === 'helpless.rotten_food';
}
