// Monsters that leave the map for another level and wait there until the hero arrives.
// ref: src/dog.c migrate_to_level() (MIGR_RANDOM, MIGR_STAIRS_UP/DOWN, MIGR_SSTAIRS,
// MIGR_LADDER_UP/DOWN, MIGR_PORTAL, MIGR_APPROX_XY; the Wizard's Tower bit of `xyflags`)
import type { Ctx, Entity, Level, LevelId, Pos } from '@nh/core';
import { findTerrain } from './ladder';
import { inWTower } from './levelflags';
import { findPortal } from './portal';
import { T } from './terrain';
import { setMtrapped, trapTable } from './trapstate';
import { wormMigrate } from './wormstate';

/**
 * How a migrating monster arrives: on the up stairs (it went down them: C's MIGR_STAIRS_UP), on
 * the down stairs (MIGR_STAIRS_DOWN), on the branch stairs (MIGR_SSTAIRS), on the up or down
 * ladder (MIGR_LADDER_UP/DOWN), on the magic portal (MIGR_PORTAL) or near the spot it left from
 * (MIGR_APPROX_XY: a monster sent into limbo, overcrowd.ts); none is MIGR_RANDOM.
 */
export type MigrVia =
  'stairs_up' | 'stairs_down' | 'sstairs' | 'ladder_up' | 'ladder_down' | 'portal' | 'approx';

const VIAS: readonly string[] = [
  'stairs_up',
  'stairs_down',
  'sstairs',
  'ladder_up',
  'ladder_down',
  'portal',
  'approx',
];

/**
 * The monster leaves the map until the hero gets to level `to` (which may not exist yet); then
 * it comes out at a random spot, or by the stairs `via` says, or near the spot it left from
 * (`'approx'`: its x,y are kept; trap.ts monArrivals).
 * ref: src/dog.c migrate_to_level() (`mtrack[1]` = mx, my)
 */
export function migrateToLevel(
  ctx: Pick<Ctx, 'state' | 'remove'>,
  mon: Entity,
  to: LevelId,
  via?: MigrVia,
): void {
  // `if (In_W_tower(mx, my, &u.uz)) xyflags |= 2`: an arrival at random stays inside or outside
  const p = mon.c.pos;
  const inTower = !!p && inWTower(ctx.state, ctx.state.levels[p.level], p.x, p.y);
  const wt = trapTable(ctx, 'migrWTower', inTower);
  if (wt) {
    if (inTower) wt[String(mon.id)] = true;
    else delete wt[String(mon.id)];
  }
  const xy = trapTable(ctx, 'migrXY', via === 'approx' && !!p);
  if (xy) {
    if (via === 'approx' && p) xy[String(mon.id)] = [p.x, p.y];
    else delete xy[String(mon.id)];
  }
  setMtrapped(ctx, mon.id, false);
  wormMigrate(ctx, mon.id); // ref: migrate_to_level() -> mon_leave(): the tail is dropped
  delete mon.c.pos;
  const t = trapTable(ctx, 'migrating', true);
  if (t) t[String(mon.id)] = to;
  if (via) {
    const v = trapTable(ctx, 'migrVia', true);
    if (v) v[String(mon.id)] = via;
  } else {
    const v = trapTable(ctx, 'migrVia', false);
    if (v) delete v[String(mon.id)];
  }
}

/** How the migrating monster arrives (and forgets it, unless `keep`), or null for a random spot. */
export function takeMigrVia(ctx: Pick<Ctx, 'state'>, id: number, keep = false): MigrVia | null {
  const v = trapTable(ctx, 'migrVia', false);
  const via = v?.[String(id)];
  if (v && !keep) delete v[String(id)];
  return typeof via === 'string' && VIAS.includes(via) ? (via as MigrVia) : null;
}

/**
 * The spot an `'approx'` migrant left from (and forgets it, unless `keep`), or null (it was off
 * the map: C's `mtrack[1]` of 0, a random arrival). ref: src/dog.c mon_arrive() MIGR_APPROX_XY
 */
export function takeMigrXY(
  ctx: Pick<Ctx, 'state'>,
  id: number,
  keep = false,
): { x: number; y: number } | null {
  const t = trapTable(ctx, 'migrXY', false);
  const v = t?.[String(id)];
  if (t && !keep) delete t[String(id)];
  return Array.isArray(v) && typeof v[0] === 'number' && typeof v[1] === 'number'
    ? { x: v[0], y: v[1] }
    : null;
}

/**
 * Whether the migrating monster left from inside the Wizard's Tower (and forgets it, unless
 * `keep`): C's `xyflags & 2`, for rloc_pos_ok().
 */
export function takeMigrWTower(ctx: Pick<Ctx, 'state'>, id: number, keep = false): boolean {
  const t = trapTable(ctx, 'migrWTower', false);
  const v = t?.[String(id)] === true;
  if (t && !keep) delete t[String(id)];
  return v;
}

/**
 * The stairs of `level` a monster arriving `via` comes out on, or null (none: it arrives at a
 * random spot). ref: src/dog.c mon_arrive() stairway_find_from(), stairway_find()
 */
export function arrivalStairs(level: Readonly<Level>, via: MigrVia): Pos | null {
  if (via === 'stairs_up') return level.up ?? null;
  if (via === 'stairs_down') return level.down ?? null;
  if (via === 'ladder_up') return findTerrain(level, T.ladder_up);
  if (via === 'ladder_down') return findTerrain(level, T.ladder_down);
  if (via === 'approx') return null; // takeMigrXY()
  if (via === 'portal') {
    const t = findPortal(level);
    return t ? { x: t.x, y: t.y } : null;
  }
  return level.branch?.pos ?? null;
}

/**
 * The migrating monster is taken off the migrating list (the caller puts it on the map): C's
 * `*mmtmp = mtmp->nmon` in resurrect(). Its arrival details go with it.
 */
export function endMigration(ctx: Pick<Ctx, 'state'>, id: number): void {
  const t = trapTable(ctx, 'migrating', false);
  if (t) delete t[String(id)];
  takeMigrVia(ctx, id);
  takeMigrWTower(ctx, id);
  takeMigrXY(ctx, id);
}

/** Whether the monster is on the migrating list (off the map, waiting for the hero). */
export function isMigrating(ctx: Pick<Ctx, 'state'>, id: number): boolean {
  return trapTable(ctx, 'migrating', false)?.[String(id)] !== undefined;
}
