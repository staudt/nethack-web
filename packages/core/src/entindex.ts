import type { EntityId, LevelId } from './types/common';
import type { Entity } from './types/entity';
import type { GameState } from './types/state';
import { liveIdCache, sortedEntities } from './util';

/**
 * A derived index of the entities by place, made lazily inside `withIdCache()` (an engine step, a
 * new game, a query's offers) next to the cached entity list (util.ts IdCache) and never part of
 * the state: per level, the entities on each cell, its floor items and its other entities (the
 * hero, monsters, worm tails); per carrier, the items it carries; per container, the items
 * directly inside. On a crowded level (a Plane of Water full of split gremlins) every monster move
 * asked what stands or lies on some square, or what something carries, dozens of times, each a
 * scan of every entity.
 *
 * Kept up to date as follows:
 * - an added entity (each gets a fresh id, so `nextEntityId` changes) or a replaced one drops the
 *   cached list and the index with it: the next lookup makes them again;
 * - a removed entity may stay filed, but every lookup checks each entity it returns against the
 *   table and against its current place, so a removed or departed one is never returned;
 * - an entity whose `pos`, `item.carriedBy` or `item.containedIn` changes in place (not through
 *   `spawn`) is re-filed with {@link reindex} right after the change: leaving a place is seen by
 *   the lookups' check, arriving at one only through `reindex`.
 *
 * Outside a scope nothing is indexed and the lookups scan the entities. Every lookup returns its
 * entities in ascending id order: what a scan of `sortedEntities()` with the same test returns.
 * {@link setEntityIndexCheck} makes each lookup also run that scan and throw on a difference.
 */
export interface EntityIndex {
  /** level -> cell key ({@link cellKey}) -> the entities there */
  cells: Map<LevelId, Map<number, Entity[]>>;
  /** level -> the entities there with an item component (floor objects) */
  items: Map<LevelId, Entity[]>;
  /** level -> the entities there without one */
  others: Map<LevelId, Entity[]>;
  /** carrier id -> the items it carries */
  held: Map<EntityId, Entity[]>;
  /** container id -> the items directly inside */
  inside: Map<EntityId, Entity[]>;
  /** where each entity is filed, to take it out again */
  filed: Map<Entity, Filed>;
  /** the cached list's `next` when the index last filed its new entities */
  next: number;
}

interface Filed {
  level: LevelId | null;
  key: number;
  item: boolean;
  held: EntityId | null;
  box: EntityId | null;
}

/** A cell's key in {@link EntityIndex.cells} (a collision only costs the lookup's check). */
const cellKey = (x: number, y: number): number => y * 65536 + x;

let checking = false;

/**
 * Makes every lookup of the index compare its answer with a scan of the entities and throw when
 * they differ (a missing {@link reindex}). For tests; off by default.
 */
export function setEntityIndexCheck(on: boolean): void {
  checking = on;
}

/** Inserts `e` into `list` (ascending id), unless it is there already. */
function insert(list: Entity[], e: Entity): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((list[mid] as Entity).id < e.id) lo = mid + 1;
    else hi = mid;
  }
  if (list[lo] !== e) list.splice(lo, 0, e);
}

function take(list: Entity[] | undefined, e: Entity): void {
  if (!list) return;
  const i = list.indexOf(e);
  if (i >= 0) list.splice(i, 1);
}

function bucket<K>(m: Map<K, Entity[]>, k: K): Entity[] {
  let l = m.get(k);
  if (!l) m.set(k, (l = []));
  return l;
}

/** Where `e` is now. */
function placeOf(e: Entity): Filed {
  const p = e.c.pos;
  const it = e.c.item;
  return {
    level: p ? p.level : null,
    key: p ? cellKey(p.x, p.y) : 0,
    item: it !== undefined,
    held: it?.carriedBy ?? null,
    box: it?.containedIn ?? null,
  };
}

/**
 * Moves `e` in the index from `was` (where it is filed; null: nowhere) to `now`, touching only
 * the lists that change (a step on the same level leaves the level's lists alone).
 */
function refile(ix: EntityIndex, e: Entity, was: Filed | null, now: Filed | null): void {
  const sameLevel = was?.level === now?.level && was?.item === now?.item;
  if (was && was.level !== null) {
    if (!sameLevel || was.key !== now?.key) take(ix.cells.get(was.level)?.get(was.key), e);
    if (!sameLevel) take((was.item ? ix.items : ix.others).get(was.level), e);
  }
  if (now && now.level !== null) {
    if (!sameLevel || was?.key !== now.key) {
      let cells = ix.cells.get(now.level);
      if (!cells) ix.cells.set(now.level, (cells = new Map()));
      insert(bucket(cells, now.key), e);
    }
    if (!sameLevel) insert(bucket(now.item ? ix.items : ix.others, now.level), e);
  }
  if (was?.held !== now?.held) {
    if (was && was.held !== null) take(ix.held.get(was.held), e);
    if (now && now.held !== null) insert(bucket(ix.held, now.held), e);
  }
  if (was?.box !== now?.box) {
    if (was && was.box !== null) take(ix.inside.get(was.box), e);
    if (now && now.box !== null) insert(bucket(ix.inside, now.box), e);
  }
  if (now) ix.filed.set(e, now);
  else ix.filed.delete(e);
}

