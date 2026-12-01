// The parts of a room that LevelDef rooms (sprooms.ts) and themed rooms (theme.ts) share: a
// subroom in a room, a door on a room's walls, and the walls of a subroom joined up.
// ref: src/sp_lev.c create_subroom(), create_door(), lspo_door(); src/mklev.c add_subroom(),
//   do_room_or_subroom(); src/mkmaze.c wallification()
import type { DoorState } from '../types/mod';
import type { Rng } from '../types/rng';
import { okdoor } from './corridors';
import { D_CLOSED, D_HORIZ, D_ISOPEN, D_LOCKED, Grid, isObstructed, T, type IRoom } from './grid';
import { MK, MK_DOOR, wallifyKinds } from './mkmap';
import { litstateRnd } from './rooms';
import type { LevelTerrain } from './terrain';

/** Grid kinds of the T-walls and the cross wall, kept as `T.TLCORNER` plus their key. */
const TWALL_KEY: Partial<Record<number, keyof LevelTerrain>> = {
  [MK.CRWALL]: 'crwall',
  [MK.TUWALL]: 'tuwall',
  [MK.TDWALL]: 'tdwall',
  [MK.TLWALL]: 'tlwall',
  [MK.TRWALL]: 'trwall',
};
const KEY_TWALL: Partial<Record<string, number>> = {
  crwall: MK.CRWALL,
  tuwall: MK.TUWALL,
  tdwall: MK.TDWALL,
  tlwall: MK.TLWALL,
  trwall: MK.TRWALL,
};
const T_MK: Partial<Record<number, number>> = {
  [T.VWALL]: MK.VWALL,
  [T.HWALL]: MK.HWALL,
  [T.TLCORNER]: MK.TLCORN,
  [T.TRCORNER]: MK.TRCORN,
  [T.BLCORNER]: MK.BLCORN,
  [T.BRCORNER]: MK.BRCORN,
};
const MK_T: Partial<Record<number, number>> = {
  [MK.BG]: T.STONE,
  [MK.VWALL]: T.VWALL,
  [MK.HWALL]: T.HWALL,
  [MK.TLCORN]: T.TLCORNER,
  [MK.TRCORN]: T.TRCORNER,
  [MK.BLCORN]: T.BLCORNER,
  [MK.BRCORN]: T.BRCORNER,
};
/** Furniture keys that walls join like doors (ref: src/mkmaze.c iswall()). */
const JOINS_WALLS: ReadonlySet<string> = new Set(['water', 'lavawall', 'iron_bars']);

/** The wall pass's cell kind of a grid cell. */
function gridKind(g: Grid, i: number): number {
  const t = g.typ[i] as number;
  if (t === T.STONE) return MK.BG;
  if (t === T.DOOR || t === T.SDOOR) return MK_DOOR;
  if (t === T.TLCORNER) {
    const k = g.keys.get(i);
    if (k !== undefined && KEY_TWALL[k] !== undefined) return KEY_TWALL[k];
  }
  const w = T_MK[t];
  if (w !== undefined) return w;
  if (t === T.FURN && JOINS_WALLS.has(g.keys.get(i) ?? '')) return MK_DOOR;
  return MK.FG;
}

/**
 * The walls in x1,y1..x2,y2 (grid coordinates, corners inclusive) joined up: walls with only
 * rock round them become rock, then each wall becomes the piece that joins its neighbours. A
 * T-wall or cross wall is kept as `T.TLCORNER` (a wall no door goes in) with its key in
 * `g.keys`. ref: src/mkmaze.c wallification(x1, y1, x2, y2)
 */
