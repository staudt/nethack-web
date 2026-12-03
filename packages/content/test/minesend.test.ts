// Milestone 7c step 5: Mines' End, three variants on the last Mines level (minesend.ts), the
// Catacombs maze walk (mazewalk.ts) and the sp_lev fixups.
import {
  cellIndex,
  createEngine,
  getLevel,
  sortedIds,
  type Ctx,
  type DungeonLayout,
  type GameState,
  type Level,
  type Mod,
  type Pos,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import {
  MINEND_1,
  MINEND_1_PLACES,
  MINEND_3,
  MINEND_3_PLACES,
  MINEND_LUCKSTONE_SPOTS,
} from '../src/minesend';
import { engrAt } from '../src/engr';
import { mappearance } from '../src/mimicstate';
import { mapToLevel, shuffle } from '../src/sp_lev';
import { TRAP } from '../src/trap';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'me',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'me:run',
      labelKey: 'me',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const engine = createEngine([vanillaMod, probeMod]);
const defs = engine.registry;

const mines = (state: GameState): DungeonLayout => {
  const d = state.dungeons.find((x) => x.id === 'nh:mines');
  if (!d) throw new Error('no Mines');
  return d;
};

/** A new game with the hero sent to the last Mines level, at `width` x `height`. */
function minesEnd(seed: number, width = 80, height = 21): { state: GameState; level: Level } {
  const { state } = engine.newGame({ seed, width, height });
  const n = mines(state).levels ?? 0;
  probe.fn = (ctx) => ctx.goToLevel({ dungeon: 'nh:mines', dlevel: n }, 'up');
  engine.step(state, { type: 'mod', action: 'me:run' });
  return { state, level: getLevel(state) };
}

const VARIANTS = ['nh:minend-1', 'nh:minend-2', 'nh:minend-3'] as const;

/** The first seeds (from 1) whose Mines' End is each variant, at that size. */
function seedsByVariant(width: number, height: number, from = 1): Record<string, number> {
  const found: Record<string, number> = {};
  for (let seed = from; Object.keys(found).length < VARIANTS.length; seed++) {
    if (seed > from + 199)
      throw new Error(`not every variant within 200 seeds: ${JSON.stringify(found)}`);
    const { level } = minesEnd(seed, width, height);
    const id = level.def ?? '';
    if (found[id] === undefined) found[id] = seed;
  }
  return found;
}

/**
 * Cells reachable from `from` by 8-way steps over ground a hero can cross in time: passable
 * terrain, closed and locked doors, and secret doors (found by searching).
 */
function reachable(level: Level, from: Pos): Set<number> {
  const ok = level.palette.map((id) => {
    const t = defs.terrain(id);
    return t.passable || t.door !== undefined || id.startsWith('nh:sdoor');
  });
  const seen = new Set([cellIndex(level, from.x, from.y)]);
  const queue: Pos[] = [from];
  for (let p = queue.shift(); p; p = queue.shift())
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = p.x + dx;
        const y = p.y + dy;
        if (x < 0 || y < 0 || x >= level.width || y >= level.height) continue;
        const i = cellIndex(level, x, y);
        if (seen.has(i) || !ok[level.cells[i] ?? -1]) continue;
        seen.add(i);
        queue.push({ x, y });
      }
  return seen;
}

/** The entities on `level` (not the hero). */
function onLevel(state: GameState, level: Level) {
  return sortedIds(state)
    .map((id) => state.entities[String(id)])
    .filter((e) => e !== undefined && e.c.pos?.level === level.id && e.id !== state.playerId);
}

describe("Mines' End in the layout", () => {
  test('it is on the last Mines level, below Minetown, which keeps no down stairs', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { state } = engine.newGame({ seed });
      const m = mines(state);
      const end = m.special.find((s) => s.id === 'nh:minesend');
      const town = m.special.find((s) => s.id === 'nh:minetown');
      expect(end?.dlevel).toBe(m.levels);
      expect(town?.dlevel).toBeLessThan(end?.dlevel ?? 0);
    }
  });
});

