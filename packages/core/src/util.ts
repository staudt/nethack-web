import type { Dir } from './types/action';
import type { EntityId, Pos } from './types/common';
import type { Entity } from './types/entity';
import type { GameState } from './types/state';

/**
 * A derived cache of {@link sortedIds} and {@link sortedEntities}, live only inside
 * {@link withIdCache} (an engine step, a new game, a query's offers): the helpers that scan the
 * entities (the objects at a square, a monster's inventory, the monsters on a level) list them
 * thousands of times a turn on a crowded level, and listing the keys of a large table each time
 * cost about a third of a turn. Never part of the state: an entry is keyed on the `entities`
 * table and made in one scope; as every entity is added under a fresh id (`nextEntityId`), the
 * ids from the entry's `next` on are appended when it grows. Each use checks every cached entry
 * against the table, dropping the removed ones and taking a replaced entity's new object. Outside
 * a scope (tests editing the table by hand, the UI's queries) nothing is cached. The entity index
 * (entindex.ts) lives on the entry.
 */
export interface IdCache {
  scope: number;
  next: number;
  ids: EntityId[];
  ents: Entity[];
  /** The entity index made from this list (entindex.ts), if a lookup asked for it. */
  index?: unknown;
}
const idCache = new WeakMap<object, IdCache>();
let cacheDepth = 0;
let cacheScope = 0;

/** Runs `fn` with the entity list cached (see {@link IdCache}); scopes may nest. */
export function withIdCache<T>(fn: () => T): T {
  if (cacheDepth++ === 0) cacheScope++;
  try {
    return fn();
  } finally {
    cacheDepth--;
  }
}

/** The ids of the entities table, ascending (integer keys already come in that order). */
function listIds(table: GameState['entities']): EntityId[] {
  const ids = Object.keys(table).map(Number);
  for (let i = 1; i < ids.length; i++) {
    if ((ids[i - 1] ?? 0) > (ids[i] ?? 0)) {
      ids.sort((a, b) => a - b);
      break;
    }
  }
  return ids;
}

/** The checked cache entry for `state` (see {@link IdCache}), made if missing or stale. */
function entityCache(state: Readonly<GameState>): IdCache {
  const table = state.entities;
  const c = idCache.get(table);
  if (c && c.scope === cacheScope && c.next < state.nextEntityId) appendNew(c, state);
  if (c && c.scope === cacheScope && c.next === state.nextEntityId) {
    const { ids, ents } = c;
    for (let i = 0; i < ids.length; i++) {
      if (table[ids[i] ?? 0] === ents[i]) continue;
      // something was removed or replaced: keep what is still there, as it is now
      const keep: EntityId[] = [];
      const now: Entity[] = [];
      for (let j = 0; j < ids.length; j++) {
        const id = ids[j] ?? 0;
        const e = table[id];
        if (e === undefined) continue;
        // a replaced entity is a new object: the index (entindex.ts) is made again
        if (e !== ents[j]) delete c.index;
        keep.push(id);
        now.push(e);
      }
      c.ids = keep;
      c.ents = now;
      break;
    }
    return c;
  }
  const ids = listIds(table);
  const ents = ids.map((id) => table[id]).filter((e): e is Entity => e !== undefined);
  const made: IdCache = { scope: cacheScope, next: state.nextEntityId, ids, ents };
  idCache.set(table, made);
  return made;
}

/**
 * Adds the entities made since `c` was (every entity is added under a fresh id, so they are the
 * ids from `c.next` on, above every listed one) to the end of its list.
 */
function appendNew(c: IdCache, state: Readonly<GameState>): void {
  const table = state.entities;
  const last = c.ids[c.ids.length - 1] ?? 0;
  for (let id = c.next; id < state.nextEntityId; id++) {
    const e = table[id];
    if (e === undefined || id <= last) continue;
    c.ids.push(id);
    c.ents.push(e);
  }
  c.next = state.nextEntityId;
}

/**
 * The current cache entry for `state` inside a scope, without checking it against the table
 * (entindex.ts checks each entity it returns instead), or null outside one. Made, or brought up
 * to date with the entities added since, unless `make` is false.
 */
export function liveIdCache(state: Readonly<GameState>, make = true): IdCache | null {
  if (cacheDepth === 0) return null;
  const c = idCache.get(state.entities);
  if (c && c.scope === cacheScope) {
    if (c.next === state.nextEntityId || !make) return c;
    if (c.next < state.nextEntityId) {
      appendNew(c, state);
      return c;
    }
  }
  return make ? entityCache(state) : null;
}

/** The ids of every entity, ascending. */
export function sortedIds(state: Readonly<GameState>): EntityId[] {
  return cacheDepth > 0 ? entityCache(state).ids.slice() : listIds(state.entities);
}

/**
 * Every entity, in ascending id order: `sortedIds(state)` mapped to the entities, for read-only
 * scans (an entity removed while the list is walked is still in it).
 */
export function sortedEntities(state: Readonly<GameState>): Entity[] {
  if (cacheDepth > 0) return entityCache(state).ents.slice();
  const table = state.entities;
  return listIds(table)
    .map((id) => table[id])
    .filter((e): e is Entity => e !== undefined);
}

export function cellIndex(level: { width: number }, x: number, y: number): number {
  return y * level.width + x;
}

export function inBounds(level: { width: number; height: number }, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < level.width && y < level.height;
}

export const DIRS: Record<Dir, Pos> = {
  n: { x: 0, y: -1 },
  ne: { x: 1, y: -1 },
  e: { x: 1, y: 0 },
  se: { x: 1, y: 1 },
  s: { x: 0, y: 1 },
  sw: { x: -1, y: 1 },
  w: { x: -1, y: 0 },
  nw: { x: -1, y: -1 },
};

export const DIR_LIST: readonly Dir[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
