// m27 step 4: the subroom and terrain shapes of themerms.lua. Each room is forced with the
// wizard's choice (modData.nh.themerm, C's THEMERM: half the room passes make it) on new Dungeons
// of Doom levels, and its geometry, doors, terrain and contents are checked; then the special
// rooms that can land in a room with subrooms (NetHack's irregular room) keep out of them.
// ref: dat/themerms.lua "Fake Delphi", "Room in a room", "Huge room with another room inside",
// "Nesting rooms", "Pillars", "Mausoleum", "Random dungeon feature in the middle of an odd-sized
// room", "Twin businesses"; src/mklev.c fill_ordinary_room(); src/mkroom.c fill_zoo(),
// shrine_pos(), somexy(); src/shknam.c good_shopdoor(), stock_room_goodpos()
import {
  createEngine,
  getLevel,
  roomHas,
  type Ctx,
  type DefId,
  type Entity,
  type GameState,
  type Level,
  type Mod,
  type Room,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod, wizardMod } from '../src/index';
import { eshkOf, SHOPKEEPER } from '../src/eshk';
import { makeTemple } from '../src/mkroom';
import { stratWaiting } from '../src/mstate';
import { stockRoom } from '../src/shknam';
import { shopType } from '../src/shtypes';
import { isSdoorId, isWallId, T } from '../src/terrain';
import { fillZoo, ZOO } from '../src/zoo';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'ts',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'ts:run',
      labelKey: 'ts',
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
  engine.step(state, { type: 'mod', action: 'ts:run' as DefId });
};
const defs = engine.registry;

interface Made {
  state: GameState;
  level: Level;
}

/** New DoD levels `dlevels` of games `seeds`, made with the wizard's room `room`. */
function levels(room: string, dlevels: number[], seeds: number[]): Made[] {
  const out: Made[] = [];
  for (const seed of seeds) {
    const { state } = engine.newGame({ seed });
    (state.modData['nh'] as Record<string, unknown>)['themerm'] = { room };
    for (const dlevel of dlevels) {
      run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'random'));
      const level = getLevel(state);
      expect(level.dlevel).toBe(dlevel);
      if (level.def === undefined)
        out.push({ state: structuredClone(state), level: getLevel(state) });
    }
  }
  return out;
}

const at = (level: Level, x: number, y: number): DefId =>
  level.palette[level.cells[y * level.width + x] ?? -1] ?? 'nh:stone';
const w = (r: Room): number => r.hx - r.lx + 1;
const h = (r: Room): number => r.hy - r.ly + 1;
const children = (level: Level, i: number): number[] =>
  level.rooms.flatMap((r, j) => (r.parent === i ? [j] : []));
const inBox = (r: Room, x: number, y: number): boolean =>
  x >= r.lx && x <= r.hx && y >= r.ly && y <= r.hy;
/** The entities standing or lying on the level inside `r`'s floor. */
const things = (m: Made, r: Room): Entity[] =>
  Object.values(m.state.entities).filter((e) => {
    const p = e.c.pos;
    return p !== undefined && p.level === m.level.id && inBox(r, p.x, p.y);
  });
/** The doors (and secret doors) on the walls round `r`, corners excluded. */
function doorsOf(level: Level, r: Room): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let x = r.lx - 1; x <= r.hx + 1; x++)
    for (let y = r.ly - 1; y <= r.hy + 1; y++) {
      const edgeX = x === r.lx - 1 || x === r.hx + 1;
      const edgeY = y === r.ly - 1 || y === r.hy + 1;
      if (edgeX === edgeY) continue;
      const id = at(level, x, y);
      if (defs.terrain(id).door !== undefined || isSdoorId(id)) out.push({ x, y });
    }
  return out;
}
/** Top-level rooms with subrooms. */
const parents = (level: Level): number[] =>
  level.rooms.flatMap((r, i) =>
    r.parent === undefined && children(level, i).length > 0 ? [i] : [],
  );

const DLEVELS = [5, 6, 7, 8];
const SEEDS = [1, 2, 3, 4, 5];

