// A monster's movement for a turn. ref: src/mon.c mcalcmove()
//
// A leaf (core, the worn-items and mstate tables): the monsters' brain (brains.ts) and the hero's
// speed while she rides (stats.ts heroMovement(), C's u_calc_moveamt()) both use it.
import { NORMAL_SPEED, type Ctx, type EntityId, type Rng } from '@nh/core';
import { mspeed } from './mstate';
import { wornIn } from './props';

/**
 * Movement points a monster gains this turn: its speed, adjusted when slowed or hasted, for a
 * galloping steed while she runs or travels times 4/3 or 5/3 (`rn2(2)`), randomly rounded to a
 * multiple of NORMAL_SPEED (so a speed-6 monster gets 12 half of the time, 0 otherwise).
 * ref: src/mon.c mcalcmove() with m_moving TRUE (`gallop`: `mon == u.usteed && u.ugallop &&
 * svc.context.mv`)
 */
export function mcalcmove(
  rng: Rng,
  speed: number,
  mspeedv: 'slow' | 'fast' | null = null,
  gallop = false,
): number {
  let mmove = speed;
  // MSLOW: lose 1/3 of the speed below 12 but 2/3 above; MFAST: gain 1/3
  if (mspeedv === 'slow') {
    if (mmove < NORMAL_SPEED) mmove = Math.trunc((2 * mmove + 1) / 3);
    else mmove = 4 + Math.trunc(mmove / 3);
  } else if (mspeedv === 'fast') mmove = Math.trunc((4 * mmove + 2) / 3);
  // increase movement by a factor of 1.5; also increase variance of movement speed (if it's
  // naturally 24, we don't want it to always become 36)
  if (gallop) mmove = Math.trunc(((rng.rn2(2) ? 4 : 5) * mmove) / 3);
  const mmoveAdj = mmove % NORMAL_SPEED;
  mmove -= mmoveAdj;
  if (rng.rn2(NORMAL_SPEED) < mmoveAdj) mmove += NORMAL_SPEED;
  return mmove;
}

/**
 * mcalcmove(mon, TRUE) for an entity: its speed, MFAST while it wears speed boots whatever its
 * permanent speed (ref: src/worn.c mon_adjust_speed(), update_mon_extrinsics()), else its mspeed.
 */
export function monMovement(ctx: Pick<Ctx, 'state' | 'rng'>, id: EntityId, gallop = false): number {
  const a = ctx.state.entities[String(id)]?.c.actor;
  const boots = wornIn(ctx.state, id, 'boots')?.def === 'nh:speed_boots';
  return mcalcmove(ctx.rng, a?.speed ?? 12, boots ? 'fast' : mspeed(ctx, id), gallop);
}
