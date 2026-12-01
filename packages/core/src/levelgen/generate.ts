import type { Level, LevelRef, Room } from '../types/level';
import type { Pos } from '../types/common';
import type { Rng } from '../types/rng';
import { ensureConnected, makeCorridors } from './corridors';
import { D_CLOSED, D_LOCKED, D_HORIZ, D_ISOPEN, Grid, T, inRoomBox, type IRoom } from './grid';
import { maxRooms, makeRooms, sortRooms } from './rooms';
import { PAL, PALETTE_KEYS, type LevelTerrain } from './terrain';
import { themeCoder, themeFillsOut, type ThemeSource } from './theme';
import { makeVault } from './vault';
import type { DefId, LevelId } from '../types/common';
import { DEFAULT_DUNGEON } from '../dungeon';

/**
 * Smallest supported map. NetHack's room placement (rect.c / create_room) needs a free rectangle
 * at least 9 rows and 10 columns across; below that no room can ever be placed.
 */
export const MIN_LEVEL_WIDTH = 10;
export const MIN_LEVEL_HEIGHT = 10;

/** How often an empty result (no rooms placed) is retried with the continuing RNG stream. */
const MAX_ATTEMPTS = 20;

export interface GenOptions {
  id: LevelId;
  depth: number;
  /** Defaults to the default dungeon and `depth`. */
  dungeon?: DefId;
  dlevel?: number;
  /** Make up stairs (default true); false on a branch dungeon's top level (ref: generate_stairs()). */
  up?: boolean;
  /** Make down stairs (default true); false on a dungeon's last level (ref: Is_botlevel()). */
  down?: boolean;
  /** Branch stairs to place (ref: src/mklev.c place_branch()). */
  branch?: { to: LevelRef; dir: 'up' | 'down' };
  width: number;
  height: number;
  terrain: LevelTerrain;
  /**
   * m27: the dungeon's themed rooms (`DungeonDef.themeRooms`) and the game they are made for:
   * each room pass is one theme pass. Omitted: plain random rooms. ref: src/mklev.c makerooms()
   */
  themes?: ThemeSource;
}

/** ref: src/mklev.c somexy() for plain (non-irregular, subroom-free) rooms */
function somexy(rng: Rng, r: IRoom): Pos {
  return { x: rng.rn2(r.hx - r.lx + 1) + r.lx, y: rng.rn2(r.hy - r.ly + 1) + r.ly };
}

/**
 * Whether stairs may go in the room in `phase`: 2 a joined ordinary room without stairs, 1 a
 * themed one too, 0 one with stairs too, -1 an unjoined one too (never asked: phase 0 is the
 * last, then any room). `stairs`: the stairs made so far (has_upstairs(), has_dnstairs()).
 * ref: src/mklev.c generate_stairs_room_good()
 */
function stairsRoomGood(r: IRoom, phase: number, stairs: readonly Pos[]): boolean {
  return (
    (r.joined !== false || phase < 0) &&
    (phase < 1 || !stairs.some((p) => inRoomBox(r, p.x, p.y))) &&
    (r.themed !== true || phase < 2)
  );
}

/**
 * A room for stairs: one picked at random among the rooms good in the first phase that has
 * any, else any room. ref: src/mklev.c generate_stairs_find_room()
 */
function findStairsRoom(g: Grid, rng: Rng, stairs: readonly Pos[]): IRoom {
  for (let phase = 2; phase > -1; phase--) {
    const ok = g.rooms.filter((r) => stairsRoomGood(r, phase, stairs));
    if (ok.length > 0) return ok[rng.rn2(ok.length)] as IRoom;
  }
  return g.rooms[rng.rn2(g.rooms.length)] as IRoom;
}

/**
 * somexyspace() before anything is on the level: up to 101 squares of the room until one is
 * floor and holds no stairs; the last one tried and whether it was free. ref: src/mkroom.c
 * somexyspace(), occupied() (the stairs are furniture)
 */