export function wallifyBox(g: Grid, x1: number, y1: number, x2: number, y2: number): void {
  const width = g.colno - 1;
  const height = g.rowno;
  const kinds = new Array<number>(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) kinds[y * width + x] = gridKind(g, g.idx(x + 1, y));
  const out = wallifyKinds(width, height, kinds, { area: [x1 - 1, y1, x2 - 1, y2] });
  for (let i = 0; i < out.length; i++) {
    const k = out[i] as number;
    if (k === kinds[i]) continue;
    const gi = g.idx((i % width) + 1, Math.trunc(i / width));
    const tw = TWALL_KEY[k];
    if (tw !== undefined) {
      g.typ[gi] = T.TLCORNER;
      g.keys.set(gi, tw);
    } else {
      g.typ[gi] = MK_T[k] ?? T.STONE;
      g.keys.delete(gi);
    }
  }
}

/**
 * Walls, floor and lighting of a subroom, added to `proom.sub`. `wallify` joins its walls at
 * once, as C does (themed rooms); LevelDef rooms leave that to the level's final wall pass.
 * ref: src/mklev.c add_subroom(), do_room_or_subroom() with is_room FALSE
 */
export function addSubroom(
  g: Grid,
  proom: IRoom,
  lowx: number,
  lowy: number,
  hix: number,
  hiy: number,
  lit: boolean,
  wallify: boolean,
): IRoom {
  if (lit)
    for (let x = lowx - 1; x <= hix + 1; x++)
      for (let y = Math.max(lowy - 1, 0); y <= hiy + 1; y++) g.lit[g.idx(x, y)] = 1;
  for (let x = lowx - 1; x <= hix + 1; x++)
    for (let y = lowy - 1; y <= hiy + 1; y += hiy - lowy + 2) {
      g.set(x, y, T.HWALL);
      g.keys.delete(g.idx(x, y));
    }
  for (let x = lowx - 1; x <= hix + 1; x += hix - lowx + 2)
    for (let y = lowy; y <= hiy; y++) {
      g.set(x, y, T.VWALL);
      g.keys.delete(g.idx(x, y));
    }
  for (let x = lowx; x <= hix; x++)
    for (let y = lowy; y <= hiy; y++) {
      g.set(x, y, T.ROOM);
      g.keys.delete(g.idx(x, y));
    }
  if (wallify) wallifyBox(g, lowx - 1, lowy - 1, hix + 1, hiy + 1);
  const room: IRoom = { lx: lowx, ly: lowy, hx: hix, hy: hiy, lit };
  (proom.sub ??= []).push(room);
  return room;
}

