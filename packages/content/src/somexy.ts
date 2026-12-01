// Random squares in a room. A leaf: mklev.ts, mkroom.ts and zoo.ts share it.
// ref: src/mkroom.c somexy(), somexyspace(); src/mklev.c occupied()
import type { Ctx, Level, Pos, Room } from '@nh/core';
import { cellIndex, roomSomexy, trapAt, VANILLA_TERRAIN } from '@nh/core';

/**
 * Whether room `index` has subrooms: NetHack makes such a room irregular (lspo_room() "added a
 * subroom, make parent room irregular"), so its own squares are those outside them (core's
 * `roomHas()`, C's `roomno` and `!edge`).
 */
export const hasSubrooms = (level: Level, index: number): boolean =>
  level.rooms.some((r) => r.parent === index);

/**
 * Whether x,y holds a trap or furniture. ref: src/mklev.c occupied() (t_at() or IS_FURNITURE();
 * no lava, pools or invocation square here). Anything but plain floor counts as furniture, as
 * the floor is the only room square that is not.
 */
export function occupied(level: Level, x: number, y: number): boolean {
  const t = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
  return t !== 'nh:floor' || trapAt(level, x, y) !== undefined;
}

/**
 * somexyspace() as C returns it: the last square tried and whether it is free (up to 101
 * tries; `pos` is the last one even when `ok` is false, as callers that ignore the result use
 * it). ref: src/mkroom.c somexyspace(): somexy() = rn1(hx - lx + 1, lx), rn1(hy - ly + 1, ly)
 * (in a room with subrooms, C's irregular room, core's `roomSomexy()`: a square outside them,
 * or none), which must be ROOM floor or ICE (m27: a theme's ice) and not occupied() (monsters
 * are ignored)
 */
export function somexyspaceTry(
  ctx: Pick<Ctx, 'rng'>,
  level: Level,
  room: Room,
): { pos: Pos; ok: boolean } {
  let pos: Pos = { x: room.lx, y: room.ly };
  const index = level.rooms.indexOf(room);
  for (let trycnt = 0; trycnt <= 100; trycnt++) {
    const p =
      index < 0
        ? {
            x: room.lx + ctx.rng.rn2(room.hx - room.lx + 1),
            y: room.ly + ctx.rng.rn2(room.hy - room.ly + 1),
          }
        : roomSomexy(ctx.rng, level, index);
    if (p === null) continue; // somexy() failed
    pos = p;
    if (!occupied(level, pos.x, pos.y) || isFreeIce(level, pos)) return { pos, ok: true };
  }
  return { pos, ok: false };
}

/** Ice without a trap: not occupied(), and a square somexyspace() takes (C's `typ == ICE`). */
function isFreeIce(level: Level, p: Pos): boolean {
  return (
    level.palette[level.cells[cellIndex(level, p.x, p.y)] ?? 0] === VANILLA_TERRAIN.ice &&
    trapAt(level, p.x, p.y) === undefined
  );
}

/**
 * A random free floor square in the room, or null after 100 failed tries (101 attempts).
 * ref: src/mkroom.c somexyspace()
 */
export function somexyspace(ctx: Pick<Ctx, 'rng'>, level: Level, room: Room): Pos | null {
  const r = somexyspaceTry(ctx, level, room);
  return r.ok ? r.pos : null;
}