describe('subroom shapes', () => {
  test('fake Delphi: an 11x9 room round a 3x3 room with one door, both filled', () => {
    let found = 0;
    let stocked = 0;
    for (const m of levels('Fake Delphi', DLEVELS, SEEDS))
      for (const pi of parents(m.level)) {
        found++;
        const p = m.level.rooms[pi]!;
        const [si, ...more] = children(m.level, pi);
        expect(more).toEqual([]);
        const s = m.level.rooms[si!]!;
        expect([w(p), h(p), w(s), h(s)]).toEqual([11, 9, 3, 3]);
        expect([s.lx - p.lx, s.ly - p.ly]).toEqual([4, 3]);
        for (const r of [p, s]) {
          expect(r.themed).toBeUndefined();
          expect(r.filled).toBeUndefined(); // filled = 1
        }
        expect(doorsOf(m.level, s)).toHaveLength(1);
        // fill_ordinary_room() recurses into it: objects, traps or monsters now and then
        if (things(m, s).length > 0 || m.level.traps.some((t) => inBox(s, t.x, t.y))) stocked++;
      }
    expect(found).toBeGreaterThan(10);
    expect(stocked).toBeGreaterThan(2);
  });

  test('room in a room: the inner room unfilled, with one door, nothing made in it', () => {
    let found = 0;
    for (const m of levels('Room in a room', DLEVELS, SEEDS))
      for (const pi of parents(m.level)) {
        found++;
        const p = m.level.rooms[pi]!;
        const [si, ...more] = children(m.level, pi);
        expect(more).toEqual([]);
        const s = m.level.rooms[si!]!;
        expect(p.filled).toBeUndefined();
        expect(s.filled).toBe(false); // FILL_NONE, a themed room's default
        expect(s.themed).toBeUndefined();
        expect(doorsOf(m.level, s)).toHaveLength(1);
        // within its parent: random size rnd(width - 3), never past the parent's walls
        expect(s.lx - 1).toBeGreaterThanOrEqual(p.lx - 1);
        expect(s.hx + 1).toBeLessThanOrEqual(p.hx + 1);
        expect(w(s)).toBeLessThanOrEqual(w(p) - 3);
        // (a rolling boulder trap outside may have its boulder's launch spot in it: mkroll_launch()
        // looks along a line; one of the seeds' DL8 since m31 step 4)
        const launched = (e: Entity): boolean =>
          e.def === 'nh:boulder' &&
          m.level.traps.some((t) => {
            const l = (t.data as { launch?: { x: number; y: number } } | undefined)?.launch;
            return l?.x === e.c.pos?.x && l?.y === e.c.pos?.y;
          });
        expect(things(m, s).filter((e) => e.c.item && !launched(e))).toEqual([]);
        expect(m.level.traps.filter((t) => inBox(s, t.x, t.y))).toEqual([]);
      }
    expect(found).toBeGreaterThan(5);
  });

  test('huge room: 11..20 x 8..12, nine times in ten a filled room inside with one or two doors', () => {
    let found = 0;
    let empty = 0;
    let twoDoors = 0;
    for (const m of levels('Huge room with another room inside', DLEVELS, SEEDS))
      m.level.rooms.forEach((p, pi) => {
        if (p.parent !== undefined || w(p) < 11 || h(p) < 8) return;
        found++;
        expect(w(p)).toBeLessThanOrEqual(20);
        expect(h(p)).toBeLessThanOrEqual(12);
        const subs = children(m.level, pi);
        expect(subs.length).toBeLessThanOrEqual(1);
        if (subs.length === 0) {
          empty++;
          return;
        }
        const s = m.level.rooms[subs[0]!]!;
        expect(s.filled).toBeUndefined();
        const n = doorsOf(m.level, s).length;
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(2);
        if (n === 2) twoDoors++;
      });
    expect(found).toBeGreaterThan(8);
    expect(found - empty).toBeGreaterThan(empty);
    expect(twoDoors).toBeGreaterThan(0);
  });

  test('nesting rooms: a 9..12 room, a room of half to all but two of it, mostly a third inside', () => {
    let found = 0;
    let three = 0;
    for (const m of levels('Nesting rooms', DLEVELS, SEEDS))
      for (const oi of parents(m.level)) {
        found++;
        const o = m.level.rooms[oi]!;
        expect(w(o)).toBeGreaterThanOrEqual(9);
        expect(w(o)).toBeLessThanOrEqual(12);
        expect(h(o)).toBeGreaterThanOrEqual(9);
        expect(h(o)).toBeLessThanOrEqual(12);
        const [mi, ...more] = children(m.level, oi);
        expect(more).toEqual([]);
        const mid = m.level.rooms[mi!]!;
        // math.random(math.floor(rm.width / 2), rm.width - 2)
        expect(w(mid)).toBeGreaterThanOrEqual(Math.floor(w(o) / 2));
        expect(w(mid)).toBeLessThanOrEqual(w(o) - 2);
        expect(h(mid)).toBeGreaterThanOrEqual(Math.floor(h(o) / 2));
        expect(h(mid)).toBeLessThanOrEqual(h(o) - 2);
        expect(doorsOf(m.level, mid).length).toBeGreaterThanOrEqual(1);
        const inner = children(m.level, mi!);
        expect(inner.length).toBeLessThanOrEqual(1);
        if (inner.length === 1) {
          three++;
          expect(inner[0]).toBe(mi! + 1); // listed after its parent
          const r = m.level.rooms[inner[0]!]!;
          expect(r.lx - 1).toBeGreaterThanOrEqual(mid.lx - 1);
          expect(r.hy + 1).toBeLessThanOrEqual(mid.hy + 1);
          expect(doorsOf(m.level, r).length).toBeGreaterThanOrEqual(1);
          expect(r.filled).toBeUndefined();
        }
        expect(mid.filled).toBeUndefined();
      }
    expect(found).toBeGreaterThan(5);
    expect(three).toBeGreaterThan(found / 2);
  });
});

