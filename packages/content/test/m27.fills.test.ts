// m27 step 2: the fill rooms and the first ten themed fills. Each fill is forced with the
// wizard's choice (modData.nh.themerm, C's THEMERMFILL) on new Dungeons of Doom levels, and its
// things are counted in the themed rooms (only the fill rooms are themed so far).
// ref: dat/themerms.lua themeroom_fills[], themeroom_fill(), "Default room with themed fill",
// "Unlit room with themed fill", "Room with both normal contents and themed fill"
import {
  createEngine,
  createRng,
  getLevel,
  newRngStates,
  trapAt,
  type Ctx,
  type DefId,
  type Entity,
  type GameState,
  type Level,
  type Mod,
  type Room,
  type ThemeGen,
  type ThemeRoom,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod, wizardMod } from '../src/index';
import { mappearance } from '../src/mimicstate';
import { stratWaiting } from '../src/mstate';
import { altarAlign } from '../src/aligntyp';
import { terrainIdAt } from '../src/terrain';
import { themeroomFill } from '../src/themerms';
import { PORTED, THEMEROOM_FILLS } from '../src/themetable';
import { TRAP } from '../src/trap';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'tf',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'tf:run',
      labelKey: 'tf',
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

interface FillRoom {
  state: GameState;
  level: Level;
  room: Room;
  index: number;
}

/**
 * The themed rooms of new DoD levels `dlevels` made with the wizard's fill `fill`, over games
 * `seeds` (each fill room is "Default room with themed fill" or another of `room`).
 */
function fillRooms(choice: { fill?: string; room?: string }, dlevels: number[], seeds: number[]) {
  const out: FillRoom[] = [];
  for (const seed of seeds) {
    const { state } = engine.newGame({ seed });
    (state.modData['nh'] as Record<string, unknown>)['themerm'] = choice;
    for (const dlevel of dlevels) {
      probe.fn = (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'random');
      engine.step(state, { type: 'mod', action: 'tf:run' as DefId });
      const level = getLevel(state);
      expect(level.dlevel).toBe(dlevel);
      expect(level.themeFills).toBeUndefined(); // transient
      level.rooms.forEach((room, index) => {
        if (room.themed) out.push({ state, level, room, index });
      });
    }
  }
  return out;
}

const inRoom = (r: Room, x: number, y: number): boolean =>
  x >= r.lx && x <= r.hx && y >= r.ly && y <= r.hy;
const things = (f: FillRoom): Entity[] =>
  Object.values(f.state.entities)
    .filter((e) => {
      const p = e.c.pos;
      return p !== undefined && p.level === f.level.id && inRoom(f.room, p.x, p.y);
    })
    .sort((a, b) => a.id - b.id);
const items = (f: FillRoom, def?: DefId): Entity[] =>
  things(f).filter((e) => e.c.item && (def === undefined || e.def === def));
const monsters = (f: FillRoom): Entity[] => things(f).filter((e) => e.c.monster);
const traps = (f: FillRoom) => f.level.traps.filter((t) => inRoom(f.room, t.x, t.y));
const qty = (es: Entity[]): number => es.reduce((n, e) => n + (e.c.item?.quantity ?? 0), 0);
const cellsOf = (r: Room): number => (r.hx - r.lx + 1) * (r.hy - r.ly + 1);

