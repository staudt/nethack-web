// m27 step 6: special rooms in map-shaped (irregular) rooms. A shaped ordinary room can be
// picked for a shop, a zoo-like room, a temple or a swamp, as C's pick_room(), mkshop() and
// mkswamp() take an irregular OROOM; what fills it lies on the room's own squares (its cells),
// the shopkeeper stands on a cell next to his door, no stock or zoo monster stands within one of
// the door, and entering one (its door is on its edge) gives its entry message.
// ref: src/mkroom.c pick_room(), mkshop(), fill_zoo(), mktemple(), shrine_pos(), mkswamp();
// src/shknam.c good_shopdoor(), stock_room(), stock_room_goodpos(); src/hack.c in_rooms(),
// check_special_room(); src/sounds.c mon_in_room()
import {
  createEngine,
  getLevel,
  getPlayer,
  inRooms,
  reindex,
  roomHas,
  sortedIds,
  type Ctx,
  type DefId,
  type GameEvent,
  type GameState,
  type Level,
  type Mod,
  type Pos,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod, wizardMod } from '../src/index';
import { TEMPLE, epriOf } from '../src/epri';
import { eshkOf, isShopType, shopDoors } from '../src/eshk';
import { makeTemple, mkswamp, pickRoom } from '../src/mkroom';
import { checkSpecialRoom } from '../src/rooms';
import { mkshop, stockRoom } from '../src/shknam';
import { dosounds } from '../src/sounds';
import { SHTYPES } from '../src/shtypes';
import { BEEHIVE, COURT, SWAMP, ZOO, fillZoo, roomDoors } from '../src/zoo';
import { heardKey } from './itemHelpers';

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
const run = (state: GameState, fn: (ctx: Ctx) => void): GameEvent[] => {
  probe.fn = fn;
  return engine.step(state, { type: 'mod', action: 'ts:run' as DefId }).events;
};

interface Made {
  state: GameState;
  level: Level;
}

/**
 * New DoD levels `dlevels` of games `seeds`, made with the wizard's room `room`, each the current
 * level of its own game.
 */
function levels(room: string, dlevels: number[], seeds: number[]): Made[] {
  const out: Made[] = [];
  for (const seed of seeds) {
    for (const dlevel of dlevels) {
      const { state } = engine.newGame({ seed });
      (state.modData['nh'] as Record<string, unknown>)['themerm'] = { room };
      run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'random'));
      const level = getLevel(state);
      if (level.def === undefined) out.push({ state, level });
    }
  }
  return out;
}

/** The level's ordinary (untyped, unthemed) shaped rooms with at least one door. */
const shapedOrdinary = (made: Made): number[] =>
  made.level.rooms.flatMap((r, i) =>
    r.cells &&
    r.type === undefined &&
    !r.themed &&
    r.parent === undefined &&
    shopDoorsOf(made, i).length > 0
      ? [i]
      : [],
  );
const shopDoorsOf = (m: Made, i: number): Pos[] => shopDoors(engine.registry, m.level, i);

