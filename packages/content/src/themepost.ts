// The themed rooms' post-level pass: what themerms.lua's fills leave in its `postprocess` list
// runs once the whole level exists (the garden's walls of trees and arboreal secret doors, the
// buried treasure's "Dig" engraving, the teleportation hub's traps), then the level's walls
// are joined again. The fills (themefill.ts) push their entries here while they are made; the
// list lives in `modData.nh.themePost` only while the level is made (never saved).
// ref: dat/themerms.lua post_level_generate(), make_garden_walls(), make_dig_engraving(),
// make_a_trap(); src/mklev.c themerooms_post_level_generate() (wallification() after it)
import {
  inBounds,
  trapAt,
  VANILLA_TERRAIN,
  wallifyLevel,
  type Ctx,
  type Json,
  type Level,
  type ModApi,
  type Pos,
} from '@nh/core';
import { makeEngrAt } from './engr';
import { mktrap } from './mklev';
import {
  eachSel,
  replaceTerrain,
  selFilterMapchar,
  selGrow,
  selNegate,
  selNew,
  selRndcoord,
  selRoom,
  type Sel,
} from './selection';
import { arborealSdoor, isSdoorId, setTerrain, terrainIdAt } from './terrain';
import { setTrapData, TRAP } from './trap';

/** One `postprocess` entry: its handler and data (Level coordinates). */
export type ThemePost =
  | { handler: 'garden'; room: number }
  | { handler: 'dig'; x: number; y: number }
  | { handler: 'teleporter'; x: number; y: number };

const nhData = (ctx: Pick<Ctx, 'state'>): Record<string, Json> =>
  (ctx.state.modData['nh'] ??= {}) as Record<string, Json>;

/** table.insert(postprocess, ...): `p` runs after the level is made. */
export function addThemePost(ctx: Pick<Ctx, 'state'>, p: ThemePost): void {
  const nh = nhData(ctx);
  const list = Array.isArray(nh['themePost']) ? nh['themePost'] : (nh['themePost'] = []);
  list.push(p as unknown as Json);
}

/**
 * The garden's walls (its room grown by one in every direction) become trees, then its secret
 * doors arboreal: drawn as trees, still secret doors. Each matching cell draws `rn2(100)` (the
 * `chance` of des.replace_terrain(), 100), column by column. ref: dat/themerms.lua
 * make_garden_walls(); src/sp_lev.c lspo_replace_terrain(); src/mkmaze.c set_levltyp()
 */
function makeGardenWalls(ctx: Ctx, level: Level, room: number): void {
  const sel = selGrow(level, selRoom(level, room));
  // change walls to trees (`w`: IS_STWALL(), stone too)
  replaceTerrain(ctx, level, sel, 'w', 'T');
  // update secret doors; attempting to change to AIR will set arboreal flag
  eachSel(level, sel, (x, y) => {
    const id = terrainIdAt(level, x, y);
    if (id !== undefined && isSdoorId(id) && ctx.rng.rn2(100) < 100)
      setTerrain(level, x, y, arborealSdoor(id));
  });
}

/** The level's plain floor: selection.negate():filter_mapchar("."). */
const floors = (level: Level): Sel => selFilterMapchar(level, selNegate(selNew(level)), '.');

/**
 * The buried treasure's engraving: a random floor spot of the level gets "Dig" and the way from
 * it to the chest at (x, y), burned ("Dig 3 east 2 south", "Dig 4 west", "Dig here"). The Lua's
 * `data.x - pos.x - 1` is the column offset, its spot being map-relative (xstart 1).
 * ref: dat/themerms.lua make_dig_engraving(); src/sp_lev.c lspo_engraving() (type "burn")
 */
function makeDigEngraving(ctx: Ctx, level: Level, x: number, y: number): void {
  const pos = selRndcoord(ctx.rng, level, floors(level)); // floors:rndcoord(0)
  if (!pos) return;
  const text = digText(x - pos.x, y - pos.y);
  // (guardobjects false and degrade true: as make_engr_at() leaves a text other than Elbereth)
  makeEngrAt(ctx, level, pos.x, pos.y, text, null, 0, 'burn', { inMklev: true });
}

