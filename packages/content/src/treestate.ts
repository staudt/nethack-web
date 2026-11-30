// A tree's looted bits (C keeps them in the location's `looted` field): its fruit has fallen
// (TREE_LOOTED) and its killer bees have swarmed out (TREE_SWARM), each once per tree.
// A leaf: dokick.ts, dig.ts, mdig.ts and the wizard's terrain wish share it. The state lives in
// `modData.nh.trees[levelId][cellIndex]`; an entry is dropped when its bits are 0, so a game
// without a kicked tree keeps no table.
// ref: include/rm.h TREE_LOOTED, TREE_SWARM
import { cellIndex, type Ctx, type LevelId } from '@nh/core';

/** ref: include/rm.h TREE_LOOTED, TREE_SWARM */
export const TREE_LOOT = { LOOTED: 1, SWARM: 2 } as const;

type TreeTable = Record<LevelId, Record<string, number>>;

function treeTable(state: Readonly<Ctx['state']>, create: boolean): TreeTable | null {
  const md = state.modData;
  const nh = md['nh'] as { trees?: TreeTable } | undefined;
  if (nh?.trees) return nh.trees;
  if (!create) return null;
  const d = (md['nh'] ??= {}) as { trees?: TreeTable };
  d.trees = {};
  return d.trees;
}

/** The looted bits of the tree at x,y (0 when none are set). */
export function treeBits(
  state: Readonly<Ctx['state']>,
  level: LevelId,
  x: number,
  y: number,
): number {
  const l = state.levels[level];
  if (!l) return 0;
  return treeTable(state, false)?.[level]?.[String(cellIndex(l, x, y))] ?? 0;
}

/**
 * Sets the looted bits of the tree at x,y; 0 drops the entry (a tree cut down or dug away:
 * `lev->flags = 0`).
 */
export function setTreeBits(
  ctx: Pick<Ctx, 'state'>,
  level: LevelId,
  x: number,
  y: number,
  bits: number,
): void {
  const l = ctx.state.levels[level];
  if (!l) return;
  const key = String(cellIndex(l, x, y));
  if (bits) {
    const t = treeTable(ctx.state, true);
    if (t) (t[level] ??= {})[key] = bits;
    return;
  }
  const t = treeTable(ctx.state, false);
  const lt = t?.[level];
  if (!t || !lt || lt[key] === undefined) return;
  delete lt[key];
  if (Object.keys(lt).length === 0) delete t[level];
  if (Object.keys(t).length === 0) delete (ctx.state.modData['nh'] as { trees?: TreeTable }).trees;
}
