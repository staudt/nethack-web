// m27 step 1: the theme draw of the Dungeons of Doom. themerooms_generate()'s reservoir
// sampling over themerms.lua's table (frequencies, difficulty limits, the not-yet-ported entries
// gated out), the wizard's THEMERM/THEMERMFILL choice, the room fields in the level fill
// (fill_ordinary_room()'s FILL_NONE and subroom recursion; themed rooms never special rooms or
// niches), and themes only on the Dungeons of Doom's rooms-and-corridors levels.
// ref: dat/themerms.lua themerooms_generate(), is_eligible(), lookup_by_name(); src/mklev.c
// makerooms(), fill_ordinary_room(), makeniche(); src/mkroom.c pick_room()
import {
  createEngine,
  createRng,
  dungeonLayout,
  getLevel,
  newRngStates,
  type Ctx,
  type DefId,
  type DungeonDef,
  type Entity,
  type GameState,
  type Level,
  type LevelRef,
  type Mod,
  type ModApi,
  type Room,
  type ThemeGen,
  type ThemeRoomOpts,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod, wizardMod } from '../src/index';
const MINES: DefId = 'nh:mines';
import { fillOrdinaryRooms } from '../src/mklev';
import { pickRoom } from '../src/mkroom';
import { makeNiches } from '../src/niche';
import {
  isEligible,
  lookupByName,
  pickTheme,
  themermChoice,
  themeroomsGenerate,
} from '../src/themerms';
import { PORTED, THEMEROOMS, THEMEROOM_FILLS, THEMERMS_ID } from '../src/themetable';
import { WIZ_THEMERM } from '../src/wizard';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'tr',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'tr:run',
      labelKey: 'tr',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const engine = createEngine([vanillaMod, wizardMod, probeMod]);
const run = (state: GameState, fn: (ctx: Ctx) => void): void => {
  probe.fn = fn;
  engine.step(state, { type: 'mod', action: 'tr:run' as DefId });
};

/** vanillaMod with `nh:main` naming no themed rooms (the generator as before m27). */
const unthemedMod: Mod = {
  ...vanillaMod,
  register(api) {
    const wrapped: ModApi = {
      ...api,
      defineDungeon(d: DungeonDef) {
        const { themeRooms: _drop, ...rest } = d;
        api.defineDungeon(rest);
      },
    };
    vanillaMod.register(wrapped);
  },
};

/** A ThemeGen that records its rooms and draws from `seed`. */
function stubGen(seed: number, state: Readonly<GameState>, depth = 5) {
  const rooms: ThemeRoomOpts[] = [];
  const g: ThemeGen = {
    rng: createRng(newRngStates(seed).core),
    state,
    level: { id: 'x', depth, dungeon: 'nh:main', dlevel: depth, width: 80, height: 21 },
    failed: false,
    room(o) {
      rooms.push(o);
      return null;
    },
    door() {},
    terrain() {},
    fill() {},
    map() {
      rooms.push({ type: 'map' } as unknown as ThemeRoomOpts);
      return false;
    },
    region: () => null,
    replaceTerrain() {},
    exclusion() {},
  };
  return { g, rooms };
}

