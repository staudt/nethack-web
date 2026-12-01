// m27 step 5: map-shaped rooms in core's ThemeGen. `map()` puts a map fragment at a random spot
// where it overwrites nothing (lspo_map() while themed rooms are made), `region()` floods an
// irregular room from a square of it (lspo_region(), flood_fill_rm()): `Room.cells` and its
// rectangle, the walls round it its edge; corridors reach such a room through its own walls even
// where they lie inside the rectangle (finddpos_shift()); `replaceTerrain()` and `exclusion()`.
// ref: src/sp_lev.c lspo_map(), lspo_region(), lspo_replace_terrain(), lspo_exclusion();
// src/mkmap.c flood_fill_rm(); src/mklev.c finddpos_shift(), good_rm_wall_doorpos();
// src/mkroom.c somexy(), inside_room()
import { describe, expect, test } from 'vitest';
import { createRng, newRngStates } from '../src/rng';
import { generateLevel, VANILLA_TERRAIN } from '../src/levelgen/index';
import { inRooms, insideRoom, roomCells, roomHas, roomSomexy } from '../src/rooms';
import type { Level, Room } from '../src/types/level';
import type { ThemeGen, ThemeRoom, ThemeRoomsDef } from '../src/types/mod';
import type { GameState } from '../src/types/state';

const rngOf = (seed: number) => createRng(newRngStates(seed).core);
const STATE = {} as GameState; // the stub themes never read it

/** A level whose theme passes run `pass(g, n)` (n counts the passes from 0). */
function themed(
  seed: number,
  pass: (g: ThemeGen, n: number) => void,
  size: { width: number; height: number } = { width: 80, height: 21 },
): Level {
  let n = 0;
  const def: ThemeRoomsDef = { id: 'test:themes', generate: (g) => pass(g, n++) };
  return generateLevel(rngOf(seed), {
    id: 'test',
    depth: 5,
    ...size,
    terrain: VANILLA_TERRAIN,
    themes: { def, state: STATE },
  });
}

const L_SHAPE = [
  '-----xxx',
  '|...|xxx',
  '|...|xxx',
  '|...----',
  '|......|',
  '|......|',
  '|......|',
  '--------',
];
const VAULT = ['}}}}}}', '}----}', '}|..|}', '}|..|}', '}----}', '}}}}}}'];

const at = (level: Level, x: number, y: number): string =>
  level.palette[level.cells[y * level.width + x] ?? -1] ?? '';
const isDoor = (id: string): boolean => /door/.test(id);
const near4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** The squares a room takes: an irregular room's cells and their 8 neighbours, else its box. */
function footprint(level: Level, r: Room): Set<number> {
  const out = new Set<number>();
  if (r.cells) {
    for (const c of r.cells) {
      const x = c % level.width;
      const y = Math.floor(c / level.width);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) out.add((y + dy) * level.width + x + dx);
    }
    return out;
  }
  for (let x = r.lx - 1; x <= r.hx + 1; x++)
    for (let y = r.ly - 1; y <= r.hy + 1; y++) out.add(y * level.width + x);
  return out;
}

