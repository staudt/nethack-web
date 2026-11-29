// Gas-cloud regions: the records, where they are, and who is safe from them. A leaf over core and
// a few leaves (terrain, liquid, props, form and water state), so the movement code, monster
// movement, prayer and the cloud's own effects (gascloud.ts) can all import it.
//
// C keeps the current level's regions in `gr.regions` and saves them with the level; here they
// live in `modData.nh.regions[levelId]`, a plain list of clouds in C's array order (appended on
// creation, the last moved into a removed cloud's slot). Each cloud is its cells (cell indexes
// on its level), its time to live, its damage and whether it is the hero's fault. Leaving a level
// stamps it in `modData.nh.regionLeft[levelId]` (C's region-tmstamp): on her return every
// cloud's time to live loses the turns she was away, and those that ran out are gone without
// the expiry's last gasp (rest_regions()).
//
// Who is inside is not stored (C's per-region monster list and the hero's flag, kept by
// in_out_region(), m_in_out_region() and the update_*_region() calls): it is read from where the
// hero and the monsters stand, so a monster made inside a cloud breathes it at once (DEVIATIONS
// "Gas clouds"). Gas clouds have no enter or leave callbacks and no messages, so nothing else of
// in_out_region() matters.
// ref: include/region.h NhRegion; src/region.c inside_region(), add_region(), remove_region(),
// visible_region_at(), reg_damg(), is_hero_inside_gas_cloud(), save_regions(), rest_regions();
// src/read.c valid_cloud_pos(); src/mon.c m_poisongas_ok()
import {
  cellIndex,
  getPlayer,
  inBounds,
  type CellOverlay,
  type Ctx,
  type DefId,
  type Entity,
  type GameState,
  type Json,
  type Level,
  type LevelId,
  type Registry,
} from '@nh/core';
import { isVampshifter } from './chamstate';
import { isWaterLevel } from './levelflags';
import { isPool } from './liquid';
import { breathlessMon, isEel, nonliving } from './mondata';
import { P, hasProp } from './props';
import { T, isObstructedId, terrainIdAt } from './terrain';
import { heroForm } from './upoly';
import { breathless, uinwater } from './uwater';

/** One gas cloud. ref: include/region.h NhRegion (the parts a gas cloud uses) */
export interface GasCloud {
  /** cell indexes (`y * width + x`) on its level, in the order the cloud spread */
  cells: number[];
  /** turns left (C's ttl): 0 expires at the next run_regions(); negative never ages */
  ttl: number;
  /** damage per turn inside (C's arg.a_int); 0 is harmless vapor */
  damage: number;
  /** the hero made it (C's heros_fault()): its kills are hers, its victims angry with her */
  fault?: true;
}

/** The appearance of a poison gas cloud. ref: include/defsym.h S_poisoncloud */
export const POISON_CLOUD: DefId = 'nh:poison_cloud';
/** The appearance of a harmless cloud of vapor. ref: include/defsym.h S_cloud */
export const VAPOR_CLOUD: DefId = 'nh:vapor_cloud';

type Table = Record<LevelId, GasCloud[]>;
type NhData = { regions?: Table; regionLeft?: Record<LevelId, number> };

const nhData = (state: Readonly<GameState>): NhData | undefined =>
  state.modData['nh'] as NhData | undefined;

const writable = (ctx: Pick<Ctx, 'state'>): NhData =>
  (ctx.state.modData['nh'] ??= {}) as unknown as NhData;

/** The clouds of a level, in C's array order (none: an empty list). */
export function levelClouds(state: Readonly<GameState>, level: LevelId): readonly GasCloud[] {
  return nhData(state)?.regions?.[level] ?? [];
}

/** add_region(): the cloud joins its level's list. */
export function addCloud(ctx: Pick<Ctx, 'state'>, level: LevelId, cloud: GasCloud): void {
  const d = writable(ctx);
  ((d.regions ??= {})[level] ??= []).push(cloud);
}

/**
 * remove_region(): the cloud at index `i` is gone; the last one takes its slot (C's order). The
 * view and vision follow from state.
 */
export function removeCloud(ctx: Pick<Ctx, 'state'>, level: LevelId, i: number): void {
  const d = nhData(ctx.state);
  const list = d?.regions?.[level];
  if (!d?.regions || !list || i < 0 || i >= list.length) return;
  const last = list.pop();
  if (last && i < list.length) list[i] = last;
  if (list.length === 0) delete d.regions[level];
  if (Object.keys(d.regions).length === 0) delete d.regions;
}

/** The mutable list of the level's clouds (for aging them), or null when it has none. */
export function cloudsOf(ctx: Pick<Ctx, 'state'>, level: LevelId): GasCloud[] | null {
  return nhData(ctx.state)?.regions?.[level] ?? null;
}

