import {
  createEngine,
  getPlayer,
  resolveOptions,
  stateHash,
  type BonesFile,
  type BonesIO,
  type BonesSource,
  type Character,
  type GameEvent,
  type GameState,
  type Json,
  type Mod,
  type PlayerAction,
  type Replay,
} from '@nh/core';

export interface ReplayResult {
  state: GameState;
  hash: string;
  events: GameEvent[];
}

/**
 * m31: a bones source over `files` (a replay's `bones`, or a test's pool): each `get(key)` hands
 * out the first file of that key not yet handed out, as the app's pool does, so a game that read
 * a key twice (a file kept on the device and found again after a load) reads both in order.
 */
export function bonesSource(files: readonly BonesFile[]): BonesSource {
  const left = files.map((f) => JSON.parse(JSON.stringify(f)) as BonesFile);
  return {
    get(key) {
      const i = left.findIndex((f) => f.key === key);
      return i === -1 ? null : (left.splice(i, 1)[0] ?? null);
    },
  };
}

/**
 * Re-run a recorded game from its seed and actions, with its `bones` (m31) as the engine's bones
 * source. Throws if the replay's mods differ from `mods`.
 */
export function runReplay(mods: readonly Mod[], replay: Replay): ReplayResult {
  const engine = createEngine(mods, { bones: bonesSource(replay.bones ?? []) });
  const have = engine.registry.mods.map((m) => `${m.id}@${m.version}`);
  const want = replay.mods.map((m) => `${m.id}@${m.version}`);
  if (have.join(',') !== want.join(',')) {
    throw new Error(
      `Replay mod mismatch: replay has [${want.join(', ')}], engine has [${have.join(', ')}]`,
    );
  }
  const first = engine.newGame({
    seed: replay.seed,
    width: replay.width,
    height: replay.height,
    character: replay.character,
    ...(replay.options !== undefined ? { options: replay.options } : {}),
  });
  const state = first.state;
  const events: GameEvent[] = [...first.events];
  for (const action of replay.actions) events.push(...engine.step(state, action).events);
  return { state, hash: stateHash(state), events };
}

/**
 * Play `actions` from a fresh game and return the replay (plus the final hash). Without a
 * character the game starts as the default one; the replay records the character resolved.
 * m31: with a `bones` source the game may find bones files, and the replay carries every file it
 * read (as the host's does); `made` collects the files its deaths made. m33: `options` start the
 * game with those game options (the replay records the valid ones, as the host's does).
 */
export function recordGame(
  mods: readonly Mod[],
  opts: {
    seed: number;
    width: number;
    height: number;
    character?: Partial<Character>;
    bones?: BonesSource;
    /** m33: the new game's options (the replay records the ones the game kept). */
    options?: Record<string, Json>;
  },
  actions: readonly PlayerAction[],
): Replay & { hash: string; made: BonesIO['made'] } {
  const { bones: source, ...game } = opts;
  const engine = createEngine(mods, source ? { bones: source } : {});
  const first = engine.newGame(game);
  const state = first.state;
  const options = resolveOptions(engine.registry, opts.options);
  const player = getPlayer(state).c.player;
  if (!player) throw new Error('The new game has no player');
  const read: BonesFile[] = [];
  const made: BonesIO['made'] = [];
  const collect = (io: BonesIO | undefined): void => {
    for (const r of io?.read ?? []) read.push(JSON.parse(JSON.stringify(r.file)) as BonesFile);
    made.push(...(io?.made ?? []));
  };
  collect(first.bones);
  const mine: PlayerAction[] = [];
  for (const a of actions) {
    collect(engine.step(state, a).bones);
    mine.push(JSON.parse(JSON.stringify(a)) as PlayerAction);
  }
  return {
    seed: state.seed,
    width: opts.width,
    height: opts.height,
    mods: state.mods.map((m) => ({ ...m })),
    character: { ...player },
    actions: mine,
    ...(Object.keys(options).length > 0 ? { options } : {}),
    ...(read.length > 0 ? { bones: read } : {}),
    hash: stateHash(state),
    made,
  };
}
