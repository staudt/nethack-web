// Room queries on a level. ref: src/mkroom.c inside_room(), somexy(); src/hack.c in_town(),
// in_rooms(); src/selvar.c selection_from_mkroom()
import type { Pos } from './types/common';
import type { Level, Room } from './types/level';
import type { Rng } from './types/rng';

/** Whether `y * width + x` is one of an irregular room's cells (ascending: a binary search). */
function hasCell(cells: readonly number[], c: number): boolean {
  let lo = 0;
  let hi = cells.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const v = cells[mid] as number;
    if (v === c) return true;
    if (v < c) lo = mid + 1;
    else hi = mid - 1;
  }
  return false;
}

/**
 * In the room or on its walls; an irregular room (m27, `Room.cells`) is its cells only (C's
 * `!edge && roomno`), which needs the level's width: without `level` its rectangle with the
 * walls is used. ref: src/mkroom.c inside_room()
 */
export function insideRoom(
  room: Room,
  x: number,
  y: number,
  level?: Pick<Level, 'width'>,
): boolean {
  if (room.cells && level)
    return x >= 0 && x < level.width && hasCell(room.cells, y * level.width + x);
  return x >= room.lx - 1 && x <= room.hx + 1 && y >= room.ly - 1 && y <= room.hy + 1;
}

/**
 * Whether x,y is in the town of a town level: inside a top-level room that has subrooms, or
 * anywhere on the level when no room has any. ref: src/hack.c in_town()
 */
export function inTown(level: Level, x: number, y: number): boolean {
  if (level.town !== true) return false;
  let hasSubrooms = false;
  for (let i = 0; i < level.rooms.length; i++) {
    const room = level.rooms[i];
    if (!room || room.parent !== undefined || !level.rooms.some((r) => r.parent === i)) continue;
    hasSubrooms = true;
    if (insideRoom(room, x, y, level)) return true;
  }
  return !hasSubrooms;
}

/**
 * Whether x,y is on the floor of `level.rooms[index]` and not in one of its subrooms (or their
 * walls): the room's own cells (ref: levl[x][y].roomno == the room's number); an irregular
 * room's `cells` (m27).
 */
export function roomHas(level: Level, index: number, x: number, y: number): boolean {
  const room = level.rooms[index];
  if (!room || x < room.lx || x > room.hx || y < room.ly || y > room.hy) return false;
  if (room.cells) return hasCell(room.cells, y * level.width + x);
  return !level.rooms.some((r) => r.parent === index && insideRoom(r, x, y, level));
}

/**
 * A random floor cell of `level.rooms[index]`; a room with subrooms or an irregular room (both
 * irregular rooms in NetHack) tries 100 random cells of its rectangle until one is its own
 * (`roomHas()`), then takes the first in column order, or null. ref: src/mkroom.c somexy()
 */
export function roomSomexy(rng: Rng, level: Level, index: number): Pos | null {
  const room = level.rooms[index];
  if (!room) return null;
  const pick = (): Pos => ({
    x: room.lx + rng.rn2(room.hx - room.lx + 1),
    y: room.ly + rng.rn2(room.hy - room.ly + 1),
  });
  if (!room.cells && !level.rooms.some((r) => r.parent === index)) return pick();
  for (let tries = 0; tries < 100; tries++) {
    const p = pick();
    if (roomHas(level, index, p.x, p.y)) return p;
  }
  for (let x = room.lx; x <= room.hx; x++)
    for (let y = room.ly; y <= room.hy; y++) if (roomHas(level, index, x, y)) return { x, y };
  return null;
}

/**
 * The floor cells of `level.rooms[index]` outside its subrooms (an irregular room's `cells`),
 * in column order (x, then y), as NetHack's selections walk them; empty for no such room.
 * ref: src/selvar.c selection_from_mkroom() (selection.room())
 */
export function roomCells(level: Readonly<Level>, index: number): Pos[] {
  const room = level.rooms[index];
  const out: Pos[] = [];
  if (!room) return out;
  for (let x = room.lx; x <= room.hx; x++)
    for (let y = room.ly; y <= room.hy; y++) if (roomHas(level, index, x, y)) out.push({ x, y });
  return out;
}

/**
 * The rooms whose cells or walls hold x,y, innermost (highest index) first: a room's own floor
 * and walls, not the inside of its subrooms, so a subroom's wall or door counts for both the
 * subroom and its parent (NetHack's SHARED roomno). An irregular room (m27) holds its cells and
 * the squares next to them (its walls and doors). Empty outside every room.
 * ref: src/hack.c in_rooms(x, y, 0), with `levl[x][y].roomno` from src/mklev.c topologize()
 * and src/mkmap.c flood_fill_rm()
 */
export function inRooms(level: Level, x: number, y: number): number[] {
  const out: number[] = [];
  for (let i = level.rooms.length - 1; i >= 0; i--) {
    const room = level.rooms[i];
    if (!room || !insideRoom(room, x, y)) continue;
    if (room.cells) {
      let near = false;
      for (let dx = -1; dx <= 1 && !near; dx++)
        for (let dy = -1; dy <= 1 && !near; dy++) near = roomHas(level, i, x + dx, y + dy);
      if (near) out.push(i);
      continue;
    }
    const inSub = level.rooms.some(
      (r) => r.parent === i && x >= r.lx && x <= r.hx && y >= r.ly && y <= r.hy,
    );
    if (!inSub) out.push(i);
  }
  return out;
}