/** The engraving's text for a chest `tx` columns east and `ty` rows south of it. */
export function digText(tx: number, ty: number): string {
  if (tx === 0 && ty === 0) return 'Dig here';
  let dig = '';
  if (tx !== 0) dig = ` ${Math.abs(tx)} ${tx > 0 ? 'east' : 'west'}`;
  if (ty !== 0) dig += ` ${Math.abs(ty)} ${ty > 0 ? 'south' : 'north'}`;
  return `Dig${dig}`;
}

/**
 * selection.rndcoord(sel, 1): a random selected cell, taken out of `sel`; null when there is
 * none. ref: src/selvar.c selection_rndcoord() (removeit)
 */
function takeRndcoord(ctx: Ctx, level: Level, sel: Sel): Pos | null {
  const p = selRndcoord(ctx.rng, level, sel);
  if (p) sel[p.y * level.width + p.x] = false;
  return p;
}

/**
 * The teleportation hub's trap at (x, y): a seen teleportation trap whose destination is a
 * random floor spot of the level in neither its column nor its row (Lua's `until` test). A spot
 * on the stairs gets no trap (create_trap()'s no-room loop). ref: dat/themerms.lua make_a_trap();
 * src/sp_lev.c lspo_trap(), create_trap(); src/trap.c maketrap() (`teledest`)
 */
function makeTeleporter(ctx: Ctx, level: Level, x: number, y: number): void {
  const locs = floors(level);
  let dest: Pos | null;
  do dest = takeRndcoord(ctx, level, locs);
  while (dest && (dest.x === x || dest.y === y));
  const id = terrainIdAt(level, x, y);
  if (id === undefined || ctx.defs.terrain(id).stairs !== undefined) return;
  mktrap(ctx, level, { x, y }, TRAP.tele); // MKTRAP_MAZEFLAG with a spot
  const t = trapAt(level, x, y);
  if (t?.def !== TRAP.tele) return;
  t.seen = true; // MKTRAP_SEEN
  if (dest && inBounds(level, dest.x, dest.y)) setTrapData(t, { teledest: dest });
}

/** Runs one entry. */
function runThemePost(ctx: Ctx, level: Level, p: ThemePost): void {
  if (p.handler === 'garden') makeGardenWalls(ctx, level, p.room);
  else if (p.handler === 'dig') makeDigEngraving(ctx, level, p.x, p.y);
  else makeTeleporter(ctx, level, p.x, p.y);
}

/**
 * The post-level pass of a Dungeons of Doom random level: the fills' entries in the order they
 * were added, then the whole level's walls joined (wallification(1, 0, COLNO - 1, ROWNO - 1)).
 * C runs it on every level of a dungeon once its themes are loaded (its special levels too,
 * where only the walls are joined again); here on its random levels.
 * ref: src/mklev.c themerooms_post_level_generate(); dat/themerms.lua post_level_generate()
 */
export function themePostLevel(ctx: Ctx, level: Level): void {
  const nh = ctx.state.modData['nh'] as Record<string, Json> | undefined;
  const list = nh && Array.isArray(nh['themePost']) ? nh['themePost'] : [];
  if (nh) delete nh['themePost'];
  const themed =
    level.def === undefined &&
    ctx.defs.dungeons.find((d) => d.id === level.dungeon)?.themeRooms !== undefined;
  if (!themed) return;
  for (const p of list) runThemePost(ctx, level, p as unknown as ThemePost);
  // the wall pass alone (no stone is walled in: an empty area); an arboreal secret door is a
  // terrain the pass does not know, so it joins as open ground where C's iswall() takes SDOOR
  // (only walls next to a garden's door would differ, and those are trees)
  wallifyLevel(level, VANILLA_TERRAIN, [0, 0, -1, -1]);
}

/** Registers the post-level pass: after the vault's fill, before mineralize(). */
export function registerThemePost(api: ModApi): void {
  api.on('newLevel', themePostLevel);
}
