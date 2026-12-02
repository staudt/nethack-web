// Kept from the old repo name: renaming it would orphan saves already in browsers.
const DB = 'webhack';
/** 1: `saves`; 2 (m31): `bones` added (bones.ts). */
const DB_VERSION = 2;
const STORE = 'saves';
/** The bones files' store (bones.ts). */
export const BONES_STORE = 'bones';
const KEY = 'current';

let warned = false;
const warn = (e: unknown): void => {
  if (warned) return;
  warned = true;
  console.warn('nethack-web: save storage unavailable', e);
};

/** The database, its stores made when missing (an older version keeps its saves). */
export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of [STORE, BONES_STORE])
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('indexedDB blocked'));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function loadSave(): Promise<string | null> {
  try {
    const v = await withStore<unknown>('readonly', (s) => s.get(KEY));
    return typeof v === 'string' ? v : null;
  } catch (e) {
    warn(e);
    return null;
  }
}

export async function writeSave(text: string): Promise<void> {
  try {
    await withStore('readwrite', (s) => s.put(text, KEY));
  } catch (e) {
    warn(e);
  }
}

export async function clearSave(): Promise<void> {
  try {
    await withStore('readwrite', (s) => s.delete(KEY));
  } catch (e) {
    warn(e);
  }
}