describe('the theme table', () => {
  test("themerms.lua's 31 rooms (1037 in all) and 16 fills, by name", () => {
    expect(THEMEROOMS).toHaveLength(31);
    expect(THEMEROOM_FILLS).toHaveLength(16);
    expect(THEMEROOMS.reduce((n, e) => n + (e.frequency ?? 1), 0)).toBe(1037);
    expect(lookupByName('default', false)).toBe(0);
    expect(lookupByName('Twin businesses', false)).toBe(30);
    expect(lookupByName('Meat', true)).toBe(15);
    expect(lookupByName('Meat', false)).toBeNull();
    expect(lookupByName(undefined, true)).toBeNull();
    expect(PORTED.has('default')).toBe(true); // m27.fills.test.ts lists the rest
  });

  test('reservoir sampling picks each entry by its share of the eligible frequencies', () => {
    const rng = createRng(newRngStates(7).core);
    const n = 40000;
    const count = new Array<number>(THEMEROOMS.length).fill(0);
    for (let i = 0; i < n; i++) {
      const p = pickTheme(rng, THEMEROOMS, () => true);
      count[p!]!++;
    }
    const share = (i: number): number => (count[i] ?? 0) / n;
    expect(share(0)).toBeCloseTo(1000 / 1037, 2);
    expect(share(5)).toBeGreaterThan(3 / 1037); // "Default room with themed fill": 6 in 1037
    expect(share(5)).toBeLessThan(9 / 1037);
    expect(count.every((c) => c > 0)).toBe(true);
    // a difficulty limit leaves an entry out of the total; nothing eligible picks nothing
    const fills = new Array<number>(THEMEROOM_FILLS.length).fill(0);
    for (let i = 0; i < 4000; i++)
      fills[pickTheme(rng, THEMEROOM_FILLS, (e) => e.mindiff === undefined || e.mindiff <= 3)!]!++;
    expect(fills[2]).toBe(0); // the boulder room needs difficulty 4
    expect(fills.filter((c) => c > 150).length).toBe(15);
    expect(pickTheme(rng, THEMEROOMS, () => false)).toBeNull();
  });

  test('eligibility: ported entries only, then the difficulty and the lit rule', () => {
    const def = THEMEROOMS[0]!;
    expect(isEligible(def, 1)).toBe(true);
    expect(isEligible(THEMEROOMS[1]!, 1)).toBe(true); // Fake Delphi: ported in step 4
    expect(isEligible(THEMEROOMS[11]!, 1)).toBe(true); // L-shaped: ported in step 5
    expect(isEligible({ name: 'not a theme' }, 1)).toBe(false); // not in PORTED
    // the rules themselves, on an entry taken as ported
    const twin = { ...THEMEROOMS[30]!, name: 'default' };
    expect(isEligible(twin, 3)).toBe(false);
    expect(isEligible(twin, 4)).toBe(true);
    const garden = { ...THEMEROOM_FILLS[5]!, name: 'default' };
    expect(isEligible(garden, 1, true)).toBe(true);
    expect(isEligible(garden, 1, false)).toBe(false);
    expect(isEligible(garden, 1)).toBe(true); // no room given: the rule is not asked
    expect(isEligible({ name: 'default', maxdiff: 2 }, 3)).toBe(false);
  });
});

describe('themerooms_generate()', () => {
  const state = engine.newGame({ seed: 1 }).state;

  test('every pass makes one room: the plain one, a fill room, a shape or a map', () => {
    const made = [
      { type: 'ordinary', filled: true }, // default
      { type: 'themed' }, // the fill rooms (step 2)
      { type: 'themed', lit: false },
      { type: 'themed', filled: true },
      { type: 'map' }, // the map-shaped rooms (step 5)
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const { g, rooms } = stubGen(seed, state);
      themeroomsGenerate(g);
      expect(rooms).toHaveLength(1);
      expect(made).toContainEqual(rooms[0]);
    }
  });

  test("the wizard's room or fill: a percent(50) roll, then the plain room when not eligible", () => {
    const withChoice = (choice: object): GameState => {
      const s = structuredClone(state);
      (s.modData['nh'] as Record<string, unknown>)['themerm'] = choice;
      return s;
    };
    // twin businesses at difficulty 1 is not eligible (mindiff 4)
    for (const choice of [
      { room: 'Twin businesses' },
      { fill: 'Trap room' },
      { room: 'default' },
    ]) {
      const s = withChoice(choice);
      expect(themermChoice(s)).toEqual(choice);
      for (let seed = 1; seed <= 5; seed++) {
        const a = stubGen(seed, s, 1);
        themeroomsGenerate(a.g);
        // the choice's percent(50) is one rn2(100), where the table's draw is one rn2(1000); a
        // fill alone makes "Default room with themed fill" (a themed room) when it passes
        const b = stubGen(seed, s, 1);
        const half = b.g.rng.rn2(100) < 50;
        expect(a.rooms).toEqual([
          choice.fill !== undefined && half
            ? { type: 'themed' }
            : { type: 'ordinary', filled: true },
        ]);
        expect(a.g.rng.rn2(1 << 30)).toBe(b.g.rng.rn2(1 << 30));
      }
    }
    for (let seed = 1; seed <= 5; seed++) {
      const c = stubGen(seed, state);
      themeroomsGenerate(c.g);
      // without a choice: one draw per eligible entry, all 31 at difficulty 5
      const d = stubGen(seed, state);
      for (const total of [1000, 1001, 1002, 1003, 1004, 1010, 1012]) d.g.rng.rn2(total);
      for (let total = 1014; total <= 1037; total++) d.g.rng.rn2(total);
      expect(c.g.rng.rn2(1 << 30)).toBe(d.g.rng.rn2(1 << 30));
    }
    expect(themermChoice(withChoice({ room: 3, fill: 'Meat' }))).toEqual({ fill: 'Meat' });
  });
});

