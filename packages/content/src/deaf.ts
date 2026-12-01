// Deafness: the DEAF property (a timed intrinsic, as Blinded), make_deaf() and Hear_again().
// ref: include/youprop.h Deaf; src/potion.c make_deaf(); src/eat.c Hear_again();
// src/timeout.c nh_timeout() DEAF
//
// Low in the module graph (props, aware and deafstate only): the sources and the cures import it;
// `deaf()` itself is deafstate.ts's (a leaf, for hear.ts). No extrinsic source in vanilla (C's EDeaf
// has none either; the `deaf` role-play option is not ported).
import { getPlayer, type Ctx, type GameState, type ModApi } from '@nh/core';
import { unaware } from './aware';
import { deaf } from './deafstate';
import { P, incrItimeout, setItimeout, setTimeoutExpiry, timeoutLeft } from './props';

export { deaf };

/** Turns of deafness left (HDeaf & TIMEOUT). */
export const deafTimeout = (state: Readonly<GameState>): number =>
  timeoutLeft(state, state.entities[String(state.playerId)], P.DEAF);

/**
 * Sets the hero's deafness timer to `xtime` turns (0 ends it): "You are unable to hear
 * anything." / "You can hear again." when it turns on or off, nothing while she is Unaware.
 * ref: src/potion.c make_deaf()
 */
export function makeDeaf(ctx: Pick<Ctx, 'state' | 'emit'>, xtime: number, talk: boolean): void {
  const hero = getPlayer(ctx.state);
  const p = hero.c.props?.[P.DEAF];
  // old = HDeaf: the permanent bits or the timer
  const old = p !== undefined && (p.intrinsic || timeoutLeft(ctx.state, hero, P.DEAF) > 0);
  if (unaware(ctx)) talk = false;
  setItimeout(ctx.state, hero, P.DEAF, xtime);
  if ((xtime !== 0) !== old && talk)
    ctx.emit({ type: 'msg', key: old && !deaf(ctx.state) ? 'deaf.hear_again' : 'deaf.unable' });
}

/** Lengthens the deafness by `turns`, silently. ref: incr_itimeout(&HDeaf, n) */
export function incrDeaf(ctx: Pick<Ctx, 'state'>, turns: number): void {
  incrItimeout(ctx.state, getPlayer(ctx.state), P.DEAF, turns);
}

/**
 * Deafness about to end keeps 5 turns, so she does not "hear again" as she turns to stone or
 * slime. ref: src/timeout.c nh_timeout() stoned and slimed `case 2` ("avoid Hear_again at tail
 * end")
 */
export function deafAtLeast5(ctx: Pick<Ctx, 'state'>): void {
  const left = deafTimeout(ctx.state);
  if (left > 0 && left < 5) setItimeout(ctx.state, getPlayer(ctx.state), P.DEAF, 5);
}

/**
 * Waking up after fainting or rotten food: half the time the deafness goes too, silently.
 * ref: src/eat.c Hear_again()
 */
export function hearAgain(ctx: Pick<Ctx, 'state' | 'emit' | 'rng'>): void {
  if (!ctx.rng.rn2(2)) makeDeaf(ctx, 0, false);
}

/**
 * The deafness timer running out: "You can hear again." and her occupation stops.
 * ref: src/timeout.c nh_timeout() `case DEAF: set_itimeout(&HDeaf, 1L); make_deaf(0L, TRUE);
 * if (!Deaf) stop_occupation();`
 */
export function registerDeaf(api: ModApi): void {
  setTimeoutExpiry(P.DEAF, (ctx) => {
    setItimeout(ctx.state, getPlayer(ctx.state), P.DEAF, 1);
    makeDeaf(ctx, 0, true);
    if (!deaf(ctx.state)) ctx.interrupt();
  });
  // ref: src/botl.c the Deaf condition
  api.defineStatus({
    id: 'nh:deaf',
    field: 'deaf',
    value: (state) => (deaf(state) ? 1 : null),
  });
}
