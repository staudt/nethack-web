import type { PlayerAction } from './action';
import type { BonesFile, BonesIO } from './bones';
import type { DefId, Json, ModRef } from './common';
import type { Alignment, Character, Gender } from './entity';
import type { GameEvent } from './event';
import type { Prompt } from './prompt';
import type { CoreQuery, OptionView } from './query';
import type { ViewUpdate } from './view';
import type { GameState } from './state';

export interface Replay {
  seed: number;
  width: number;
  height: number;
  mods: ModRef[];
  /**
   * The character the game started with (always concrete: random picks are resolved first),
   * with the player's name when it had one.
   */
  character: Character;
  actions: PlayerAction[];
  /**
   * m33: the game options the game started with (the valid new-game options away from their
   * defaults, as `GameState.options` held them before the first action); absent when none.
   */
  options?: Record<DefId, Json>;
  /**
   * m31: every bones file the game read, in order (a copy of each as it was read); a replay is
   * run with these as its bones source, so it reproduces without the device. Absent when none.
   */
  bones?: BonesFile[];
}

/** A role as the character menus see it (plain data from a RoleDef). */
export interface RoleChoice {
  id: DefId;
  nameKey: string;
  nameKeyFemale?: string;
  races: DefId[];
  genders: Gender[];
  aligns: Alignment[];
}

/** A race as the character menus see it (plain data from a RaceDef). */
export interface RaceChoice {
  id: DefId;
  nameKey: string;
  adjKey: string;
  genders: Gender[];
  aligns: Alignment[];
}

/** What a new game can start as: the roles in menu order, the races in registration order. */
export interface CharacterChoices {
  roles: RoleChoice[];
  races: RaceChoice[];
  /** m33: the game options in registration order, each with its default as its value. */
  options: OptionView[];
}

export interface SaveFile {
  format: 'nh-ts';
  version: 13;
  mods: ModRef[];
  state: GameState;
  replay: Replay;
}

export type ToCore =
  /**
   * Starts a game. `character` fields left out take the defaults (the first registered role, then
   * the first race, gender and alignment the others allow); a forbidden combination is an error.
   * Its `name` is the player's (the app's name option; none when left out).
   */
  | {
      t: 'new';
      seed: number;
      width: number;
      height: number;
      character?: Partial<Character>;
      /** m31: the device's bones files (the pool the game may find them in); none when left out. */
      bones?: BonesFile[];
      /**
       * m33: game options for the new game (the device's preferences), by option id; an unknown
       * id or a bad value is dropped (a stale preference never blocks a game).
       */
      options?: Record<DefId, Json>;
    }
  /** Asks for the character menus' data; answered by `choices` with the same id, game or not. */
  | { t: 'choices'; id: number }
  /** `bones`: the device's bones files, as with `new`. */
  | { t: 'load'; save: string; bones?: BonesFile[] }
  | { t: 'act'; action: PlayerAction }
  | { t: 'query'; id: number; q: keyof CoreQuery; args: Json[] }
  | { t: 'save' }
  | { t: 'hash' };

export type FromCore =
  | {
      t: 'view';
      view: ViewUpdate;
      events: GameEvent[];
      prompt: Prompt | null;
      /** A multi-turn action is in progress; the client sends `continue` (after a delay) or cancels. */
      continuing: boolean;
    }
  | { t: 'reply'; id: number; result: Json }
  | { t: 'saved'; save: string }
  | { t: 'hash'; hash: string }
  | ({ t: 'choices'; id: number } & CharacterChoices)
  /**
   * m31: after the `view` of a step (or `new`) that read or made bones files: the files made
   * (to store unless the key is taken, or `replace`), and the keys of the files read and not
   * kept (to delete from the device).
   */
  | { t: 'bones'; made: BonesIO['made']; used: string[] }
  | { t: 'error'; message: string };
