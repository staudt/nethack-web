// Themed rooms: the ThemeGen a ThemeRoomsDef's room pass works with while a rooms-and-corridors
// level is made (C's `des` calls while `in_mk_themerooms`).
// ref: src/mklev.c makerooms(); src/sp_lev.c lspo_room(), build_room(), create_room(),
//   create_subroom(), lspo_door(), lspo_terrain(), lspo_map(), lspo_region(),
//   lspo_replace_terrain(), lspo_exclusion(); src/mkmap.c flood_fill_rm()
import type { DefId, Json } from '../types/common';
import type { Level } from '../types/level';
import type {
  LevelRect,
  ThemeDoorOpts,
  ThemeGen,
  ThemeRegionOpts,
  ThemeReplaceTerrainOpts,
  ThemeRoom,
  ThemeRoomOpts,
  ThemeRoomsDef,
} from '../types/mod';
import type { Rng } from '../types/rng';
import type { GameState } from '../types/state';
import { D_CLOSED, D_HORIZ, hasRoomno, isWall, T, type Grid, type IRoom } from './grid';
import type { RectList } from './rect';
import { createDoor, createSubroom } from './roomparts';
import { createRoom, litstateRnd } from './rooms';
import { MAP_LEGEND } from './spdef';
import type { LevelTerrain } from './terrain';

/** The themes of the level being made: its dungeon's def and the game, read-only. */
export interface ThemeSource {
  def: ThemeRoomsDef;
  state: Readonly<GameState>;
}

/** A `ThemeGen.fill()` call: its room (until the rooms are sorted) and fill. */
export interface ThemeFillRecord {
  room: IRoom;
  fill: DefId;
  data?: Json;
}

/** The theme passes of one level: `pass()` runs one, `fills` collects their fill calls. */
export interface ThemeCoder {
  /** One themerooms_generate() call; whether it failed (C's `themeroom_failed`). */
  pass(rects: RectList): boolean;
  readonly fills: ThemeFillRecord[];
  /** `exclusion()` areas, Level coordinates (`Level.arrivalExclusions`). */
  readonly exclusions: [number, number, number, number][];
}

/** Grid type of the structural terrain keys; any other key is `T.FURN` carrying the key. */
const KEY_TYP: Partial<Record<keyof LevelTerrain, number>> = {
  stone: T.STONE,
  vwall: T.VWALL,
  hwall: T.HWALL,
  floor: T.ROOM,
  corr: T.CORR,
  doorway: T.DOOR,
  sdoor_v: T.SDOOR,
  scorr: T.SCORR,
  tree: T.TREE,
};

/**
 * Terrain `key` at x,y (grid coordinates): a wall, floor, corridor, door or tree as its grid
 * type, anything else as `T.FURN` with the key in `g.keys`; lava is lit, else `lit` sets the
 * lighting when given. A secret door is closed, and a door or secret door lies in a horizontal
 * wall when a wall is west of it. ref: src/sp_lev.c sel_set_ter(); src/mkmaze.c
 * set_levltyp_lit(), set_levltyp() (no stairs exist yet, so nothing refuses the change)
 */
function setTerrain(
  g: Grid,
  x: number,
  y: number,
  key: keyof LevelTerrain,
  lit: boolean | undefined,
  lavaLit = true,
): void {
  const i = g.idx(x, y);
  const typ = KEY_TYP[key] ?? T.FURN;
  g.typ[i] = typ;
  if (typ === T.FURN) g.keys.set(i, key);
  else g.keys.delete(i);
  g.dmask[i] = 0;
  if (typ === T.SDOOR || typ === T.DOOR)
    g.dmask[i] = (typ === T.SDOOR ? D_CLOSED : 0) | (isWall(g.get(x - 1, y)) ? D_HORIZ : 0);
  if (key === 'lava' && lavaLit) g.lit[i] = 1;
  else if (lit !== undefined) g.lit[i] = lit ? 1 : 0;
}

/** Whether cell `i` holds map character `key`'s terrain (C's `levl[x][y].typ == typ`). */
function hasTerrain(g: Grid, i: number, key: keyof LevelTerrain): boolean {
  const typ = KEY_TYP[key] ?? T.FURN;
  return g.typ[i] === typ && (typ !== T.FURN || g.keys.get(i) === key);
}