describe('wiz:themerm', () => {
  test('picks a room and a fill by name, or none, into modData.nh.themerm', () => {
    const { state } = engine.newGame({ seed: 2 });
    const turn = state.turn;
    const ask = (): void => void engine.step(state, { type: 'mod', action: WIZ_THEMERM as DefId });
    const answer = (value: string): string[] => {
      const p = state.pendingPrompt?.prompt;
      if (!p) throw new Error('no prompt');
      expect(p.options?.length).toBe(1 + 31 + 16);
      return engine
        .step(state, { type: 'answer', promptId: p.id, value })
        .events.flatMap((e) => (e.type === 'msg' ? [e.key] : []));
    };
    const choice = () => themermChoice(state);
    ask();
    expect(answer('room:9')).toEqual(['wiz.themerm.room_set']);
    expect(choice()).toEqual({ room: 'Mausoleum' });
    ask();
    answer('fill:4');
    expect(choice()).toEqual({ room: 'Mausoleum', fill: 'Trap room' });
    ask();
    expect(answer('none')).toEqual(['wiz.themerm.cleared']);
    expect(choice()).toEqual({});
    // it takes no time
    expect(state.turn).toBe(turn);
  });
});

describe('themed levels', () => {
  test("the Dungeons of Doom's random levels draw themes; the other dungeons name none", () => {
    expect(engine.registry.dungeon('nh:main').themeRooms).toBe(THEMERMS_ID);
    for (const d of engine.registry.dungeons)
      if (d.id !== 'nh:main') expect(d.themeRooms).toBeUndefined();
    // the default room and the fill rooms: every room joined, the themed ones never special
    // rooms; the fills list is gone once the level is made
    for (let seed = 1; seed <= 6; seed++) {
      const { state } = engine.newGame({ seed });
      const level = getLevel(state);
      expect(level.rooms.length).toBeGreaterThan(0);
      for (const r of level.rooms) {
        expect(r.joined).toBeUndefined();
        if (r.themed) expect(r.type).toBeUndefined();
      }
      expect(level.themeFills).toBeUndefined();
    }
  });

  test('a Mines level is made as without themes, from the same random state', () => {
    const themedEngine = createEngine([vanillaMod, probeMod]);
    const plainEngine = createEngine([unthemedMod, probeMod]);
    for (let seed = 1; seed <= 3; seed++) {
      const a = themedEngine.newGame({ seed }).state;
      const b = plainEngine.newGame({ seed }).state;
      expect(a.levels[a.currentLevel]?.cells).not.toEqual(b.levels[b.currentLevel]?.cells);
      // the same stream from here on (each game's own first level aside)
      b.rng = structuredClone(a.rng);
      const mines: LevelRef = { dungeon: MINES, dlevel: 1 };
      const at = (s: GameState, e: typeof themedEngine): Level => {
        probe.fn = (ctx) => ctx.goToLevel(mines, 'random');
        e.step(s, { type: 'mod', action: 'tr:run' as DefId });
        return getLevel(s);
      };
      const la = at(a, themedEngine);
      const lb = at(b, plainEngine);
      expect(la.dungeon).toBe(MINES);
      expect(la.cells).toEqual(lb.cells);
      expect(la.rooms).toEqual(lb.rooms);
      expect(dungeonLayout(a, MINES).levels).toBe(dungeonLayout(b, MINES).levels);
    }
  });
});

