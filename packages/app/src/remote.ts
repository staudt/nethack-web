import type {
  AsyncCoreQuery,
  BonesFile,
  BonesIO,
  Character,
  CharacterChoices,
  FromCore,
  GameEvent,
  Json,
  PlayerAction,
  Prompt,
  ToCore,
  ViewUpdate,
} from '@nh/core';
import type { GameClient } from '@nh/ui';

/**
 * What the app sends the worker: the core protocol, plus `mods`, the app's own message that names
 * the game mods (by id) for the next `new` or `load`.
 */
export type ToWorker = ToCore | { t: 'mods'; ids: string[] };

export interface WorkerLike {
  postMessage(m: ToWorker): void;
  addEventListener(type: 'message', fn: (e: { data: FromCore }) => void): void;
}

export interface ViewMessage {
  view: ViewUpdate;
  events: GameEvent[];
  prompt: Prompt | null;
  /** A multi-turn action is in progress: the UI sends `continue` or cancels. */
  continuing: boolean;
}

/** m31: the bones files a step (or a new game) made and the keys of the ones it used. */
export interface BonesMessage {
  made: BonesIO['made'];
  used: string[];
}

export interface Remote extends GameClient {
  /** Names the game mods for the next `newGame` or `load` (drops any game in progress). */
  setMods(ids: string[]): void;
  /**
   * Starts a game; fields of `character` left out take the core's defaults. `bones`: the
   * device's bones files the game may find (m31). `options`: the game option preferences (m33).
   */
  newGame(
    seed: number,
    w: number,
    h: number,
    character?: Partial<Character>,
    bones?: BonesFile[],
    options?: Record<string, Json>,
  ): void;
  /** The roles and races a new game can start as (for the mods last named by `setMods`). */
  choices(): Promise<CharacterChoices>;
  /** Resumes a save; `bones` as with `newGame`. */
  load(save: string, bones?: BonesFile[]): void;
  save(): Promise<string>;
  hash(): Promise<string>;
  onView(fn: (m: ViewMessage) => void): void;
  /** m31: the core's `bones` message (after the view of the step that read or made files). */
  onBones(fn: (m: BonesMessage) => void): void;
  onError(fn: (message: string) => void): void;
}

/** A pool only when it has files. */
const withBones = (bones: BonesFile[] | undefined): { bones?: BonesFile[] } =>
  bones !== undefined && bones.length > 0 ? { bones } : {};

interface Pending {
  resolve(v: never): void;
  reject(e: Error): void;
}

export function createRemote(worker: WorkerLike): Remote {
  let nextId = 1;
  const pending = new Map<number, Pending>();
  const viewFns: ((m: ViewMessage) => void)[] = [];
  const errorFns: ((m: string) => void)[] = [];
  const bonesFns: ((m: BonesMessage) => void)[] = [];
  // save/hash replies carry no id; the worker answers in order.
  const saveWaiters: Pending[] = [];
  const hashWaiters: Pending[] = [];

  worker.addEventListener('message', (e) => {
    const m = e.data;
    switch (m.t) {
      case 'view':
        for (const fn of viewFns)
          fn({ view: m.view, events: m.events, prompt: m.prompt, continuing: m.continuing });
        return;
      case 'reply': {
        const p = pending.get(m.id);
        pending.delete(m.id);
        p?.resolve(m.result as never);
        return;
      }
      case 'saved':
        saveWaiters.shift()?.resolve(m.save as never);
        return;
      case 'hash':
        hashWaiters.shift()?.resolve(m.hash as never);
        return;
      case 'bones':
        for (const fn of bonesFns) fn({ made: m.made, used: m.used });
        return;
      case 'choices': {
        const p = pending.get(m.id);
        pending.delete(m.id);
        const { t: _t, id: _id, ...choices } = m;
        p?.resolve(choices as never);
        return;
      }
      case 'error': {
        const match = /^query (\d+):/.exec(m.message);
        const id = match ? Number(match[1]) : null;
        const p = id !== null ? pending.get(id) : undefined;
        if (id !== null && p) {
          pending.delete(id);
          p.reject(new Error(m.message));
          return;
        }
        for (const fn of errorFns) fn(m.message);
      }
    }
  });

  const ask = <T>(waiters: Pending[], msg: ToCore): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      waiters.push({ resolve: resolve as (v: never) => void, reject });
      worker.postMessage(msg);
    });

  const call =
    (q: 'describe' | 'actionsFor' | 'pathTo' | 'trapAt' | 'options') =>
    (...args: unknown[]): Promise<never> =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve, reject });
        worker.postMessage({ t: 'query', id, q, args: args as Json[] });
      });

  const query = {
    describe: call('describe'),
    actionsFor: call('actionsFor'),
    pathTo: call('pathTo'),
    trapAt: call('trapAt'),
    options: call('options'),
  } as AsyncCoreQuery;

  return {
    act(action: PlayerAction) {
      worker.postMessage({ t: 'act', action });
    },
    query,
    setMods: (ids) => worker.postMessage({ t: 'mods', ids: [...ids] }),
    newGame: (seed, width, height, character, bones, options) =>
      worker.postMessage({
        t: 'new',
        seed,
        width,
        height,
        ...(character !== undefined ? { character } : {}),
        ...withBones(bones),
        ...(options !== undefined && Object.keys(options).length > 0 ? { options } : {}),
      }),
    choices: () =>
      new Promise<CharacterChoices>((resolve, reject) => {
        const id = nextId++;
        pending.set(id, { resolve: resolve as (v: never) => void, reject });
        worker.postMessage({ t: 'choices', id });
      }),
    load: (save, bones) => worker.postMessage({ t: 'load', save, ...withBones(bones) }),
    save: () => ask<string>(saveWaiters, { t: 'save' }),
    hash: () => ask<string>(hashWaiters, { t: 'hash' }),
    onView: (fn) => void viewFns.push(fn),
    onBones: (fn) => void bonesFns.push(fn),
    onError: (fn) => void errorFns.push(fn),
  };
}
