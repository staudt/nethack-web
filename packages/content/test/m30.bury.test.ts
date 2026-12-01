// m30 step 1: buried objects. A boulder filling a pit buries what lay in it, and digging a pit
// there brings it back ("You see here a dagger."); water freezing over a potion buries it (it
// rots under the ice after rnd(250) turns unless the ice melts first, which brings it up);
// bury_an_obj()'s outcomes (a lit lamp goes out, a leash comes off, rocks and boulders merge into
// the ground, a Rider's corpse refuses, organic objects start to rot, a rotted sack's contents
// are buried in turn); a shop's goods buried cost her; magical digging buries a bear trap before
// the pit brings it up; the sink keeps a ring under it; #wizbury. Outcomes are asserted on the
// objects; where a draw decides (obj_resists(), the sink's rn2(5)) the test searches seeds.
// ref: src/dig.c bury_an_obj(), bury_objs(), unearth_objs(), rot_organic(), digactualhole(),
// dighole(), wiz_debug_cmd_bury(); src/do.c flooreffects(), dosinkring(); src/trap.c maketrap(),
// cnv_trap_obj(); src/zap.c zap_over_floor(), melt_ice()
import {
  createEngine,
  getPlayer,
  itemsAt,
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
import { checkSpecialRoom, eshkOf, stockShops, vanillaMod, wizardMod } from '../src/index';
import { BOULDER } from '../src/boulder';
import { beginBurn } from '../src/burnstate';
import { ROT_ORGANIC, buryAnObj, buryObjs, unearthObjs } from '../src/bury';
import { buriedAt, buriedLoc } from '../src/buriedstate';
import { digactualhole, dighole } from '../src/dig';
import { dosinkring } from '../src/sink';
import { shkName } from '../src/eshk';
import { coldOverLiquid, meltIce } from '../src/ice';
import { addToInventory, mksobj } from '../src/items';
import { leashMon, setLeash } from '../src/leashstate';
import { T, setTerrain } from '../src/terrain';
import { TRAP, maketrap } from '../src/trap';
import { addMon, setup } from './helpers';
import { obj, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'bu',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'bu:run',
      labelKey: 'bu',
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
const texts = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
/** Runs `fn` with a step's ctx (a probe step costs no time); the rendered messages. */
function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(engine.step(state, { type: 'mod', action: 'bu:run' as DefId }).events);
}
const act = (state: GameState, a: PlayerAction): string[] => texts(engine.step(state, a).events);
const move = (state: GameState, dir: string): string[] =>
  act(state, { type: 'move', dir } as PlayerAction);
const ent = (s: GameState, id: EntityId): Entity | undefined => s.entities[String(id)];
const make = (s: GameState, def: string, x: number, y: number, corpseOf?: string): Entity => {
  let id = 0;
  run(s, (ctx) => {
    id = mksobj(ctx, obj(def), {
      init: false,
      at: { level: 'dlvl1', x, y },
      ...(corpseOf ? { corpseOf: corpseOf as DefId } : {}),
    });
  });
  return ent(s, id) as Entity;
};
const floorDefs = (s: GameState, x: number, y: number): string[] =>
  itemsAt(engine.registry, s, 'dlvl1', x, y).map((e) => e.def);
const buriedDefs = (s: GameState, x: number, y: number): string[] =>
  buriedAt(s, 'dlvl1', x, y).map((e) => e.def);
const rotTimer = (s: GameState, id: EntityId) =>
  s.timers.find((t) => t.kind === ROT_ORGANIC && (t.data as { id?: number }).id === id);

const ROOM = ['---------', '|.......|', '|.@.....|', '|.......|', '---------'];

describe('a boulder filling a pit buries what is in it; a pit dug there unearths it', () => {
  test('pushed into the pit, the dagger is buried; digging a pit there shows it again', () => {
    const t = setup(ROOM, 1);
    make(t.state, BOULDER, 3, 2);
    const dagger = make(t.state, 'nh:dagger', 4, 2);
    t.level.traps.push({ def: TRAP.pit, x: 4, y: 2, seen: true });
    const out = move(t.state, 'e');
    expect(out).toContain('The boulder fills a pit.');
    // the dagger has no place on the map: it lies buried under the filled pit
    expect(floorDefs(t.state, 4, 2)).toEqual([]);
    expect(ent(t.state, dagger.id)?.c.pos).toBeUndefined();
    expect(buriedLoc(t.state, dagger.id)).toEqual({ level: 'dlvl1', x: 4, y: 2 });
    expect(t.level.traps).toEqual([]);
    move(t.state, 'e');
    expect(getPlayer(t.state).c.pos).toMatchObject({ x: 4, y: 2 });
    const dug = run(t.state, (ctx) => digactualhole(ctx, 4, 2, true, 'pit'));
    expect(dug).toContain('You dig a pit in the floor.');
    // "something unearthed": pickup(1) with autopickup off tells what is here
    expect(dug).toContain('You see here a dagger.');
    expect(floorDefs(t.state, 4, 2)).toEqual(['nh:dagger']);
    expect(buriedAt(t.state, 'dlvl1', 4, 2)).toEqual([]);
  });

  test('a pit dug where nothing is buried says nothing of objects', () => {
    const t = setup(ROOM, 1);
    const dug = run(t.state, (ctx) => digactualhole(ctx, 2, 2, true, 'pit'));
    expect(dug).toEqual(['You dig a pit in the floor.']);
  });

  test('a boulder pushed into a pit with several things in it buries them all', () => {
    const t = setup(ROOM, 1);
    t.level.traps.push({ def: TRAP.pit, x: 5, y: 2, seen: true });
    make(t.state, 'nh:arrow', 5, 2);
    make(t.state, 'nh:apple', 5, 2);
    make(t.state, BOULDER, 4, 2);
    move(t.state, 'e');
    move(t.state, 'e');
    expect(floorDefs(t.state, 5, 2)).toEqual([]);
    expect(buriedDefs(t.state, 5, 2).sort()).toEqual(['nh:apple', 'nh:arrow']);
  });
});

describe('freezing and melting (zap_over_floor() ZT_COLD, melt_ice())', () => {
  test('a potion in a frozen pool is buried and rots in rnd(250) turns; melting brings it up', () => {
    let timed = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const t = setup(ROOM, seed);
      setTerrain(t.level, 5, 2, T.pool);
      const potion = make(t.state, 'nh:potion_of_water', 5, 2);
      const rock = make(t.state, 'nh:rock', 5, 2);
      const out = run(t.state, (ctx) => coldOverLiquid(ctx, t.level, 5, 2));
      expect(out).toContain('The water freezes.');
      // under the ice rocks stay buried too
      expect(floorDefs(t.state, 5, 2)).toEqual([]);
      expect(buriedDefs(t.state, 5, 2).sort()).toEqual(['nh:potion_of_water', 'nh:rock']);
      const timer = rotTimer(t.state, potion.id);
      if (timer) {
        timed++;
        expect(timer.at - t.state.turn).toBeGreaterThanOrEqual(1);
        expect(timer.at - t.state.turn).toBeLessThanOrEqual(250);
      }
      expect(rotTimer(t.state, rock.id)).toBeUndefined();
      run(t.state, (ctx) => meltIce(ctx, t.level, 5, 2, null));
      expect(floorDefs(t.state, 5, 2).sort()).toEqual(['nh:potion_of_water', 'nh:rock']);
      expect(rotTimer(t.state, potion.id)).toBeUndefined();
    }
    // obj_resists(otmp, 5, 95) spares one potion in 20
    expect(timed).toBeGreaterThan(6);
  });
});

