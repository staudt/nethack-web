// The hero's trail (C's utrack[]): the last UTSZ squares she stood on at the end of each turn, a
// ring buffer in `modData.nh.utrack` (`{ cnt, pnt, xy }`, `xy` flat x,y pairs; plan m32 Q5, `game`
// in bonestab.ts: bones carry none of her). Monsters that can track follow it when they should
// not see her (monmove.ts mMove()), and pets out of her sight follow it to her (dogmove.ts
// dogGoal()). Written once a turn (an endOfTurn hook at the place of allmain.c's settrack(),
// before the other once-a-turn work) and after a fixed-destination teleport; cleared on a new
// level (initrack()). A leaf (core only) so the movers and trap.ts can import it.
// ref: src/track.c
import { inventoryOf, type Ctx, type GameState, type Json, type Pos } from '@nh/core';

/** ref: src/track.c UTSZ: the trail's length */
export const UTSZ = 100;

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

interface UTrack {
  cnt: number;
  pnt: number;
  xy: number[];
}

/** The ring as stored (read-only use), or null when she has left no track. */
function readTrack(state: Readonly<GameState>): UTrack | null {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['utrack'] : undefined;
  if (!isObj(t)) return null;
  const { cnt, pnt, xy } = t;
  if (typeof cnt !== 'number' || typeof pnt !== 'number' || !Array.isArray(xy)) return null;
  return { cnt, pnt, xy: xy as number[] };
}

/** Forgets the trail (a new level, a new game). ref: src/track.c initrack() */
export function initrack(ctx: Pick<Ctx, 'state'>): void {
  const nh = ctx.state.modData['nh'];
  if (isObj(nh)) delete nh['utrack'];
}

/**
 * Adds her square to the trail, unless she wears a ring of stealth (on either hand).
 * ref: src/track.c settrack()
 */
export function settrack(ctx: Pick<Ctx, 'state'>): void {
  const { state } = ctx;
  const hero = state.entities[String(state.playerId)];
  const p = hero?.c.pos;
  if (!p) return;
  for (const o of inventoryOf(state, state.playerId)) {
    const eq = o.c.item?.equipped;
    if ((eq === 'ringL' || eq === 'ringR') && o.def === 'nh:ring_of_stealth') return;
  }
  let nh = state.modData['nh'];
  if (!isObj(nh)) {
    nh = {};
    state.modData['nh'] = nh;
  }
  let t = nh['utrack'];
  if (!isObj(t) || !Array.isArray(t['xy'])) {
    t = { cnt: 0, pnt: 0, xy: [] };
    nh['utrack'] = t;
  }
  const xy = t['xy'] as number[];
  let cnt = typeof t['cnt'] === 'number' ? t['cnt'] : 0;
  let pnt = typeof t['pnt'] === 'number' ? t['pnt'] : 0;
  if (cnt < UTSZ) cnt++;
  if (pnt === UTSZ) pnt = 0;
  xy[2 * pnt] = p.x;
  xy[2 * pnt + 1] = p.y;
  pnt++;
  t['cnt'] = cnt;
  t['pnt'] = pnt;
}

/** ref: include/hacklib.h distmin() */
const distmin = (x0: number, y0: number, x1: number, y1: number): number =>
  Math.max(Math.abs(x0 - x1), Math.abs(y0 - y1));

/**
 * The newest trail square on or next to (x,y): that square when it is next to (x,y), null when
 * the newest such square is (x,y) itself or there is none. ref: src/track.c gettrack()
 */
export function gettrack(state: Readonly<GameState>, x: number, y: number): Pos | null {
  const t = readTrack(state);
  if (!t) return null;
  let i = t.pnt;
  for (let cnt = t.cnt; cnt > 0; cnt--) {
    i = i === 0 ? UTSZ - 1 : i - 1;
    const tx = t.xy[2 * i] ?? 0;
    const ty = t.xy[2 * i + 1] ?? 0;
    const ndist = distmin(x, y, tx, ty);
    if (ndist <= 1) return ndist ? { x: tx, y: ty } : null;
  }
  return null;
}

/** Whether (x,y) is on her trail. ref: src/track.c hastrack() */
export function hastrack(state: Readonly<GameState>, x: number, y: number): boolean {
  const t = readTrack(state);
  if (!t) return false;
  for (let i = 0; i < t.cnt; i++) if (t.xy[2 * i] === x && t.xy[2 * i + 1] === y) return true;
  return false;
}