describe('themed and unjoined rooms in the level fill', () => {
  /** A fresh DL1 whose rooms are flagged by `flag` (index -> extra fields). */
  function flagged(seed: number, flag: (i: number) => Partial<Room>) {
    const { state } = engine.newGame({ seed });
    const level = getLevel(state);
    level.rooms.forEach((r, i) => Object.assign(r, flag(i)));
    return { state, level };
  }
  const inRoom = (r: Room, e: Entity): boolean =>
    !!e.c.pos && e.c.pos.x >= r.lx && e.c.pos.x <= r.hx && e.c.pos.y >= r.ly && e.c.pos.y <= r.hy;

  test('an untyped room with filled: false gets no ordinary contents; its subroom still does', () => {
    let filledThings = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { state, level } = flagged(seed, (i) => (i === 0 ? { filled: false } : {}));
      const r0 = level.rooms[0]!;
      const before = new Set(Object.keys(state.entities));
      run(state, (ctx) => fillOrdinaryRooms(ctx, level));
      const made = Object.values(state.entities).filter((e) => !before.has(String(e.id)));
      // (a subroom of its own, a themed room's, is filled: what lies in it is not the room's)
      const inSub = (e: Entity): boolean => level.rooms.some((r) => r.parent === 0 && inRoom(r, e));
      expect(made.filter((e) => e.c.pos?.level === level.id && inRoom(r0, e) && !inSub(e))).toEqual(
        [],
      );
      filledThings += made.filter((e) => e.c.pos?.level === level.id).length;
    }
    expect(filledThings).toBeGreaterThan(0);
    // fill_ordinary_room()'s recursion: an unfilled parent with a filled subroom
    let inSub = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { state, level } = flagged(seed, (i) => (i === 0 ? { filled: false } : {}));
      const r0 = level.rooms[0]!;
      const sub: Room = { lx: r0.lx, ly: r0.ly, hx: r0.hx, hy: r0.hy, lit: r0.lit, parent: 0 };
      level.rooms.push(sub);
      const before = new Set(Object.keys(state.entities));
      run(state, (ctx) => fillOrdinaryRooms(ctx, level));
      inSub += Object.values(state.entities).filter(
        (e) => !before.has(String(e.id)) && e.c.pos?.level === level.id && inRoom(sub, e),
      ).length;
    }
    expect(inSub).toBeGreaterThan(0);
  });

  test('themed rooms are never picked for a special room; unjoined ones get no niche', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { state, level } = flagged(seed, (i) => (i % 2 === 0 ? { themed: true } : {}));
      run(state, (ctx) => {
        for (let k = 0; k < 10; k++) {
          const i = pickRoom(ctx, level, false);
          if (i !== null) expect(level.rooms[i]?.themed).toBeUndefined();
        }
      });
    }
    // every room unjoined (or themed): make_niches() finds no door spot
    for (let seed = 1; seed <= 10; seed++) {
      const { state, level } = flagged(seed, (i) =>
        i % 2 === 0 ? { themed: true } : { joined: false },
      );
      const cells = [...level.cells];
      run(state, (ctx) => makeNiches(ctx, level));
      expect(level.cells).toEqual(cells);
    }
  });
});