function somexyspace(
  g: Grid,
  rng: Rng,
  r: IRoom,
  taken: readonly Pos[],
): { pos: Pos; ok: boolean } {
  for (let trycnt = 0; ; trycnt++) {
    const pos = somexy(rng, r);
    if (g.get(pos.x, pos.y) === T.ROOM && !taken.some((p) => p.x === pos.x && p.y === pos.y))
      return { pos, ok: true };
    if (trycnt >= 100) return { pos, ok: false };
  }
}

/** `p`, or (where C would stack them) the room's first square without stairs: no draws. */
function offStairs(r: IRoom, p: Pos, taken: readonly Pos[]): Pos {
  const free = (x: number, y: number): boolean => !taken.some((s) => s.x === x && s.y === y);
  if (free(p.x, p.y)) return p;
  for (let y = r.ly; y <= r.hy; y++)
    for (let x = r.lx; x <= r.hx; x++) if (free(x, y)) return { x, y };
  throw new Error('generateLevel: no free cell for stairs');
}

/**
 * Down stairs, then up stairs (each only when wanted), each in a room by
 * generate_stairs_find_room() (so in different rooms when there are two good ones) on a
 * somexyspace() square, else on somex(), somey(). ref: src/mklev.c generate_stairs()
 */
function placeStairs(
  g: Grid,
  rng: Rng,
  want: { up: boolean; down: boolean },
): { down: Pos | null; up: Pos | null } {
  const made: Pos[] = [];
  const one = (): Pos => {
    const room = findStairsRoom(g, rng, made);
    const s = somexyspace(g, rng, room, made);
    const p = offStairs(room, s.ok ? s.pos : somexy(rng, room), made);
    made.push(p);
    return p;
  };
  const down = want.down ? one() : null;
  const up = want.up ? one() : null;
  return { down, up };
}

/**
 * A cell for branch stairs: a room found as for stairs, on its somexyspace() square (the last
 * one tried when none was free: "Can't place branch!"). ref: src/mklev.c find_branch_room()
 */
function placeBranch(g: Grid, rng: Rng, stairs: readonly (Pos | null)[]): Pos {
  const taken = stairs.filter((p): p is Pos => p !== null);
  const room = findStairsRoom(g, rng, taken);
  return offStairs(room, somexyspace(g, rng, room, taken).pos, taken);
}

/** Palette index for an internal cell. */
function paletteIndex(typ: number, mask: number): number {
  switch (typ) {
    case T.DOOR:
      if (mask & D_LOCKED) return PAL.door_locked;
      if (mask & D_CLOSED) return PAL.door_closed;
      if (mask & D_ISOPEN) return mask & D_HORIZ ? PAL.door_open_h : PAL.door_open_v;
      return PAL.doorway;
    case T.SDOOR:
      if (mask & D_LOCKED) return mask & D_HORIZ ? PAL.sdoor_locked_h : PAL.sdoor_locked_v;
      return mask & D_HORIZ ? PAL.sdoor_h : PAL.sdoor_v;
    case T.SCORR:
      return PAL.scorr;
    case T.ROOM:
      return PAL.floor;
    case T.CORR:
      return PAL.corr;
    default:
      return typ; // T.STONE..T.BRCORNER share the palette order stone,vwall,hwall,corners
  }
}

/**
 * Generate a rooms-and-corridors level.
 * ref: src/mklev.c makelevel() (ordinary level branch)
 * @throws RangeError when the size is below MIN_LEVEL_WIDTH x MIN_LEVEL_HEIGHT
 */
