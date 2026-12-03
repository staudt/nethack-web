// The bones payload: a level carried from one game into another (m31 Q1). A dead hero's level is
// extracted as a plain-data slice (the Level, every entity whose place leads to it, its timers and
// the parts of `modData.nh` that belong to them, classified in bonestab.ts) and imported into a
// later game with fresh entity ids, every reference remapped, timers and ages moved onto the new
// game's clock and piles renumbered: C's ghostly getlev() (its id mapping, restobjchn()'s age
// shift, restore_timers()'s adjust, relink_timers(), reset_oattached_mids()). What is made of
// the dead hero (savebones()) and what the new game does with the level (getbones()) are
// bones.ts's and bonesload.ts's.
// ref: src/restore.c getlev(), restobjchn(), restmonchn(), reset_oattached_mids(); src/timeout.c
// restore_timers(), relink_timers(); include/obj.h age_is_relative()
import {
  sortedEntities,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameState,
  type Json,
  type Level,
  type LevelId,
  type NewLevelAt,
  type Timer,
} from '@nh/core';
import {
  BONES_TABLES,
  BONES_TIMERS,
  bonesStrict,
  entityPart,
  isTable,
  numericKeys,
  type Remap,
  type TableRule,
} from './bonestab';
import { buriedOn } from './buriedstate';
import { ICE_BOX, ageIsRelative } from './icebox';
import { touristNewLevel } from './urole';

/** A carried timer: `in` turns after the death turn (C's timeout - omoves). */
export interface BonesTimer {
  in: number;
  kind: DefId;
  data: Json;
}

/** The payload of a vanilla bones file (`BonesFile.data`). */
export interface BonesData {
  v: 1;
  /** The death turn (C's `omoves`; the envelope's `turn`, which `ctx.loadBones()` does not return). */
  turn: number;
  /** The level as it was, under its old id. */
  level: Level;
  /** Its entities under their old ids, ascending. */
  entities: Entity[];
  /** Its timers, in (at, seq) order. */
  timers: BonesTimer[];
  /** The carried parts of `modData.nh`, by key, as bonestab.ts's rules cut them. */
  tables: Record<string, Json>;
}

const jsonCopy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

// object ages that count fuel left, not the turn made, are not moved onto the new clock
export { ageIsRelative };

/**
 * The entities that go with level `level`: everything on it (monsters, worm tails, floor
 * objects), its buried objects, and what they carry or contain, recursively; never the hero or
 * anything she carries. Ascending ids.
 */
export function bonesEntities(state: Readonly<GameState>, level: LevelId): EntityId[] {
  const held = new Map<EntityId, EntityId[]>();
  const roots: EntityId[] = [];
  for (const e of sortedEntities(state)) {
    const id = e.id;
    if (id === state.playerId) continue;
    if (e.c.pos?.level === level) roots.push(id);
    const it = e.c.item;
    const by = it ? (it.containedIn ?? it.carriedBy) : null;
    if (by !== null && by !== undefined) {
      const l = held.get(by);
      if (l) l.push(id);
      else held.set(by, [id]);
    }
  }
  for (const b of buriedOn(state, level)) roots.push(b.id);
  const set = new Set<EntityId>();
  const queue = roots.filter((id) => !set.has(id) && set.add(id));
  for (let i = 0; i < queue.length; i++)
    for (const inner of held.get(queue[i] as EntityId) ?? [])
      if (!set.has(inner)) {
        set.add(inner);
        queue.push(inner);
      }
  return [...set].sort((a, b) => a - b);
}

const nhOf = (state: Readonly<GameState>): Record<string, Json> => {
  const nh = state.modData['nh'];
  return isTable(nh) ? nh : {};
};

/** The part of table `key` (value `v`) that goes with the level, or undefined for none. */
function tableOut(
  rule: TableRule,
  v: Json,
  state: Readonly<GameState>,
  level: LevelId,
  ids: ReadonlySet<EntityId>,
): Json | undefined {
  if (rule === 'game') return undefined;
  if (rule === 'entity' || (typeof rule === 'object' && 'entity' in rule))
    return entityPart(v, ids);
  if (rule === 'level' || 'level' in rule) return isTable(v) ? v[level] : undefined;
  return rule.custom.out(state, level, ids);
}

/**
 * The bones payload of level `level`: its entities, timers and classified tables, cut from the
 * state (which is left alone). In strict mode (tests: bonestab.ts setBonesStrict()) a
 * `modData.nh` key or a timer kind the registry does not classify throws; in play it is left
 * behind. ref: src/save.c savelev() (what a level file holds)
 */
