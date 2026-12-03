import type { DefId, Json } from './common';

export type Dir = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

export type PlayerAction =
  | { type: 'move'; dir: Dir }
  | { type: 'wait' }
  | { type: 'search' }
  | { type: 'answer'; promptId: string; value: Json }
  /** Performs the next move of the multi-turn action in `state.occupation` (no-op if none). */
  | { type: 'continue' }
  /**
   * m33: sets a game option (an `OptionDef` of `when: 'game'`) to `value`; zero time, recorded
   * like any action. The engine handles it (no ActionDef may): an unknown id, a new-game-only
   * option or a bad value throws. A value equal to the default removes the setting. Not an
   * `actionsFor` offer: the options sheet (`CoreQuery.options()`) is its surface.
   * ref: src/options.c doset()
   */
  | { type: 'option'; id: DefId; value: Json }
  /**
   * m33: a repeat count (C's `multi`): the engine performs `action` (any action but `count`,
   * `option`, `answer` and `continue`) and keeps an occupation that performs it again on each
   * `continue` until it has been performed `n` times (1 <= n <= `MAX_COUNT`, 32767), or a move is
   * interrupted (`ctx.interrupt()`, C's `nomul(0)`), takes no time or asks a prompt. An action
   * that is itself multi-turn (`continues`) is capped at `n` moves. Content reads the repeats
   * still to come with `ctx.multi()`. Not an `actionsFor` offer: the ui builds it from a typed
   * count or its Count entry. ref: src/cmd.c parse() get_count(), rhack(); src/allmain.c
   * moveloop_core() `gm.multi > 0`
   */
  | { type: 'count'; n: number; action: PlayerAction }
  | { type: 'mod'; action: DefId; args?: Json };

export type ActionType = PlayerAction['type'];