describe('the fill rooms and the fill draw', () => {
  test('PORTED: every room and every fill (m27 step 5)', () => {
    expect(PORTED.size).toBe(31 + 16);
    for (const n of ['Default room with themed fill', 'Unlit room with themed fill'])
      expect(PORTED.has(n)).toBe(true);
    for (const e of THEMEROOM_FILLS) expect(PORTED.has(e.name)).toBe(true);
    expect(PORTED.has('Fake Delphi')).toBe(true); // step 4
    expect(PORTED.has('L-shaped')).toBe(true); // step 5
    for (const e of THEMEROOM_FILLS) expect(e.id).toMatch(/^nh:[a-z_]+$/);
  });

  test("themeroom_fill(): eligible fills by the room's light and the level difficulty", () => {
    const state = engine.newGame({ seed: 1 }).state;
    const drawn = (lit: boolean, depth: number): Set<string> => {
      const seen = new Set<string>();
      const g: ThemeGen = {
        rng: createRng(newRngStates(depth + (lit ? 100 : 0)).core),
        state,
        level: { id: 'x', depth, dungeon: 'nh:main', dlevel: depth, width: 80, height: 21 },
        failed: false,
        room: () => null,
        door: () => undefined,
        terrain: () => undefined,
        fill: (id) => void seen.add(id),
        map: () => false,
        region: () => null,
        replaceTerrain: () => undefined,
        exclusion: () => undefined,
      };
      const rm: ThemeRoom = {
        index: 0,
        lx: 3,
        ly: 3,
        hx: 6,
        hy: 5,
        width: 4,
        height: 3,
        lit,
        irregular: false,
        joined: true,
      };
      for (let i = 0; i < 2000; i++) themeroomFill(g, rm);
      return seen;
    };
    const ported = THEMEROOM_FILLS.filter((e) => PORTED.has(e.name)).map((e) => e.id);
    const litDeep = drawn(true, 5);
    expect(litDeep.has('nh:light_source')).toBe(false); // unlit rooms only
    expect(litDeep.has('nh:boulder_room')).toBe(true);
    expect(litDeep.has('nh:garden')).toBe(true);
    expect(litDeep.size).toBe(15);
    const unlitShallow = drawn(false, 3);
    expect(unlitShallow.has('nh:light_source')).toBe(true);
    expect(unlitShallow.has('nh:boulder_room')).toBe(false); // mindiff 4
    expect(unlitShallow.has('nh:garden')).toBe(false); // lit rooms only
    expect(unlitShallow.size).toBe(14);
    for (const id of [...litDeep, ...unlitShallow]) expect(ported).toContain(id);
  });

  test('the unlit fill room is dark; the one with normal contents gets them too', () => {
    const dark = fillRooms({ room: 'Unlit room with themed fill' }, [2, 3, 4], [1, 2, 3, 4]);
    expect(dark.length).toBeGreaterThan(0);
    for (const f of dark) {
      expect(f.room.lit).toBe(false);
      expect(f.room.filled).toBe(false); // themed: no normal contents
    }
    const both = fillRooms(
      { room: 'Room with both normal contents and themed fill', fill: 'Temple of the gods' },
      [2, 3, 4],
      [1, 2, 3, 4],
    );
    expect(both.length).toBeGreaterThan(0);
    for (const f of both) expect(f.room.filled).not.toBe(false);
  });
});

