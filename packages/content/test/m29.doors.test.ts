// m29 step 3: monster doors and boulder breakers. Giants smash locked doors down (BUSTDOOR; a
// closed one they open), monsters with a key, the Wizard and the Riders unlock them (UNLOCKDOOR),
// a shop door a monster breaks is repaired for free; Riders, shopkeepers, priests and quest
// leaders break a boulder in their way instead of moving (m_break_boulder(), `mspec_used`).
// Outcomes on placed monsters; nothing here depends on a lucky seed.
// ref: src/mon.c mon_allowflags(), mfndpos(); src/monmove.c monhaskey(), m_can_break_boulder(),
// m_break_boulder(), m_move(), postmov(); src/priest.c move_special()
import {
  cellRules,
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
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { checkSpecialRoom, eshkOf, mongets, priestini, stockShops, vanillaMod } from '../src/index';
import { BOULDER } from '../src/boulder';
import { mksobj } from '../src/items';
import { mCanBreakBoulder, mfndpos, moveSpecial, postmovDoorDig, shkMove } from '../src/monmove';
import { mspecUsed, setMspecUsed } from '../src/mstate';
import { P, setIntrinsic } from '../src/props';
import { damageList } from '../src/shopdamage';
import { T, setTerrain, terrainIdAt } from '../src/terrain';
import { setIsWiz } from '../src/wizstate';
import { addMon, setup } from './helpers';
import { obj, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'dr',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'dr:run',
      labelKey: 'dr',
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
  return texts(engine.step(state, { type: 'mod', action: 'dr:run' }).events);
}
const wait = (state: GameState): string[] => texts(engine.step(state, { type: 'wait' }).events);
const at = (s: GameState, x: number, y: number): DefId | undefined =>
  terrainIdAt(s.levels['dlvl1']!, x, y);
const boulders = (s: GameState, x: number, y: number): number =>
  itemsAt(engine.registry, s, 'dlvl1', x, y).filter((e) => e.def === BOULDER).length;
const rocks = (s: GameState, x: number, y: number): number =>
  itemsAt(engine.registry, s, 'dlvl1', x, y)
    .filter((e) => e.def === 'nh:rock')
    .reduce((n, e) => n + (e.c.item?.quantity ?? 0), 0);
const boulderOn = (state: GameState, x: number, y: number): EntityId => {
  let id = 0;
  run(state, (ctx) => {
    id = mksobj(ctx, obj(BOULDER), { init: false, at: { level: 'dlvl1', x, y } });
  });
  return id;
};
const ent = (s: GameState, id: EntityId): Entity => s.entities[String(id)] as Entity;
const put = (s: GameState, id: EntityId, x: number, y: number): void => {
  Object.assign(ent(s, id).c.pos!, { x, y });
};
/** A hostile, awake monster of kind `def` at (x, y), sturdy enough to survive a few turns. */
function mon(s: GameState, def: string, x: number, y: number, o: { peaceful?: boolean } = {}) {
  const id = addMon(s, def, x, y, o);
  const e = ent(s, id);
  e.c.hp = { cur: 80, max: 80 };
  e.c.monster!.level = 8;
  return id;
}

// A room (interior 1..5 x 1..3) with a door in its east wall at 6,2 onto a corridor of floor.
const ROOM = ['-------     ', '|.....|     ', '|@....X.....', '|.....|     ', '-------     '];
const DOOR = { x: 6, y: 2 };

describe('mfndpos(): doors (OPENDOOR, UNLOCKDOOR, BUSTDOOR)', () => {
  test('a locked door is a move for a giant, a key holder and the Wizard, not a hill orc', () => {
    const s = setup(ROOM, 1);
    const hero = getPlayer(s.state).c.pos!;
    const door = (id: EntityId): boolean => {
      let ok = false;
      const rules = cellRules(s.level, engine.registry);
      run(s.state, (ctx) => {
        ok = mfndpos(ctx, s.level, rules, id, hero).some((c) => c.x === DOOR.x && c.y === DOOR.y);
      });
      return ok;
    };
    const orc = mon(s.state, 'nh:hill_orc', 7, 2);
    expect(door(orc)).toBe(false);
    delete s.state.entities[String(orc)];
    const giant = mon(s.state, 'nh:hill_giant', 7, 2);
    expect(door(giant)).toBe(true);
    delete s.state.entities[String(giant)];
    // a gnome lord with a skeleton key, or a credit card (monhaskey(mon, TRUE))
    for (const key of ['nh:skeleton_key', 'nh:lock_pick', 'nh:credit_card']) {
      const g = mon(s.state, 'nh:gnome_lord', 7, 2);
      expect(door(g)).toBe(false);
      run(s.state, (ctx) => mongets(ctx, g, key as DefId));
      expect(door(g)).toBe(true);
      delete s.state.entities[String(g)];
    }
    // the Wizard of Yendor (`iswiz`), without a key
    const wiz = mon(s.state, 'nh:wizard_of_yendor', 7, 2);
    expect(door(wiz)).toBe(false);
    run(s.state, (ctx) => setIsWiz(ctx, wiz));
    expect(door(wiz)).toBe(true);
    delete s.state.entities[String(wiz)];
    // a closed door: anything with hands
    setTerrain(s.level, DOOR.x, DOOR.y, T.door_closed);
    const orc2 = mon(s.state, 'nh:hill_orc', 7, 2);
    expect(door(orc2)).toBe(true);
    delete s.state.entities[String(orc2)];
  });

  test('no hands, no limbs: a jackal and a snake cannot open a closed door (nohands())', () => {
    // ref: include/mondata.h nohands(): M1_NOLIMBS has the M1_NOHANDS bit
    const s = setup(ROOM, 1);
    const hero = getPlayer(s.state).c.pos!;
    setTerrain(s.level, DOOR.x, DOOR.y, T.door_closed);
    for (const [def, opens] of [
      ['nh:hill_orc', true],
      ['nh:jackal', false],
      ['nh:snake', false],
    ] as const) {
      const id = mon(s.state, def, 7, 2);
      let ok = false;
      const rules = cellRules(s.level, engine.registry);
      run(s.state, (ctx) => {
        ok = mfndpos(ctx, s.level, rules, id, hero).some((c) => c.x === DOOR.x && c.y === DOOR.y);
      });
      expect([def, ok]).toEqual([def, opens]);
      delete s.state.entities[String(id)];
    }
  });
});

describe('postmov(): giants smash locked doors', () => {
  test('a hill giant behind a locked door smashes it down: "The hill giant smashes down a door."', () => {
    const s = setup(ROOM, 2);
    put(s.state, s.state.playerId, 2, 2);
    const giant = mon(s.state, 'nh:hill_giant', 7, 2);
    const msgs: string[] = [];
    for (let i = 0; i < 4 && at(s.state, DOOR.x, DOOR.y) === T.door_locked; i++)
      msgs.push(...wait(s.state));
    expect(at(s.state, DOOR.x, DOOR.y)).toBe(T.doorway);
    expect(ent(s.state, giant).c.pos).toMatchObject(DOOR);
    expect(msgs).toContain('The hill giant smashes down a door.');
  });

  test('a closed door it opens; blind, she hears a locked one crash open', () => {
    const s = setup(ROOM, 3);
    setTerrain(s.level, DOOR.x, DOOR.y, T.door_closed);
    put(s.state, s.state.playerId, 2, 2);
    mon(s.state, 'nh:hill_giant', 7, 2);
    const msgs: string[] = [];
    for (let i = 0; i < 4 && at(s.state, DOOR.x, DOOR.y) === T.door_closed; i++)
      msgs.push(...wait(s.state));
    expect(ctxTerrainDoor(s.state)).toBe('open');
    expect(msgs).toContain('The hill giant opens a door.');

    const b = setup(ROOM, 4);
    put(b.state, b.state.playerId, 2, 2);
    setIntrinsic(getPlayer(b.state), P.BLINDED, true);
    mon(b.state, 'nh:hill_giant', 7, 2);
    const heard: string[] = [];
    for (let i = 0; i < 4 && at(b.state, DOOR.x, DOOR.y) === T.door_locked; i++)
      heard.push(...wait(b.state));
    expect(at(b.state, DOOR.x, DOOR.y)).toBe(T.doorway);
    expect(heard).toContain('You hear a door crash open.');
  });
});

const ctxTerrainDoor = (s: GameState): string | undefined => {
  const id = at(s, DOOR.x, DOOR.y);
  return id === undefined ? undefined : engine.registry.terrain(id).door;
};

describe('postmov(): unlocking (monhaskey(), the Wizard)', () => {
  test('a gnome lord carrying a skeleton key unlocks and opens the door', () => {
    const s = setup(ROOM, 5);
    put(s.state, s.state.playerId, 2, 2);
    const g = mon(s.state, 'nh:gnome_lord', 7, 2);
    run(s.state, (ctx) => mongets(ctx, g, 'nh:skeleton_key' as DefId));
    const msgs: string[] = [];
    for (let i = 0; i < 4 && at(s.state, DOOR.x, DOOR.y) === T.door_locked; i++)
      msgs.push(...wait(s.state));
    expect(ctxTerrainDoor(s.state)).toBe('open');
    expect(msgs).toContain('The gnome lord unlocks and opens a door.');
  });

  test('the Wizard on a locked door unlocks it; a hill orc there (no key) is no buster', () => {
    const s = setup(ROOM, 6);
    const wiz = mon(s.state, 'nh:wizard_of_yendor', DOOR.x, DOOR.y);
    let out: string[] = run(s.state, (ctx) => {
      setIsWiz(ctx, wiz);
      postmovDoorDig(ctx, wiz, s.level, cellRules(s.level, engine.registry), false);
    });
    expect(ctxTerrainDoor(s.state)).toBe('open');
    expect(out).toContain('The Wizard of Yendor unlocks and opens a door.');
    // a closed door: a monster with hands opens it
    delete s.state.entities[String(wiz)];
    setTerrain(s.level, DOOR.x, DOOR.y, T.door_closed);
    const orc = mon(s.state, 'nh:hill_orc', DOOR.x, DOOR.y);
    out = run(s.state, (ctx) =>
      postmovDoorDig(ctx, orc, s.level, cellRules(s.level, engine.registry), false),
    );
    expect(ctxTerrainDoor(s.state)).toBe('open');
    expect(out).toContain('The hill orc opens a door.');
  });
});

// A shop (interior 1..5 x 1..3) with a locked door in its east wall at 6,2 onto a corridor.
const SHOP = ['-------     ', '|.....|     ', '|.....X.....', '|.....|     ', '-------     '];

/** The shop with its keeper (on his spot, 5,2) and the hero at `hero`. */
function shop(seed: number, hero: { x: number; y: number }) {
  const s = setup(SHOP, seed);
  s.level.rooms = [{ lx: 1, ly: 1, hx: 5, hy: 3, lit: true, type: 'nh:tool_shop' as DefId }];
  run(s.state, (ctx) => stockShops(ctx, s.level));
  const shkId = Object.keys(s.state.entities)
    .map(Number)
    .find((id) => eshkOf(s, id) !== null);
  if (shkId === undefined) throw new Error('no shopkeeper');
  // the stock is in the way of these tests
  for (const o of Object.values(s.state.entities))
    if (o.c.item && o.c.item.carriedBy === null) delete s.state.entities[String(o.id)];
  put(s.state, s.state.playerId, hero.x, hero.y);
  run(s.state, (ctx) => checkSpecialRoom(ctx, false));
  return { ...s, shkId };
}

describe('a monster breaks a shop door: repaired for free', () => {
  test('the smashed door goes on the repair list at no cost, and the keeper rebuilds it', () => {
    const s = shop(7, { x: 2, y: 1 });
    // the keeper stays put while the giant comes in
    const shk = ent(s.state, s.shkId);
    shk.c.actor!.speed = 0;
    const giant = mon(s.state, 'nh:hill_giant', 7, 2);
    const msgs: string[] = [];
    for (let i = 0; i < 4 && at(s.state, DOOR.x, DOOR.y) === T.door_locked; i++)
      msgs.push(...wait(s.state));
    expect(at(s.state, DOOR.x, DOOR.y)).toBe(T.doorway);
    expect(msgs).toContain('The hill giant smashes down a door.');
    expect(msgs.some((m) => m.includes('worth of damage'))).toBe(false); // not her doing
    const dam = damageList({ state: s.state }, 'dlvl1');
    expect(dam).toEqual([expect.objectContaining({ x: DOOR.x, y: DOOR.y, cost: 0 })]);
    // the giant leaves; the keeper mends the door when its time comes
    delete s.state.entities[String(giant)];
    shk.c.actor!.speed = 18;
    const later: string[] = [];
    for (let i = 0; i < 20 && at(s.state, DOOR.x, DOOR.y) !== T.door_closed; i++)
      later.push(...wait(s.state));
    expect(at(s.state, DOOR.x, DOOR.y)).toBe(T.door_closed);
    expect(later).toContain('Suddenly, the shop door reappears!');
  });
});

describe('boulder breakers (m_can_break_boulder(), m_break_boulder())', () => {
  test('a shopkeeper mutters an incantation and the boulder in his way falls apart; then waits', () => {
    const s = shop(8, { x: 1, y: 1 });
    put(s.state, s.shkId, 3, 2);
    boulderOn(s.state, 4, 2);
    const hero = getPlayer(s.state).c.pos!;
    let moved = 0;
    const out = run(s.state, (ctx) => {
      moved = shkMove(ctx, s.shkId, hero);
    });
    expect(moved).toBe(1);
    expect(ent(s.state, s.shkId).c.pos).toMatchObject({ x: 3, y: 2 }); // he did not move
    expect(out.some((m) => m.endsWith(' mutters an incantation.'))).toBe(true);
    expect(out).toContain('The boulder falls apart.');
    expect(boulders(s.state, 4, 2)).toBe(0);
    expect(rocks(s.state, 4, 2)).toBeGreaterThanOrEqual(7);
    const used = mspecUsed({ state: s.state }, s.shkId);
    expect(used).toBeGreaterThanOrEqual(10);
    expect(used).toBeLessThanOrEqual(29);
    // with mspec_used set, the next boulder stays: he goes around it
    boulderOn(s.state, 4, 2);
    let canBreak = true;
    const again = run(s.state, (ctx) => {
      canBreak = mCanBreakBoulder(ctx, ent(s.state, s.shkId));
      shkMove(ctx, s.shkId, hero);
    });
    expect(canBreak).toBe(false);
    expect(boulders(s.state, 4, 2)).toBe(1);
    expect(again.some((m) => m.includes('mutters'))).toBe(false);
    expect(ent(s.state, s.shkId).c.pos).not.toMatchObject({ x: 4, y: 2 });
  });

  test('out of earshot (4 squares) he says nothing, but she sees the boulder fall apart', () => {
    const s = shop(9, { x: 9, y: 2 });
    put(s.state, s.shkId, 3, 2);
    boulderOn(s.state, 4, 2);
    const out = run(s.state, (ctx) => {
      moveSpecial(ctx, s.shkId, getPlayer(s.state).c.pos!, {
        appr: 1,
        avoid: false,
        goal: { x: 5, y: 2 },
      });
    });
    expect(boulders(s.state, 4, 2)).toBe(0);
    expect(out.some((m) => m.includes('mutters'))).toBe(false);
    expect(mspecUsed({ state: s.state }, s.shkId)).toBeGreaterThanOrEqual(10);
  });

  test('a temple priest mutters a prayer', () => {
    const s = setup(['-------', '|.....|', '|.....|', '|.....|', '-------'], 10);
    const level = s.level;
    level.rooms = [{ lx: 1, ly: 1, hx: 5, hy: 3, lit: true, type: 'nh:temple' as DefId }];
    setTerrain(level, 3, 2, T.altar_neutral);
    level.shrines = [{ x: 3, y: 2 }];
    put(s.state, s.state.playerId, 1, 1);
    let priest: EntityId | null = null;
    run(s.state, (ctx) => {
      priest = priestini(ctx, level, 0, { x: 3, y: 2 });
    });
    if (priest === null) throw new Error('no priest');
    const p: EntityId = priest;
    put(s.state, p, 4, 3);
    boulderOn(s.state, 5, 2);
    const out = run(s.state, (ctx) => {
      expect(
        moveSpecial(ctx, p, getPlayer(s.state).c.pos!, {
          appr: 1,
          avoid: false,
          goal: { x: 5, y: 1 },
        }),
      ).toBe(1);
    });
    expect(out.some((m) => m.endsWith(' mutters a prayer.'))).toBe(true);
    expect(boulders(s.state, 5, 2)).toBe(0);
    expect(mspecUsed({ state: s.state }, p)).toBeGreaterThanOrEqual(10);
  });

  test('a Rider breaks one without a word and without waiting', () => {
    const s = setup(
      ['-'.repeat(16), `|@${'.'.repeat(13)}|`, `|${'.'.repeat(14)}|`, '-'.repeat(16)],
      11,
    );
    put(s.state, s.state.playerId, 12, 1);
    const death = mon(s.state, 'nh:death', 5, 1);
    ent(s.state, death).c.hp = { cur: 500, max: 500 };
    boulderOn(s.state, 6, 1);
    let out: string[] = [];
    for (let i = 0; i < 4 && boulders(s.state, 6, 1) > 0; i++) out = out.concat(wait(s.state));
    expect(boulders(s.state, 6, 1)).toBe(0);
    expect(rocks(s.state, 6, 1)).toBeGreaterThanOrEqual(7);
    expect(out).toContain('The boulder falls apart.');
    expect(out.some((m) => m.includes('mutters'))).toBe(false);
    expect(mspecUsed({ state: s.state }, death)).toBe(0);
  });

  test('who can: Riders, shopkeepers, priests and quest leaders (until mspec_used); not giants', () => {
    const s = setup(ROOM, 12);
    const can = (id: EntityId): boolean => {
      let ok = false;
      run(s.state, (ctx) => {
        ok = mCanBreakBoulder(ctx, ent(s.state, id));
      });
      return ok;
    };
    const famine = mon(s.state, 'nh:famine', 2, 1);
    expect(can(famine)).toBe(true);
    setMspecUsed({ state: s.state }, famine, 5);
    expect(can(famine)).toBe(true);
    // the Valkyrie's leader, the Norn
    const norn = mon(s.state, 'nh:norn', 3, 1, { peaceful: true });
    expect(can(norn)).toBe(true);
    setMspecUsed({ state: s.state }, norn, 5);
    expect(can(norn)).toBe(false);
    expect(can(mon(s.state, 'nh:hill_giant', 4, 1))).toBe(false);
    // a quest leader's boulder square is a move for it (ALLOW_ROCK)
    setMspecUsed({ state: s.state }, norn, 0);
    boulderOn(s.state, 3, 2);
    const rules = cellRules(s.level, engine.registry);
    let rock = false;
    run(s.state, (ctx) => {
      rock = mfndpos(ctx, s.level, rules, norn, getPlayer(s.state).c.pos!).some(
        (c) => c.x === 3 && c.y === 2 && c.rock === true,
      );
    });
    expect(rock).toBe(true);
  });
});