export function extractBones(state: Readonly<GameState>, level: LevelId, turn: number): BonesData {
  const lev = state.levels[level];
  if (!lev) throw new Error(`extractBones: no level '${level}'`);
  const list = bonesEntities(state, level);
  const ids = new Set(list);
  const strict = bonesStrict();
  const timers: BonesTimer[] = [];
  for (const t of state.timers) {
    const rule = BONES_TIMERS[t.kind];
    if (!rule) {
      if (strict) throw new Error(`extractBones: timer kind '${t.kind}' is not classified`);
      continue;
    }
    if (timerGoes(rule, t, level, ids))
      timers.push({ in: t.at - turn, kind: t.kind, data: t.data });
  }
  const nh = nhOf(state);
  const tables: Record<string, Json> = {};
  // a custom rule is asked even when its table is absent (the fruits: absent is the default chain)
  const custom = Object.keys(BONES_TABLES).filter((k) => {
    const rule = BONES_TABLES[k];
    return typeof rule === 'object' && 'custom' in rule;
  });
  for (const key of [...new Set([...Object.keys(nh), ...custom])].sort()) {
    const rule = Object.hasOwn(BONES_TABLES, key) ? BONES_TABLES[key] : undefined;
    if (!rule) {
      if (strict) throw new Error(`extractBones: modData.nh.${key} is not classified`);
      continue;
    }
    const part = tableOut(rule, nh[key] as Json, state, level, ids);
    if (part !== undefined) tables[key] = part;
  }
  return jsonCopy({
    v: 1,
    turn,
    level: lev,
    entities: list.map((id) => state.entities[String(id)] as Entity),
    timers,
    tables,
  });
}

/** A timer goes with the level when every entity it names goes, or it names the level. */
function timerGoes(
  rule: (typeof BONES_TIMERS)[string],
  t: Timer,
  level: LevelId,
  ids: ReadonlySet<EntityId>,
): boolean {
  if (!isTable(t.data)) return false;
  const d = t.data;
  if (rule.ids.length > 0) return rule.ids.every((k) => typeof d[k] === 'number' && ids.has(d[k]));
  return rule.level !== undefined && d[rule.level] === level;
}

/**
 * Brings bones payload `data` in as the level `at` being made: installs the level (a copy),
 * spawns its entities with new ids in their old order (C's next_ident() and add_id_mapping()),
 * remaps every reference to them and to the level, moves timers, object ages
 * and monsters' timed states onto this game's clock (C's `moves - omoves`), renumbers piles and
 * timers from `state.seq`, and files the classified tables under the new ids. Returns the id map
 * (old id -> new id). The rules getbones() adds (peacefulness, shopkeepers, artifacts...) are
 * bonesload.ts's. ref: src/restore.c getlev() (ghostly), restobjchn(), restmonchn();
 * src/timeout.c restore_timers(), relink_timers()
 */
export function importBones(
  ctx: Ctx,
  data: BonesData,
  at: NewLevelAt,
  install: (l: Level) => Level,
): Record<string, number> {
  const state = ctx.state;
  const from = data.level.id;
  const level = install(jsonCopy(data.level));
  const to = level.id;
  const dt = state.turn - data.turn;
  // new ids in the old ids' order: spawn() hands out `nextEntityId` upwards
  const map: Record<string, number> = {};
  const olds = data.entities.map((e) => e.id).sort((a, b) => a - b);
  olds.forEach((old, i) => (map[String(old)] = state.nextEntityId + i));
  const r: Remap = {
    id: (old) => (Object.hasOwn(map, String(old)) ? (map[String(old)] as number) : null),
    level: (old) => (old === from ? to : null),
    turn: (t) => t + dt,
    from,
    to,
  };
  // piles in their old order: placement sequence numbers from this game's counter
  const placed = data.entities
    .filter((e) => e.c.item)
    .sort((a, b) => (a.c.item?.placed ?? 0) - (b.c.item?.placed ?? 0) || a.id - b.id);
  const seqOf = new Map<EntityId, number>();
  for (const e of placed) seqOf.set(e.id, state.seq++);
  const byOld = new Map(data.entities.map((e) => [e.id, e]));
  for (const old of olds) {
    const e = byOld.get(old) as Entity;
    // restobjchn()'s `frozen`: the contents of an ice box keep their actual ages
    const frozen =
      e.c.item?.containedIn !== undefined && byOld.get(e.c.item.containedIn)?.def === ICE_BOX;
    const id = ctx.spawn({ def: e.def, c: arrive(e, r, seqOf.get(old), at.id, frozen) });
    if (id !== map[String(old)]) throw new Error(`importBones: entity ${old} arrived as ${id}`);
  }
  for (const t of data.timers) importTimer(ctx, t, r);
  importTables(ctx, data.tables, r);
  // goto_level()'s `new` level (C's getbones() is inside mklev()): a Tourist's experience
  touristNewLevel(ctx.state, at.id);
  return map;
}