describe('terrain shapes', () => {
  test('pillars: a themed 10x10 room with four 2x2 blocks of one terrain', () => {
    let found = 0;
    const kinds = new Set<string>();
    for (const m of levels('Pillars', DLEVELS, SEEDS))
      for (const r of m.level.rooms) {
        if (!r.themed) continue;
        found++;
        expect([w(r), h(r)]).toEqual([10, 10]);
        const kind = (x: number, y: number): string => {
          const id = at(m.level, r.lx + x, r.ly + y);
          return isWallId(id) ? 'wall' : id;
        };
        const block = kind(2, 2);
        kinds.add(block);
        expect(['wall', T.lava, T.pool, T.tree]).toContain(block);
        for (let x = 0; x < 10; x++)
          for (let y = 0; y < 10; y++) {
            const pillar = [2, 3, 6, 7].includes(x) && [2, 3, 6, 7].includes(y);
            if (pillar) expect(kind(x, y)).toBe(block);
            else expect(kind(x, y)).not.toBe(block);
            if (pillar && block === T.lava)
              expect(m.level.lit[(r.ly + y) * m.level.width + r.lx + x]).toBe(1);
          }
      }
    expect(found).toBeGreaterThan(8);
    expect(kinds.size).toBeGreaterThan(1);
  });

  test('mausoleum: a closed 1x1 centre holding a waiting M, V, L or Z, or a corpse of an @', () => {
    let found = 0;
    let mons = 0;
    let corpses = 0;
    let secret = 0;
    for (const m of levels('Mausoleum', DLEVELS, SEEDS))
      for (const pi of parents(m.level)) {
        const p = m.level.rooms[pi]!;
        if (!p.themed) continue;
        found++;
        expect([5, 7, 9]).toContain(w(p));
        expect([5, 7, 9]).toContain(h(p));
        const [ci] = children(m.level, pi);
        const c = m.level.rooms[ci!]!;
        expect(c).toMatchObject({ themed: true, joined: false, filled: false });
        expect([c.lx, c.ly, c.hx, c.hy]).toEqual([
          p.lx + (w(p) - 1) / 2,
          p.ly + (h(p) - 1) / 2,
          p.lx + (w(p) - 1) / 2,
          p.ly + (h(p) - 1) / 2,
        ]);
        // walled in: walls all round, or one secret door
        const ring = doorsOf(m.level, c);
        expect(ring.length).toBeLessThanOrEqual(1);
        if (ring.length === 1) {
          expect(isSdoorId(at(m.level, ring[0]!.x, ring[0]!.y))).toBe(true);
          secret++;
        }
        for (let x = c.lx - 1; x <= c.hx + 1; x++)
          for (let y = c.ly - 1; y <= c.hy + 1; y++) {
            if (x === c.lx && y === c.ly) continue;
            const id = at(m.level, x, y);
            expect(isWallId(id) || isSdoorId(id)).toBe(true);
          }
        const inside = things(m, c);
        const mon = inside.filter((e) => e.c.monster);
        const items = inside.filter((e) => e.c.item);
        expect(mon.length + items.length).toBeLessThanOrEqual(1);
        if (mon.length === 1) {
          mons++;
          expect(['M', 'V', 'L', 'Z']).toContain(defs.monster(mon[0]!.def).glyph.ch);
          expect(stratWaiting({ state: m.state }, mon[0]!.id)).toBe(true);
        }
        if (items.length === 1) {
          corpses++;
          const it = items[0]!;
          expect(it.def).toBe('nh:corpse');
          expect(defs.monster(it.c.item!.corpseOf!).glyph.ch).toBe('@');
        }
        // nothing but stone or the rest of the room round its walls
        expect(m.level.rooms.filter((r) => r.parent === ci)).toEqual([]);
      }
    expect(found).toBeGreaterThan(8);
    expect(mons).toBeGreaterThan(0);
    expect(corpses).toBeGreaterThan(0);
    expect(secret).toBeGreaterThan(0);
  });

  test('a feature in the middle: odd sizes 3..7, a cloud, lava, ice, pool or tree at the centre', () => {
    let found = 0;
    const seen = new Set<string>();
    const FEATURES: string[] = [T.cloud, T.lava, T.ice, T.pool, T.tree];
    for (const m of levels(
      'Random dungeon feature in the middle of an odd-sized room',
      DLEVELS,
      SEEDS,
    ))
      for (const r of m.level.rooms) {
        if (r.parent !== undefined || r.type !== undefined) continue;
        // the centre of an odd-sized room (the plain rooms never have these terrains)
        if (w(r) % 2 === 0 || h(r) % 2 === 0) continue;
        const id = at(m.level, r.lx + (w(r) - 1) / 2, r.ly + (h(r) - 1) / 2);
        if (!FEATURES.includes(id)) continue;
        found++;
        seen.add(id);
        expect([3, 5, 7]).toContain(w(r));
        expect([3, 5, 7]).toContain(h(r));
        expect(r.filled).toBeUndefined(); // an ordinary room with ordinary contents
        expect(r.themed).toBeUndefined();
        // only the centre: no other cell of the room has the feature
        let n = 0;
        for (let x = r.lx; x <= r.hx; x++)
          for (let y = r.ly; y <= r.hy; y++) if (FEATURES.includes(at(m.level, x, y))) n++;
        expect(n).toBe(1);
      }
    expect(found).toBeGreaterThan(8);
    expect(seen.size).toBeGreaterThan(2);
  });
});

