// Themed rooms: the ThemeGen a ThemeRoomsDef's room pass works with while a rooms-and-corridors
// level is made (C's `des` calls while `in_mk_themerooms`).
// ref: src/mklev.c makerooms(); src/sp_lev.c lspo_room(), build_room(), create_room(),
//   create_subroom(), lspo_door(), lspo_terrain()
import type { DefId, Json } from '../types/common';
import type { Level } from '../types/level';
import type {
  ThemeDoorOpts,
  ThemeGen,
  ThemeRoom,
  ThemeRoomOpts,
  ThemeRoomsDef,
} from '../types/mod';
import type { Rng } from '../types/rng';
import type { GameState } from '../types/state';
import { D_CLOSED, D_HORIZ, isWall, T, type Grid, type IRoom } from './grid';
import type { RectList } from './rect';
import { createDoor, createSubroom } from './roomparts';
import { createRoom } from './rooms';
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
): void {
  const i = g.idx(x, y);
  const typ = KEY_TYP[key] ?? T.FURN;
  g.typ[i] = typ;
  if (typ === T.FURN) g.keys.set(i, key);
  else g.keys.delete(i);
  g.dmask[i] = 0;
  if (typ === T.SDOOR || typ === T.DOOR)
    g.dmask[i] = (typ === T.SDOOR ? D_CLOSED : 0) | (isWall(g.get(x - 1, y)) ? D_HORIZ : 0);
  if (key === 'lava') g.lit[i] = 1;
  else if (lit !== undefined) g.lit[i] = lit ? 1 : 0;
}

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
    irregular: false,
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
      createDoor(g, rng, cur, { state: o.state, wall: o.wall ?? 'all' });
    },
    terrain(x: number, y: number, key: string, lit?: boolean): void {
      if (!cur) throw new Error('ThemeGen.terrain: only inside the contents of a room');
      const k = Object.hasOwn(MAP_LEGEND, key) ? MAP_LEGEND[key] : undefined;
      if (k === undefined || k === null)
        throw new Error(`ThemeGen.terrain: unknown map character '${key}'`);
      if (!Number.isInteger(x) || !Number.isInteger(y))
        throw new RangeError('ThemeGen.terrain: x and y must be integers');
      // get_location_coord() in croom: x,y from the room's top-left floor cell
      const gx = cur.lx + x;
      const gy = cur.ly + y;
      if (!g.isok(gx, gy)) throw new RangeError('ThemeGen.terrain: terrain coord not ok');
      setTerrain(g, gx, gy, k, lit);
    },
    fill(id: DefId, data?: Json): void {
      if (!cur) throw new Error('ThemeGen.fill: only inside the contents of a room');
      fills.push(data === undefined ? { room: cur, fill: id } : { room: cur, fill: id, data });
    },
  };

  return {
    pass(r: RectList): boolean {
      rects = r;
      failed = false;
      src.def.generate(gen);
      return failed;
    },
    fills,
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
