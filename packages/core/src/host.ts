import { characterChoices, welcomeParams } from './character';
import { createEngine, type Engine, type EngineOptions } from './engine';
import { stateHash } from './hash';
import { resolveOptions } from './options';
import type { BonesFile, BonesIO } from './types/bones';
import type { Json } from './types/common';
import type { GameEvent } from './types/event';
import type { Mod } from './types/mod';
import type { Prompt } from './types/prompt';
import type { FromCore, Replay, ToCore } from './types/protocol';
import type { GameState, StepResult } from './types/state';
import type { ViewSnapshot } from './types/view';
import { applyUpdate, buildSnapshot, diffSnapshot } from './view';

/** m33: a replay's `options`, only when some are set. */
const withOptions = (o: Record<string, Json>): { options?: Record<string, Json> } =>
  Object.keys(o).length > 0 ? { options: o } : {};

export interface Host {
  handle(msg: ToCore): void;
}

const QUERIES = ['describe', 'actionsFor', 'pathTo', 'trapAt', 'options'] as const;

/** Worker-side protocol handler. Pure: the caller wires `post` to postMessage. */
export function createHost(
  mods: readonly Mod[],
  post: (m: FromCore) => void,
  opts?: EngineOptions,
): Host {
  /**
   * m31: the device's bones files for this game (`new`/`load`'s `bones`), by key, the first of a
   * key kept. The engine's source hands each out once: a file read is gone from the pool.
   */
  let pool: Record<string, BonesFile> = {};
  const engine: Engine = createEngine(mods, {
    ...opts,
    bones: {
      get(key) {
        if (!Object.hasOwn(pool, key)) return null;
        const file = pool[key] ?? null;
        delete pool[key];
        return file;
      },
    },
  });
  let game: { state: GameState; replay: Replay } | null = null;
  let mirror: ViewSnapshot | null = null;

  const setPool = (files: readonly BonesFile[] | undefined): void => {
    pool = {};
    for (const f of files ?? [])
      if (typeof f?.key === 'string' && !Object.hasOwn(pool, f.key)) pool[f.key] = f;
  };

  /**
   * m31: copies the files a step (or a new game) read into the replay, and tells the app which
   * files it made and which it used (after the step's `view`).
   */
  const bonesOut = (replay: Replay, io: BonesIO | undefined): void => {
    if (!io) return;
    if (io.read.length > 0)
      replay.bones = [
        ...(replay.bones ?? []),
        ...io.read.map((r) => JSON.parse(JSON.stringify(r.file)) as BonesFile),
      ];
    post({
      t: 'bones',
      made: io.made,
      used: io.read.filter((r) => !r.keep).map((r) => r.file.key),
    });
  };

  const requireGame = (): { state: GameState; replay: Replay } => {
    if (!game) throw new Error('No game in progress');
    return game;
  };

  /** The prompt the next action must answer, if any (a loaded game may be waiting on one). */
  const promptOf = (state: GameState): Prompt | null => state.pendingPrompt?.prompt ?? null;

  const sendFull = (state: GameState, events: GameEvent[]): void => {
    mirror = buildSnapshot(engine.registry, state);
    post({
      t: 'view',
      view: mirror,
      events,
      prompt: promptOf(state),
      continuing: state.occupation !== null,
    });
  };

  /** A delta from the mirror to `state` (and the mirror moved on). */
  const sendDelta = (
    state: GameState,
    events: GameEvent[],
    prompt: Prompt | null,
    continuing: boolean,
  ): void => {
    const next = buildSnapshot(engine.registry, state);
    const view = mirror ? diffSnapshot(mirror, next) : next;
    mirror = applyUpdate(mirror, view);
    post({ t: 'view', view, events, prompt, continuing });
  };

  const dispatch = (msg: ToCore): void => {
    switch (msg.t) {
      case 'new': {
        setPool(msg.bones);
        const { state, events, bones } = engine.newGame({
          seed: msg.seed,
          width: msg.width,
          height: msg.height,
          ...(msg.character !== undefined ? { character: msg.character } : {}),
          ...(msg.options !== undefined ? { options: msg.options } : {}),
        });
        const player = state.entities[String(state.playerId)]?.c.player;
        if (!player) throw new Error('New game has no player');
        const level = state.levels[state.currentLevel];
        game = {
          state,
          replay: {
            seed: state.seed,
            width: level ? level.width : msg.width,
            height: level ? level.height : msg.height,
            mods: state.mods.map((m) => ({ ...m })),
            character: { ...player },
            actions: [],
            ...withOptions(resolveOptions(engine.registry, msg.options)),
          },
        };
        sendFull(state, events);
        bonesOut(game.replay, bones);
        return;
      }
      case 'load': {
        const loaded = engine.load(msg.save);
        setPool(msg.bones);
        game = loaded;
        const player = loaded.state.entities[String(loaded.state.playerId)]?.c.player;
        if (!player) throw new Error('Saved game has no player');
        // ref: src/allmain.c welcome()
        const events: GameEvent[] = [
          {
            type: 'msg',
            key: 'welcome.back',
            params: welcomeParams(engine.registry, player, false),
          },
        ];
        sendFull(loaded.state, events);
        return;
      }
      case 'act': {
        const g = requireGame();
        // Insist: an action that is not the pending prompt's answer (the UI lost the question,
        // or a key arrived while it was off screen) is not an error; it is dropped (not stepped,
        // not recorded) and the prompt is sent again, like NetHack's yn_function() asking until
        // it gets an answer. engine.step() itself still throws for it.
        const pending = promptOf(g.state);
        if (
          pending &&
          !g.state.gameOver &&
          (msg.action.type !== 'answer' || msg.action.promptId !== pending.id)
        ) {
          sendDelta(g.state, [], pending, g.state.occupation !== null);
          return;
        }
        const r: StepResult = engine.step(g.state, msg.action);
        g.replay.actions.push(JSON.parse(JSON.stringify(msg.action)) as typeof msg.action);
        sendDelta(g.state, r.events, r.prompt, r.continuing);
        bonesOut(g.replay, r.bones);
        return;
      }
      case 'query': {
        const g = requireGame();
        const q = msg.q as string;
        if (!(QUERIES as readonly string[]).includes(q)) throw new Error(`unknown query '${q}'`);
        const fn = engine.query(g.state)[q as (typeof QUERIES)[number]] as (
          ...a: unknown[]
        ) => unknown;
        const result = fn(...msg.args) as Json;
        post({ t: 'reply', id: msg.id, result });
        return;
      }
      case 'save': {
        const g = requireGame();
        post({ t: 'saved', save: engine.save(g.state, g.replay) });
        return;
      }
      case 'hash': {
        post({ t: 'hash', hash: stateHash(requireGame().state) });
        return;
      }
      case 'choices': {
        post({ t: 'choices', id: msg.id, ...characterChoices(engine.registry) });
        return;
      }
      default: {
        throw new Error(`Unknown message type '${String((msg as { t?: unknown }).t)}'`);
      }
    }
  };

  return {
    handle(msg) {
      try {
        dispatch(msg);
      } catch (err) {
        const base = err instanceof Error ? err.message : String(err);
        const message = msg && msg.t === 'query' ? `query ${msg.id}: ${base}` : base;
        post({ t: 'error', message });
      }
    },
  };
}