describe('twin businesses', () => {
  test('a 9x5 themed room with a weapon shop and an armor shop, each with a door and a keeper', () => {
    let found = 0;
    for (const m of levels('Twin businesses', DLEVELS, SEEDS))
      for (const pi of parents(m.level)) {
        const p = m.level.rooms[pi]!;
        if (!p.themed) continue;
        found++;
        expect([w(p), h(p)]).toEqual([9, 5]);
        const subs = children(m.level, pi);
        expect(subs).toHaveLength(2);
        expect(subs.map((i) => m.level.rooms[i]!.type).sort()).toEqual([
          'nh:armor_shop',
          'nh:weapon_shop',
        ]);
        for (const si of subs) {
          const s = m.level.rooms[si]!;
          expect([w(s), h(s)]).toEqual([3, 3]);
          expect(s.joined).toBe(false);
          expect(s.filled).toBeUndefined();
          const doors = doorsOf(m.level, s);
          expect(doors).toHaveLength(1);
          expect([T.door_locked, T.door_closed, T.door_open_h, T.door_open_v]).toContain(
            at(m.level, doors[0]!.x, doors[0]!.y),
          );
          // the door opens on the aisle: the parent's own floor
          const d = doors[0]!;
          const out = [
            [d.x - 1, d.y],
            [d.x + 1, d.y],
            [d.x, d.y - 1],
            [d.x, d.y + 1],
          ].filter(([x, y]) => roomHas(m.level, pi, x!, y!));
          expect(out).toHaveLength(1);
          // stocked: its keeper inside, by the door, and wares
          const keepers = things(m, s).filter((e) => e.def === SHOPKEEPER);
          expect(keepers).toHaveLength(1);
          expect(eshkOf({ state: m.state }, keepers[0]!.id)?.shoproom).toBe(si);
          expect(things(m, s).filter((e) => e.c.item).length).toBeGreaterThan(0);
        }
      }
    expect(found).toBeGreaterThan(5);
  });
});