/** Furniture keys that are not IS_ROOM() (rm.h: the liquids, walls of water and lava, bars). */
const NOT_ROOM_KEYS: ReadonlySet<string> = new Set([
  'pool',
  'moat',
  'water',
  'lava',
  'lavawall',
  'iron_bars',
]);

/** ref: include/rm.h IS_ROOM() (`typ >= ROOM`): floor, and furniture that is not a liquid. */
const isRoomTyp = (g: Grid, i: number): boolean =>
  g.typ[i] === T.ROOM || (g.typ[i] === T.FURN && !NOT_ROOM_KEYS.has(g.keys.get(i) ?? ''));

/** The map character's terrain key; null for the transparent `x`. */
function legendKey(ch: string, what: string): keyof LevelTerrain | null {
  if (!Object.hasOwn(MAP_LEGEND, ch))
    throw new Error(`ThemeGen.${what}: unknown map character '${ch}'`);
  return MAP_LEGEND[ch] ?? null;
}

/**
 * The irregular room flooded from x,y: every square reached through squares of the seed's
 * terrain (4-connected, a row at a time as C does), each lit as `lit`, and the walls and doors
 * 8-adjacent to them as its edge (lit too when `lit`). ref: src/mkmap.c flood_fill_rm() with
 * `anyroom` (the room number is the cell set)
 */
function floodFillRm(g: Grid, x0: number, y0: number, lit: boolean): IRoom {
  const i0 = g.idx(x0, y0);
  const fgTyp = g.typ[i0] as number;
  const fgKey = g.keys.get(i0);
  const cells = new Set<number>();
  const edges = new Set<number>();
  let minx = x0;
  let maxx = x0;
  let miny = y0;
  let maxy = y0;
  const same = (x: number, y: number): boolean => {
    const i = g.idx(x, y);
    return g.typ[i] === fgTyp && (fgTyp !== T.FURN || g.keys.get(i) === fgKey);
  };
  const mine = (x: number, y: number): boolean => cells.has(g.idx(x, y));
  const flood = (sx: number, sy: number): void => {
    // back up to find the leftmost uninitialized location
    while (sx > 0 && isRoomTyp(g, g.idx(sx, sy)) && !mine(sx, sy)) sx--;
    sx++; // compensate for the extra decrement
    if (sx < minx) minx = sx;
    if (sy < miny) miny = sy;
    let i: number;
    for (i = sx; i <= g.colno - 1 && same(i, sy); i++) {
      cells.add(g.idx(i, sy));
      g.lit[g.idx(i, sy)] = lit ? 1 : 0;
      // add walls to the room as well
      for (let ii = i === sx ? i - 1 : i; ii <= i + 1; ii++)
        for (let jj = sy - 1; jj <= sy + 1; jj++) {
          if (!g.isok(ii, jj)) continue;
          const t = g.get(ii, jj);
          if (isWall(t) || t === T.DOOR || t === T.SDOOR) {
            edges.add(g.idx(ii, jj));
            if (lit) g.lit[g.idx(ii, jj)] = 1;
          }
        }
    }
    const nx = i;
    for (const dy of [-1, 1]) {
      const ny = sy + dy;
      if (!g.isok(sx, ny)) continue;
      for (i = sx; i < nx; i++)
        if (same(i, ny)) {
          if (!mine(i, ny)) flood(i, ny);
        } else {
          if ((i > sx || g.isok(i - 1, ny)) && same(i - 1, ny) && !mine(i - 1, ny))
            flood(i - 1, ny);
          if ((i < nx - 1 || g.isok(i + 1, ny)) && same(i + 1, ny) && !mine(i + 1, ny))
            flood(i + 1, ny);
        }
    }
    if (nx > maxx) maxx = nx - 1; // nx is just past the valid region
    if (sy > maxy) maxy = sy;
  };
  flood(x0, y0);
  return { lx: minx, ly: miny, hx: maxx, hy: maxy, lit, cells, edges };
}

const rectInts = (a: LevelRect, what: string): void => {
  if (!Array.isArray(a) || a.length !== 4 || !a.every((v) => Number.isInteger(v)))
    throw new RangeError(`ThemeGen.${what}: the area must be four integers`);
};

