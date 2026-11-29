// A sink's looted bits (C keeps them in the location's `looted` field): the black pudding has come
// up (S_LPUDDING), the dish washer has returned (S_LDWASHER), the ring has been found (S_LRING).
// A leaf: sink.ts, dokick.ts, fountain.ts's breaksink() and the wizard's terrain wish share it.
// The state lives in `modData.nh.sinks[levelId][cellIndex]`; an entry is dropped when its bits
// are 0, so a game without a looted sink keeps no table.
// ref: include/rm.h S_LPUDDING, S_LDWASHER, S_LRING
import { cellIndex, getLevel, getPlayer, type Ctx, type LevelId, type Pos } from '@nh/core';
import { T, terrainIdAt } from './terrain';

/** ref: include/rm.h S_LPUDDING, S_LDWASHER, S_LRING */
export const SINK_LOOT = { S_LPUDDING: 1, S_LDWASHER: 2, S_LRING: 4 } as const;

type SinkTable = Record<LevelId, Record<string, number>>;

function sinkTable(state: Readonly<Ctx['state']>, create: boolean): SinkTable | null {
  const md = state.modData;
  const nh = md['nh'] as { sinks?: SinkTable } | undefined;
  if (nh?.sinks) return nh.sinks;
  if (!create) return null;
  const d = (md['nh'] ??= {}) as { sinks?: SinkTable };
  d.sinks = {};
  return d.sinks;
}

/** The looted bits of the sink at x,y (0 when none are set). */
export function sinkBits(
  state: Readonly<Ctx['state']>,
  level: LevelId,
  x: number,
  y: number,
): number {
  const l = state.levels[level];
  if (!l) return 0;
  return sinkTable(state, false)?.[level]?.[String(cellIndex(l, x, y))] ?? 0;
}

/** Sets the looted bits of the sink at x,y; 0 drops the entry. */
export function setSinkBits(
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
    const t = sinkTable(ctx.state, true);
    if (t) (t[level] ??= {})[key] = bits;
    return;
  }
  const t = sinkTable(ctx.state, false);
  const lt = t?.[level];
  if (!t || !lt) return;
  delete lt[key];
  if (Object.keys(lt).length === 0) delete t[level];
}

/** The hero's square when she stands on a sink of her level, else null. ref: IS_SINK(levl[u.ux][u.uy].typ) */
export function heroOnSink(ctx: Pick<Ctx, 'state'>): Pos | null {
  const p = getPlayer(ctx.state).c.pos;
  if (!p || p.level !== ctx.state.currentLevel) return null;
  return terrainIdAt(getLevel(ctx.state), p.x, p.y) === T.sink ? { x: p.x, y: p.y } : null;
}
