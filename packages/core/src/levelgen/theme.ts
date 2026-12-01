// Themed rooms: the ThemeGen a ThemeRoomsDef's room pass works with while a rooms-and-corridors
// level is made (C's `des` calls while `in_mk_themerooms`).
// ref: src/mklev.c makerooms(); src/sp_lev.c lspo_room(), build_room(), create_room()
import type { DefId, Json } from '../types/common';
import type { Level } from '../types/level';
import type { ThemeGen, ThemeRoom, ThemeRoomOpts, ThemeRoomsDef } from '../types/mod';
import type { Rng } from '../types/rng';
import type { GameState } from '../types/state';
import type { Grid, IRoom } from './grid';
import type { RectList } from './rect';
import { createRoom } from './rooms';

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
      if (cur) throw new Error('ThemeGen.room: subrooms are not supported yet');
      if ((o.x === undefined) !== (o.y === undefined))
        throw new Error('ThemeGen.room: a room must have both x and y');
      if ((o.w === undefined) !== (o.h === undefined))
        throw new Error('ThemeGen.room: a room must have both w and h');
      optInt(o.x, 'x', 1, 5);
      optInt(o.y, 'y', 1, 5);
      optInt(o.w, 'w', 1, g.colno);
      optInt(o.h, 'h', 1, g.rowno);
      optInt(o.chance, 'chance', 0, 100);
      // build_room(): `(!chance || rn2(100) < chance) ? rtype : OROOM`
      const chance = o.chance ?? 100;
      const type = chance === 0 || rng.rn2(100) < chance ? (o.type ?? 'ordinary') : 'ordinary';
      const r = createRoom(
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
      if (o.joined === false) r.joined = false;
      // lspo_room(): `filled` defaults to 0 while themed rooms are made
      if (o.filled !== true) r.filled = false;
      const rm = themeRoom(r, g.rooms.length - 1);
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

/** The fills with their rooms' final `Level.rooms` indexes (after sort_rooms()). */
export function themeFillsOut(g: Grid, fills: readonly ThemeFillRecord[]): Level['themeFills'] {
  if (fills.length === 0) return undefined;
  return fills.map((f) => {
    const room = g.rooms.indexOf(f.room);
    return f.data === undefined ? { room, fill: f.fill } : { room, fill: f.fill, data: f.data };
  });
}
