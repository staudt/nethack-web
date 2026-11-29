// The level's fountain and sink counts (C's level.flags.nfountains and nsinks), which dosounds()
// reads every turn. A leaf: every module that turns a square into a fountain or sink, or one of
// them into something else, after the level is made shares it. The counts live in
// `modData.nh.levelFeat[levelId] = { f, s }`, scanned the first time they are read; from then on
// setFeatureTerrain() keeps them, as C's set_levltyp() does. Creation-time sites need nothing: a
// level's counts are first read once she is on it. A soak invariant checks them against the map.
// ref: src/mklev.c count_level_features(); src/mkmaze.c set_levltyp()
import { type Ctx, type DefId, type Json, type Level, type LevelId } from '@nh/core';
import { T, setTerrain, terrainIdAt } from './terrain';

/** A level's fountain (`f`) and sink (`s`) counts. */
export interface LevelFeat {
  f: number;
  s: number;
}

type Table = Record<LevelId, LevelFeat>;

function table(state: Readonly<Ctx['state']>, create: boolean): Table | null {
  const md = state.modData;
  const nh = md['nh'] as { levelFeat?: Table } | undefined;
  if (nh?.levelFeat) return nh.levelFeat;
  if (!create) return null;
  const d = (md['nh'] ??= {}) as { [k: string]: Json };
  const t: Table = {};
  d['levelFeat'] = t as unknown as Json;
  return t;
}

/** Counts the fountains and sinks on the map. ref: src/mklev.c count_level_features() */
export function countLevelFeatures(level: Readonly<Level>): LevelFeat {
  const fi = level.palette.indexOf(T.fountain);
  const si = level.palette.indexOf(T.sink);
  let f = 0;
  let s = 0;
  if (fi === -1 && si === -1) return { f, s };
  for (const c of level.cells) {
    if (c === fi) f++;
    else if (c === si) s++;
  }
  return { f, s };
}

/**
 * The level's fountain and sink counts: the stored ones, or a scan of the map stored now.
 * ref: level.flags.nfountains, level.flags.nsinks
 */
export function levelFeat(ctx: Pick<Ctx, 'state'>, level: Readonly<Level>): LevelFeat {
  const stored = table(ctx.state, false)?.[level.id];
  if (stored) return { f: stored.f, s: stored.s };
  const n = countLevelFeatures(level);
  const t = table(ctx.state, true);
  if (t) t[level.id] = { f: n.f, s: n.s };
  return n;
}

/**
 * The stored counts follow a square of `level` that was terrain `from` and is now `to` (no-op
 * when the level's counts were never read). ref: src/mkmaze.c set_levltyp() (its
 * count_level_features() call when IS_FOUNTAIN() or IS_SINK() changes)
 */
export function noteFeatureChange(
  ctx: Pick<Ctx, 'state'>,
  level: Readonly<Level>,
  from: DefId | undefined,
  to: DefId | undefined,
): void {
  if (from === to) return;
  const n = table(ctx.state, false)?.[level.id];
  if (!n) return;
  if (from === T.fountain) n.f--;
  if (to === T.fountain) n.f++;
  if (from === T.sink) n.s--;
  if (to === T.sink) n.s++;
}

/**
 * Sets a square's terrain after the level is made, keeping its fountain and sink counts.
 * ref: src/mkmaze.c set_levltyp()
 */
export function setFeatureTerrain(
  ctx: Pick<Ctx, 'state'>,
  level: Level,
  x: number,
  y: number,
  id: DefId,
): void {
  const from = terrainIdAt(level, x, y);
  setTerrain(level, x, y, id);
  noteFeatureChange(ctx, level, from, id);
}