const optInt = (v: unknown, what: string, min: number, max: number): void => {
  if (v !== undefined && (!Number.isInteger(v) || (v as number) < min || (v as number) > max))
    throw new RangeError(`ThemeGen.room: ${what} must be an integer in ${min}..${max}`);
};

/** The room as a theme sees it (Level coordinates). ref: src/sp_lev.c l_push_mkroom_table() */
function themeRoom(r: IRoom, index: number): ThemeRoom {
  return {
    index,
    lx: r.lx - 1,
    ly: r.ly,
    hx: r.hx - 1,
    hy: r.hy,
    width: 1 + r.hx - r.lx,
    height: 1 + r.hy - r.ly,
    lit: r.lit,
    irregular: r.cells !== undefined,
    joined: r.joined !== false,
  };
}

/**
 * The ThemeGen of one level's room passes over grid `g`.
 * ref: src/sp_lev.c lspo_room() in themed mode, build_room()
 */
export function themeCoder(
  g: Grid,
  rng: Rng,
  src: ThemeSource,
  level: ThemeGen['level'],
): ThemeCoder {
  let failed = false;
  let rects: RectList | null = null;
  /** The room whose `contents` runs (C's `coder->croom`). */
  let cur: IRoom | null = null;
  /** Rooms and subrooms made so far: `ThemeRoom.index`. */
  let made = 0;
  const fills: ThemeFillRecord[] = [];
  const exclusions: [number, number, number, number][] = [];
  /** The map whose `contents` runs: its top-left square and size (C's xstart, ystart). */
  let mapAt: { x: number; y: number; w: number; h: number } | null = null;
  /**
   * A spot of the current room (from its top-left floor square), else of the current map, else
   * Level coordinates, in grid coordinates. ref: src/sp_lev.c get_location()
   */
  const spot = (x: number, y: number): { x: number; y: number } =>
    cur
      ? { x: cur.lx + x, y: cur.ly + y }
      : mapAt
        ? { x: mapAt.x + x, y: mapAt.y + y }
        : { x: x + 1, y };

  const gen: ThemeGen = {
    rng,
    state: src.state,
    level,
    get failed() {
      return failed;
    },
    room(o: ThemeRoomOpts, contents?: (rm: ThemeRoom) => void): ThemeRoom | null {
      if (failed || !rects) return null; // ref: lspo_room(): in_mk_themerooms && themeroom_failed
      if ((o.x === undefined) !== (o.y === undefined))
        throw new Error('ThemeGen.room: a room must have both x and y');
      if ((o.w === undefined) !== (o.h === undefined))
        throw new Error('ThemeGen.room: a room must have both w and h');
      const parent = cur;
      if (parent?.cells) throw new Error('ThemeGen.room: not inside an irregular room');
      if (!parent && mapAt) throw new Error("ThemeGen.room: not inside a map's contents");
      if (parent) {
        optInt(o.x, 'x', 0, g.colno);
        optInt(o.y, 'y', 0, g.rowno);
      } else {
        optInt(o.x, 'x', 1, 5);
        optInt(o.y, 'y', 1, 5);
      }
      optInt(o.w, 'w', 1, g.colno);
      optInt(o.h, 'h', 1, g.rowno);
      optInt(o.chance, 'chance', 0, 100);
      const want = o.type ?? 'ordinary';
      if (want !== 'ordinary' && want !== 'themed' && !want.includes(':'))
        throw new Error(`ThemeGen.room: unknown room type '${want}'`);
      // build_room(): `(!chance || rn2(100) < chance) ? rtype : OROOM`
      const chance = o.chance ?? 100;
      const type = chance === 0 || rng.rn2(100) < chance ? want : 'ordinary';
      const r = parent
        ? // ref: create_subroom(): its walls joined at once (do_room_or_subroom())
          createSubroom(
            g,
            rng,
            level.depth,
            parent,
            {
              ...(o.x !== undefined && { x: o.x }),
              ...(o.y !== undefined && { y: o.y }),
              ...(o.w !== undefined && { w: o.w }),
              ...(o.h !== undefined && { h: o.h }),
            },
            o.lit,
            true,
          )
        : createRoom(
            g,
            rects,
            rng,
            level.depth,
            { x: o.x ?? -1, y: o.y ?? -1, w: o.w ?? -1, h: o.h ?? -1, xal: -1, yal: -1 },
            o.lit,
            true,
          );
      if (!r) {
        failed = true;
        return null;
      }
      if (type === 'themed') r.themed = true;
      else if (type !== 'ordinary') r.type = type;
      if (o.joined === false) r.joined = false;
      // lspo_room(): `filled` defaults to 0 while themed rooms are made
      if (o.filled !== true) r.filled = false;
      const rm = themeRoom(r, made++);
      if (contents) {
        cur = r;
        try {
          contents(rm);
        } finally {
          cur = parent;
        }
      }
      return rm;
    },
    door(o: ThemeDoorOpts): void {
      if (!cur) throw new Error('ThemeGen.door: only inside the contents of a room');
      if (cur.cells) throw new Error('ThemeGen.door: not in an irregular room');
      createDoor(g, rng, cur, { state: o.state, wall: o.wall ?? 'all' });
    },
    terrain(x: number, y: number, key: string, lit?: boolean): void {
      if (!cur && !mapAt)
        throw new Error('ThemeGen.terrain: only inside the contents of a room or a map');
      const k = Object.hasOwn(MAP_LEGEND, key) ? MAP_LEGEND[key] : undefined;
      if (k === undefined || k === null)
        throw new Error(`ThemeGen.terrain: unknown map character '${key}'`);
      if (!Number.isInteger(x) || !Number.isInteger(y))
        throw new RangeError('ThemeGen.terrain: x and y must be integers');
      // get_location_coord(): x,y from the room's top-left floor cell, else the map's
      const { x: gx, y: gy } = spot(x, y);
      if (!g.isok(gx, gy)) throw new RangeError('ThemeGen.terrain: terrain coord not ok');
      setTerrain(g, gx, gy, k, lit);
    },
    fill(id: DefId, data?: Json): void {
      if (!cur) throw new Error('ThemeGen.fill: only inside the contents of a room');
      fills.push(data === undefined ? { room: cur, fill: id } : { room: cur, fill: id, data });
    },
    map(rows: readonly string[], contents?: (m: { width: number; height: number }) => void) {
      if (cur || mapAt) throw new Error('ThemeGen.map: only at the top level of a theme pass');
      const hei = rows.length;
      const wid = rows[0]?.length ?? 0;
      if (hei === 0 || wid === 0 || rows.some((r) => r.length !== wid))
        throw new Error('ThemeGen.map: the rows must be non-empty and of one length');
      const keys = rows.map((r) => [...r].map((ch) => legendKey(ch, 'map')));
      if (failed || !rects) return false; // ref: lspo_map(): in_mk_themerooms && themeroom_failed
      const { colno: COLNO, rowno: ROWNO } = g;
      // C draws rn2(COLNO - 1 - wid) and rn2(ROWNO - hei): a map that big never fits
      if (COLNO - 1 - wid < 1 || ROWNO - hei < 1) {
        failed = true;
        return false;
      }
      /** Themed rooms never overwrite anything: the map and the square round it. */
      const fits = (xs: number, ys: number): boolean => {
        for (let y = ys - 1; y < Math.min(ROWNO, ys + hei) + 1; y++)
          for (let x = xs - 1; x < Math.min(COLNO, xs + wid) + 1; x++) {
            if (!g.isok(x, y)) return false;
            const i = g.idx(x, y);
            if (y < ys || y >= ys + hei || x < xs || x >= xs + wid) {
              if (g.typ[i] !== T.STONE || hasRoomno(g, x, y)) return false;
            } else {
              const k = keys[y - ys]?.[x - xs] ?? null;
              if (k === null) continue;
              if ((g.typ[i] !== T.STONE && !hasTerrain(g, i, k)) || hasRoomno(g, x, y))
                return false;
            }
          }
        return true;
      };
      let xs: number;
      let ys: number;
      for (let tryct = 0; ; tryct++) {
        xs = 1 + rng.rn2(COLNO - 1 - wid);
        ys = rng.rn2(ROWNO - hei);
        if (fits(xs, ys)) break;
        if (tryct >= 100) {
          failed = true;
          return false;
        }
      }
      // load the map, unlit
      for (let y = ys; y < Math.min(ROWNO, ys + hei); y++)
        for (let x = xs; x < Math.min(COLNO, xs + wid); x++) {
          const k = keys[y - ys]?.[x - xs] ?? null;
          if (k !== null) setTerrain(g, x, y, k, false);
        }
      if (contents) {
        mapAt = { x: xs, y: ys, w: wid, h: hei };
        try {
          contents({ width: wid, height: hei });
        } finally {
          mapAt = null;
        }
      }
      return true;
    },
    region(o: ThemeRegionOpts, contents?: (rm: ThemeRoom) => void): ThemeRoom | null {
      if (cur) throw new Error('ThemeGen.region: not inside a room (region as subroom)');
      if (o.irregular !== true) throw new Error('ThemeGen.region: only irregular regions');
      rectInts(o.area, 'region');
      const want = o.type ?? 'ordinary';
      if (want !== 'ordinary' && want !== 'themed')
        throw new Error(`ThemeGen.region: unknown room type '${String(want)}'`);
      // lspo_region(): `lit` -1 unless given, then litstate_rnd()
      const rlit = o.lit ?? litstateRnd(rng, level.depth);
      const s0 = spot(o.area[0], o.area[1]);
      if (!g.isok(s0.x, s0.y) || !isRoomTyp(g, g.idx(s0.x, s0.y)))
        throw new RangeError('ThemeGen.region: the area must start on floor');
      const r = floodFillRm(g, s0.x, s0.y, rlit);
      g.smeq[g.rooms.length] = g.rooms.length;
      g.rooms.push(r);
      if (want === 'themed') r.themed = true;
      if (o.joined === false) r.joined = false;
      if (o.filled !== true) r.filled = false;
      const rm = themeRoom(r, made++);
      if (contents) {
        cur = r;
        try {
          contents(rm);
        } finally {
          cur = null;
        }
      }
      return rm;
    },
    replaceTerrain(o: ThemeReplaceTerrainOpts): void {
      rectInts(o.area, 'replaceTerrain');
      const from = legendKey(o.from, 'replaceTerrain');
      const to = legendKey(o.to, 'replaceTerrain');
      const chance = o.chance ?? 100;
      if (!Number.isInteger(chance) || chance < 0 || chance > 100)
        throw new RangeError('ThemeGen.replaceTerrain: chance must be an integer in 0..100');
      if (to === null || from === null) return; // ref: `totyp >= MAX_TYPE`
      const a = spot(o.area[0], o.area[1]);
      const b = spot(o.area[2], o.area[3]);
      // the selection's bounds, then column order from x 1
      for (let x = Math.max(a.x, 1); x <= Math.min(b.x, g.colno - 1); x++)
        for (let y = Math.max(a.y, 0); y <= Math.min(b.y, g.rowno - 1); y++)
          if (hasTerrain(g, g.idx(x, y), from) && rng.rn2(100) < chance)
            setTerrain(g, x, y, to, undefined, false); // SET_LIT_NOCHANGE
    },
    exclusion(area: LevelRect): void {
      rectInts(area, 'exclusion');
      const a = spot(area[0], area[1]);
      const b = spot(area[2], area[3]);
      exclusions.push([a.x - 1, a.y, b.x - 1, b.y]);
    },
  };

  return {
    pass(r: RectList): boolean {
      rects = r;
      failed = false;
      mapAt = null;
      src.def.generate(gen);
      return failed;
    },
    fills,
    exclusions,
  };
}

/**
 * The fills with their rooms' final `Level.rooms` indexes (after sort_rooms()): `rooms` is the
 * level's rooms in `Level.rooms` order, subrooms included.
 */
export function themeFillsOut(
  rooms: readonly IRoom[],
  fills: readonly ThemeFillRecord[],
): Level['themeFills'] {
  if (fills.length === 0) return undefined;
  return fills.map((f) => {
    const room = rooms.indexOf(f.room);
    return f.data === undefined ? { room, fill: f.fill } : { room, fill: f.fill, data: f.data };
  });
}