describe.each([
  [80, 21],
  [120, 40],
])("Mines' End at %ix%i", (width, height) => {
  const seeds = seedsByVariant(width, height);

  test.each(VARIANTS)(
    '%s: up stairs at its spot, no down stairs, one achievement luckstone',
    (v) => {
      const { state, level } = minesEnd(seeds[v] ?? 0, width, height);
      const def = defs.level(v);
      expect(level.def).toBe(v);
      expect(level.down).toBeNull();
      expect(level.branch).toBeNull();
      const up = v === 'nh:minend-3' ? [42, 8] : [36, 4];
      expect(level.up).toEqual(mapToLevel(def, level, up[0] ?? 0, up[1] ?? 0));
      // exactly one luckstone on the luckstone spots, not cursed (random gems may add others)
      const spots = (MINEND_LUCKSTONE_SPOTS[v] ?? []).map(([x, y]) => mapToLevel(def, level, x, y));
      const stones = onLevel(state, level).filter(
        (e) =>
          e?.def === 'nh:luckstone' && spots.some((p) => p.x === e.c.pos?.x && p.y === e.c.pos.y),
      );
      expect(stones).toHaveLength(1);
      expect(stones[0]?.c.item?.buc).not.toBe('cursed');
    },
  );

  test('the Catacombs maze joins the up stairs to every luckstone place', () => {
    const { level } = minesEnd(seeds['nh:minend-3'] ?? 0, width, height);
    const area = reachable(level, level.up as Pos);
    for (const [x, y] of MINEND_3_PLACES) {
      const p = mapToLevel(MINEND_3, level, x, y);
      expect(area.has(cellIndex(level, p.x, p.y))).toBe(true);
    }
  });
});