/**
 * save_regions()'s time stamp: she leaves the level now. rest_regions(): on her return each
 * cloud loses the turns she was away; those that reach 0 are removed without expiring.
 */
export function stampRegions(ctx: Pick<Ctx, 'state'>, from: LevelId | null, to: LevelId): void {
  const d = nhData(ctx.state);
  if (from !== null && d?.regions?.[from]) (writable(ctx).regionLeft ??= {})[from] = ctx.state.turn;
  const left = d?.regionLeft?.[to];
  if (left === undefined || !d?.regionLeft) return;
  delete d.regionLeft[to];
  if (Object.keys(d.regionLeft).length === 0) delete d.regionLeft;
  const list = d.regions?.[to];
  if (!list) return;
  const tmstamp = ctx.state.turn - left;
  for (const r of list) if (r.ttl >= 0) r.ttl = r.ttl > tmstamp ? r.ttl - tmstamp : 0;
  for (let i = list.length - 1; i >= 0; i--) if (list[i]?.ttl === 0) removeCloud(ctx, to, i);
}

type MonPostmove = (ctx: Ctx, mon: Entity, x: number, y: number) => void;
let monPostmoveFn: MonPostmove | null = null;

/** gascloud.ts binds m_postmove_effect() at registration (monmove.ts sits below it). */
export function setPostmoveEffect(fn: MonPostmove): void {
  monPostmoveFn = fn;
}

/** m_postmove_effect() for a monster leaving x,y (gascloud.ts's, once bound). */
export function monPostmoveEffect(ctx: Ctx, mon: Entity, x: number, y: number): void {
  monPostmoveFn?.(ctx, mon, x, y);
}

/** inside_region(): the cell is one of the cloud's. */
export const insideCloud = (
  level: Readonly<Level>,
  cloud: GasCloud,
  x: number,
  y: number,
): boolean => inBounds(level, x, y) && cloud.cells.includes(cellIndex(level, x, y));

/**
 * visible_region_at(): the first cloud of the level over x,y (every gas cloud is visible), or
 * null.
 */
export function visibleRegionAt(
  state: Readonly<GameState>,
  level: LevelId,
  x: number,
  y: number,
): GasCloud | null {
  const clouds = levelClouds(state, level);
  if (clouds.length === 0) return null;
  const l = state.levels[level];
  if (!l || !inBounds(l, x, y)) return null;
  const i = cellIndex(l, x, y);
  return clouds.find((r) => r.ttl !== -2 && r.cells.includes(i)) ?? null;
}

/** reg_damg(): the damage a visible cloud does each turn. */
export const regDamg = (cloud: GasCloud): number => (cloud.ttl === -2 ? 0 : cloud.damage);

/**
 * valid_cloud_pos(): a cloud may spread over (and be centred on) any ACCESSIBLE() square (not
 * rock, walls, trees, secret doors or corridors, iron bars or liquid) and over pools, moats,
 * walls of water and lava.
 */
export function validCloudPos(level: Readonly<Level>, x: number, y: number): boolean {
  if (!inBounds(level, x, y)) return false;
  const id = terrainIdAt(level, x, y);
  return id !== undefined && !isObstructedId(id) && id !== T.iron_bars;
}

/** is_hero_inside_gas_cloud(): she stands in a cloud of her level (not from inside an engulfer). */
export function heroInsideGasCloud(state: Readonly<GameState>): boolean {
  return heroClouds(state).length > 0;
}

/** The clouds of her level she stands in (hero_inside()), in C's order. */
export function heroClouds(state: Readonly<GameState>): GasCloud[] {
  const p = getPlayer(state).c.pos;
  if (!p || p.level !== state.currentLevel) return [];
  const level = state.levels[p.level];
  if (!level) return [];
  return levelClouds(state, p.level).filter((r) => insideCloud(level, r, p.x, p.y));
}

/**
 * The cloud cells drawn over the map and blocking sight: C shows a region on ACCESSIBLE() terrain
 * and, for a visible one, over pools and lava, which is valid_cloud_pos(); a cell whose terrain
 * has since turned to rock or a wall shows none. The first cloud over a cell names it (C's
 * visible_region_at()). Cheap: it runs inside core's sightBlockers().
 * ref: src/display.c newsym() show_region(); src/vision.c does_block()
 */
export function cloudOverlays(
  state: Readonly<GameState>,
  _defs: Registry,
  levelId: LevelId,
): CellOverlay[] {
  const clouds = levelClouds(state, levelId);
  if (clouds.length === 0) return [];
  const level = state.levels[levelId];
  if (!level) return [];
  const out: CellOverlay[] = [];
  for (const r of clouds) {
    if (r.ttl === -2) continue;
    const id = r.damage ? POISON_CLOUD : VAPOR_CLOUD;
    for (const c of r.cells) {
      if (validCloudPos(level, c % level.width, Math.floor(c / level.width)))
        out.push({ cell: c, id, opaque: true });
    }
  }
  return out;
}