describe('the fills', () => {
  test('trap room: about 30% of the room, all of one of the eight kinds', () => {
    const eight: string[] = [
      TRAP.arrow,
      TRAP.dart,
      TRAP.rock,
      TRAP.bear,
      TRAP.landmine,
      TRAP.sleepGas,
      TRAP.rust,
      TRAP.antiMagic,
    ];
    const rooms = fillRooms({ fill: 'Trap room' }, [2, 3, 4, 5], [1, 2, 3]);
    let n = 0;
    let cells = 0;
    const kinds = new Set<string>();
    for (const f of rooms) {
      const ts = traps(f);
      const k = new Set(ts.map((t) => t.def));
      expect(k.size).toBeLessThanOrEqual(1);
      for (const d of k) {
        expect(eight).toContain(d);
        kinds.add(d);
      }
      n += ts.length;
      cells += cellsOf(f.room);
    }
    expect(rooms.length).toBeGreaterThan(3);
    expect(kinds.size).toBeGreaterThan(1);
    expect(n / cells).toBeGreaterThan(0.2);
    expect(n / cells).toBeLessThan(0.4);
  });

  test('boulder room: boulders and rolling boulder traps (difficulty 4 and up)', () => {
    const rooms = fillRooms({ fill: 'Boulder room' }, [4, 5, 6], [1, 2, 3]);
    expect(rooms.length).toBeGreaterThan(2);
    let boulders = 0;
    let rolling = 0;
    for (const f of rooms) {
      boulders += items(f, 'nh:boulder').length;
      for (const t of traps(f)) expect(t.def).toBe(TRAP.rolling);
      rolling += traps(f).length;
    }
    expect(boulders).toBeGreaterThan(0);
    expect(rolling).toBeGreaterThan(0);
    // below difficulty 4 the fill is not eligible: the fill rooms stay empty
    for (const f of fillRooms({ fill: 'Boulder room' }, [2, 3], [1, 2]))
      expect([traps(f).length, items(f, 'nh:boulder').length]).toEqual([0, 0]);
  });

  test('spider nest: webs; giant spiders on them only past difficulty 8', () => {
    const shallow = fillRooms({ fill: 'Spider nest' }, [3, 5], [1, 2, 3]);
    let webs = 0;
    for (const f of shallow) {
      for (const t of traps(f)) expect(t.def).toBe(TRAP.web);
      webs += traps(f).length;
      expect(monsters(f).filter((m) => m.def === 'nh:giant_spider')).toEqual([]);
    }
    expect(webs).toBeGreaterThan(0);
    const deep = fillRooms({ fill: 'Spider nest' }, [10, 12], [1, 2, 3]);
    let spiders = 0;
    let deepWebs = 0;
    for (const f of deep) {
      deepWebs += traps(f).length;
      for (const m of monsters(f).filter((e) => e.def === 'nh:giant_spider')) {
        spiders++;
        expect(trapAt(f.level, m.c.pos!.x, m.c.pos!.y)?.def).toBe(TRAP.web);
      }
    }
    expect(spiders).toBeGreaterThan(deepWebs / 2); // percent(80)
  });

  test('statuary: d(5,5) statues and d(3) statue traps', () => {
    const rooms = fillRooms({ fill: 'Statuary' }, [2, 3, 4], [1, 2, 3]);
    expect(rooms.length).toBeGreaterThan(2);
    for (const f of rooms) {
      const st = traps(f);
      for (const t of st) expect(t.def).toBe(TRAP.statue);
      expect(st.length).toBeGreaterThanOrEqual(1);
      expect(st.length).toBeLessThanOrEqual(3);
      const statues = items(f, 'nh:statue').length;
      expect(statues).toBeGreaterThanOrEqual(5 + st.length);
      expect(statues).toBeLessThanOrEqual(25 + st.length);
    }
  });

  test('massacre: d(5,5) corpses of the listed humans', () => {
    const listed = new Set([
      'nh:apprentice',
      'nh:warrior',
      'nh:ninja',
      'nh:thug',
      'nh:hunter',
      'nh:acolyte',
      'nh:abbot',
      'nh:page',
      'nh:attendant',
      'nh:neanderthal',
      'nh:chieftain',
      'nh:student',
      'nh:wizard',
      'nh:valkyrie',
      'nh:tourist',
      'nh:samurai',
      'nh:rogue',
      'nh:ranger',
      'nh:aligned_cleric',
      'nh:monk',
      'nh:knight',
      'nh:healer',
      'nh:caveman',
      'nh:barbarian',
      'nh:archeologist',
    ]);
    const rooms = fillRooms({ fill: 'Massacre' }, [2, 3, 4], [1, 2, 3]);
    expect(rooms.length).toBeGreaterThan(2);
    for (const f of rooms) {
      const corpses = items(f, 'nh:corpse');
      for (const c of corpses) expect(listed.has(c.c.item!.corpseOf!)).toBe(true);
      expect(qty(corpses)).toBeGreaterThanOrEqual(5);
      expect(qty(corpses)).toBeLessThanOrEqual(25);
      expect(items(f).length).toBe(corpses.length);
    }
  });

  test('meat: meatballs, meat rings and sticks; a flesh golem only past difficulty 8', () => {
    const meats = new Set(['nh:meatball', 'nh:meat_ring', 'nh:meat_stick', 'nh:enormous_meatball']);
    const rooms = fillRooms({ fill: 'Meat' }, [2, 3, 10, 12], [1, 2, 3]);
    let golems = 0;
    for (const f of rooms) {
      const its = items(f);
      expect(its.length).toBeGreaterThan(0);
      for (const o of its) expect(meats.has(o.def)).toBe(true);
      // d(5,5) minus the 1-based index of each meat drawn: at most 25 pieces
      expect(qty(its)).toBeLessThanOrEqual(25);
      const g = monsters(f).filter((m) => m.def === 'nh:flesh_golem');
      if (f.level.depth <= 8) expect(g).toEqual([]);
      golems += g.length;
    }
    expect(golems).toBeGreaterThan(0);
  });

  test('light source: one lit oil lamp, in unlit rooms only', () => {
    const rooms = [
      ...fillRooms({ fill: 'Light source' }, [2, 3, 4], [1, 2]),
      ...fillRooms({ room: 'Unlit room with themed fill', fill: 'Light source' }, [2, 3], [1, 2]),
    ];
    let dark = 0;
    for (const f of rooms) {
      const lamps = items(f, 'nh:oil_lamp');
      if (f.room.lit) expect(lamps).toEqual([]);
      else {
        dark++;
        expect(lamps).toHaveLength(1);
        expect(lamps[0]!.c.item!.lit).toBe(true);
      }
    }
    expect(dark).toBeGreaterThan(0);
    expect(rooms.length).toBeGreaterThan(dark);
  });

  test('temple of the gods: three altars, one of each alignment', () => {
    const rooms = fillRooms({ fill: 'Temple of the gods' }, [2, 3, 4], [1, 2, 3]);
    expect(rooms.length).toBeGreaterThan(2);
    for (const f of rooms) {
      const aligns: number[] = [];
      for (let x = f.room.lx; x <= f.room.hx; x++)
        for (let y = f.room.ly; y <= f.room.hy; y++) {
          const a = altarAlign(terrainIdAt(f.level, x, y) ?? ('' as DefId));
          if (a !== null) aligns.push(a);
        }
      expect(aligns.sort()).toEqual([-1, 0, 1]);
    }
  });

  test('ghost of an adventurer: a sleeping, waiting ghost on its pile, nothing blessed', () => {
    const rooms = fillRooms({ fill: 'Ghost of an Adventurer' }, [2, 3, 4, 5], [1, 2, 3]);
    expect(rooms.length).toBeGreaterThan(3);
    let piled = 0;
    for (const f of rooms) {
      const ghosts = monsters(f).filter((m) => m.def === 'nh:ghost');
      expect(ghosts).toHaveLength(1);
      const gh = ghosts[0]!;
      expect(gh.c.monster!.asleep).toBe(true);
      expect(stratWaiting({ state: f.state }, gh.id)).toBe(true);
      const its = items(f);
      for (const o of its) {
        expect(o.c.item!.buc).not.toBe('blessed');
        expect([o.c.pos!.x, o.c.pos!.y]).toEqual([gh.c.pos!.x, gh.c.pos!.y]);
      }
      if (its.length > 0) piled++;
    }
    expect(piled).toBeGreaterThan(0);
  });

  test('storeroom: chests and mimics posing as chests', () => {
    const rooms = fillRooms({ fill: 'Storeroom' }, [2, 3, 4, 5], [1, 2, 3]);
    let chests = 0;
    let mimics = 0;
    for (const f of rooms) {
      for (const o of items(f).filter((e) => e.c.pos)) if (o.def === 'nh:chest') chests++;
      for (const m of monsters(f)) {
        if (m.id === f.state.playerId) continue;
        const ap = mappearance({ state: f.state }, m.id);
        if (ap?.type === 'object' && ap.id === 'nh:chest') mimics++;
      }
    }
    expect(chests).toBeGreaterThan(0);
    expect(mimics).toBeGreaterThan(chests); // 75% mimics
  });
});