/** An entity's components on arrival (a copy). */
function arrive(
  e: Entity,
  r: Remap,
  placed: number | undefined,
  level: LevelId,
  frozen: boolean,
): Entity['c'] {
  const c = jsonCopy(e.c);
  if (c.pos) c.pos.level = level;
  const it = c.item;
  if (it) {
    if (it.carriedBy !== null) it.carriedBy = mustMap(r, it.carriedBy, e);
    if (it.containedIn !== undefined) it.containedIn = mustMap(r, it.containedIn, e);
    if (placed !== undefined) it.placed = placed;
    // ref: src/restore.c restobjchn() `if (ghostly && !frozen && !age_is_relative(otmp))`
    if (it.age !== undefined && !frozen && !ageIsRelative(e.def)) it.age = r.turn(it.age);
  }
  // ref: src/restore.c getlev() `if (ghostly) mtmp->movement = 0`
  if (c.actor && c.monster) c.actor.energy = 0;
  // the port's timed states end on a turn (C counts them down): their time left is kept
  for (const k of Object.keys(c.props ?? {}).sort()) {
    const p = c.props?.[k];
    if (p && p.timeout > 0) p.timeout = r.turn(p.timeout);
  }
  if (c.helpless) c.helpless.until = r.turn(c.helpless.until);
  return c;
}

function mustMap(r: Remap, old: EntityId, e: Entity): EntityId {
  const id = r.id(old);
  if (id === null) throw new Error(`importBones: entity ${e.id} is held by ${old}, not carried`);
  return id;
}

/** ref: src/timeout.c restore_timers() `curr->timeout += adjust`, relink_timers() */
function importTimer(ctx: Ctx, t: BonesTimer, r: Remap): void {
  const rule = Object.hasOwn(BONES_TIMERS, t.kind) ? BONES_TIMERS[t.kind] : undefined;
  if (!rule || !ctx.defs.hasTimer(t.kind) || !isTable(t.data)) return;
  const data: Record<string, Json> = jsonCopy(t.data);
  for (const k of rule.ids) {
    const v = data[k];
    const id = typeof v === 'number' ? r.id(v) : null;
    if (id === null) return; // C's relink_timers() panics; a broken file loses the timer
    data[k] = id;
  }
  if (rule.level !== undefined) {
    const v = data[rule.level];
    const lv = typeof v === 'string' ? r.level(v) : null;
    if (lv === null) return;
    data[rule.level] = lv;
  }
  const timer: Timer = { at: ctx.state.turn + t.in, seq: ctx.state.seq++, kind: t.kind, data };
  const timers = ctx.state.timers;
  const i = timers.findIndex((o) => o.at > timer.at);
  timers.splice(i === -1 ? timers.length : i, 0, timer);
}

/** Files each carried table part under the new ids and level. */
function importTables(ctx: Ctx, tables: Record<string, Json>, r: Remap): void {
  for (const key of Object.keys(tables).sort()) {
    const rule = Object.hasOwn(BONES_TABLES, key) ? BONES_TABLES[key] : undefined;
    const part = tables[key] as Json;
    if (!rule || rule === 'game') continue;
    if (typeof rule === 'object' && 'custom' in rule) {
      rule.custom.in(ctx, jsonCopy(part), r);
      continue;
    }
    const nh = (ctx.state.modData['nh'] ??= {}) as Record<string, Json>;
    if (rule === 'entity' || (typeof rule === 'object' && 'entity' in rule)) {
      if (!isTable(part)) continue;
      const fn = rule === 'entity' ? null : rule.entity;
      for (const k of numericKeys(part)) {
        const old = Number(k);
        const id = r.id(old);
        if (id === null) continue;
        const v = fn ? fn(jsonCopy(part[k] as Json), r) : jsonCopy(part[k] as Json);
        if (v === null || v === undefined) continue;
        const t = isTable(nh[key]) ? nh[key] : (nh[key] = {});
        (t as Record<string, Json>)[String(id)] = v;
      }
      continue;
    }
    const fn = rule === 'level' ? null : rule.level;
    const v = fn ? fn(jsonCopy(part), r) : jsonCopy(part);
    if (v === null) continue;
    const t = isTable(nh[key]) ? nh[key] : (nh[key] = {});
    (t as Record<string, Json>)[r.to] = v;
  }
}
