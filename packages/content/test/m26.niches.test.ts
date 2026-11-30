// m26 step 7: niches and minerals. make_niches() on random levels (closets behind doors, secret
// doors or none, iron bars, the trap door's "Vlad was here" between depths 6 and 24, the level
// teleporter's "ad aerarium" below 15, the hidden trap made once its corridor is found);
// mineralize() (gold and gems only in solid rock, more in the Mines, none in Gehennom; kelp only
// in water, none in the endgame). Outcomes over seeds and draws, never a lucky one.
// ref: src/mklev.c make_niches(), makeniche(), place_niche(), mineralize(), water_has_kelp()
import {
  createEngine,
  trapAt,
  type Ctx,
  type DefId,
  type Entity,
  type GameState,
  type Level,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { T, vanillaMod } from '../src/index';
import { engravingsOn } from '../src/engr';
import { mineralize } from '../src/mineral';
import { makeNiches, nicheTraps } from '../src/niche';
import { setTerrain, terrainIdAt } from '../src/terrain';
import { TRAP } from '../src/trap';
import { ctxFor } from './itemHelpers';
import { mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'nc',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'nc:run',
      labelKey: 'nc',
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
const run = (state: GameState, fn: (ctx: Ctx) => void): void => {
  probe.fn = fn;
  engine.step(state, { type: 'mod', action: 'nc:run' as DefId });
};
const onLevel = (state: GameState, l: Level): Entity[] =>
  Object.values(state.entities).filter((e) => e.c.pos?.level === l.id && e.c.item);

type Kind = 'secret' | 'trap' | 'door' | 'closet' | 'bars';
interface Niche {
  x: number;
  y: number;
  kind: Kind;
}

/**
 * The niches of a random level: a lone corridor or secret corridor square just above a room's
 * top wall or below its bottom wall, rock all round it but for that wall, by what stands in the
 * wall. (A dead-end corridor stub of length one counts too; it never has iron bars.)
 */
function niches(state: GameState, l: Level): Niche[] {
  const t = (x: number, y: number) => terrainIdAt(l, x, y);
  const hidden = nicheTraps(state, l.id);
  const out: Niche[] = [];
  for (const r of l.rooms) {
    if (r.parent !== undefined || r.type === 'nh:vault') continue;
    for (const dy of [-1, 1] as const) {
      const wy = dy === -1 ? r.ly - 1 : r.hy + 1;
      const y = wy + dy;
      if (y < 0 || y >= l.height) continue;
      for (let x = r.lx; x <= r.hx; x++) {
        const n = t(x, y);
        if (n !== T.corr && n !== T.scorr) continue;
        const around = [
          [x - 1, y],
          [x + 1, y],
          [x - 1, y + dy],
          [x, y + dy],
          [x + 1, y + dy],
        ].every(([ax, ay]) => t(ax!, ay!) === undefined || t(ax!, ay!) === T.stone);
        if (!around) continue;
        const w = t(x, wy);
        const sdoor = w === T.sdoor_h || w === T.sdoor_locked_h;
        let kind: Kind | null = null;
        if (n === T.scorr && sdoor)
          kind = hidden[String(y * l.width + x)] !== undefined ? 'trap' : 'secret';
        else if (n === T.corr && w === T.iron_bars) kind = 'bars';
        else if (n === T.corr && w === T.hwall) kind = 'closet';
        else if (n === T.corr && w !== undefined && (sdoor || defs.terrain(w).door !== undefined))
          kind = 'door';
        if (kind) out.push({ x, y, kind });
      }
    }
  }
  return out;
}

describe('make_niches()', () => {
  test('closets above and below ordinary rooms: behind doors, secret doors, bars or no door', () => {
    const kinds = new Map<Kind, number>();
    let scrolls = 0;
    let corpses = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { state } = engine.newGame({ seed });
      const l = state.levels['dlvl1']!;
      const items = onLevel(state, l);
      for (const n of niches(state, l)) {
        kinds.set(n.kind, (kinds.get(n.kind) ?? 0) + 1);
        const here = items.filter((e) => e.c.pos!.x === n.x && e.c.pos!.y === n.y);
        if (n.kind === 'closet' || n.kind === 'bars') {
          if (here.some((e) => e.def === 'nh:scroll_of_teleportation')) scrolls++;
          // the closed closet behind iron bars always holds the scroll (DL1 allows teleporting),
          // and 2 times in 3 a human's corpse
          if (n.kind === 'bars') {
            expect(here.map((e) => e.def)).toContain('nh:scroll_of_teleportation');
            const c = here.find((e) => e.def === 'nh:corpse');
            if (c) {
              corpses++;
              expect(defs.monster(c.c.item!.corpseOf!).glyph.ch).toBe('@');
            }
          }
        } else if (n.kind !== 'door') expect(here).toEqual([]); // nothing behind a secret door
      }
      // no trap niche on DL1 (trap doors from depth 6, level teleporters below 15)
      expect(nicheTraps(state, l.id)).toEqual({});
    }
    for (const k of ['secret', 'door', 'closet'] as const)
      expect(kinds.get(k) ?? 0, k).toBeGreaterThan(0);
    expect(scrolls).toBeGreaterThan(0);
    // iron bars come 1 time in 5 of the closed closets, themselves 1 in 7 of the open niches
    expect(kinds.get('bars') ?? 0).toBeLessThan(kinds.get('closet') ?? 0);
    expect(corpses).toBeLessThanOrEqual(kinds.get('bars') ?? 0);
  });

  /**
   * makeNiches() again on seed 1's DL1 at `depth`, after `k` burnt draws; `before` holds the
   * cells of the traps the level had.
   */
  function nichesAt(depth: number, k: number): { state: GameState; l: Level; before: number[] } {
    const { state } = engine.newGame({ seed: 1 });
    const l = state.levels['dlvl1']!;
    const before = l.traps.map((t) => t.y * l.width + t.x);
    l.depth = depth;
    run(state, (ctx) => {
      for (let i = 0; i < k; i++) ctx.rng.rn2(2);
      makeNiches(ctx, l);
    });
    return { state, l, before };
  }
  const words = (state: GameState, l: Level, s: string): number =>
    engravingsOn({ state }, l).filter((g) => g.e.pristine === s).length;

  test('a trap door niche from depth 6 to 24, with "Vlad was here" in front of it', () => {
    for (const depth of [5, 6, 24, 25]) {
      let traps = 0;
      for (let k = 0; k < 40; k++) {
        const { state, l, before } = nichesAt(depth, k);
        const doors = l.traps.filter(
          (t) => t.def === TRAP.trapdoor && !before.includes(t.y * l.width + t.x),
        );
        // at most one, made at once (maketrap() makes its secret corridor a corridor), unseen
        // and once-only, behind a secret door with "Vlad was here" in the dust in front of it
        expect(doors.length).toBeLessThanOrEqual(1);
        expect(words(state, l, 'Vlad was here')).toBe(doors.length);
        for (const d of doors) {
          expect(d).toMatchObject({ seen: false, once: true });
          expect(terrainIdAt(l, d.x, d.y)).toBe(T.corr);
          const front = engravingsOn({ state }, l).find((g) => g.e.pristine === 'Vlad was here')!;
          expect(front.x).toBe(d.x);
          expect(Math.abs(front.y - d.y)).toBe(2);
          expect(front.e.type).toBe('dust');
          const door = terrainIdAt(l, d.x, (front.y + d.y) / 2)!;
          expect(
            door === T.sdoor_h || door === T.sdoor_locked_h || defs.terrain(door).door,
          ).toBeTruthy();
        }
        traps += doors.length;
      }
      if (depth === 5 || depth === 25) expect(traps, `depth ${depth}`).toBe(0);
      else expect(traps, `depth ${depth}`).toBeGreaterThan(0);
    }
  });

  test('a level teleporter niche below depth 15, with "ad aerarium"', () => {
    for (const depth of [15, 16]) {
      let tele = 0;
      for (let k = 0; k < 40; k++) {
        const { state, l } = nichesAt(depth, k);
        const n = Object.values(nicheTraps(state, l.id)).filter((d) => d === TRAP.levelTele).length;
        expect(n).toBeLessThanOrEqual(1);
        // the vault's own "ad aerarium" may be there too
        expect(words(state, l, 'ad aerarium')).toBeGreaterThanOrEqual(n);
        tele += n;
      }
      if (depth === 15) expect(tele).toBe(0);
      else expect(tele).toBeGreaterThan(0);
    }
  });

  test('a hidden trap is made, unseen and once-only, when its secret corridor is found', () => {
    for (let k = 0; ; k++) {
      expect(k).toBeLessThan(60);
      // a level teleporter (below depth 15) stays in its secret corridor
      const { state, l } = nichesAt(16, k);
      const hidden = Object.entries(nicheTraps(state, l.id));
      const [cell, def] = hidden[0] ?? [];
      if (cell === undefined) continue;
      const x = Number(cell) % l.width;
      const y = Math.trunc(Number(cell) / l.width);
      expect(trapAt(l, x, y)).toBeUndefined();
      // still secret after a turn: nothing yet
      run(state, () => undefined);
      expect(trapAt(l, x, y)).toBeUndefined();
      // found (searching turns it into a corridor): the trap is there after the action
      run(state, () => setTerrain(l, x, y, T.corr));
      expect(trapAt(l, x, y)).toMatchObject({ def, seen: false, once: true });
      expect(nicheTraps(state, l.id)).toEqual({});
      return;
    }
  });
});

/** An 80x21 map of solid rock with a small room in each corner (so no rock is out of bounds). */
function rockMap(pools = false, seed = 1): ReturnType<typeof mapSetup> {
  const rows: string[][] = Array.from({ length: 21 }, () => Array<string>(80).fill(' '));
  const room = (x1: number, y1: number, x2: number, y2: number): void => {
    for (let y = y1; y <= y2; y++)
      for (let x = x1; x <= x2; x++)
        rows[y]![x] = y === y1 || y === y2 ? '-' : x === x1 || x === x2 ? '|' : '.';
  };
  room(1, 0, 8, 4);
  room(70, 0, 78, 4);
  room(1, 16, 8, 20);
  room(70, 16, 78, 20);
  rows[2]![4] = '@';
  if (pools) for (let x = 30; x < 50; x++) rows[10]![x] = '}';
  return mapSetup(
    rows.map((r) => r.join('')),
    { seed },
  );
}

describe('mineralize()', () => {
  /** Gold and gems on the map after mineralize() with `k` burnt draws, in `dungeon`. */
  function minerals(dungeon: DefId, k: number): { l: Level; items: Entity[] } {
    const m = rockMap();
    const { state, level: l } = m;
    for (const e of onLevel(state, l)) delete state.entities[String(e.id)];
    l.dungeon = dungeon;
    l.depth = 12;
    const ctx = ctxFor(state);
    for (let i = 0; i < k; i++) ctx.rng.rn2(2);
    mineralize(ctx as unknown as Ctx, l);
    return { l, items: onLevel(state, l) };
  }

  test('gold and gems only in solid rock with rock all round, more in the Mines', () => {
    let main = 0;
    let mines = 0;
    let gems = 0;
    for (let k = 0; k < 12; k++)
      for (const dungeon of ['nh:main', 'nh:mines'] as const) {
        const { l, items } = minerals(dungeon, k);
        for (const e of items) {
          const { x, y } = e.c.pos!;
          expect(e.def === 'nh:gold_piece' || defs.object(e.def).class === 'gem').toBe(true);
          expect(e.def).not.toBe('nh:rock'); // rocks are thrown away
          expect(x >= 2 && x < l.width - 2 && y >= 1 && y < l.height - 1).toBe(true);
          for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++) expect(terrainIdAt(l, x + dx, y + dy)).toBe(T.stone);
          if (e.def === 'nh:gold_piece') {
            // 1 + rnd(goldprob * 3) pieces: goldprob is 20 + depth / 3, doubled in the Mines
            const gp = dungeon === 'nh:mines' ? 48 : 24;
            expect(e.c.item!.quantity).toBeGreaterThanOrEqual(2);
            expect(e.c.item!.quantity).toBeLessThanOrEqual(1 + gp * 3);
          } else gems++;
        }
        if (dungeon === 'nh:mines') mines += items.length;
        else main += items.length;
      }
    expect(main).toBeGreaterThan(0);
    expect(gems).toBeGreaterThan(0);
    expect(mines).toBeGreaterThan(main * 1.5);
  });

  test('none in Gehennom or the endgame', () => {
    for (let k = 0; k < 4; k++) {
      expect(minerals('nh:gehennom', k).items).toEqual([]);
      expect(minerals('nh:planes', k).items).toEqual([]);
    }
  });

  test('kelp only in water: pools 1 in 10, moats 1 in 30, none in the endgame', () => {
    let pool = 0;
    let moat = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const m = rockMap(true, seed);
      const { state, level: l } = m;
      for (let x = 20; x < 60; x++) setTerrain(l, x, 12, T.moat);
      for (const e of onLevel(state, l)) delete state.entities[String(e.id)];
      mineralize(ctxFor(state) as unknown as Ctx, l);
      for (const e of onLevel(state, l).filter((i) => i.def === 'nh:kelp_frond')) {
        const t = terrainIdAt(l, e.c.pos!.x, e.c.pos!.y);
        expect([T.pool, T.moat]).toContain(t);
        if (t === T.pool) pool++;
        else moat++;
      }
      // the endgame grows none
      const p = rockMap(true, seed);
      for (const e of onLevel(p.state, p.level)) delete p.state.entities[String(e.id)];
      p.level.dungeon = 'nh:planes';
      mineralize(ctxFor(p.state) as unknown as Ctx, p.level);
      expect(onLevel(p.state, p.level)).toEqual([]);
    }
    // 20 pool squares and 40 moat squares a map
    expect(pool).toBeGreaterThan(5);
    expect(pool).toBeLessThan(50);
    expect(moat).toBeGreaterThan(0);
    expect(moat).toBeLessThan(pool * 2);
  });
});
