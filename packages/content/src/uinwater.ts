// u.uinwater, readable from anywhere: a leaf (core only) for hear.ts; uwater.ts owns the rest
// (setting it, the water rules) and re-exports this.
import type { Ctx } from '@nh/core';

/** Underwater, u.uinwater: she is in the water (a swimmer, amphibious or breathless form). */
export const uinwater = (ctx: Pick<Ctx, 'state'>): boolean =>
  (ctx.state.modData['nh'] as { uinwater?: boolean } | undefined)?.uinwater === true;