/** m_poisongas_ok() results. */
export type PoisongasOk = 'ok' | 'minor' | 'bad';

/** ref: include/mondata.h immune_poisongas(): the hezrou and the vrock */
const immunePoisongas = (id: string): boolean => id === 'nh:hezrou' || id === 'nh:vrock';

/**
 * m_poisongas_ok() for a monster: unbothered (nonliving, a vampire in another shape, breathless,
 * the hezrou and vrock, an eel in water, anything in the Plane of Water's water, a breather of
 * poison gas or of random breath), only coughing (poison resistant: `resists` answers that), or
 * hurt.
 */
export function mPoisongasOk(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  mon: Entity,
  resistsPoison: boolean,
): PoisongasOk {
  const def = ctx.defs.monster(mon.def);
  if (nonliving(def) || isVampshifter(ctx, mon) || breathlessMon(def) || immunePoisongas(def.id))
    return 'ok';
  // not is_swimmer(); assume that non-fish are swimming on the surface and breathing the air
  // above it periodically unless located at water spot on plane of water
  const p = mon.c.pos;
  const level = p ? ctx.state.levels[p.level] : undefined;
  if (p && level && (isEel(def) || isWaterLevel(ctx.state, level)) && isPool(ctx, level, p.x, p.y))
    return 'ok';
  if (breathesPoison(def)) return 'ok';
  return resistsPoison ? 'minor' : 'bad';
}

/**
 * attacktype_fordmg(AT_BREA, AD_DRST) or (AT_BREA, AD_RBRE): the adult green dragon and the
 * Chromatic Dragon (the iron golem is nonliving).
 */
const breathesPoison = (def: { attacks: readonly { at: string; ad: string }[] }): boolean =>
  def.attacks.some((a) => a.at === 'breath' && (a.ad === 'drst' || a.ad === 'rbre'));

/**
 * m_poisongas_ok(&youmonst): her form as a monster's (nonliving, breathless, a poison breather,
 * an eel in water), then invulnerable while praying, Breathless (magical breathing) or underwater;
 * poison resistant only coughs.
 */
export function heroPoisongasOk(ctx: Pick<Ctx, 'state' | 'defs'>): PoisongasOk {
  const form = heroForm(ctx);
  const h = getPlayer(ctx.state);
  if (form) {
    if (nonliving(form) || breathlessMon(form) || immunePoisongas(form.id)) return 'ok';
    if (breathesPoison(form)) return 'ok';
  }
  const p = h.c.pos;
  const level = p ? ctx.state.levels[p.level] : undefined;
  if (
    p &&
    level &&
    ((form && isEel(form)) || isWaterLevel(ctx.state, level)) &&
    isPool(ctx, level, p.x, p.y)
  )
    return 'ok';
  const u = (ctx.state.modData['nh'] as { u?: { uinvulnerable?: Json } } | undefined)?.u;
  if (u?.uinvulnerable === true || breathless(ctx) || uinwater(ctx)) return 'ok';
  return hasProp(h, P.POISON_RES) ? 'minor' : 'bad';
}

/**
 * region_danger(): she stands in a cloud that can hurt her (she breathes, is not nonliving and
 * does not resist poison): prayer's TROUBLE_REGION. Only gas clouds are regions here, harmless
 * vapor included (C counts any gas cloud).
 */
export function regionDanger(ctx: Pick<Ctx, 'state' | 'defs'>): boolean {
  if (heroClouds(ctx.state).length === 0) return false;
  const form = heroForm(ctx);
  // completely harmless if you don't need to breathe
  if ((form && nonliving(form)) || breathless(ctx)) return false;
  // minor inconvenience if you're poison resistant; not harmful enough to be a prayer-level
  // trouble
  return !hasProp(getPlayer(ctx.state), P.POISON_RES);
}

/**
 * The squares of the level whose cloud (the first over each, C's visible_region_at()) is poison
 * gas, or null when the level has none. mfndpos() keeps a monster that breathes it out of them
 * unless it already stands in one.
 */
export function poisonCloudCells(state: Readonly<GameState>, level: LevelId): Set<number> | null {
  const clouds = levelClouds(state, level);
  if (clouds.length === 0) return null;
  const first = new Map<number, GasCloud>();
  for (const r of clouds) for (const c of r.cells) if (!first.has(c)) first.set(c, r);
  const out = new Set<number>();
  for (const [c, r] of first) if (r.damage > 0) out.add(c);
  return out.size > 0 ? out : null;
}
