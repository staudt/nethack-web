// The hero's Stealth. ref: include/youprop.h Stealth (`(HStealth || EStealth) && !BStealth`);
// src/polyself.c steed_vs_stealth()
//
// A leaf (props, the trap state, the steed's record). C sets BStealth's FROMOUTSIDE bit when she
// mounts, lands or takes to the air (steed_vs_stealth()); here it is worked out when asked: riding
// on the ground blocks her Stealth.
import { type Ctx } from '@nh/core';
import { P, heroHas } from './props';
import { steedState } from './steedstate';
import { flying, levitating } from './trapstate';

/**
 * BStealth's FROMOUTSIDE: she rides, and neither she and her steed fly nor she levitates.
 * ref: src/polyself.c steed_vs_stealth()
 */
export function steedBlocksStealth(ctx: Pick<Ctx, 'state'>): boolean {
  return steedState(ctx.state) !== null && !flying(ctx) && !levitating(ctx);
}

/** Stealth: she has it from anywhere and riding does not block it. ref: include/youprop.h */
export const heroStealthy = (ctx: Pick<Ctx, 'state'>): boolean =>
  heroHas(ctx.state, P.STEALTH) && !steedBlocksStealth(ctx);
