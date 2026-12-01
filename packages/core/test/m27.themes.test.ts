// m27 step 1: the theme hook in core. A dungeon's ThemeRoomsDef is called once per room pass of
// its rooms-and-corridors levels; themed check_room() never shrinks a room; build_room()'s
// chance roll; the `themeroom_failed` break; stairs avoid themed and unjoined rooms (phases of
// generate_stairs_room_good()); unjoined rooms get no corridor; fills are recorded per room.
// ref: src/mklev.c makerooms(), generate_stairs_find_room(), join(); src/sp_lev.c check_room(),
// lspo_room(), build_room()
import { describe, expect, test } from 'vitest';
import { createEngine } from '../src/engine';
import { loadMods } from '../src/registry';
import { createRng, newRngStates } from '../src/rng';
import { generateLevel, VANILLA_TERRAIN } from '../src/levelgen/index';
import { Grid, T } from '../src/levelgen/grid';
import { checkRoom, makeRooms } from '../src/levelgen/rooms';
import type { Pos } from '../src/types/common';
import type { Level, Room } from '../src/types/level';
import type { Mod, ThemeGen, ThemeRoomsDef } from '../src/types/mod';
import type { GameState } from '../src/types/state';
import { actionsMod, terrainMod } from './helpers/fakeMods';

const rngOf = (seed: number) => createRng(newRngStates(seed).core);
const STATE = {} as GameState; // the stub themes never read it

function themed(seed: number, def: ThemeRoomsDef, depth = 5): Level {
  return generateLevel(rngOf(seed), {
    id: 'test',
    depth,
    width: 80,
    height: 21,
    terrain: VANILLA_TERRAIN,
    themes: { def, state: STATE },
  });
}

const roomOf = (level: Level, p: Pos | null): Room | undefined =>
  p ? level.rooms.find((r) => p.x >= r.lx && p.x <= r.hx && p.y >= r.ly && p.y <= r.hy) : undefined;

/** The terrain ids on the walls round `r` (corners included). */
function wallsOf(level: Level, r: Room): string[] {
  const out: string[] = [];
  for (let x = r.lx - 1; x <= r.hx + 1; x++)
    for (let y = r.ly - 1; y <= r.hy + 1; y++) {
      if (x >= r.lx && x <= r.hx && y >= r.ly && y <= r.hy) continue;
      out.push(level.palette[level.cells[y * level.width + x] ?? 0] ?? '');
    }
  return out;
}

describe('themed check_room()', () => {
  test('never shrinks or moves a room: it fails instead', () => {
    let failedThemed = 0;
    let shrunk = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const g = new Grid(80, 21);
      g.set(20, 3, T.HWALL); // something off the room's north-east corner
      const box = { lowx: 10, ddx: 6, lowy: 6, ddy: 4 };
      const t = checkRoom(g, rngOf(seed), box, false, true);
      if (t === null) failedThemed++;
      else expect(t).toEqual(box);
      const p = checkRoom(g, rngOf(seed), box, false, false);
      if (p !== null && (p.ddx !== box.ddx || p.ddy !== box.ddy)) shrunk++;
    }
    // the rn2(3) roll is drawn first: a third of them fail either way; the rest fail themed
    expect(failedThemed).toBe(60);
    expect(shrunk).toBeGreaterThan(0);
  });

  test('a room in stone is kept as it is, and one clamped on all four sides fails', () => {
    const g = new Grid(80, 21);
    const box = { lowx: 10, ddx: 6, lowy: 6, ddy: 4 };
    expect(checkRoom(g, rngOf(1), box, false, true)).toEqual(box);
    // lowx < 3, lowy < 2 and both far ends past the edge: all four bounds move
    const huge = { lowx: 1, ddx: 90, lowy: 0, ddy: 40 };
    expect(checkRoom(g, rngOf(1), huge, false, true)).toBeNull();
    expect(checkRoom(g, rngOf(1), huge, false, false)).not.toBeNull();
  });
});