describe('special rooms in a room with subrooms', () => {
  /** A Fake Delphi room on a new level of `seed`, and the level's state. */
  function delphi(seed: number): { m: Made; pi: number; si: number } | null {
    for (const m of levels('Fake Delphi', [5], [seed])) {
      const pi = parents(m.level)[0];
      if (pi !== undefined) return { m, pi, si: children(m.level, pi)[0]! };
    }
    return null;
  }
  const own = (level: Level, i: number, x: number, y: number): boolean => roomHas(level, i, x, y);

  test("a zoo fills the parent's own squares, not its subroom", () => {
    let done = 0;
    for (let seed = 1; seed <= 6 && done < 3; seed++) {
      const d = delphi(seed);
      if (!d) continue;
      done++;
      const { m, pi, si } = d;
      const before = new Set(Object.keys(m.state.entities));
      run(m.state, (ctx) => {
        const level = getLevel(ctx.state);
        level.rooms[pi]!.type = ZOO;
        fillZoo(ctx, level, pi, false);
      });
      const level = getLevel(m.state);
      const made = Object.values(m.state.entities).filter(
        (e) => !before.has(String(e.id)) && e.c.monster && e.c.pos?.level === level.id,
      );
      expect(made.length).toBeGreaterThan(20);
      const s = level.rooms[si]!;
      for (const e of made) {
        const pos = e.c.pos!;
        // made on the parent's own squares (they may have stepped since: not into the subroom
        // box, walls included, unless through its door)
        if (!own(level, pi, pos.x, pos.y)) expect(inBox(s, pos.x, pos.y)).toBe(true);
      }
      const inSub = made.filter((e) => inBox(s, e.c.pos!.x, e.c.pos!.y)).length;
      expect(inSub).toBeLessThanOrEqual(2);
    }
    expect(done).toBe(3);
  });

  test('a shop: keeper beside its door, stock on its own squares; a temple altar off the subroom', () => {
    let done = 0;
    // the first seeds whose parent has one door (1..8 had some until m32 step 6 moved the
    // new-game draws; now 22, 23 and 27)
    for (let seed = 1; seed <= 30 && done < 3; seed++) {
      const d = delphi(seed);
      if (!d) continue;
      const { m, pi, si } = d;
      const level0 = getLevel(m.state);
      // a single door on the parent's walls, as a random shop needs
      if (doorsOf(level0, level0.rooms[pi]!).length !== 1) continue;
      done++;
      const before = new Set(Object.keys(m.state.entities));
      run(m.state, (ctx) => {
        const level = getLevel(ctx.state);
        level.rooms[pi]!.type = 'nh:shop';
        stockRoom(ctx, level, pi, shopType('nh:shop')!);
      });
      const level = getLevel(m.state);
      const p = level.rooms[pi]!;
      const door = doorsOf(level, p)[0]!;
      const made = Object.values(m.state.entities).filter(
        (e) => !before.has(String(e.id)) && e.c.pos?.level === level.id,
      );
      const keeper = made.find((e) => e.def === SHOPKEEPER)!;
      expect(keeper).toBeDefined();
      const kp = keeper.c.pos!;
      expect(Math.abs(kp.x - door.x) + Math.abs(kp.y - door.y)).toBe(1);
      expect(own(level, pi, kp.x, kp.y)).toBe(true);
      const wares = made.filter((e) => e.c.item);
      expect(wares.length).toBeGreaterThan(10);
      for (const o of wares) {
        const op = o.c.pos!;
        expect(own(level, pi, op.x, op.y)).toBe(true);
        expect(Math.max(Math.abs(op.x - door.x), Math.abs(op.y - door.y))).toBeGreaterThan(1);
      }
      expect(level.rooms[si]!.type).toBeUndefined();
    }
    expect(done).toBeGreaterThan(0);

    // the temple's shrine: the centre is the subroom's, so somexyspace() picks the parent's own
    for (let seed = 1; seed <= 3; seed++) {
      const d = delphi(seed);
      if (!d) continue;
      const { m, pi } = d;
      let spot = { x: -1, y: -1 };
      run(m.state, (ctx) => {
        const level = getLevel(ctx.state);
        makeTemple(ctx, level, pi);
        spot = level.shrines![level.shrines!.length - 1]!;
      });
      const level = getLevel(m.state);
      expect(own(level, pi, spot.x, spot.y)).toBe(true);
    }
  });
});
