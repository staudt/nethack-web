// Buried objects: where they lie. ref: src/mkobj.c add_to_buried(), obj_extract_self()
// (OBJ_BURIED); include/rm.h `level.buriedobjlist`
//
// A leaf (core only), and the only module that reads or writes the table (m30 Q1). A buried
// object is an ordinary item entity with no place on the map (no `pos`, carrier or container):
// it keeps its id, so its timers (rot, revival), its contents and the records other modules keep
// by object id go on working. Its place is `modData.nh.buried = { [levelId]: BuriedEntry[] }`,
// newest first as C's buriedobjlist (add_to_buried() prepends; unearth_objs() walks from the
// head). Core's entity index never returns it (it files entities by place), so nothing needs
// `reindex()` when an object is buried; unearthing places it through content's placeObject().
// Entries whose entity is gone (an object removed without extractBuried()) are skipped on read
// and pruned on write. Testkit's "exactly one place" invariant counts an entry as a place.
import type { Ctx, Entity, EntityId, GameState, Json, LevelId } from '@nh/core';

/** A buried object and its square. ref: struct obj with where == OBJ_BURIED (ox, oy) */
export interface BuriedEntry {
  id: EntityId;
  x: number;
  y: number;
}

type Table = { [levelId: string]: BuriedEntry[] };

function readTable(state: Readonly<GameState>): Table | null {
  const nh = state.modData['nh'];
  if (!nh || typeof nh !== 'object' || Array.isArray(nh)) return null;
  const t = (nh as { buried?: unknown }).buried;
  return t && typeof t === 'object' && !Array.isArray(t) ? (t as Table) : null;
}

function writeTable(ctx: Pick<Ctx, 'state'>): Table {
  let nh = ctx.state.modData['nh'] as { buried?: Table } | undefined;
  if (!nh || typeof nh !== 'object') {
    nh = {};
    ctx.state.modData['nh'] = nh as Json;
  }
  nh.buried ??= {};
  return nh.buried;
}

/** Drops the entries of gone entities and the empty lists (and the table when empty). */
function prune(ctx: Pick<Ctx, 'state'>, level: LevelId): void {
  const t = readTable(ctx.state);
  if (!t) return;
  const list = (t[level] ?? []).filter((b) => ctx.state.entities[String(b.id)]?.c.item);
  if (list.length > 0) t[level] = list;
  else delete t[level];
  if (Object.keys(t).length === 0)
    delete (ctx.state.modData['nh'] as { buried?: Table } | undefined)?.buried;
}

const live = (state: Readonly<GameState>, b: BuriedEntry): boolean =>
  !!state.entities[String(b.id)]?.c.item;

/**
 * The object, free (no position, carrier or container), is buried at (x, y) of `level`, as the
 * newest buried object there. ref: src/mkobj.c add_to_buried() ("obj where=%d, not free" panics)
 */
export function addToBuried(
  ctx: Pick<Ctx, 'state'>,
  obj: Entity,
  level: LevelId,
  x: number,
  y: number,
): void {
  const it = obj.c.item;
  if (!it || obj.c.pos || it.carriedBy !== null || it.containedIn !== undefined)
    throw new Error(`addToBuried: object ${obj.id} is not free`);
  if (buriedLoc(ctx.state, obj.id)) throw new Error(`addToBuried: ${obj.id} is already buried`);
  const t = writeTable(ctx);
  (t[level] ??= []).unshift({ id: obj.id, x, y });
  prune(ctx, level);
}

/** The level's buried objects, newest first (live entries only). ref: level.buriedobjlist */
export function buriedOn(state: Readonly<GameState>, level: LevelId): readonly BuriedEntry[] {
  const list = readTable(state)?.[level];
  return list ? list.filter((b) => live(state, b)) : [];
}

/** The objects buried at (x, y) of `level`, newest first. */
export function buriedAt(
  state: Readonly<GameState>,
  level: LevelId,
  x: number,
  y: number,
): Entity[] {
  const out: Entity[] = [];
  for (const b of buriedOn(state, level))
    if (b.x === x && b.y === y) {
      const e = state.entities[String(b.id)];
      if (e) out.push(e);
    }
  return out;
}

/** Where `id` lies buried (C's where == OBJ_BURIED with ox, oy), or null. */
export function buriedLoc(
  state: Readonly<GameState>,
  id: EntityId,
): { level: LevelId; x: number; y: number } | null {
  const t = readTable(state);
  if (!t || !state.entities[String(id)]) return null;
  for (const level of Object.keys(t).sort()) {
    const b = t[level]?.find((e) => e.id === id);
    if (b) return { level, x: b.x, y: b.y };
  }
  return null;
}

/** Whether the object lies buried. */
export const isBuried = (state: Readonly<GameState>, id: EntityId): boolean =>
  buriedLoc(state, id) !== null;

/**
 * obj_extract_self() for a buried object: its entry goes and the entity stays, free (the caller
 * places it or removes it). Nothing happens for an object that is not buried.
 * ref: src/mkobj.c obj_extract_self() OBJ_BURIED
 */
export function extractBuried(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = readTable(ctx.state);
  if (!t) return;
  for (const level of Object.keys(t).sort()) {
    const list = t[level];
    const i = list ? list.findIndex((e) => e.id === id) : -1;
    if (!list || i < 0) continue;
    list.splice(i, 1);
    prune(ctx, level);
    return;
  }
}

/**
 * The buried heavy iron ball nearest (x, y) of `level`: one buried right there, else the nearest
 * within two squares (dist2 at most 8; the first found of equals, newest first). C's FIXME: it
 * is not necessarily her former ball. ref: src/dig.c buried_ball() (its search)
 */
export function buriedBallNear(
  state: Readonly<GameState>,
  level: LevelId,
  x: number,
  y: number,
): { ball: Entity; x: number; y: number } | null {
  let best: { ball: Entity; x: number; y: number } | null = null;
  let bdist = Infinity;
  for (const b of buriedOn(state, level)) {
    const e = state.entities[String(b.id)];
    if (!e || e.def !== 'nh:heavy_iron_ball') continue;
    // if found at the target spot, we're done
    if (b.x === x && b.y === y) return { ball: e, x: b.x, y: b.y };
    const odist = (b.x - x) ** 2 + (b.y - y) ** 2;
    // remember nearest buried ball but keep checking others
    if (odist <= 8 && odist < bdist) {
      best = { ball: e, x: b.x, y: b.y };
      bdist = odist;
    }
  }
  return best;
}