/** Files `e` where it is now (it must not be filed). */
const file = (ix: EntityIndex, e: Entity): void => refile(ix, e, null, placeOf(e));

/** The live index for `state`, made or brought up to date, or null outside a scope. */
function indexOf(state: Readonly<GameState>): EntityIndex | null {
  const c = liveIdCache(state);
  if (!c) return null;
  const ix = c.index as EntityIndex | undefined;
  if (!ix) {
    const made: EntityIndex = {
      cells: new Map(),
      items: new Map(),
      others: new Map(),
      held: new Map(),
      inside: new Map(),
      filed: new Map(),
      next: c.next,
    };
    for (const e of c.ents) file(made, e);
    c.index = made;
    return made;
  }
  if (ix.next !== c.next) {
    // file the entities added since (appended to the list, every id above the older ones)
    const { ents } = c;
    let i = ents.length;
    while (i > 0 && (ents[i - 1] as Entity).id >= ix.next) i--;
    for (; i < ents.length; i++) {
      const e = ents[i] as Entity;
      if (!ix.filed.has(e)) file(ix, e);
    }
    ix.next = c.next;
  }
  return ix;
}

/**
 * Re-files `e` after its `pos`, `item.carriedBy` or `item.containedIn` changed in place (see
 * {@link EntityIndex}); a no-op outside a scope or before the index is made. ref: src/display.h
 * place_monster(), src/mkobj.c place_object(), add_to_minv(), add_to_container() (C keeps its
 * level.monsters[][] and level.objects[][] arrays and its object chains up to date the same way)
 */
export function reindex(state: Readonly<GameState>, e: Entity | undefined): void {
  if (!e) return;
  const c = liveIdCache(state, false);
  const ix = c?.index as EntityIndex | undefined;
  if (!ix) return;
  refile(ix, e, ix.filed.get(e) ?? null, state.entities[e.id] === e ? placeOf(e) : null);
}

const live = (state: Readonly<GameState>, e: Entity): boolean => state.entities[e.id] === e;

function checked(
  state: Readonly<GameState>,
  what: string,
  got: Entity[],
  test: (e: Entity) => boolean,
): Entity[] {
  if (!checking) return got;
  const want = sortedEntities(state).filter(test);
  if (want.length !== got.length || want.some((e, i) => got[i] !== e))
    throw new Error(
      `entity index out of date (${what}): [${got.map((e) => e.id).join()}] instead of [${want
        .map((e) => e.id)
        .join()}]`,
    );
  return got;
}

/** The entities at (x, y) of `level`, ascending id. ref: src/display.h m_at(), level.objects[][] */
export function entitiesAt(
  state: Readonly<GameState>,
  level: LevelId,
  x: number,
  y: number,
): Entity[] {
  const test = (e: Entity): boolean => {
    const p = e.c.pos;
    return p !== undefined && p.level === level && p.x === x && p.y === y;
  };
  const ix = indexOf(state);
  if (!ix) return sortedEntities(state).filter(test);
  const l = ix.cells.get(level)?.get(cellKey(x, y));
  const out = l ? l.filter((e) => live(state, e) && test(e)) : [];
  return checked(state, `at ${level} ${x},${y}`, out, test);
}

function onLevel(state: Readonly<GameState>, level: LevelId, item: boolean): Entity[] {
  const test = (e: Entity): boolean =>
    e.c.pos?.level === level && (e.c.item !== undefined) === item;
  const ix = indexOf(state);
  if (!ix) return sortedEntities(state).filter(test);
  const l = (item ? ix.items : ix.others).get(level);
  const out = l ? l.filter((e) => live(state, e) && test(e)) : [];
  return checked(state, `${item ? 'items' : 'others'} on ${level}`, out, test);
}

/** The entities on `level` with an item component (its floor objects), ascending id. */
export function floorItemsOn(state: Readonly<GameState>, level: LevelId): Entity[] {
  return onLevel(state, level, true);
}

/** The entities on `level` without an item component (the hero, monsters...), ascending id. */
export function creaturesOn(state: Readonly<GameState>, level: LevelId): Entity[] {
  return onLevel(state, level, false);
}

/** The items whose `carriedBy` is `owner`, ascending id (inventoryOf() sorts them by letter). */
export function heldBy(state: Readonly<GameState>, owner: EntityId): Entity[] {
  const test = (e: Entity): boolean => e.c.item?.carriedBy === owner;
  const ix = indexOf(state);
  if (!ix) return sortedEntities(state).filter(test);
  const l = ix.held.get(owner);
  const out = l ? l.filter((e) => live(state, e) && test(e)) : [];
  return checked(state, `held by ${owner}`, out, test);
}

/** The items whose `containedIn` is `box`, ascending id (contents() sorts them newest first). */
export function insideOf(state: Readonly<GameState>, box: EntityId): Entity[] {
  const test = (e: Entity): boolean => e.c.item?.containedIn === box;
  const ix = indexOf(state);
  if (!ix) return sortedEntities(state).filter(test);
  const l = ix.inside.get(box);
  const out = l ? l.filter((e) => live(state, e) && test(e)) : [];
  return checked(state, `inside ${box}`, out, test);
}
