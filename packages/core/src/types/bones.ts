import type { Json, ModRef } from './common';

/** The `format` of every bones file. */
export const BONES_FORMAT = 'nh-ts-bones';

/**
 * m31: a bones file, the plain-data envelope core hands out and takes in (C's bones file: a dead
 * hero's level kept on the device for later games). Core knows the envelope only; `data` is the
 * payload of the mod that made it (vanilla: the level slice), opaque to core.
 */
export interface BonesFile {
  format: typeof BONES_FORMAT;
  /** `SAVE_VERSION` when it was made; a file of another version is never loaded. */
  version: number;
  /** The making game's exact mod list; it loads only into a game with the same list. */
  mods: ModRef[];
  /** The mod's level key (vanilla: C's bonesid, "D0.5"). */
  key: string;
  /** The death turn (C's `omoves`). */
  turn: number;
  /** The mod's payload. */
  data: Json;
}

/**
 * Where a game finds bones files (`EngineOptions.bones`): the host's pool from the device, or a
 * replay's `bones`. `get` hands out the file for `key`, if it has one, and each file once: a file
 * handed out is gone from the source (whether or not the game could use it).
 */
export interface BonesSource {
  get(key: string): BonesFile | null;
}

/** m31: the bones files a step (or a new game) read and made (`StepResult.bones`). */
export interface BonesIO {
  /** The files `ctx.loadBones()` returned, in order; `keep`: not to be deleted from the device. */
  read: { file: BonesFile; keep: boolean }[];
  /** The files `ctx.saveBones()` made, in order; `replace`: may overwrite a file of that key. */
  made: { file: BonesFile; replace: boolean }[];
}