export function generateLevel(rng: Rng, opts: GenOptions): Level {
  const { width, height, depth } = opts;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < MIN_LEVEL_WIDTH ||
    height < MIN_LEVEL_HEIGHT
  ) {
    throw new RangeError(
      `generateLevel: size ${String(width)}x${String(height)} is below the minimum ` +
        `${String(MIN_LEVEL_WIDTH)}x${String(MIN_LEVEL_HEIGHT)}`,
    );
  }

  const level = {
    id: opts.id,
    depth,
    dungeon: opts.dungeon ?? DEFAULT_DUNGEON.id,
    dlevel: opts.dlevel ?? depth,
    width,
    height,
  };
  let g = new Grid(width, height);
  let made: ReturnType<typeof makeRooms>;
  let themes: ReturnType<typeof themeCoder> | null;
  for (let attempt = 0; ; attempt++) {
    themes = opts.themes ? themeCoder(g, rng, opts.themes, level) : null;
    made = makeRooms(g, rng, depth, maxRooms(width, height), themes ? themes.pass : undefined);
    if (g.rooms.length > 0) break;
    if (attempt + 1 >= MAX_ATTEMPTS) {
      throw new Error(
        `generateLevel: no rooms could be placed on a ${String(width)}x${String(height)} map`,
      );
    }
    g = new Grid(width, height);
  }
  sortRooms(g);
  const themeFills = themes && themeFillsOut(g, themes.fills);
  // ref: makelevel(): generate_stairs() right after sort_rooms(), then makecorridors()
  const { up, down } = placeStairs(g, rng, { up: opts.up ?? true, down: opts.down ?? true });
  makeCorridors(g, rng, depth);
  ensureConnected(g);
  // ref: makelevel(): the vault after the stairs and corridors, before the branch stairs
  const vault =
    made.vault &&
    makeVault(
      g,
      rng,
      depth,
      made.rects,
      made.vault,
      [up, down].filter((p): p is Pos => p !== null),
    );
  // ref: makelevel(): place_branch() after the corridors and special rooms
  const branchPos = opts.branch ? placeBranch(g, rng, [up, down]) : null;

  const cells: number[] = new Array<number>(width * height);
  const lit: (0 | 1)[] = new Array<0 | 1>(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = g.idx(x + 1, y);
      cells[y * width + x] = paletteIndex(g.typ[i] as number, g.dmask[i] as number);
      lit[y * width + x] = g.lit[i] ? 1 : 0;
    }
  }
  if (down) cells[down.y * width + down.x - 1] = PAL.stairs_down;
  if (up) cells[up.y * width + up.x - 1] = PAL.stairs_up;
  if (branchPos && opts.branch)
    cells[branchPos.y * width + branchPos.x - 1] =
      opts.branch.dir === 'up' ? PAL.stairs_up : PAL.stairs_down;

  const rooms: Room[] = g.rooms.map((r) => ({
    lx: r.lx - 1,
    ly: r.ly,
    hx: r.hx - 1,
    hy: r.hy,
    lit: r.lit,
    ...(r.filled === false && { filled: false }),
    ...(r.themed === true && { themed: true }),
    ...(r.joined === false && { joined: false }),
  }));

  return {
    ...level,
    palette: PALETTE_KEYS.map((k) => opts.terrain[k]),
    cells,
    lit,
    rooms,
    up: up && { x: up.x - 1, y: up.y },
    down: down && { x: down.x - 1, y: down.y },
    branch:
      branchPos && opts.branch
        ? { pos: { x: branchPos.x - 1, y: branchPos.y }, to: opts.branch.to, dir: opts.branch.dir }
        : null,
    traps: [],
    ...(g.boulders.length > 0 && { boulderSpots: g.boulders.map((p) => ({ x: p.x - 1, y: p.y })) }),
    ...(g.trappedDoors.length > 0 && {
      trappedDoorSpots: g.trappedDoors.map((p) => ({ x: p.x - 1, y: p.y })),
    }),
    ...(vault && { vaultSpot: { x: vault.vault.x - 1, y: vault.vault.y } }),
    ...(vault?.tele && { vaultTeleSpot: { x: vault.tele.x - 1, y: vault.tele.y } }),
    ...(themeFills && { themeFills }),
  };
}
