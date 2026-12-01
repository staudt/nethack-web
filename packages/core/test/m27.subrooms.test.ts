// m27 step 4: subrooms, doors and terrain in core's ThemeGen. A room made inside a room's
// `contents` is a subroom (create_subroom(): against the parent's wall when its offset is 0 or
// 1, its walls joined at once); `door()` puts a door on the current room's walls; `terrain()`
// sets a map character at a spot of the current room. The level lists each subroom after its
// parent with `parent`, its special room kind and its flags; fills recorded in a subroom go to
// its index; stairs never go inside a subroom.
// ref: src/sp_lev.c lspo_room(), create_subroom(), lspo_door(), create_door(), lspo_terrain(),
// sel_set_ter(); src/mklev.c add_subroom(), do_room_or_subroom(); src/mkmaze.c wallification(),
// set_levltyp_lit(); src/mkroom.c somexy()
import { describe, expect, test } from 'vitest';
import { createRng, newRngStates } from '../src/rng';
import { generateLevel, VANILLA_TERRAIN } from '../src/levelgen/index';
import type { Level, Room } from '../src/types/level';
import type { ThemeGen, ThemeRoom, ThemeRoomsDef } from '../src/types/mod';
import type { GameState } from '../src/types/state';

const rngOf = (seed: number) => createRng(newRngStates(seed).core);
const STATE = {} as GameState; // the stub themes never read it

/** A level whose first theme pass runs `first` (later passes make plain rooms). */
function themed(seed: number, first: (g: ThemeGen) => void): Level {
  let pass = 0;
  const def: ThemeRoomsDef = {
    id: 'test:themes',
    generate(g) {
      if (pass++ === 0) first(g);
      else g.room({ type: 'ordinary', filled: true });
    },
  };
  return generateLevel(rngOf(seed), {
    id: 'test',
    depth: 5,
    width: 80,
    height: 21,
    terrain: VANILLA_TERRAIN,
    themes: { def, state: STATE },
  });
}

const at = (level: Level, x: number, y: number): string =>
  level.palette[level.cells[y * level.width + x] ?? -1] ?? '';
const children = (level: Level, i: number): number[] =>
  level.rooms.flatMap((r, j) => (r.parent === i ? [j] : []));
/** The door-like cells on the walls round `r` (corners excluded). */
function doorsOf(level: Level, r: Room): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let x = r.lx - 1; x <= r.hx + 1; x++)
    for (let y = r.ly - 1; y <= r.hy + 1; y++) {
      const edgeX = x === r.lx - 1 || x === r.hx + 1;
      const edgeY = y === r.ly - 1 || y === r.hy + 1;
      if (edgeX === edgeY) continue;
      if (/door/.test(at(level, x, y))) out.push({ x, y });
    }
  return out;
}