describe('map() and region()', () => {
  test('an L-shaped room: its cells, rectangle, lighting, edge and helpers', () => {
    let made = 0;
    for (let seed = 1; seed <= 20; seed++) {
      let rm: ThemeRoom | null = null;
      let size: { width: number; height: number } | null = null;
      const level = themed(seed, (g, n) => {
        if (n > 0) return void g.room({ type: 'ordinary', filled: true });
        g.map(L_SHAPE, (m) => {
          size = m;
          rm = g.region({ area: [1, 1, 1, 1], type: 'themed', irregular: true, filled: true });
        });
      });
      if (!rm) continue; // the map did not fit
      made++;
      expect(size).toEqual({ width: 8, height: 8 });
      expect(rm).toMatchObject({ irregular: true, joined: true, width: 6, height: 6 });
      const i = level.rooms.findIndex((r) => r.cells !== undefined);
      const r = level.rooms[i]!;
      expect(r).toMatchObject({ themed: true });
      expect(r.filled).toBeUndefined();
      expect(r.cells).toHaveLength(27);
      expect([...r.cells!].sort((a, b) => a - b)).toEqual(r.cells);
      expect([r.hx - r.lx, r.hy - r.ly]).toEqual([5, 5]);
      for (const c of r.cells!) {
        expect(level.palette[level.cells[c]!]).toMatch(/^nh:(floor|stairs_(up|down))$/);
        expect(level.lit[c]).toBe(r.lit ? 1 : 0);
      }
      // the L's missing corner is not the room's
      expect(roomHas(level, i, r.hx, r.ly)).toBe(false);
      expect(roomHas(level, i, r.lx, r.ly)).toBe(true);
      expect(insideRoom(r, r.hx, r.ly, level)).toBe(false);
      expect(insideRoom(r, r.hx, r.ly)).toBe(true); // without the level: the rectangle
      expect(inRooms(level, r.lx - 1, r.ly)).toContain(i); // its west wall
      expect(inRooms(level, r.hx, r.ly)).not.toContain(i); // stone round the corner
      const cells = roomCells(level, i);
      expect(cells).toHaveLength(27);
      expect(cells[0]).toEqual({ x: r.lx, y: r.ly }); // column order
      expect(cells[1]).toEqual({ x: r.lx, y: r.ly + 1 });
      const rng = rngOf(seed);
      for (let k = 0; k < 50; k++) {
        const p = roomSomexy(rng, level, i)!;
        expect(roomHas(level, i, p.x, p.y)).toBe(true);
      }
    }
    expect(made).toBeGreaterThan(15);
  });

  test('maps never overlap anything: room footprints are disjoint', () => {
    let maps = 0;
    for (let seed = 1; seed <= 15; seed++) {
      const level = themed(seed, (g, n) => {
        if (n % 3 === 2) return void g.room({ type: 'ordinary', filled: true });
        g.map(n % 2 ? VAULT : L_SHAPE, () =>
          g.region({
            area: n % 2 ? [3, 3, 3, 3] : [1, 1, 1, 1],
            type: 'ordinary',
            irregular: true,
            ...(n % 2 ? { joined: false } : {}),
          }),
        );
      });
      const top = level.rooms.filter((r) => r.parent === undefined);
      maps += top.filter((r) => r.cells).length;
      const seen = new Set<number>();
      for (const r of top)
        for (const c of footprint(level, r)) {
          expect(seen.has(c)).toBe(false);
          seen.add(c);
        }
    }
    expect(maps).toBeGreaterThan(40);
  });

  test('corridors reach shaped rooms through their own walls, inside the rectangle too', () => {
    let inner = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const level = themed(seed, (g, n) => {
        if (n % 2) return void g.room({ type: 'ordinary', filled: true });
        g.map(L_SHAPE, () => g.region({ area: [1, 1, 1, 1], irregular: true, filled: true }));
      });
      for (const r of level.rooms.filter((q) => q.cells)) {
        const doors: { x: number; y: number }[] = [];
        for (const c of r.cells!) {
          const x = c % level.width;
          const y = Math.floor(c / level.width);
          for (const [dx, dy] of near4)
            if (isDoor(at(level, x + dx, y + dy))) doors.push({ x: x + dx, y: y + dy });
        }
        expect(doors.length).toBeGreaterThan(0);
        // a door on the L's inner walls lies inside its rectangle: finddpos_shift()'s walk
        if (doors.some((d) => d.x >= r.lx && d.x <= r.hx && d.y >= r.ly && d.y <= r.hy)) inner++;
      }
    }
    expect(inner).toBeGreaterThan(0);
  });

  test('an unjoined region gets no door; exclusion() is in Level coordinates', () => {
    let made = 0;
    for (let seed = 1; seed <= 10; seed++) {
      let ex: [number, number] | null = null;
      const level = themed(seed, (g, n) => {
        if (n > 0) return void g.room({ type: 'ordinary', filled: true });
        g.map(VAULT, () => {
          const rm = g.region({
            area: [3, 3, 3, 3],
            type: 'themed',
            irregular: true,
            joined: false,
          });
          if (rm) ex = [rm.lx, rm.ly];
          g.exclusion([2, 2, 3, 3]);
        });
      });
      if (!ex) continue;
      made++;
      const r = level.rooms.find((q) => q.cells)!;
      expect(r).toMatchObject({ themed: true, joined: false, filled: false });
      expect(r.cells).toHaveLength(4);
      expect([r.lx, r.ly]).toEqual(ex);
      expect(level.arrivalExclusions).toEqual([[r.lx, r.ly, r.hx, r.hy]]);
      for (let x = r.lx - 1; x <= r.hx + 1; x++)
        for (let y = r.ly - 1; y <= r.hy + 1; y++) {
          expect(isDoor(at(level, x, y))).toBe(false);
          if (!roomHas(level, level.rooms.indexOf(r), x, y))
            expect(at(level, x, y)).toMatch(/wall|corn/);
        }
      expect(at(level, r.lx - 2, r.ly - 2)).toBe('nh:moat');
      // no stairs in it while another room can take them
      for (const st of [level.up, level.down])
        if (st) expect(roomHas(level, level.rooms.indexOf(r), st.x, st.y)).toBe(false);
    }
    expect(made).toBeGreaterThan(8);
  });

  test('replaceTerrain(): every matching square of the area, column order, by chance', () => {
    for (const [chance, want] of [
      [100, 9],
      [0, 0],
    ] as const) {
      const level = themed(3, (g, n) => {
        if (n > 0) return void g.room({ type: 'ordinary', filled: true });
        g.map(['-----', '|...|', '|.L.|', '|LLL|', '-----'], () => {
          g.replaceTerrain({ area: [1, 1, 3, 3], from: 'L', to: 'P', chance });
          g.region({ area: [1, 1, 1, 1], irregular: true });
        });
      });
      const pools = level.palette.indexOf('nh:pool');
      expect(level.cells.filter((c) => c === pools && pools >= 0).length).toBe(want === 0 ? 0 : 4);
    }
  });

  test('a map too big for the level fails the pass; any level size still works', () => {
    for (const size of [
      { width: 10, height: 10 },
      { width: 200, height: 60 },
    ]) {
      let placed = 0;
      for (let seed = 1; seed <= 5; seed++) {
        const level = themed(
          seed,
          (g) => {
            if (g.map(L_SHAPE, () => g.region({ area: [1, 1, 1, 1], irregular: true }))) placed++;
            else expect(g.failed).toBe(true);
          },
          size,
        );
        expect(level.rooms.length).toBeGreaterThan(0);
      }
      if (size.width === 200) expect(placed).toBeGreaterThan(20);
    }
  });

  test('map() only at the top level; region() irregular, on floor, not in a room', () => {
    const run = (fn: (g: ThemeGen) => void) => () => themed(1, fn);
    expect(run((g) => g.room({ type: 'themed' }, () => g.map(L_SHAPE)))).toThrow(/top level/);
    expect(run((g) => g.map(['..', '.?']))).toThrow(/map character/);
    expect(run((g) => g.map(['...', '..']))).toThrow(/one length/);
    expect(
      run((g) => g.map(L_SHAPE, () => g.region({ area: [0, 0, 0, 0], irregular: true }))),
    ).toThrow(/floor/);
    expect(
      run((g) => g.map(L_SHAPE, () => g.region({ area: [1, 1, 1, 1], irregular: false as true }))),
    ).toThrow(/irregular/);
    expect(
      run((g) =>
        g.map(L_SHAPE, () => g.region({ area: [1, 1, 1, 1], irregular: true }, () => g.room({}))),
      ),
    ).toThrow(/irregular room/);
  });
});
