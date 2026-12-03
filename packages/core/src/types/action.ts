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
  | { type: 'mod'; action: DefId; args?: Json };

export type ActionType = PlayerAction['type'];