describe("bury_an_obj()'s outcomes", () => {
  test('a lit lamp goes out, a leash comes off; both are buried', () => {
    const t = setup(ROOM, 1);
    const lamp = make(t.state, 'nh:oil_lamp', 4, 2);
    lamp.c.item!.age = 500;
    run(t.state, (ctx) => beginBurn(ctx, lamp));
    expect(lamp.c.item?.lit).toBe(true);
    const leash = make(t.state, 'nh:leash', 4, 2);
    const dog = addMon(t.state, 'nh:little_dog', 5, 3, { asleep: true });
    run(t.state, (ctx) => setLeash(ctx, leash.id, dog));
    run(t.state, (ctx) => buryObjs(ctx, 4, 2));
    expect(lamp.c.item?.lit).toBeUndefined();
    expect(leashMon({ state: t.state }, leash.id)).toBeNull();
    expect(buriedDefs(t.state, 4, 2).sort()).toEqual(['nh:leash', 'nh:oil_lamp']);
  });

  test("a boulder and a rock merge into the ground; a Rider's corpse stays on the floor", () => {
    const t = setup(ROOM, 1);
    const boulder = make(t.state, BOULDER, 4, 2);
    const rock = make(t.state, 'nh:rock', 4, 2);
    const death = make(t.state, 'nh:corpse', 4, 2, 'nh:death');
    const res: string[] = [];
    run(t.state, (ctx) => {
      for (const o of [boulder, rock, death]) res.push(buryAnObj(ctx, o));
    });
    expect(res).toEqual(['gone', 'gone', 'kept']);
    expect(ent(t.state, boulder.id)).toBeUndefined();
    expect(ent(t.state, rock.id)).toBeUndefined();
    expect(floorDefs(t.state, 4, 2)).toEqual(['nh:corpse']);
    expect(buriedAt(t.state, 'dlvl1', 4, 2)).toEqual([]);
  });

  test('organic objects rot in 251..500 turns; a rotted sack leaves its dagger buried', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const t = setup(ROOM, seed);
      const sack = make(t.state, 'nh:sack', 4, 2);
      let dagger = 0;
      run(t.state, (ctx) => {
        dagger = mksobj(ctx, obj('nh:dagger'), { init: false });
        ctx.state.entities[String(dagger)]!.c.item!.containedIn = sack.id;
        buryAnObj(ctx, sack);
      });
      const timer = rotTimer(t.state, sack.id);
      if (!timer) continue; // obj_resists(otmp, 5, 95)
      expect(timer.at - t.state.turn).toBeGreaterThanOrEqual(251);
      expect(timer.at - t.state.turn).toBeLessThanOrEqual(500);
      // the contents go along, still inside
      expect(ent(t.state, dagger)?.c.item?.containedIn).toBe(sack.id);
      // the sack rots away: the dagger is buried where it lay (iron does not rot)
      timer.at = t.state.turn + 1;
      t.state.timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
      engine.step(t.state, { type: 'wait' });
      expect(ent(t.state, sack.id)).toBeUndefined();
      expect(ent(t.state, dagger)?.c.item?.containedIn).toBeUndefined();
      expect(buriedLoc(t.state, dagger)).toEqual({ level: 'dlvl1', x: 4, y: 2 });
      expect(rotTimer(t.state, dagger)).toBeUndefined();
      return;
    }
    throw new Error('no seed starts a rot');
  });

  test('a buried corpse rots away where it lies; its entry goes', () => {
    const t = setup(ROOM, 1);
    const corpse = make(t.state, 'nh:corpse', 4, 2, 'nh:newt');
    run(t.state, (ctx) => {
      ctx.schedule(1, 'nh:rot_corpse', { id: corpse.id });
      buryAnObj(ctx, corpse);
    });
    expect(buriedLoc(t.state, corpse.id)).not.toBeNull();
    engine.step(t.state, { type: 'wait' });
    expect(ent(t.state, corpse.id)).toBeUndefined();
    expect((t.state.modData['nh'] as { buried?: unknown }).buried).toBeUndefined();
  });
});