/** A subroom's spot and size in its parent; -1 or omitted = random. */
export interface SubroomParams {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

/**
 * A subroom at x,y (offset of its floor in the parent's floor) of size w,h, any of them random.
 * A position next to the parent's wall moves onto it (shared wall). A subroom whose walls would
 * leave the level is not made (C would write outside the map), nor one in a parent smaller than
 * 4x4. `lit` omitted is random (litstate_rnd()). ref: src/sp_lev.c create_subroom()
 */
export function createSubroom(
  g: Grid,
  rng: Rng,
  depth: number,
  proom: IRoom,
  p: SubroomParams,
  lit: boolean | undefined,
  wallify: boolean,
): IRoom | null {
  const width = proom.hx - proom.lx + 1;
  const height = proom.hy - proom.ly + 1;
  // there is a minimum size for the parent room
  if (width < 4 || height < 4) return null;
  let w = p.w ?? -1;
  let h = p.h ?? -1;
  let x = p.x ?? -1;
  let y = p.y ?? -1;
  if (w === -1) w = rng.rnd(width - 3);
  if (h === -1) h = rng.rnd(height - 3);
  if ((x === -1 && width - w < 1) || (y === -1 && height - h < 1)) return null;
  if (x === -1) x = rng.rnd(width - w);
  if (y === -1) y = rng.rnd(height - h);
  if (x === 1) x = 0;
  if (y === 1) y = 0;
  if (x + w + 1 === width) x++;
  if (y + h + 1 === height) y++;
  const rlit = lit ?? litstateRnd(rng, depth);
  const lowx = proom.lx + x;
  const lowy = proom.ly + y;
  const hix = lowx + w - 1;
  const hiy = lowy + h - 1;
  if (lowx - 1 < 1 || lowy - 1 < 0 || hix + 1 > g.colno - 1 || hiy + 1 > g.rowno - 1) return null;
  return addSubroom(g, proom, lowx, lowy, hix, hiy, rlit, wallify);
}

const WALL_BITS = { north: 1, south: 2, east: 4, west: 8 } as const;
const W_ANY = 15;
const STATE_MASK: Record<string, number> = {
  open: D_ISOPEN,
  closed: D_CLOSED,
  locked: D_LOCKED,
  nodoor: 0,
  broken: 0, // D_BROKEN: a doorway here, as dokick makes
};

/** A door made on a room's walls (`state` 'secret': a secret door, closed once found). */
export interface RoomDoorParams {
  state: DoorState | 'secret';
  wall?: 'north' | 'south' | 'east' | 'west' | 'random' | 'all';
  pos?: number;
}

/**
 * A door on a wall of `room`: a random wall among those allowed whose outside is open, at `pos`
 * or a random cell of it, where okdoor() allows (100 tries, else no door). A `random` state is
 * create_door()'s table (lspo_door() draws rnddoor() first, unused); a `secret` one a secret
 * door with no draw (C's D_SECRET mask: closed when found). A trapped door goes into
 * `g.trappedDoors`. ref: src/sp_lev.c lspo_door(), create_door()
 */
export function createDoor(g: Grid, rng: Rng, room: IRoom, dd: RoomDoorParams): void {
  const dwall =
    dd.wall === undefined || dd.wall === 'random' || dd.wall === 'all' ? W_ANY : WALL_BITS[dd.wall];
  const dpos = dd.pos ?? -1;
  let mask: number;
  let trapped = false;
  const secret = dd.state === 'secret';
  if (dd.state === 'random') {
    rng.rn2(5); // rnddoor()
    if (rng.rn2(3) === 0) {
      if (rng.rn2(5) === 0) mask = D_ISOPEN;
      else if (rng.rn2(6) === 0) mask = D_LOCKED;
      else mask = D_CLOSED;
      if (mask !== D_ISOPEN && rng.rn2(25) === 0) trapped = true; // D_TRAPPED
    } else mask = 0; // D_NODOOR
  } else if (secret) mask = D_CLOSED;
  else mask = STATE_MASK[dd.state] ?? 0;
  const open = (x: number, y: number): boolean => g.isok(x, y) && !isObstructed(g.get(x, y));
  for (let trycnt = 0; trycnt < 100; trycnt++) {
    let x: number;
    let y: number;
    switch (rng.rn2(4)) {
      case 0:
        if (!(dwall & WALL_BITS.north)) continue;
        y = room.ly - 1;
        x = room.lx + (dpos === -1 ? rng.rn2(1 + room.hx - room.lx) : dpos);
        if (!open(x, y - 1)) continue;
        break;
      case 1:
        if (!(dwall & WALL_BITS.south)) continue;
        y = room.hy + 1;
        x = room.lx + (dpos === -1 ? rng.rn2(1 + room.hx - room.lx) : dpos);
        if (!open(x, y + 1)) continue;
        break;
      case 2:
        if (!(dwall & WALL_BITS.west)) continue;
        x = room.lx - 1;
        y = room.ly + (dpos === -1 ? rng.rn2(1 + room.hy - room.ly) : dpos);
        if (!open(x - 1, y)) continue;
        break;
      default:
        if (!(dwall & WALL_BITS.east)) continue;
        x = room.hx + 1;
        y = room.ly + (dpos === -1 ? rng.rn2(1 + room.hy - room.ly) : dpos);
        if (!open(x + 1, y)) continue;
        break;
    }
    if (!g.isok(x, y) || !okdoor(g, x, y)) continue;
    const horiz = g.get(x, y) === T.HWALL ? D_HORIZ : 0;
    g.set(x, y, secret ? T.SDOOR : T.DOOR);
    g.setMask(x, y, mask | horiz);
    if (trapped) g.trappedDoors.push({ x, y });
    return;
  }
  // C: impossible("create_door: Can't find a proper place!")
}
