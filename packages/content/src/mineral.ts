// Minerals and kelp: kelp fronds in pools and moats, gold and gems embedded in the solid rock
// around a level's rooms, which digging reaches. The last step of making a level (C's
// level_finalize_topology()): mklev's ordinary levels after their vault, special and filler
// levels at the end of sp_lev's fill.
// ref: src/mklev.c mineralize(), water_has_kelp(), level_finalize_topology(); src/mkmaze.c
// bound_digging(), get_level_extends()
import type { Ctx, EntityId, Level, ModApi } from '@nh/core';
import { specialLevelAt } from '@nh/core';
import { addToBuried } from './buriedstate';
import { mksobj, placeObject } from './items';
import {
  inEndgame,
  inHell,
  inQuest,
  inVladsTower,
  isRogueLevel,
  levelFlags,
  nonDiggable,
} from './levelflags';
import { mkobj, mksobjFull } from './mkobj';
import { T, isWallId, terrainIdAt } from './terrain';

/** ref: KELP_FROND */
const KELP_FROND = 'nh:kelp_frond';
const GOLD_PIECE = 'nh:gold_piece';
const ROCK = 'nh:rock';
const MINES = 'nh:mines';
const ORACLE = 'nh:oracle';

/**
 * C's get_level_extends(): the columns and rows just past the level's outermost non-stone squares
 * (two past when any of them is not a wall or the level is not a maze, else one), as its loops
 * leave them. ref: src/mkmaze.c get_level_extends()
 */
function levelExtends(
  ctx: Pick<Ctx, 'defs' | 'state'>,
  level: Readonly<Level>,
): { xmin: number; xmax: number; ymin: number; ymax: number } {
  const W = level.width;
  const H = level.height;
  const maze = levelFlags(ctx, level).maze === true;
  const typ = (x: number, y: number) => terrainIdAt(level, x, y);
  let found = false;
  let nonwall = false;
  const scan = (x: number, y: number): void => {
    const t = typ(x, y);
    if (t === undefined || t === T.stone) return;
    found = true;
    if (!isWallId(t)) nonwall = true;
  };
  let xmin: number;
  for (xmin = 0; !found && xmin < W; xmin++) for (let y = 0; y < H; y++) scan(xmin, y);
  xmin -= nonwall || !maze ? 2 : 1;
  if (xmin < 0) xmin = 0;
  found = nonwall = false;
  let xmax: number;
  for (xmax = W - 1; !found && xmax >= 0; xmax--) for (let y = 0; y < H; y++) scan(xmax, y);
  xmax += nonwall || !maze ? 2 : 1;
  if (xmax >= W) xmax = W - 1;
  found = nonwall = false;
  let ymin: number;
  for (ymin = 0; !found && ymin < H; ymin++) for (let x = xmin; x <= xmax; x++) scan(x, ymin);
  ymin -= nonwall || !maze ? 2 : 1;
  found = nonwall = false;
  let ymax: number;
  for (ymax = H - 1; !found && ymax >= 0; ymax--) for (let x = xmin; x <= xmax; x++) scan(x, ymax);
  ymax += nonwall || !maze ? 2 : 1;
  return { xmin, xmax, ymin, ymax };
}

/**
 * Kelp fronds in water, then gold and gems in solid rock. Kelp grows on 1 in 10 pool squares
 * (and Water squares) and 1 in 30 moat squares, anywhere but the endgame. Minerals skip
 * Gehennom, Vlad's Tower, the Rogue level and every special level but the Oracle's and those of
 * the Mines other than Minetown (Mines' End has them). On a stone square that bound_digging()
 * leaves diggable with stone all round it, gold comes `rn2(1000) < goldprob` (20 + depth / 3,
 * doubled in the Mines, a quarter in the Quest), `1 + rnd(goldprob * 3)` pieces, and gems `rn2(1000)
 * < gemprob` (goldprob / 4, tripled in the Mines, a sixth in the Quest), `rnd(2 + dunlev / 3)`
 * random gems (rocks thrown away). A third of each is buried there (add_to_buried(): digging a
 * pit or hole there unearths it); the rest lies on the stone as its own stack (place_object()),
 * out of reach until dug out.
 * ref: src/mklev.c mineralize(-1, -1, -1, -1, FALSE), water_has_kelp()
 */
