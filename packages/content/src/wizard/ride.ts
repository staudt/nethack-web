import {
  DIRS,
  DIR_LIST,
  NORMAL_SPEED,
  getLevel,
  getPlayer,
  inBounds,
  type ActionDef,
  type Ctx,
  type Dir,
  type Json,
  type Offer,
} from '@nh/core';
import { healLegs, legsInNoShape, woundedLegSides, BOTH_SIDES } from '../legs';
import { P, hasProp } from '../props';
import { mountSteed, saddledMonsterAt } from '../steed';
import { riding } from '../steedstate';
import { mAt } from '../wormstate';

export const WIZ_RIDE = 'wiz:ride';

const dirOf = (raw: unknown): Dir | null => DIR_LIST.find((d) => d === raw) ?? null;

/** mount_steed(mtmp, TRUE) on the monster in direction `dir`. */
function forceMount(ctx: Ctx, dir: Dir): number {
  const hp = getPlayer(ctx.state).c.pos;
  if (!hp) return 0;
  const level = getLevel(ctx.state, hp.level);
  const x = hp.x + DIRS[dir].x;
  const y = hp.y + DIRS[dir].y;
  if (!inBounds(level, x, y)) return 0;
  return mountSteed(ctx, mAt(ctx.state, level.id, x, y), true, { x, y }) ? NORMAL_SPEED : 0;
}

/**
 * Wizard mode's forced mount (m28 Q6): C's "Force the mount to succeed?" answered yes inside
 * #ride, offered as "Wizard: force mount" on an adjacent saddled monster she sees. A forced mount
 * skips hallucination, the load, sight, tameness loss, the slip and the other soft checks, and
 * says nothing on success. With wounded legs it first asks "Heal your legs?" (no: no mount).
 * ref: src/steed.c doride() (`wizard && y_n("Force the mount to succeed?")`), mount_steed(force)
 */
export const wizRide: ActionDef = {
  id: WIZ_RIDE,
  labelKey: 'action.wiz:ride',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (target.kind !== 'cell' || riding(ctx.state)) return [];
    const seen = saddledMonsterAt(ctx, target.pos);
    const hp = getPlayer(ctx.state).c.pos;
    if (!seen || !hp) return [];
    const dir = DIR_LIST.find(
      (d) => DIRS[d].x === target.pos.x - hp.x && DIRS[d].y === target.pos.y - hp.y,
    );
    if (!dir) return [];
    return [
      {
        action: { type: 'mod', action: WIZ_RIDE, args: { dir } },
        labelKey: 'action.wiz:ride_mon',
        params: { target: `@${seen.shown}` },
      },
    ];
  },
  perform(ctx, action) {
    const dir = action.type === 'mod' ? dirOf((action.args as { dir?: unknown })?.dir) : null;
    if (!dir) return 0;
    const h = getPlayer(ctx.state);
    // mount_steed(): "Your legs are in no shape for riding." then "Heal your legs?"
    if (!riding(ctx.state) && hasProp(h, P.WOUNDED_LEGS)) {
      legsInNoShape(ctx, 'legs.riding');
      const both = (woundedLegSides(ctx) & BOTH_SIDES) === BOTH_SIDES;
      ctx.ask(
        { id: 'wiz-ride-heal', kind: 'yn', key: both ? 'wiz.ride.heal_legs' : 'wiz.ride.heal_leg' },
        WIZ_RIDE,
        { dir },
      );
      return 0;
    }
    return forceMount(ctx, dir);
  },
  answer(ctx, value: Json, data: Json) {
    const dir = dirOf((data as { dir?: unknown } | null)?.dir);
    if (!dir || value !== true) return 0;
    healLegs(ctx, 0);
    return forceMount(ctx, dir);
  },
};