describe('subrooms', () => {
  test('a shop subroom against the north-west walls: listed after its parent, walls joined', () => {
    let made = 0;
    for (let seed = 1; seed <= 20; seed++) {
      let fills = 0;
      const level = themed(seed, (g) => {
        g.room({ type: 'themed', w: 9, h: 7 }, (rm) => {
          const sub = g.room(
            { type: 'nh:weapon_shop', x: 1, y: 1, w: 3, h: 3, filled: true, joined: false },
            () => {
              g.door({ state: 'locked', wall: 'east' });
              g.fill('test:fill');
              fills++;
            },
          );
          expect(sub).not.toBeNull();
          g.terrain(6, 3, 'L');
          g.terrain(7, 3, 'T');
          g.terrain(6, 5, 'C', true);
          expect(rm.width).toBe(9);
        });
      });
      const pi = level.rooms.findIndex((r) => r.themed && r.hx - r.lx === 8);
      if (pi < 0) continue; // the room did not fit: the pass failed
      made++;
      expect(fills).toBe(1);
      const p = level.rooms[pi]!;
      expect(p.parent).toBeUndefined();
      expect(children(level, pi)).toEqual([pi + 1]);
      const s = level.rooms[pi + 1]!;
      expect(s).toMatchObject({ parent: pi, type: 'nh:weapon_shop', joined: false });
      expect(s.filled).toBeUndefined(); // filled: a special room's owner stocks it
      expect(s.themed).toBeUndefined();
      // offset 1 moves onto the wall: the subroom shares the parent's west and north walls
      expect([s.lx, s.ly, s.hx, s.hy]).toEqual([p.lx, p.ly, p.lx + 2, p.ly + 2]);
      // the walls are joined where they meet: a T down from the north wall, one right from the
      // west wall, the shared corner a corner
      expect(at(level, s.hx + 1, p.ly - 1)).toBe('nh:tdwall');
      expect(at(level, p.lx - 1, s.hy + 1)).toBe('nh:trwall');
      expect(at(level, p.lx - 1, p.ly - 1)).toBe('nh:tlcorn');
      expect(at(level, s.hx + 1, s.hy + 1)).toBe('nh:brcorn');
      // its one door: locked, on its east wall
      const doors = doorsOf(level, s);
      expect(doors).toHaveLength(1);
      expect(doors[0]!.x).toBe(s.hx + 1);
      expect(at(level, doors[0]!.x, doors[0]!.y)).toBe('nh:door_locked');
      // the terrain, from the parent's top-left floor cell; lava lit, the cloud lit as asked
      expect(at(level, p.lx + 6, p.ly + 3)).toBe('nh:lava');
      expect(level.lit[(p.ly + 3) * level.width + p.lx + 6]).toBe(1);
      expect(at(level, p.lx + 7, p.ly + 3)).toBe('nh:tree');
      expect(at(level, p.lx + 6, p.ly + 5)).toBe('nh:cloud');
      expect(level.lit[(p.ly + 5) * level.width + p.lx + 6]).toBe(1);
      // the fill goes to the subroom's index
      expect(level.themeFills).toEqual([{ room: pi + 1, fill: 'test:fill' }]);
      // no stairs in the subroom
      for (const st of [level.up, level.down])
        if (st) expect(st.x >= s.lx && st.x <= s.hx && st.y >= s.ly && st.y <= s.hy).toBe(false);
    }
    expect(made).toBeGreaterThan(10);
  });

  test('nested subrooms: each listed after its parent; a secret door; random subrooms inside', () => {
    let made = 0;
    let secret = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const level = themed(seed, (g) => {
        g.room({ type: 'ordinary', w: 12, h: 10, filled: true }, () => {
          g.room({ type: 'ordinary', w: 8, h: 7, filled: true }, () => {
            g.room({ type: 'themed', w: 1, h: 1, joined: false }, () => {
              g.door({ state: 'secret', wall: 'all' });
            });
            g.door({ state: 'random', wall: 'all' });
          });
        });
      });
      const oi = level.rooms.findIndex((r) => r.parent === undefined && r.hx - r.lx === 11);
      if (oi < 0) continue;
      const [mi] = children(level, oi);
      if (mi === undefined) continue; // the middle room failed
      const [ii] = children(level, mi);
      if (ii === undefined) continue;
      made++;
      const o = level.rooms[oi]!;
      const m = level.rooms[mi]!;
      const inner = level.rooms[ii]!;
      expect(mi).toBe(oi + 1);
      expect(ii).toBe(oi + 2);
      // inside its parent's floor, walls included
      expect(m.lx - 1).toBeGreaterThanOrEqual(o.lx - 1);
      expect(m.hx + 1).toBeLessThanOrEqual(o.hx + 1);
      expect(inner.lx - 1).toBeGreaterThanOrEqual(m.lx - 1);
      expect(inner.hy + 1).toBeLessThanOrEqual(m.hy + 1);
      expect(inner).toMatchObject({ themed: true, joined: false, filled: false });
      expect(m.filled).toBeUndefined();
      const sd = doorsOf(level, inner);
      expect(sd.length).toBeLessThanOrEqual(1);
      if (sd.length === 1) {
        expect(at(level, sd[0]!.x, sd[0]!.y)).toMatch(/^nh:sdoor_[hv]$/); // closed, not locked
        secret++;
      }
    }
    expect(made).toBeGreaterThan(5);
    expect(secret).toBeGreaterThan(0);
  });

  test('a subroom that does not fit fails the pass; the parent stays', () => {
    let made = 0;
    for (let seed = 1; seed <= 5; seed++) {
      let ran = false;
      let sub: ThemeRoom | null | undefined;
      let failedAfter = false;
      const level = themed(seed, (g) => {
        g.room({ type: 'themed', w: 3, h: 3 }, () => {
          ran = true;
          sub = g.room({ type: 'ordinary' }); // a 3x3 parent is below create_subroom()'s 4x4
          failedAfter = g.failed;
        });
      });
      if (!ran) continue;
      made++;
      expect(sub).toBeNull();
      expect(failedAfter).toBe(true);
      const pi = level.rooms.findIndex((r) => r.themed && r.hx - r.lx === 2 && r.hy - r.ly === 2);
      expect(pi).toBeGreaterThanOrEqual(0);
      expect(children(level, pi)).toEqual([]);
    }
    expect(made).toBeGreaterThan(2);
  });

  test('door() and terrain() only inside a room; map characters only', () => {
    const outside = (fn: (g: ThemeGen) => void) => () => themed(1, fn);
    expect(outside((g) => g.door({ state: 'random' }))).toThrow(/contents/);
    expect(outside((g) => g.terrain(0, 0, 'L'))).toThrow(/contents/);
    expect(outside((g) => g.room({ type: 'themed' }, () => g.terrain(0, 0, '?')))).toThrow(
      /map character/,
    );
    expect(outside((g) => g.room({ type: 'shop' as 'themed' }))).toThrow(/room type/);
  });
});