describe("Mines' End contents", () => {
  // searched start: the vampires have no MonsterDefs, so each becomes a random monster
  // (create_monster() as for a genocided class); since m16 step 7 the Catacombs test lets the two
  // fall in any class; the start stays 33 (31 before m15 step 9's dungeon rolls moved the new-game stream, 28 before m12 step 6's
  // vault roll moved the stream, 24 before m12 step 5's sinks and
  // altars, 17 before m12 step 3's
  // lieutenants and captains joined the random monsters, 23 before
  // m11 step 6's potions moved the stream, 3 before step 8's books)
  const seeds = seedsByVariant(80, 21, 33);

  test('the Catacombs: undead and floating eyes, no vampires; a flint on a place', () => {
    const { state, level } = minesEnd(seeds['nh:minend-3'] ?? 0);
    const all = onLevel(state, level).filter((e) => e?.c.monster && e.c.monster.tame === undefined);
    // (a random des.trap() that is a web brings its giant spider: mktrap())
    const onWeb = (e: (typeof all)[number]): boolean =>
      e?.def === 'nh:giant_spider' &&
      level.traps.some((t) => t.def === TRAP.web && t.x === e.c.pos?.x && t.y === e.c.pos.y);
    const mons = all.filter((e) => !onWeb(e));
    const glyphs = mons.map((e) => defs.monster(e?.def ?? 'nh:none').glyph.ch);
    expect(glyphs.length).toBeGreaterThanOrEqual(15);
    // the two `V`s have no MonsterDefs: each becomes a random monster of any class
    for (const c of ['M', 'Z', 'e']) expect(glyphs).toContain(c);
    expect(glyphs.filter((c) => !['M', 'Z', 'e'].includes(c)).length).toBeLessThanOrEqual(2);
    expect(glyphs).not.toContain('V');
    expect(mons.map((e) => e?.def)).toContain('nh:ettin_mummy');
    const places = MINEND_3_PLACES.map(([x, y]) => mapToLevel(MINEND_3, level, x, y));
    const flint = onLevel(state, level).filter(
      (e) =>
        e?.def === 'nh:flint_stone' && places.some((p) => p.x === e.c.pos?.x && p.y === e.c.pos.y),
    );
    expect(flint.length).toBeGreaterThanOrEqual(1);
  });

  test('minend-1 and minend-2: the gnome king and his court; minend-1 has its four mimics', () => {
    for (const v of ['nh:minend-1', 'nh:minend-2']) {
      // a level of the variant without a web among its random traps (a web brings its spider)
      let seed = seeds[v] ?? 0;
      let { state, level } = minesEnd(seed);
      while (level.def !== v || level.traps.some((t) => t.def === 'nh:web'))
        ({ state, level } = minesEnd(++seed));
      const mons = onLevel(state, level).filter(
        (e) => e?.c.monster && e.c.monster.tame === undefined,
      );
      const ids = mons.map((e) => e?.def);
      expect(ids).toContain('nh:gnome_king');
      expect(ids.filter((d) => d === 'nh:gnome').length).toBeGreaterThanOrEqual(9);
      const mimics = mons.filter((e) => defs.monster(e?.def ?? 'nh:none').glyph.ch === 'm');
      const glyphs = new Set(
        mons.filter((e) => !mimics.includes(e)).map((e) => defs.monster(e!.def).glyph.ch),
      );
      expect([...glyphs].every((g) => g === 'G' || g === 'h')).toBe(true);
      if (v === 'nh:minend-2') {
        expect(mimics).toEqual([]);
        continue;
      }
      // the Mimic of the Mines: four mimics in niches, posing as the four gray stones
      const niches = MINEND_1_PLACES.map(([x, y]) => mapToLevel(MINEND_1, level, x, y));
      expect(mimics).toHaveLength(4);
      for (const m of mimics)
        expect(niches.some((p) => p.x === m!.c.pos!.x && p.y === m!.c.pos!.y)).toBe(true);
      expect(
        mimics.map((m) => mappearance({ state }, m!.id)).sort((a, b) => (a!.id < b!.id ? -1 : 1)),
      ).toEqual([
        { type: 'object', id: 'nh:flint_stone' },
        { type: 'object', id: 'nh:loadstone' },
        { type: 'object', id: 'nh:luckstone' },
        { type: 'object', id: 'nh:touchstone' },
      ]);
    }
  });

  test('minend-2: booze and signs in the wine cellar; the door at 52,5 is locked whenever it is secret', () => {
    const def = defs.level('nh:minend-2');
    const states = new Set<string>();
    for (let seed = 1; seed <= 200 && states.size < 2; seed++) {
      const { state, level } = minesEnd(seed);
      if (level.def !== 'nh:minend-2') continue;
      const p = mapToLevel(def, level, 52, 5);
      const id = level.palette[level.cells[cellIndex(level, p.x, p.y)] ?? -1] ?? '';
      expect(['nh:sdoor_v', 'nh:sdoor_h']).not.toContain(id);
      states.add(id.startsWith('nh:sdoor_locked') ? 'locked' : 'wall');
      const cellar = mapToLevel(def, level, 10, 7);
      const booze = onLevel(state, level).filter(
        (e) => e?.def === 'nh:potion_of_booze' && e.c.pos?.x === cellar.x && e.c.pos.y === cellar.y,
      );
      expect(booze.length).toBeGreaterThanOrEqual(1); // two, or one merged stack
      // the two signs (m16 step 6): engraved, wearing as usual, guarding nothing
      for (const [y, text] of [
        [3, "You are now entering the Gnome King's wine cellar."],
        [4, 'Trespassers will be persecuted!'],
      ] as const) {
        const q = mapToLevel(def, level, 12, y);
        // a random pit or hole made there takes it (maketrap()'s unearth_objs() del_engr_at())
        const pit = level.traps.find(
          (t) => t.x === q.x && t.y === q.y && /pit|hole|trap_door/.test(t.def),
        );
        if (pit) {
          expect(engrAt({ state }, level, q.x, q.y)).toBeNull();
          continue;
        }
        expect(engrAt({ state }, level, q.x, q.y)).toEqual({
          text,
          pristine: text,
          type: 'engrave',
          time: 0,
        });
      }
    }
    expect(states).toEqual(new Set(['locked', 'wall']));
  });
});

test("shuffle() is nhlib.lua's: a permutation drawn from the RNG", () => {
  const rolls: number[] = [];
  const list = [1, 2, 3, 4, 5];
  shuffle({ rng: { rn2: (n: number) => (rolls.push(n), 0) } } as unknown as Ctx, list);
  expect(rolls).toEqual([5, 4, 3, 2]); // math.random(i) for i = #list .. 2
  expect(list).toEqual([2, 3, 4, 5, 1]);
});