// A shop (interior 1..5 x 1..3) with a doorway in its east wall at 6,2 onto a floor corridor.
const SHOP = ['-------      ', '|.....|      ', '|.....o......', '|.....|      ', '-------      '];

describe("burying a shop's goods (bury_objs())", () => {
  test('"You owe Izchak N zorkmids for burying merchandise."; they become his for free', () => {
    const s = setup(SHOP, 1);
    s.level.rooms = [{ lx: 1, ly: 1, hx: 5, hy: 3, lit: true, type: 'nh:shop' as DefId }];
    run(s.state, (ctx) => stockShops(ctx, s.level));
    const shkId = Object.keys(s.state.entities)
      .map(Number)
      .find((id) => eshkOf(s, id) !== null)!;
    for (const o of Object.values(s.state.entities))
      if (o.c.item && (o.c.item.carriedBy === null || o.c.item.carriedBy === shkId))
        delete s.state.entities[String(o.id)];
    for (const o of Object.values(s.state.entities))
      if (o.def.endsWith('_mimic')) delete s.state.entities[String(o.id)];
    const shk = ent(s.state, shkId)!;
    shk.c.actor!.speed = 0;
    Object.assign(shk.c.pos!, { x: 1, y: 1 });
    Object.assign(getPlayer(s.state).c.pos!, { x: 3, y: 2 });
    run(s.state, (ctx) => checkSpecialRoom(ctx, false));
    const e = eshkOf(s, shkId)!;
    const dagger = make(s.state, 'nh:dagger', 4, 2);
    const out = run(s.state, (ctx) => buryObjs(ctx, 4, 2));
    const owe = out.find((m) => m.startsWith('You owe '));
    expect(owe).toMatch(
      new RegExp(`^You owe ${render(shkName(e))} \\d+ zorkmids? for burying merchandise\\.$`),
    );
    expect(e.debit).toBeGreaterThan(0);
    expect(owe).toContain(` ${e.debit} zorkmid`);
    expect(ent(s.state, dagger.id)?.c.item?.noCharge).toBe(true);
    expect(buriedLoc(s.state, dagger.id)).toEqual({ level: 'dlvl1', x: 4, y: 2 });
    // outside his shop nothing is owed
    make(s.state, 'nh:dagger', 8, 2);
    expect(run(s.state, (ctx) => buryObjs(ctx, 8, 2))).toEqual([]);
  });
});

