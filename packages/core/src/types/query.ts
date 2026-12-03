import type { DefId, EntityId, Json, LevelId, Msg, Params, Pos } from './common';
import type { Trap } from './level';
import type { PlayerAction } from './action';

export type Target =
  | { kind: 'self' }
  | { kind: 'cell'; pos: Pos }
  | { kind: 'entity'; id: EntityId }
  /** An object in the hero's inventory; offers for any other item are empty. */
  | { kind: 'item'; id: EntityId };

export interface ActionOffer {
  action: PlayerAction;
  labelKey: string;
  params?: Params;
  /**
   * How fitting the offer is where it is made, higher first; default 0. `actionsFor` sorts by it
   * (ties keep registration order), so a menu opens with what the place suggests: pick up on a
   * pile, open next to a door.
   */
  priority?: number;
  /** Id of the mod that offered it. */
  source: string;
}

export interface Description {
  terrain: DefId | null;
  remembered: boolean;
  visible: boolean;
  /**
   * Creatures on the cell (visible cells only). `name` (m32) is the hero's description of a
   * creature shown as itself, or of herself, when a `PerceptionDef.lookAt` gives one ("tame
   * kitten called Tibbles"); without it the ui names the shown `def`.
   */
  entities: { id: EntityId; def: DefId; name?: Msg }[];
  /** Objects on the cell, top of the pile first, as shown ids (appearances); visible cells only. */
  objects: { id: EntityId; def: DefId; name: Msg }[];
  /** A trap the hero has seen on the cell (TrapDef id), visible or remembered. */
  trap: DefId | null;
  /**
   * m25: the overlay drawn on the cell while it is visible (`PerceptionDef.overlays`: an
   * AppearanceDef id; its id is its message key,
   * as for terrain and creatures). While it is shown, `objects` is empty and
   * `entities` lists only the creatures shown over it. ref: src/pager.c lookat()
   */
  overlay?: DefId;
}

/** m33: what an option holds: a switch, one of `choices`, a subset of them, text or a number. */
export type OptionKind = 'bool' | 'choice' | 'set' | 'text' | 'int';

/**
 * m33: a game option as a generic options sheet sees it (plain data from an `OptionDef`), with
 * its current value (the default where no game is in play: `CharacterChoices.options`).
 */
export interface OptionView {
  id: DefId;
  labelKey: string;
  helpKey?: string;
  section?: string;
  kind: OptionKind;
  choices?: { value: string; labelKey: string }[];
  min?: number;
  max?: number;
  maxLength?: number;
  when: 'game' | 'new';
  default: Json;
  value: Json;
}

/** Read-only queries, answered from player knowledge only. */
export interface CoreQuery {
  describe(pos: Pos): Description;
  actionsFor(target: Target): ActionOffer[];
  /** A* over remembered passable cells, 8-dir. Excludes the start; null if unreachable. */
  pathTo(pos: Pos): Pos[] | null;
  /** The trap at `pos` of `level` if the hero has seen it, else null (game logic uses core `trapAt`). */
  trapAt(level: LevelId, pos: Pos): Readonly<Trap> | null;
  /** m33: every registered game option in registration order, with its value in this game. */
  options(): OptionView[];
}

/** CoreQuery as seen across the worker boundary. */
export type AsyncCoreQuery = {
  [K in keyof CoreQuery]: (...args: Parameters<CoreQuery[K]>) => Promise<ReturnType<CoreQuery[K]>>;
};