export function mineralize(ctx: Ctx, level: Level): void {
  const kelpPool = 10;
  const kelpMoat = 30;
  // Place kelp, except on the plane of water
  if (inEndgame(ctx.state, level)) return;
  const W = level.width;
  const H = level.height;
  for (let x = 2; x < W - 2; x++)
    for (let y = 1; y < H - 1; y++) {
      const t = terrainIdAt(level, x, y);
      if (
        ((t === T.pool || t === T.water) && !ctx.rng.rn2(kelpPool)) ||
        (t === T.moat && !ctx.rng.rn2(kelpMoat))
      ) {
        const id = mksobjFull(
          ctx,
          ctx.defs.object(KELP_FROND),
          { artif: false, level: level.id },
          { level: level.id, inMklev: true },
        );
        placeObject(ctx, id, level.id, x, y);
      }
    }
  // determine if it is even allowed; almost all special levels are excluded
  // (no level is "arboreal" here: Ran-strt's flag is not ported, and it is a special level)
  const sp = specialLevelAt(ctx.state, { dungeon: level.dungeon, dlevel: level.dlevel });
  if (
    inHell(ctx.state, level) ||
    inVladsTower(ctx.state, level) ||
    isRogueLevel(level) ||
    (sp !== undefined && sp.id !== ORACLE && (level.dungeon !== MINES || level.town === true))
  )
    return;
  // basic level-related probabilities
  let goldprob = 20 + Math.trunc(level.depth / 3);
  let gemprob = Math.trunc(goldprob / 4);
  // mines have ***MORE*** goodies - otherwise why mine?
  if (level.dungeon === MINES) {
    goldprob *= 2;
    gemprob *= 3;
  } else if (inQuest(ctx.state, level)) {
    goldprob = Math.trunc(goldprob / 4);
    gemprob = Math.trunc(gemprob / 6);
  }
  // bound_digging(): the stone at and past the level's extents is W_NONDIGGABLE
  const ext = levelExtends(ctx, level);
  const nondig = (x: number, y: number): boolean =>
    y <= ext.ymin ||
    y >= ext.ymax ||
    x <= ext.xmin ||
    x >= ext.xmax ||
    nonDiggable(ctx, level, x, y);
  const stone = (x: number, y: number): boolean => terrainIdAt(level, x, y) === T.stone;
  // Seed rock areas with gold and/or gems.
  for (let x = 2; x < W - 2; x++)
    for (let y = 1; y < H - 1; y++) {
      if (!stone(x, y + 1)) {
        y += 2; // <x,y> spot not eligible, next two spots aren't eligible either
      } else if (!stone(x, y)) {
        y += 1; // this spot not eligible, next spot isn't eligible either
      } else if (
        !nondig(x, y) &&
        stone(x, y - 1) &&
        stone(x + 1, y - 1) &&
        stone(x - 1, y - 1) &&
        stone(x + 1, y) &&
        stone(x - 1, y) &&
        stone(x + 1, y + 1) &&
        stone(x - 1, y + 1)
      ) {
        if (ctx.rng.rn2(1000) < goldprob) {
          // mksobj(GOLD_PIECE, FALSE, FALSE) draws nothing
          const id = mksobj(ctx, ctx.defs.object(GOLD_PIECE), {
            init: false,
            quantity: 1 + ctx.rng.rnd(goldprob * 3),
            level: level.id,
          });
          if (!ctx.rng.rn2(3)) bury(ctx, id, level, x, y);
          else placeObject(ctx, id, level.id, x, y);
        }
        if (ctx.rng.rn2(1000) < gemprob)
          for (let cnt = ctx.rng.rnd(2 + Math.trunc(level.dlevel / 3)); cnt > 0; cnt--) {
            const id = mkobj(ctx, 'gem', { level: level.id, artif: false, inMklev: true });
            if (id === null) continue;
            if (ctx.state.entities[String(id)]?.def === ROCK)
              ctx.remove(id); // discard it
            else if (!ctx.rng.rn2(3)) bury(ctx, id, level, x, y);
            else placeObject(ctx, id, level.id, x, y);
          }
      }
    }
}

/** add_to_buried() of a just-made (free) object at (x, y): no rot timer (gold and gems). */
function bury(ctx: Ctx, id: EntityId, level: Level, x: number, y: number): void {
  const obj = ctx.state.entities[String(id)];
  if (obj) addToBuried(ctx, obj, level.id, x, y);
}

/**
 * mineralize() for ordinary random levels, after the vault's gold (makelevel()'s last step
 * before level_finalize_topology()); levels built from a LevelDef call it at the end of
 * sp_lev's fill.
 */
export function registerMineralize(api: ModApi): void {
  api.on('newLevel', (ctx, level) => {
    if (level.def === undefined) mineralize(ctx, level);
  });
}
