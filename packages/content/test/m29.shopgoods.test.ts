// m29 step 4: boulders on traps; shop goods pushed, broken and scattered. A boulder pushed onto a
// teleportation trap lands elsewhere on the level, onto a level teleporter it goes to another
// level and lies at a random spot there when she arrives (object migration); a shop's boulder
// pushed out of the door is billed, then stolen; one she fractures is charged; his goods she
// breaks from outside the shop anger him, once per move; his gold blown out of the shop is a
// debt. Outcomes on placed objects and a pinned shopkeeper; where a draw decides (a level
// teleporter's 20% "no move", a potion's 1% resistance, the scatter's directions) the test looks
// for a seed with the case it needs.
// ref: src/hack.c moverock_core(), dopush(), rock_disappear_msg(); src/mkobj.c add_to_migration();
// src/dokick.c obj_delivery(); src/zap.c fracture_rock(); src/dothrow.c breakobj();
// src/explode.c scatter(); src/shk.c credit_report()
import {
  createEngine,
  getPlayer,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
  type PlayerAction,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { checkSpecialRoom, eshkOf, stockShops, vanillaMod } from '../src/index';
import { BOULDER } from '../src/boulder';
import { mkgold, mksobj } from '../src/items';
import { isMigrating, migratingObjs } from '../src/objmigrate';
import { impactDrop } from '../src/shipobj';
import { scatter } from '../src/scatter';
import { costlySpot, shkName } from '../src/eshk';
import { TRAP } from '../src/trap';
import { bhito } from '../src/zap';
import { setup } from './helpers';
import { obj, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'sg',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'sg:run',
      labelKey: 'sg',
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
const texts = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
/** Runs `fn` with a step's ctx (a probe step costs no time). */
function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(engine.step(state, { type: 'mod', action: 'sg:run' }).events);
}
const act = (state: GameState, a: PlayerAction): string[] => texts(engine.step(state, a).events);
const move = (state: GameState, dir: string): string[] =>
  act(state, { type: 'move', dir } as PlayerAction);
const ent = (s: GameState, id: EntityId): Entity => s.entities[String(id)] as Entity;
const put = (s: GameState, id: EntityId, x: number, y: number): void => {
  Object.assign(ent(s, id).c.pos!, { x, y });
};
const make = (s: GameState, def: string, x: number, y: number, level = 'dlvl1'): Entity => {
  let id = 0;
  run(s, (ctx) => {
    id = mksobj(ctx, obj(def), { init: false, at: { level, x, y } });
  });
  return ent(s, id);
};
const boulderEntities = (s: GameState, level = 'dlvl1'): Entity[] =>
  Object.values(s.entities).filter((e) => e.def === BOULDER && e.c.pos?.level === level);
const heroPos = (s: GameState) => getPlayer(s).c.pos!;
const FORCE_BOLT = { kind: 'spell', otyp: 'nh:spellbook_of_force_bolt', blessed: false } as const;

// A room (interior 1..9 x 1..3), the hero at 2,2, on a level of the usual 80 x 21 (the level
// teleporter's level is made at this size).
const ROOM = [
  '-----------',
  '|.........|',
  '|.@.......|',
  '|.........|',
  '-----------',
  ...Array.from({ length: 16 }, () => ''),
].map((r) => r.padEnd(80, ' '));

describe('a boulder pushed onto a teleporter (moverock_core() TELEP_TRAP, LEVEL_TELEP)', () => {
  test('a teleportation trap: "You push the boulder and suddenly it disappears!"; it lies elsewhere', () => {
    const s = setup(ROOM, 1);
    const b = make(s.state, BOULDER, 3, 2);
    s.level.traps.push({ def: TRAP.tele, x: 4, y: 2, seen: false });
    const out = move(s.state, 'e');
    expect(out).toContain('You push the boulder and suddenly it disappears!');
    // the hero follows onto the boulder's old square; the trap is seen
    expect(heroPos(s.state)).toMatchObject({ x: 3, y: 2 });
    expect(s.level.traps[0]?.seen).toBe(true);
    // the same boulder, somewhere else on the level
    const p = ent(s.state, b.id).c.pos;
    expect(p?.level).toBe('dlvl1');
    expect([p?.x, p?.y]).not.toEqual([3, 2]);
    expect([p?.x, p?.y]).not.toEqual([4, 2]);
    expect(boulderEntities(s.state)).toHaveLength(1);
  });

  test('a level teleporter: the boulder leaves; on her arrival there it lies at a random spot', () => {
    let done = false;
    for (let seed = 1; seed <= 10 && !done; seed++) {
      const s = setup(ROOM, seed);
      const b = make(s.state, BOULDER, 3, 2);
      b.c.item!.spe = 42; // to tell it from the boulders of the level it lands on
      s.level.traps.push({ def: TRAP.levelTele, x: 4, y: 2, seen: true });
      const out = move(s.state, 'e');
      if (boulderEntities(s.state).length === 1) {
        // 1 time in 5 the trap picks this level: no move, the boulder is pushed onto it
        expect(out).not.toContain('You push the boulder and suddenly it disappears!');
        expect(ent(s.state, b.id).c.pos).toMatchObject({ x: 4, y: 2 });
        continue;
      }
      done = true;
      expect(out).toContain('You push the boulder and suddenly it disappears!');
      // the same entity, off the map: from DL1 to DL2-4, where it waits (m35: migrating
      // objects keep their entity)
      expect(ent(s.state, b.id).c.pos).toBeUndefined();
      const waiting = ['dlvl2', 'dlvl3', 'dlvl4'].filter(
        (l) => migratingObjs({ state: s.state }, l).length > 0,
      );
      expect(waiting).toHaveLength(1);
      const to = waiting[0]!;
      expect(migratingObjs({ state: s.state }, to)).toEqual([
        expect.objectContaining({
          obj: expect.objectContaining({ id: b.id }),
          rec: expect.objectContaining({ to, via: 'random', from: 'dlvl1' }),
        }),
      ]);
      // she gets there: it lies on that level, and the record is gone
      run(s.state, (ctx) =>
        ctx.goToLevel({ dungeon: 'nh:main', dlevel: Number(to.slice(4)) }, 'random'),
      );
      expect(ent(s.state, b.id).c.pos?.level).toBe(to);
      expect(ent(s.state, b.id).c.item?.spe).toBe(42);
      expect(migratingObjs({ state: s.state }, to)).toEqual([]);
    }
    expect(done).toBe(true);
  });
});

// A shop (interior 1..5 x 1..3) with a doorway in its east wall at 6,2 onto a floor corridor.
const SHOP = ['-------      ', '|.....|      ', '|.....o......', '|.....|      ', '-------      '];

/** The shop, its stock gone, its keeper pinned (speed 0) at `shkAt`, the hero at `hero`. */
function shop(seed: number, hero: { x: number; y: number }, shkAt = { x: 1, y: 1 }) {
  const s = setup(SHOP, seed);
  s.level.rooms = [{ lx: 1, ly: 1, hx: 5, hy: 3, lit: true, type: 'nh:shop' as DefId }];
  run(s.state, (ctx) => stockShops(ctx, s.level));
  const shkId = Object.keys(s.state.entities)
    .map(Number)
    .find((id) => eshkOf(s, id) !== null);
  if (shkId === undefined) throw new Error('no shopkeeper');
  for (const o of Object.values(s.state.entities))
    if (o.c.item && (o.c.item.carriedBy === null || o.c.item.carriedBy === shkId))
      delete s.state.entities[String(o.id)];
  for (const o of Object.values(s.state.entities))
    if (o.def.endsWith('_mimic')) delete s.state.entities[String(o.id)];
  const shk = ent(s.state, shkId);
  shk.c.actor!.speed = 0;
  shk.c.actor!.energy = 0;
  put(s.state, shkId, shkAt.x, shkAt.y);
  put(s.state, s.state.playerId, hero.x, hero.y);
  run(s.state, (ctx) => checkSpecialRoom(ctx, false));
  const e = eshkOf(s, shkId)!;
  return { ...s, shkId, shk, e, shkn: render(shkName(e)) };
}

describe("a shop's boulder pushed out of the shop (dopush())", () => {
  test('to his free spot it goes on her bill; out of the door it is stolen', () => {
    const t = shop(1, { x: 3, y: 2 });
    const b = make(t.state, BOULDER, 4, 2);
    // onto his spot by the door (no longer a costly spot): on her bill
    let out = move(t.state, 'e');
    expect(out).toContain('With great effort you move the boulder.');
    expect(out.find((m) => m.startsWith('The boulder will cost you '))).toBeDefined();
    expect(ent(t.state, b.id).c.item?.unpaid).toBe(true);
    expect(t.e.bill).toHaveLength(1);
    const price = (t.e.bill[0]?.price ?? 0) * (t.e.bill[0]?.bquan ?? 0);
    expect(price).toBeGreaterThan(0);
    // into the doorway: still in his shop's walls, nothing changes
    expect(move(t.state, 'e').some((m) => m.startsWith('You owe'))).toBe(false);
    expect(ent(t.state, b.id).c.pos).toMatchObject({ x: 6, y: 2 });
    expect(t.e.bill).toHaveLength(1);
    expect(t.e.debit).toBe(0);
    // out of the shop: off the bill, owed
    out = move(t.state, 'e');
    expect(ent(t.state, b.id).c.pos).toMatchObject({ x: 7, y: 2 });
    expect(out).toContain(`You owe ${t.shkn} ${price} zorkmids for it!`);
    expect(t.e.bill).toEqual([]);
    expect(t.e.debit).toBe(price);
    expect(ent(t.state, b.id).c.item?.unpaid).toBeUndefined();
    expect(t.shk.c.monster?.peaceful).toBe(true);
  });

  test('onto a level teleporter in his shop: stolen (a debt for an unseen trap), and gone', () => {
    let done = false;
    for (let seed = 1; seed <= 10 && !done; seed++) {
      const t = shop(seed, { x: 2, y: 2 });
      make(t.state, BOULDER, 3, 2);
      t.level.traps.push({ def: TRAP.levelTele, x: 4, y: 2, seen: false });
      const out = move(t.state, 'e');
      if (boulderEntities(t.state).length === 1) continue; // the 20%: no move
      done = true;
      expect(out).toContain('You push the boulder and suddenly it disappears!');
      expect(out.some((m) => m.startsWith(`You owe ${t.shkn} `))).toBe(true);
      expect(t.e.debit).toBeGreaterThan(0);
      expect(t.shk.c.monster?.peaceful).toBe(true);
    }
    expect(done).toBe(true);
  });
});

describe("his boulder or statue fractured (fracture_rock()'s charge)", () => {
  test('force bolt: "You fracture Izchak\'s boulder." and its price is owed; he stays calm', () => {
    const t = shop(2, { x: 3, y: 2 });
    const b = make(t.state, BOULDER, 2, 2);
    const out = run(t.state, (ctx) => {
      bhito(ctx, b, FORCE_BOLT, 2, 2);
    });
    expect(out.slice(0, 3)).toEqual([
      'The boulder falls apart.',
      `You fracture ${t.shkn}'s boulder.`,
      expect.stringMatching(new RegExp(`^You owe ${t.shkn} \\d+ zorkmids? for it!$`)),
    ]);
    expect(t.e.debit).toBeGreaterThan(0);
    expect(t.shk.c.monster?.peaceful).toBe(true);
    expect(ent(t.state, b.id).def).toBe('nh:rock');
  });

  test("a monster's zap is not her doing: nothing is owed", () => {
    const t = shop(2, { x: 3, y: 2 });
    const b = make(t.state, BOULDER, 2, 2);
    const out = run(t.state, (ctx) => {
      bhito(ctx, b, FORCE_BOLT, 2, 2, false);
    });
    expect(out).toEqual(['The boulder falls apart.']);
    expect(t.e.debit).toBe(0);
  });
});

describe('his goods she breaks from outside the shop (breakobj(), hero_caused)', () => {
  test('a potion kicked from the doorway breaks: owed, and he gets angry', () => {
    let done = false;
    for (let seed = 1; seed <= 10 && !done; seed++) {
      const t = shop(seed, { x: 6, y: 2 });
      const p = make(t.state, 'nh:potion_of_water', 5, 1);
      let costly = false;
      run(t.state, (ctx) => {
        costly = costlySpot(ctx, 5, 1);
      });
      expect(costly).toBe(true);
      const out = act(t.state, { type: 'mod', action: 'nh:kick', args: { dir: 'nw' } });
      if (t.state.entities[String(p.id)]) continue; // the 1% that resists
      done = true;
      const owe = out.findIndex((m) => m.startsWith(`You owe ${t.shkn} `));
      const angry = out.indexOf(`${t.shkn} gets angry!`);
      expect(owe).toBeGreaterThanOrEqual(0);
      expect(angry).toBeGreaterThan(owe);
      expect(t.shk.c.monster?.peaceful).toBe(false);
      expect(t.e.robbed).toBeGreaterThan(0);
    }
    expect(done).toBe(true);
  });

  test('two of his potions broken in one move: angry once, the second charged as robbery', () => {
    let done = false;
    for (let seed = 1; seed <= 10 && !done; seed++) {
      const t = shop(seed, { x: 6, y: 2 });
      const p1 = make(t.state, 'nh:potion_of_water', 5, 1);
      const p2 = make(t.state, 'nh:potion_of_booze', 4, 1);
      let broke = 0;
      const out = run(t.state, (ctx) => {
        for (const p of [p1, p2]) {
          const at = p.c.pos!;
          bhito(ctx, p, FORCE_BOLT, at.x, at.y);
          if (!ctx.state.entities[String(p.id)]) broke++;
        }
      });
      if (broke < 2) continue; // each resists 1 time in 100
      done = true;
      expect(out.filter((m) => m === `${t.shkn} gets angry!`)).toHaveLength(1);
      expect(out.filter((m) => m.includes('is furious'))).toEqual([]);
      expect(out.filter((m) => m.startsWith(`You owe ${t.shkn} `))).toHaveLength(2);
      expect(t.shk.c.monster?.peaceful).toBe(false);
      // the first potion's debt went to robbed with the anger, the second was robbery
      expect(t.e.debit).toBe(0);
      expect(t.e.robbed).toBeGreaterThan(0);
    }
    expect(done).toBe(true);
  });

  test('broken from inside his shop: owed, and he stays calm', () => {
    let done = false;
    for (let seed = 1; seed <= 10 && !done; seed++) {
      const t = shop(seed, { x: 3, y: 2 });
      const p = make(t.state, 'nh:potion_of_water', 2, 2);
      const out = run(t.state, (ctx) => void bhito(ctx, p, FORCE_BOLT, 2, 2));
      if (t.state.entities[String(p.id)]) continue; // the 1% that resists
      done = true;
      expect(out.some((m) => m.startsWith(`You owe ${t.shkn} `))).toBe(true);
      expect(t.shk.c.monster?.peaceful).toBe(true);
      expect(t.e.debit).toBeGreaterThan(0);
    }
    expect(done).toBe(true);
  });
});

describe("his gold blown out of the shop (scatter()'s shop lines, credit_report())", () => {
  test('the gold that lands off his floor is her debt: "Your debt has increased by N zorkmids."', () => {
    let done = false;
    for (let seed = 1; seed <= 20 && !done; seed++) {
      const t = shop(seed, { x: 2, y: 2 });
      run(t.state, (ctx) => void mkgold(ctx, 60, { level: 'dlvl1', x: 4, y: 2 }));
      let outside = 0;
      const out = run(t.state, (ctx) => {
        scatter(ctx, 4, 2, 6, {});
        for (const e of Object.values(ctx.state.entities))
          if (e.def === 'nh:gold_piece' && e.c.pos && !costlySpot(ctx, e.c.pos.x, e.c.pos.y))
            outside += e.c.item?.quantity ?? 0;
      });
      if (outside === 0) continue;
      done = true;
      expect(t.e.debit).toBe(outside);
      expect(t.e.loan).toBe(outside);
      expect(out).toContain(
        `Your debt has increased by ${outside} zorkmid${outside === 1 ? '' : 's'}.`,
      );
    }
    expect(done).toBe(true);
  });
});

// m35 step 5: shop goods falling through a hole in the shop floor are stolen (ship_object(),
// impact_drop()). ref: src/dokick.c ship_object(), impact_drop()
describe('shop goods falling through a hole (m35)', () => {
  test('knocked down by an impact: "You owe Izchak N zorkmids for goods lost."', () => {
    let done = false;
    for (let seed = 1; seed <= 20 && !done; seed++) {
      const t = shop(seed, { x: 2, y: 2 });
      t.level.traps.push({ def: TRAP.hole, x: 3, y: 2, seen: true });
      const goods = ['nh:dagger', 'nh:arrow', 'nh:apple'].map((d) => make(t.state, d, 3, 2));
      const out = run(t.state, (ctx) => impactDrop(ctx, null, 3, 2));
      const fell = goods.filter((g) => isMigrating({ state: t.state }, g.id));
      if (fell.length === 0) continue;
      done = true;
      expect(t.e.debit).toBeGreaterThan(0);
      expect(out).toContain(`You owe ${t.shkn} ${t.e.debit} zorkmids for goods lost.`);
      for (const g of fell) expect(ent(t.state, g.id).c.pos).toBeUndefined();
      expect(t.shk.c.monster?.peaceful).toBe(true);
    }
    expect(done).toBe(true);
  });

  test('a shop dagger kicked down the hole is owed for', () => {
    let done = false;
    for (let seed = 1; seed <= 40 && !done; seed++) {
      const t = shop(seed, { x: 2, y: 2 });
      t.level.traps.push({ def: TRAP.hole, x: 4, y: 2, seen: true });
      const dagger = make(t.state, 'nh:dagger', 3, 2);
      const out = act(t.state, { type: 'mod', action: 'nh:kick' as DefId, args: { dir: 'e' } });
      if (!isMigrating({ state: t.state }, dagger.id)) continue;
      done = true;
      expect(out).toContain('The dagger falls through the hole.');
      expect(out.some((m) => m.startsWith(`You owe ${t.shkn} `))).toBe(true);
      expect(t.e.debit).toBeGreaterThan(0);
    }
    expect(done).toBe(true);
  });
});