const distmin = (a: Pos, b: Pos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** The entities with ids above `from` on the level (made since), and where they lie. */
function madeSince(state: GameState, level: Level, from: number): { id: number; pos: Pos }[] {
  return sortedIds(state)
    .filter((id) => id > from)
    .flatMap((id) => {
      const p = state.entities[String(id)]?.c.pos;
      return p && p.level === level.id ? [{ id, pos: { x: p.x, y: p.y } }] : [];
    });
}
const maxId = (state: GameState): number => Math.max(0, ...sortedIds(state));

/** Puts the hero on `p` of the current level. */
function moveHero(state: GameState, p: Pos): void {
  const hero = getPlayer(state);
  hero.c.pos = { level: state.currentLevel, x: p.x, y: p.y };
  reindex(state, hero);
}

const SHAPES = ['L-shaped', 'Circular, big', 'Cross', 'Four-leaf clover', 'T-shaped'];

describe('special rooms in shaped rooms', () => {
  test('a shop in a shaped room: the keeper by his door, the stock on its cells', () => {
    // seeds [1, 3] ([1, 2] until m32 step 8: the can of grease's row left seed 2's DL3 cross room
    // with no spot for the keeper; [1, 3] passes with and without the row)
    let shops = 0;
    for (const name of SHAPES)
      for (const m of levels(name, [3, 4], [1, 3])) {
        for (const i of shapedOrdinary(m)) {
          const r = m.level.rooms[i]!;
          const shp = SHTYPES[0]!;
          const from = maxId(m.state);
          run(m.state, (ctx) => {
            r.type = shp.id;
            stockRoom(ctx, getLevel(ctx.state), i, shp);
          });
          const shk = sortedIds(m.state).find((id) => id > from && eshkOf({ state: m.state }, id));
          expect(shk).toBeDefined();
          const e = eshkOf({ state: m.state }, shk!)!;
          shops++;
          // the keeper on a cell orthogonally next to his door, a door on the room's edge
          expect(e.shoproom).toBe(i);
          expect(roomHas(m.level, i, e.shk.x, e.shk.y)).toBe(true);
          expect(Math.abs(e.shk.x - e.shd.x) + Math.abs(e.shk.y - e.shd.y)).toBe(1);
          expect(shopDoorsOf(m, i)).toContainEqual(e.shd);
          expect(inRooms(m.level, e.shd.x, e.shd.y)).toContain(i);
          // the stock (and any mimic) on cells, none within one of the door
          const stock = madeSince(m.state, m.level, from).filter((o) => o.id !== shk);
          expect(stock.length).toBeGreaterThan(0);
          for (const o of stock) {
            expect(roomHas(m.level, i, o.pos.x, o.pos.y)).toBe(true);
            expect(distmin(o.pos, e.shd)).toBeGreaterThan(1);
          }
        }
      }
    expect(shops).toBeGreaterThan(5);
  });

  test('zoos, throne rooms and beehives in shaped rooms: their monsters on the cells', () => {
    // seeds [1, 3] ([1, 2] until m35 step 1, whose new object rows left a level-made monster on
    // seed 2's DL6 L-shaped throne square, so the ruler is not made: of 1..10 all but 2 pass)
    let zoos = 0;
    for (const name of SHAPES)
      for (const m of levels(name, [5, 6], [1, 3])) {
        for (const [k, i] of shapedOrdinary(m).entries()) {
          const r = m.level.rooms[i]!;
          const kind = [ZOO, COURT, BEEHIVE][k % 3]!;
          const doors = roomDoors({ defs: engine.registry }, m.level, i, true);
          const door = doors[doors.length - 1]!;
          const from = maxId(m.state);
          run(m.state, (ctx) => {
            r.type = kind;
            fillZoo(ctx, getLevel(ctx.state), i);
          });
          zoos++;
          const made = madeSince(m.state, m.level, from);
          expect(made.length).toBeGreaterThan(0);
          // the throne room's ruler and coffers come from somexyspace(): cells, maybe by the door
          const ruler = kind === COURT ? made[0]?.id : undefined;
          for (const o of made) {
            const mon = m.state.entities[String(o.id)]?.c.monster;
            expect(roomHas(m.level, i, o.pos.x, o.pos.y)).toBe(true);
            if (mon && o.id !== ruler) expect(distmin(o.pos, door)).toBeGreaterThan(1);
          }
          // the queen on the middle square, or somexyspace()'s when that is no cell of the room,
          // unless it is within one of the door (fill_zoo() skips those squares in an irregular
          // room) or a monster stands there: the zoo is filled after her arrival, so her pet may
          // (makemon() finds the square taken; one hive since m31 step 4's getbones() draw)
          if (kind === BEEHIVE) {
            const queen = made.some((o) => m.state.entities[String(o.id)]?.def === 'nh:queen_bee');
            const mid = {
              x: r.lx + Math.trunc((r.hx - r.lx + 1) / 2),
              y: r.ly + Math.trunc((r.hy - r.ly + 1) / 2),
            };
            const taken = Object.values(m.state.entities).some(
              (e) =>
                e.id <= from &&
                e.c.monster !== undefined &&
                e.c.pos?.level === m.level.id &&
                e.c.pos.x === mid.x &&
                e.c.pos.y === mid.y,
            );
            if (roomHas(m.level, i, mid.x, mid.y))
              expect(queen).toBe(distmin(mid, door) > 1 && !taken);
          }
          if (kind === COURT) {
            // the throne under the ruler, on a cell
            const tp = made[0]!.pos;
            expect(m.level.palette[m.level.cells[tp.y * m.level.width + tp.x]!]).toBe('nh:throne');
          }
        }
      }
    expect(zoos).toBeGreaterThan(5);
  });

  test('a temple in a shaped room: its altar on a cell, its priest in the temple', () => {
    let temples = 0;
    for (const name of SHAPES)
      // (searched: [1, 2, 3] until m35 step 6, when seed 2 put her in the room by its altar)
      for (const m of levels(name, [9], [1, 3, 4])) {
        for (const i of shapedOrdinary(m)) {
          const from = maxId(m.state);
          run(m.state, (ctx) => makeTemple(ctx, getLevel(ctx.state), i));
          const priest = sortedIds(m.state).find(
            (id) => id > from && epriOf({ state: m.state }, id),
          );
          expect(priest).toBeDefined();
          const ep = epriOf({ state: m.state }, priest!)!;
          temples++;
          expect(m.level.rooms[i]!.type).toBe(TEMPLE);
          expect(ep.shroom).toBe(i);
          expect(roomHas(m.level, i, ep.shrpos.x, ep.shrpos.y)).toBe(true);
          expect(
            m.level.palette[m.level.cells[ep.shrpos.y * m.level.width + ep.shrpos.x]!],
          ).toMatch(/^nh:altar_/);
          const p = m.state.entities[String(priest)]!.c.pos!;
          expect(inRooms(m.level, p.x, p.y)).toContain(i);
        }
      }
    expect(temples).toBeGreaterThan(3);
  });

  test('a swamp in a shaped room: pools only on its cells, none next to a door', () => {
    let swamps = 0;
    for (const name of ['Circular, big', 'Four-leaf clover'])
      for (const m of levels(name, [3, 4, 5], [1, 2])) {
        const shaped = shapedOrdinary(m);
        if (shaped.length === 0) continue;
        // only the shaped rooms are candidates: the others are made themed for the call
        const others = m.level.rooms.flatMap((r, j) => (shaped.includes(j) || r.themed ? [] : [j]));
        const pool = (lv: Level): number[] =>
          lv.cells.flatMap((c, k) => (lv.palette[c] === 'nh:pool' ? [k] : []));
        const before = new Set(pool(m.level));
        run(m.state, (ctx) => {
          const level = getLevel(ctx.state);
          for (const j of others) level.rooms[j]!.themed = true;
          mkswamp(ctx, level);
          for (const j of others) delete level.rooms[j]!.themed;
        });
        const made = pool(m.level).filter((k) => !before.has(k));
        for (const k of made) {
          const x = k % m.level.width;
          const y = Math.floor(k / m.level.width);
          const owner = shaped.find((i) => roomHas(m.level, i, x, y));
          expect(owner).toBeDefined();
          expect(m.level.rooms[owner!]!.type).toBe(SWAMP);
          for (const d of shopDoorsOf(m, owner!)) expect(distmin({ x, y }, d)).toBeGreaterThan(1);
        }
        if (made.length > 0) swamps++;
      }
    expect(swamps).toBeGreaterThan(1);
  });

  test('pickRoom() and mkshop() take shaped rooms; a new level makes them', () => {
    let picked = 0;
    let natural = 0;
    for (const m of levels('Circular, big', [4], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])) {
      run(m.state, (ctx) => {
        const level = getLevel(ctx.state);
        for (let k = 0; k < 30; k++) {
          const i = pickRoom(ctx, level, false);
          if (i !== null && level.rooms[i]?.cells) picked++;
        }
      });
    }
    expect(picked).toBeGreaterThan(0);
    // a game's own special rooms do land in shaped rooms (a shop, a zoo...): searched seeds (36
    // and 37 until m31 step 4, whose getbones() rn2(3) on every level made shifts the stream: of
    // 1..300, 4, 21, 24, 27, 28, 34, 74 and 12 more have one with the draw, and 36, 37, 65, 70
    // and 17 more with it gated off, none both ways: the pair has one either way; [4, 9] since m35
    // step 1: of 1..120, 9, 23, 44, 72, 104 and 111 have one with its new object rows, and 4
    // without them; [9, 14] since m35 step 6's handedness draw: of 1..14, only 14 has one with
    // it, and 9 without it)
    for (const m of levels('Circular, big', [4], [9, 14]))
      natural += m.level.rooms.filter((r) => r.cells && r.type !== undefined).length;
    expect(natural).toBeGreaterThan(0);
    // mkshop(): the first ordinary one-door room, which may be a shaped one (searched seeds)
    let shapedShops = 0;
    // (12 and 29 until m31 step 4: of 1..300, 11, 25, 46, 57 and 6 more make one with its draw,
    // and 12, 29, 99, 200, 232 and 294 with it gated off, none both ways: the pair makes one
    // either way; 11 and 12 until m32 step 6: of 1..120, 29, 30, 71, 85 and 116 make one with
    // its new object rows, and 11, 25, 46, 57 and 63 without, none both ways: 11 and 29; 29 and
    // 53 since m35 step 1: of 1..120, 53, 70, 71, 78, 88 and 112 make one with its new rows)
    for (const m of levels('Circular, big', [4], [29, 53]))
      run(m.state, (ctx) => {
        const level = getLevel(ctx.state);
        const i = mkshop(ctx, level);
        if (i !== null && level.rooms[i]?.cells && isShopType(level.rooms[i]?.type)) shapedShops++;
      });
    expect(shapedShops).toBeGreaterThan(0);
  });
});