describe('the theme passes', () => {
  test('makeRooms() stops at the 12th failed pass while there are few rooms', () => {
    const g = new Grid(80, 21);
    let passes = 0;
    makeRooms(g, rngOf(1), 1, 40, () => {
      passes++;
      return true;
    });
    expect(passes).toBe(12);
    expect(g.rooms).toHaveLength(0);
  });

  test('a failed room fails the pass: further rooms of that pass are not made', () => {
    let tried = 0;
    let after = 0;
    const def: ThemeRoomsDef = {
      id: 't:t',
      generate(g) {
        if (tried++ > 0) return void g.room({ type: 'ordinary', filled: true });
        expect(g.room({ type: 'themed', x: 2, y: 2, w: 6, h: 3 })).not.toBeNull();
        expect(g.failed).toBe(false);
        // the same grid square again: no free rectangle holds it
        expect(g.room({ type: 'themed', x: 2, y: 2, w: 6, h: 3 })).toBeNull();
        expect(g.failed).toBe(true);
        if (g.room({ type: 'ordinary' }) !== null) after++;
      },
    };
    expect(themed(1, def).rooms.length).toBeGreaterThan(1);
    expect(after).toBe(0);
  });

  test('rooms keep their themed, joined and filled flags; the default is no contents', () => {
    let n = 0;
    const def: ThemeRoomsDef = {
      id: 't:t',
      generate(g) {
        n++;
        if (n % 3 === 0) g.room({ type: 'themed' });
        else if (n % 3 === 1) g.room({ type: 'ordinary', filled: true });
        else g.room({ type: 'ordinary', joined: false, lit: false });
      },
    };
    const level = themed(3, def);
    expect(level.rooms.some((r) => r.themed === true && r.filled === false)).toBe(true);
    expect(level.rooms.some((r) => r.themed === undefined && r.filled === undefined)).toBe(true);
    const unjoined = level.rooms.filter((r) => r.joined === false);
    expect(unjoined.length).toBeGreaterThan(0);
    for (const r of unjoined) {
      expect(r).toMatchObject({ filled: false, lit: false });
      expect(r.themed).toBeUndefined();
      // no corridor reached it: its walls have no door
      for (const t of wallsOf(level, r)) expect(t).not.toMatch(/door|doorway/);
    }
  });

  test("build_room()'s chance: a failed roll makes an ordinary room, 0 is never drawn", () => {
    let themedRooms = 0;
    let rooms = 0;
    const def: ThemeRoomsDef = {
      id: 't:t',
      generate(g) {
        g.room({ type: 'themed', chance: 30 });
      },
    };
    for (let seed = 1; seed <= 20; seed++) {
      const level = themed(seed, def);
      rooms += level.rooms.length;
      themedRooms += level.rooms.filter((r) => r.themed).length;
    }
    expect(themedRooms / rooms).toBeGreaterThan(0.15);
    expect(themedRooms / rooms).toBeLessThan(0.45);
    // chance 0: the type is kept with no roll, so the level is made as with chance 100
    const a = themed(4, { id: 't:a', generate: (g) => void g.room({ type: 'themed', chance: 0 }) });
    const b = themed(4, { id: 't:b', generate: (g) => void g.room({ type: 'themed' }) });
    expect(a.rooms.every((r) => r.themed)).toBe(true);
    expect(b.rooms.every((r) => r.themed)).toBe(true);
    expect(a.cells).not.toEqual(b.cells);
  });

  test('fills are recorded with their rooms, in the order asked', () => {
    let n = 0;
    const def: ThemeRoomsDef = {
      id: 't:t',
      generate(g: ThemeGen) {
        const k = n++;
        g.room({ type: 'themed', filled: k % 2 === 0 }, (rm) => {
          g.fill('t:mark', { k, lx: rm.lx, ly: rm.ly, w: rm.width });
        });
      },
    };
    const level = themed(5, def);
    const fills = level.themeFills ?? [];
    expect(fills.length).toBe(level.rooms.length);
    const ks = fills.map((f) => (f.data as { k: number }).k);
    expect(ks).toEqual([...ks].sort((a, b) => a - b));
    for (const f of fills) {
      const d = f.data as { k: number; lx: number; ly: number; w: number };
      const r = level.rooms[f.room]!;
      expect(f.fill).toBe('t:mark');
      expect({ lx: r.lx, ly: r.ly, w: r.hx - r.lx + 1 }).toEqual({ lx: d.lx, ly: d.ly, w: d.w });
      expect(r.filled === false).toBe(d.k % 2 === 1);
    }
    expect(() => themed(5, { id: 't:x', generate: (g) => g.fill('t:mark') })).toThrow(
      /only inside the contents/,
    );
  });
});