describe('traps, liquid and sinks', () => {
  test('magical digging buries a bear trap, then the pit it digs brings it up', () => {
    const t = setup(ROOM, 1);
    t.level.traps.push({ def: TRAP.bear, x: 2, y: 2, seen: true });
    const out = run(t.state, (ctx) => dighole(ctx, true, true));
    expect(out).toContain('You dig a pit in the floor.');
    expect(out).toContain('You see here a beartrap.');
    expect(t.level.traps.map((x) => x.def)).toEqual([TRAP.pit]);
    expect(floorDefs(t.state, 2, 2)).toEqual(['nh:beartrap']);
  });

  test('a trap door made over buried objects unearths them; liquid flowing in does too', () => {
    const t = setup(ROOM, 1);
    const apple = make(t.state, 'nh:apple', 5, 3);
    const pear = make(t.state, 'nh:pear', 6, 3);
    run(t.state, (ctx) => {
      buryAnObj(ctx, apple);
      buryAnObj(ctx, pear);
    });
    expect(floorDefs(t.state, 5, 3)).toEqual([]);
    run(t.state, (ctx) => void maketrap(ctx, 'dlvl1', 5, 3, TRAP.trapdoor));
    expect(floorDefs(t.state, 5, 3)).toEqual(['nh:apple']);
    expect(rotTimer(t.state, apple.id)).toBeUndefined();
    run(t.state, (ctx) => unearthObjs(ctx, 6, 3));
    expect(floorDefs(t.state, 6, 3)).toEqual(['nh:pear']);
  });

  test('the sink keeps a ring 1 time in 5, buried under it', () => {
    let kept = 0;
    for (let seed = 1; seed <= 40 && kept === 0; seed++) {
      const t = setup(ROOM, seed);
      setTerrain(t.level, 2, 2, T.sink);
      let ring = 0;
      run(t.state, (ctx) => {
        ring = mksobj(ctx, obj('nh:ring_of_adornment'), { init: false });
        addToInventory(ctx, ctx.state.playerId, ring);
        dosinkring(ctx, ctx.state.entities[String(ring)]!);
      });
      const r = ent(t.state, ring);
      if (!r || r.c.pos) continue; // gone down the drain, or the sink backed up
      expect(r.c.item?.carriedBy).toBeNull();
      expect(buriedLoc(t.state, ring)).toEqual({ level: 'dlvl1', x: 2, y: 2 });
      kept++;
    }
    expect(kept).toBe(1);
  });
});

describe('#wizbury', () => {
  test('buries her square and the eight around it; counts what went', () => {
    const t = setup(ROOM, 1);
    const wizbury: PlayerAction = { type: 'mod', action: 'wiz:bury' as DefId };
    expect(act(t.state, wizbury)).toEqual(['No objects here or adjacent to bury.']);
    make(t.state, 'nh:dagger', 2, 2);
    make(t.state, 'nh:apple', 3, 3);
    make(t.state, 'nh:arrow', 5, 2); // not adjacent
    expect(act(t.state, wizbury)).toEqual(['2 objects buried.']);
    expect(floorDefs(t.state, 5, 2)).toEqual(['nh:arrow']);
    make(t.state, 'nh:corpse', 1, 1, 'nh:famine');
    expect(act(t.state, wizbury)).toEqual(['No objects buried.']);
    make(t.state, 'nh:dagger', 1, 2);
    expect(act(t.state, wizbury)).toEqual(['1 object buried.']);
    run(t.state, (ctx) => unearthObjs(ctx, 2, 2));
    expect(floorDefs(t.state, 2, 2)).toEqual(['nh:dagger']);
  });
});
