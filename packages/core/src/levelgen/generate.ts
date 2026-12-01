import type { Level, LevelRef, Room } from '../types/level';
import type { Pos } from '../types/common';
import type { Rng } from '../types/rng';
import { ensureConnected, makeCorridors } from './corridors';
import {
  D_CLOSED,
  D_LOCKED,
  D_HORIZ,
  D_ISOPEN,
  Grid,
  T,
  insideRoomG,
  ownCell,
  type IRoom,
} from './grid';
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

/**
 * A random square of the room: any in a plain room; in a room with subrooms or an irregular
 * room (both C's irregular rooms) 100 random squares of its rectangle until one is its own,
 * then the first in column order, or null. ref: src/mkroom.c somexy()
 */
function somexy(g: Grid, rng: Rng, r: IRoom): Pos | null {
  const pick = (): Pos => ({
    x: rng.rn2(r.hx - r.lx + 1) + r.lx,
    y: rng.rn2(r.hy - r.ly + 1) + r.ly,
  });
  if (!r.sub && !r.cells) return pick();
  for (let tries = 0; tries < 100; tries++) {
    const p = pick();
    if (ownCell(g, r, p.x, p.y)) return p;
  }
  for (let x = r.lx; x <= r.hx; x++)
    for (let y = r.ly; y <= r.hy; y++) if (ownCell(g, r, x, y)) return { x, y };
  return null;
}

/**
 * Whether stairs may go in the room in `phase`: 2 a joined ordinary room without stairs, 1 a
 * themed one too, 0 one with stairs too, -1 an unjoined one too (never asked: phase 0 is the
 * last, then any room). `stairs`: the stairs made so far (has_upstairs(), has_dnstairs()).
 * ref: src/mklev.c generate_stairs_room_good()
 */
function stairsRoomGood(g: Grid, r: IRoom, phase: number, stairs: readonly Pos[]): boolean {
  return (
    (r.joined !== false || phase < 0) &&
    (phase < 1 || !stairs.some((p) => insideRoomG(g, r, p.x, p.y))) &&
    (r.themed !== true || phase < 2)
  );
}

/**
 * A room for stairs: one picked at random among the rooms good in the first phase that has
 * any, else any room. ref: src/mklev.c generate_stairs_find_room()
 */
function findStairsRoom(g: Grid, rng: Rng, stairs: readonly Pos[]): IRoom {
  for (let phase = 2; phase > -1; phase--) {
    const ok = g.rooms.filter((r) => stairsRoomGood(g, r, phase, stairs));
    if (ok.length > 0) return ok[rng.rn2(ok.length)] as IRoom;
  }
  return g.rooms[rng.rn2(g.rooms.length)] as IRoom;
}

/**
 * somexyspace() before anything is on the level: up to 101 squares of the room until one is
 * floor (or a theme's ice) and holds no stairs; the last one tried (a square of the room when
 * somexy() found none) and whether it was free. ref: src/mkroom.c somexyspace(), occupied()
 * (the stairs are furniture)
 */
function somexyspace(
  g: Grid,
  rng: Rng,
  r: IRoom,
  taken: readonly Pos[],
): { pos: Pos; ok: boolean } {
  let last: Pos = { x: r.lx, y: r.ly };
  for (let trycnt = 0; ; trycnt++) {
    const pos = somexy(g, rng, r);
    if (pos) {
      last = pos;
      const t = g.get(pos.x, pos.y);
      if (
        (t === T.ROOM || (t === T.FURN && g.keys.get(g.idx(pos.x, pos.y)) === 'ice')) &&
        !taken.some((p) => p.x === pos.x && p.y === pos.y)
      )
        return { pos, ok: true };
    }
    if (trycnt >= 100) return { pos: last, ok: false };
  }
}

/**
 * `p`, or (where C would stack them) the room's first square without stairs outside its
 * subrooms: no draws.
 */
function offStairs(g: Grid, r: IRoom, p: Pos, taken: readonly Pos[]): Pos {
  const free = (x: number, y: number): boolean =>
    !taken.some((s) => s.x === x && s.y === y) && ownCell(g, r, x, y);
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
    const p = offStairs(g, room, s.ok ? s.pos : (somexy(g, rng, room) ?? s.pos), made);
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
  return offStairs(g, room, somexyspace(g, rng, room, taken).pos, taken);
}

/**
 * Palette index for an internal cell; `keyed` gives the palette index of a theme's terrain key
 * (a furniture cell's, or a T-wall's kept as `T.TLCORNER`), appending it to the palette.
 */
function paletteIndex(typ: number, mask: number, keyed: () => number | null): number {
  switch (typ) {
    case T.TREE:
    case T.FURN:
    case T.TLCORNER: {
      const k = keyed();
      if (k !== null) return k;
      if (typ === T.TLCORNER) return PAL.tlcorn;
      throw new Error('generateLevel: a tree or furniture cell without its terrain');
    }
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
  // Level.rooms order: each room, then its subrooms depth-first (as LevelDef rooms)
  const flat: { room: IRoom; parent: number | undefined }[] = [];
  const addFlat = (r: IRoom, parent: number | undefined): void => {
    const at = flat.push({ room: r, parent }) - 1;
    for (const s of r.sub ?? []) addFlat(s, at);
  };
  for (const r of g.rooms) addFlat(r, undefined);
  const themeFills =
    themes &&
    themeFillsOut(
      flat.map((f) => f.room),
      themes.fills,
    );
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

  const palette = PALETTE_KEYS.map((k) => opts.terrain[k]);
  const pal = (id: DefId): number => {
    const i = palette.indexOf(id);
    return i === -1 ? palette.push(id) - 1 : i;
  };
  const cells: number[] = new Array<number>(width * height);
  const lit: (0 | 1)[] = new Array<0 | 1>(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = g.idx(x + 1, y);
      const typ = g.typ[i] as number;
      const keyed = (): number | null => {
        const k = typ === T.TREE ? 'tree' : g.keys.get(i);
        return k === undefined ? null : pal(opts.terrain[k]);
      };
      cells[y * width + x] = paletteIndex(typ, g.dmask[i] as number, keyed);
      lit[y * width + x] = g.lit[i] ? 1 : 0;
    }
  }
  if (down) cells[down.y * width + down.x - 1] = PAL.stairs_down;
  if (up) cells[up.y * width + up.x - 1] = PAL.stairs_up;
  if (branchPos && opts.branch)
    cells[branchPos.y * width + branchPos.x - 1] =
      opts.branch.dir === 'up' ? PAL.stairs_up : PAL.stairs_down;

  const rooms: Room[] = flat.map(({ room: r, parent }) => ({
    lx: r.lx - 1,
    ly: r.ly,
    hx: r.hx - 1,
    hy: r.hy,
    lit: r.lit,
    ...(r.type !== undefined && { type: r.type }),
    ...(parent !== undefined && { parent }),
    ...(r.filled === false && { filled: false }),
    ...(r.themed === true && { themed: true }),
    ...(r.joined === false && { joined: false }),
    ...(r.cells && {
      cells: [...r.cells]
        .map((i) => Math.floor(i / g.colno) * width + (i % g.colno) - 1)
        .sort((a, b) => a - b),
    }),
  }));

  return {
    ...level,
    palette,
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
    ...(themes && themes.exclusions.length > 0 && { arrivalExclusions: themes.exclusions }),
  };
}
