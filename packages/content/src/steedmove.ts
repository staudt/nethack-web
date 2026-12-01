// Moving on the steed: a steed that will not go, and the riding skill trained by moving.
// ref: src/steed.c stucksteed(), exercise_steed()
//
// Below steed.ts (which reaches the monsters' movement through the steed's own turn) so the
// hero's movement (actions.ts) can ask it.
import { type Ctx } from '@nh/core';
import { meating } from './dog';
import { yMonnam } from './perception';
import { helpless } from './shk';
import { useSkill } from './skills';
import { steedStateRw, uSteed } from './steedstate';

const say = (ctx: Ctx, key: string, params: Record<string, string>): void =>
  ctx.emit({ type: 'msg', key, params });

/**
 * Whether the steed refuses to go: it is asleep or cannot move ("Your pony won't move!"), or with
 * `checkFeeding` it is in the middle of a meal ("Your pony is still eating."). False on foot.
 * ref: src/steed.c stucksteed()
 */
export function stucksteed(ctx: Ctx, checkFeeding: boolean): boolean {
  const steed = uSteed(ctx.state);
  if (!steed) return false;
  // check whether steed can move
  if (helpless(ctx, steed.id)) {
    say(ctx, 'steed.wont_move', { mon: yMonnam(ctx, steed) });
    return true;
  }
  // optionally check whether steed is in the midst of a meal
  if (checkFeeding && meating(ctx, steed.id)) {
    say(ctx, 'steed.still_eating', { mon: yMonnam(ctx, steed) });
    return true;
  }
  return false;
}

/**
 * A move on the steed: it takes many turns of riding to exercise skill, one practice point every
 * 100 moves (u.urideturns). ref: src/steed.c exercise_steed()
 */
export function exerciseSteed(ctx: Ctx): void {
  const st = steedStateRw(ctx);
  if (!st) return;
  const n = (st.rideTurns ?? 0) + 1;
  if (n >= 100) {
    delete st.rideTurns;
    useSkill(ctx, 'riding', 1);
  } else st.rideTurns = n;
}