describe("the stairs' rooms", () => {
  test('ordinary joined rooms first, then themed ones; unjoined rooms only as a last resort', () => {
    for (let seed = 1; seed <= 10; seed++) {
      // one ordinary room, the rest themed: down stairs there, up stairs in a themed room
      let n = 0;
      const one = themed(seed, {
        id: 't:t',
        generate: (g) => void g.room({ type: n++ === 0 ? 'ordinary' : 'themed' }),
      });
      if (one.rooms.length < 2) continue;
      expect(roomOf(one, one.down)?.themed).toBeUndefined();
      expect(roomOf(one, one.up)?.themed).toBe(true);
      // only themed rooms are joined: both stairs in themed rooms, never in an unjoined one
      n = 0;
      const two = themed(seed, {
        id: 't:t',
        generate: (g) =>
          void g.room(n++ % 2 === 0 ? { type: 'themed' } : { type: 'ordinary', joined: false }),
      });
      expect(roomOf(two, two.down)?.joined).toBeUndefined();
      expect(roomOf(two, two.up)?.joined).toBeUndefined();
      expect(roomOf(two, two.down)?.themed).toBe(true);
    }
  });
});

describe('the dungeon def', () => {
  const THEMES = (calls: { n: number }): ThemeRoomsDef => ({
    id: 'tm:themes',
    generate(g) {
      calls.n++;
      g.room({ type: 'ordinary', filled: true });
    },
  });

  test('only a dungeon naming a registered def calls it, once per room pass', () => {
    const calls = { n: 0 };
    const mod: Mod = {
      id: 'tm',
      version: '1',
      register(api) {
        api.defineThemeRooms(THEMES(calls));
        api.defineDungeon({ id: 'tm:root', nameKey: 'tm', themeRooms: 'tm:themes' });
      },
    };
    const engine = createEngine([terrainMod(), actionsMod(), mod]);
    const { state } = engine.newGame({ seed: 2 });
    const level = state.levels[state.currentLevel]!;
    expect(calls.n).toBeGreaterThanOrEqual(level.rooms.length);
    expect(engine.registry.themeRooms('tm:themes').id).toBe('tm:themes');

    const plain = { n: 0 };
    const noThemes: Mod = {
      id: 'tm',
      version: '1',
      register(api) {
        api.defineThemeRooms(THEMES(plain));
        api.defineDungeon({ id: 'tm:root', nameKey: 'tm' });
      },
    };
    createEngine([terrainMod(), actionsMod(), noThemes]).newGame({ seed: 2 });
    expect(plain.n).toBe(0);
  });

  test('loadMods checks the def and the name', () => {
    expect(() =>
      loadMods([
        {
          id: 'tm',
          version: '1',
          register(api) {
            api.defineDungeon({ id: 'tm:root', nameKey: 'tm', themeRooms: 'tm:nope' });
          },
        },
      ]),
    ).toThrow(/unknown themeRooms 'tm:nope'/);
    expect(() =>
      loadMods([
        {
          id: 'tm',
          version: '1',
          register(api) {
            api.defineThemeRooms({ id: 'tm:t', generate: 3 } as unknown as ThemeRoomsDef);
          },
        },
      ]),
    ).toThrow(/generate/);
  });
});
