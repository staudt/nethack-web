// "You hear ...": every sound C reports through You_hear() goes through youHear(), whose key is
// the heard thing ("bubbling water."), wrapped by `hear.you`, `hear.barely` (Underwater) or
// `hear.dream` (Unaware); nothing while she is Deaf and awake. Texts C prints with pline()
// keep their "You hear" and test Deaf at their sites (m30 Q3). youFeel() and youSee() are
// You_feel() and You_see() the same way ("You dream that you feel ..."), used where a helpless
// hero can meet them (m30 Q4); elsewhere the texts keep their "You feel" / "You see".
// ref: src/pline.c You_hear(), You_feel(), You_see()
import type { Ctx, Msg } from '@nh/core';
import { unaware } from './aware';
import { deaf } from './deafstate';
import { uinwater } from './uinwater';

/**
 * "You hear {line}", "You barely hear {line}" under water, "You dream that you hear {line}"
 * while Unaware; nothing when Deaf (and awake: a deaf sleeper still dreams). `key` is the text
 * of what she hears. ref: src/pline.c You_hear() (no `flags.acoustics`)
 */
export function youHear(
  ctx: Pick<Ctx, 'state' | 'emit'>,
  key: string,
  params?: Msg['params'],
): void {
  const dreaming = unaware(ctx);
  if (deaf(ctx.state) && !dreaming) return;
  const line: Msg = { key, ...(params ? { params } : {}) };
  ctx.emit({
    type: 'msg',
    key: uinwater(ctx) ? 'hear.barely' : dreaming ? 'hear.dream' : 'hear.you',
    params: { line },
  });
}

/**
 * "You feel {line}", or "You dream that you feel {line}" while Unaware. `key` is the text of what
 * she feels ("a strange vibration."). ref: src/pline.c You_feel()
 */
export function youFeel(
  ctx: Pick<Ctx, 'state' | 'emit'>,
  key: string,
  params?: Msg['params'],
): void {
  const line: Msg = { key, ...(params ? { params } : {}) };
  ctx.emit({ type: 'msg', key: unaware(ctx) ? 'hear.feel_dream' : 'hear.feel', params: { line } });
}

/**
 * "You see {line}", or "You dream that you see {line}" while Unaware. A blind hero's "You sense"
 * is not needed: every caller tests Blind first ("caller should have caught this").
 * ref: src/pline.c You_see()
 */
export function youSee(
  ctx: Pick<Ctx, 'state' | 'emit'>,
  key: string,
  params?: Msg['params'],
): void {
  const line: Msg = { key, ...(params ? { params } : {}) };
  ctx.emit({ type: 'msg', key: unaware(ctx) ? 'hear.see_dream' : 'hear.see', params: { line } });
}