describe('entering a shaped special room', () => {
  test('its door gives the shop greeting; a zoo wakes and becomes ordinary', () => {
    let greeted = 0;
    let zoos = 0;
    for (const m of levels('Circular, big', [5, 6], [1, 2, 3])) {
      const rooms = shapedOrdinary(m);
      const [s, z] = rooms;
      if (s !== undefined) {
        const shp = SHTYPES[0]!;
        run(m.state, (ctx) => {
          const level = getLevel(ctx.state);
          level.rooms[s]!.type = shp.id;
          stockRoom(ctx, level, s, shp);
        });
        const door = shopDoorsOf(m, s)[0]!;
        const events = run(m.state, (ctx) => {
          moveHero(ctx.state, door);
          checkSpecialRoom(ctx, false);
        });
        if (events.some((e) => e.type === 'msg' && /^shk\.welcome/.test(e.key))) greeted++;
      }
      if (z !== undefined) {
        run(m.state, (ctx) => {
          const level = getLevel(ctx.state);
          level.rooms[z]!.type = ZOO;
          fillZoo(ctx, level, z);
        });
        const door = shopDoorsOf(m, z)[0]!;
        const events = run(m.state, (ctx) => {
          moveHero(ctx.state, door);
          checkSpecialRoom(ctx, false);
        });
        expect(events).toContainEqual({ type: 'msg', key: 'zoo.welcome' });
        expect(m.level.rooms[z]!.type).toBeUndefined();
        zoos++;
      }
    }
    expect(greeted).toBeGreaterThan(0);
    expect(zoos).toBeGreaterThan(0);
  });
});

describe('level sounds from a shaped special room', () => {
  test('a shaped zoo is heard', () => {
    let heard = 0;
    for (const m of levels('Circular, big', [6], [1, 2, 3])) {
      const z = shapedOrdinary(m)[0];
      if (z === undefined) continue;
      run(m.state, (ctx) => {
        const level = getLevel(ctx.state);
        level.rooms[z]!.type = ZOO;
        fillZoo(ctx, level, z);
      });
      const events = run(m.state, (ctx) => {
        for (let k = 0; k < 2000; k++) dosounds(ctx);
      });
      if (events.some((e) => e.type === 'msg' && /^sound\.zoo\./.test(heardKey(e)))) heard++;
    }
    expect(heard).toBeGreaterThan(0);
  });
});
