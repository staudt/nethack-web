// The stairs and ladders she has used, and their description once she has: "staircase down to
// level 4", "branch staircase down to the Gnomish Mines", "staircase up out of the dungeon". C
// keeps a `u_traversed` bit on each stairway; here the cells she has taken (left or arrived on)
// are `modData.nh.stairsUsed[levelId]`, sorted cell indices, absent until she first takes stairs.
// DL1's up stairs count as taken from the start (mklev.c marks the branch stairs place_branch()
// made there), so they need no entry. A leaf: actions.ts writes, itemactions.ts and
// attributes.ts read.
// ref: src/stairs.c stairs_description(), known_branch_stairs(); src/dungeon.c next_level(),
// prev_level(); src/do.c goto_level() (stairway_find_from() ... u_traversed); src/mklev.c
// makelevel() (DL1's stairs up)
import {
  cellIndex,
  depthOf,
  dungeonLayout,
  type Ctx,
  type DefId,
  type GameState,
  type Level,
  type LevelId,
  type LevelRef,
  type Msg,
} from '@nh/core';
import { isLadder } from './ladder';
import { QUEST, inEndgame } from './levelflags';
import { T, terrainIdAt } from './terrain';
import { uHave } from './uhave';

const MAIN: DefId = 'nh:main';

/** The vanilla dungeons whose names start with "The", which C lowercases in sentences. */
const THE_DUNGEONS: readonly DefId[] = ['nh:main', 'nh:mines', 'nh:quest', 'nh:planes'];

/**
 * "the Dungeons of Doom", "Sokoban": the dungeon's name with "The" lowercased (C's
 * `strsubst(buf, "The ", "the ")`).
 */
export const dungeonName = (ctx: Pick<Ctx, 'defs'>, id: DefId): string =>
  THE_DUNGEONS.includes(id) ? `@attrs.in.${id}` : `@${ctx.defs.dungeon(id).nameKey}`;

/**
 * The stairway at x,y of `level`, or null: which way it leads, whether it is a ladder, and where
 * to (`out` for DL1's stairs up, the Planes' branch stairs). ref: src/stairs.c stairway_at()
 */
export interface Stairway {
  up: boolean;
  ladder: boolean;
  to: LevelRef | 'out';
  branch: boolean;
}

export function stairwayAt(level: Readonly<Level>, x: number, y: number): Stairway | null {
  const b = level.branch;
  if (b && b.pos.x === x && b.pos.y === y)
    return { up: b.dir === 'up', ladder: false, to: b.to, branch: true };
  const id = terrainIdAt(level, x, y);
  const ladder = isLadder(id);
  const up = id === T.stairs_up || id === T.ladder_up;
  if (!up && id !== T.stairs_down && id !== T.ladder_down) return null;
  if (up && level.dungeon === MAIN && level.dlevel === 1)
    return { up, ladder, to: 'out', branch: true };
  return {
    up,
    ladder,
    to: { dungeon: level.dungeon, dlevel: level.dlevel + (up ? -1 : 1) },
    branch: false,
  };
}

type StairsTable = Record<LevelId, number[]>;

const stairsTable = (state: Readonly<GameState>): StairsTable | undefined =>
  (state.modData['nh'] as { stairsUsed?: StairsTable } | undefined)?.stairsUsed;

/** Whether she has taken the stairway at x,y of `level` (C's `u_traversed`). */
export function stairsTraversed(
  state: Readonly<GameState>,
  level: Readonly<Level>,
  x: number,
  y: number,
): boolean {
  // mklev.c: "for main dungeon level 1, the stairs up where the hero starts are branch stairs;
  // treat them as if hero had just come down them"
  const id = terrainIdAt(level, x, y);
  if (level.dungeon === MAIN && level.dlevel === 1 && id === T.stairs_up) return true;
  return stairsTable(state)?.[level.id]?.includes(cellIndex(level, x, y)) === true;
}

/**
 * Marks the stairway at x,y of `level` as taken (`stway->u_traversed = TRUE`). ref: src/dungeon.c
 * next_level(), prev_level(): the stairs she leaves by
 */
export function markStairsTraversed(
  ctx: Pick<Ctx, 'state'>,
  level: Readonly<Level>,
  x: number,
  y: number,
): void {
  const sway = stairwayAt(level, x, y);
  if (!sway || sway.to === 'out') return; // DL1's stairs up are traversed from the start
  const md = (ctx.state.modData['nh'] ??= {}) as { stairsUsed?: StairsTable };
  const list = ((md.stairsUsed ??= {})[level.id] ??= []);
  const i = cellIndex(level, x, y);
  if (list.includes(i)) return;
  list.push(i);
  list.sort((a, b) => a - b);
}

/**
 * After she has gone by stairs from `from`: the stairway she arrived on leads back there, so it is
 * taken too (not in the endgame). ref: src/do.c goto_level() (`at_stairs && !In_endgame()`:
 * stairway_find_from(&u.uz0, at_ladder) ... u_traversed = TRUE)
 */
export function noteStairsArrival(ctx: Pick<Ctx, 'state'>, from: Readonly<Level>): void {
  const { state } = ctx;
  const level = state.levels[state.currentLevel];
  const pos = state.entities[String(state.playerId)]?.c.pos;
  if (!level || !pos || level.id === from.id || inEndgame(state, level)) return;
  const sway = stairwayAt(level, pos.x, pos.y);
  if (!sway || sway.to === 'out') return;
  if (sway.to.dungeon !== from.dungeon || sway.to.dlevel !== from.dlevel) return;
  markStairsTraversed(ctx, level, pos.x, pos.y);
}

/**
 * The stairway at x,y of `level` described as dfeature_at() names it: "staircase down" (or
 * "stairs down" without `stcase`, "ladder up"), "staircase down to level 4" once taken (the
 * Quest's and a one-level dungeon's by their own level number), "branch staircase down to the
 * Gnomish Mines" once taken, DL1's "staircase up out of the dungeon" or, with the Amulet, "branch
 * staircase up to the Elemental Planes". Null when there is no stairway there.
 * ref: src/stairs.c stairs_description()
 */
export function stairsDescription(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  level: Readonly<Level>,
  x: number,
  y: number,
  stcase: boolean,
): Msg | null {
  const sway = stairwayAt(level, x, y);
  if (!sway) return null;
  const { state } = ctx;
  const stairs = sway.ladder
    ? '@stairs.word.ladder'
    : stcase
      ? '@stairs.word.staircase'
      : '@stairs.word.stairs';
  const dir = sway.up ? '@stairs.word.up' : '@stairs.word.down';
  const traversed = stairsTraversed(state, level, x, y);
  // known_branch_stairs(): stairs into another dungeon she has used
  if (!(sway.branch && traversed)) {
    if (!traversed || sway.to === 'out') return { key: 'stairs.desc', params: { stairs, dir } };
    const to = sway.to;
    const specialdepth = to.dungeon === QUEST || dungeonLayout(state, to.dungeon).levels === 1;
    const n = specialdepth ? to.dlevel : depthOf(state, to);
    return { key: 'stairs.desc.level', params: { stairs, dir, n } };
  }
  if (sway.to === 'out')
    // "minimize our expectations about what comes next": DL1's branch leads to the Planes
    return uHave(state, 'amulet')
      ? { key: 'stairs.desc.planes', params: { stairs, dir } }
      : { key: 'stairs.desc.out', params: { stairs, dir } };
  // known branch stairs; tacking on destination level is too verbose
  return {
    key: 'stairs.desc.branch',
    params: { stairs, dir, dungeon: dungeonName(ctx, sway.to.dungeon) },
  };
}
