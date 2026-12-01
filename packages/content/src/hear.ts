// "You hear ...": every sound C reports through You_hear() goes through youHear(), whose key is
// the heard thing ("bubbling water."), wrapped by `hear.you`, `hear.barely` (Underwater) or
// `hear.dream` (Unaware); nothing while she is Deaf and awake. Texts C prints with pline()
// keep their "You hear" and test Deaf at their sites (m30 Q3).
// ref: src/pline.c You_hear()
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
