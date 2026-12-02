// m31: the device's bones files (C's bones directory). The core makes and finds them; the app keeps
// them in the IndexedDB store `bones` (storage.ts, database version 2), one file per level key and
// mod list, hands the usable ones to each new or loaded game as its pool, stores the files a death
// made (never over one already there, unless the game says `replace`) and deletes the ones a game
// used (ref: src/files.c delete_bonesfile()). A file of another format or save version is
// deleted when the pool is read (C's "Discarding unusable bones"); a file of another mod list
// stays for the games of that list (m31 Q5, Q7).
//
// Storage: store `bones`, out-of-line key `slot` ("nh,wiz|D0.5": the mod ids and the level key),
// value the `BonesFile` as the core made it.
import { BONES_FORMAT, SAVE_VERSION, type BonesFile, type BonesIO, type ModRef } from '@nh/core';
import { BONES_STORE, openDb } from './storage';

/** Where the files are kept: IndexedDB on the device, a record in tests. */
export interface BonesStore {
  /** Every stored value with its slot, in slot order. */
  list(): Promise<[string, unknown][]>;
  get(slot: string): Promise<unknown>;
  put(slot: string, file: BonesFile): Promise<void>;
  remove(slot: string): Promise<void>;
}

/** A file's place in the store: one per level key and mod list. */
export const bonesSlot = (modIds: readonly string[], key: string): string =>
  `${modIds.join(',')}|${key}`;

const modIds = (mods: readonly ModRef[]): string[] => mods.map((m) => m.id);
const sameIds = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i]);
const modList = (mods: readonly ModRef[]): string =>
  mods.map((m) => `${m.id}@${m.version}`).join(',');

/** A file this game version can load: the format, the save version and a well-formed envelope. */
export function usableBones(v: unknown): v is BonesFile {
  if (typeof v !== 'object' || v === null) return false;
  const f = v as Partial<BonesFile>;
  return (
    f.format === BONES_FORMAT &&
    f.version === SAVE_VERSION &&
    typeof f.key === 'string' &&
    typeof f.turn === 'number' &&
    Array.isArray(f.mods) &&
    f.mods.every(
      (m: unknown) =>
        typeof m === 'object' &&
        m !== null &&
        typeof (m as Partial<ModRef>).id === 'string' &&
        typeof (m as Partial<ModRef>).version === 'string',
    )
  );
}

let warned = false;
const warn = (e: unknown): void => {
  if (warned) return;
  warned = true;
  console.warn('nethack-web: bones storage unavailable', e);
};

/**
 * The pool for a game of these mods (ids, in load order): every usable file made with the same
 * mod list, in slot order. Stale files (another format or save version, or unreadable) are
 * deleted. Never throws: a store that fails gives an empty pool.
 */
export async function loadBonesPool(
  store: BonesStore,
  mods: readonly string[],
): Promise<BonesFile[]> {
  try {
    const pool: BonesFile[] = [];
    for (const [slot, v] of await store.list()) {
      if (!usableBones(v)) await store.remove(slot);
      else if (sameIds(modIds(v.mods), mods) && slot === bonesSlot(mods, v.key)) pool.push(v);
    }
    return pool;
  } catch (e) {
    warn(e);
    return [];
  }
}

/**
 * Keeps the files a game made: each in its slot when the slot is free, holds a stale file, or
 * the game asks to `replace` (wizard mode); a usable file of the same mods is never replaced
 * otherwise (C never overwrites a bones file). Never throws.
 */
export async function storeBones(store: BonesStore, made: BonesIO['made']): Promise<void> {
  try {
    for (const { file, replace } of made) {
      if (!usableBones(file)) continue;
      const slot = bonesSlot(modIds(file.mods), file.key);
      const old = await store.get(slot);
      if (!replace && usableBones(old) && modList(old.mods) === modList(file.mods)) continue;
      await store.put(slot, file);
    }
  } catch (e) {
    warn(e);
  }
}

/** Deletes the files a game of these mods used (`used`: their keys). Never throws. */
export async function deleteBones(
  store: BonesStore,
  mods: readonly string[],
  used: readonly string[],
): Promise<void> {
  try {
    for (const key of used) await store.remove(bonesSlot(mods, key));
  } catch (e) {
    warn(e);
  }
}

/**
 * What the app does with the core's `bones` message: deletes the used files and, when `keep` (the
 * `bones` option), stores the made ones. `mods`: the game's mod ids.
 */
export async function bonesMessage(
  store: BonesStore,
  mods: readonly string[],
  m: { made: BonesIO['made']; used: readonly string[] },
  keep: boolean,
): Promise<void> {
  await deleteBones(store, mods, m.used);
  if (keep) await storeBones(store, m.made);
}

/** The IndexedDB store; each call opens the database and closes it when done. */
export function idbBonesStore(): BonesStore {
  const run = async <T>(
    mode: IDBTransactionMode,
    fn: (s: IDBObjectStore) => Promise<T>,
  ): Promise<T> => {
    const db = await openDb();
    try {
      return await fn(db.transaction(BONES_STORE, mode).objectStore(BONES_STORE));
    } finally {
      db.close();
    }
  };
  const req = <T>(r: IDBRequest<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  return {
    list: () =>
      run('readonly', async (s) => {
        // both requests in one transaction, both in key order
        const [keys, values] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
        return keys.map((k, i): [string, unknown] => [String(k), values[i]]);
      }),
    get: (slot) => run('readonly', (s) => req<unknown>(s.get(slot))),
    put: (slot, file) => run('readwrite', async (s) => void (await req(s.put(file, slot)))),
    remove: (slot) => run('readwrite', async (s) => void (await req(s.delete(slot)))),
  };
}
