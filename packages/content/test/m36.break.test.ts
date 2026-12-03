// m36 step 1: breaking as C. Thrown glass shatters where it lands ("The mirror shatters into a
// thousand pieces!"), a mirror she breaks costs 2 Luck, a broken expensive camera may release
// the picture-painting demon, crystal plate mail cracks instead of breaking, a pyrolisk egg
// explodes when it breaks, hits a monster or is eaten; a kicked mirror breaks, a camera falling
// down the stairs breaks, a shop's mirror broken from outside is owed and angers him, a mirror
// in melee breaks. Where a draw decides (the 1% resistance, glass armor's 90%, the demon's 1 in
// 3, the to-hit rolls) the test looks for a seed with the case it needs; outcomes are asserted.
// ref: src/dothrow.c breaktest(), breakmsg(), breakobj(), hero_breaks(), breaks(),
// release_camera_demon(); src/uhitm.c hmon_hitmon_misc_obj(); src/eat.c fprefx();
// src/dokick.c ship_object()
import {
  createEngine,
  getLevel,
  getPlayer,
  inventoryOf,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Json,
  type Mod,
  type PlayerAction,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { checkSpecialRoom, eshkOf, stockShops, vanillaMod } from '../src/index';
import { mksobj } from '../src/items';
import { luckOf } from '../src/luck';
import { breaktest } from '../src/material';
import { isMigrating } from '../src/objmigrate';
import { costlySpot, shkName } from '../src/eshk';
import { addMon, setup } from './helpers';
import { ctxFor, engine, levelSetup, obj, plainKit, render } from './itemHelpers';

const ROOM = [
  '             ',
  ' ........... ',
  ' ........... ',
  ' ........... ',
  ' .....@..... ',
  ' ........... ',
  ' ........... ',
  ' ........... ',
  '             ',
];
type S = ReturnType<typeof levelSetup>;

function room(seed = 1, dex = 25): S {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  const a = getPlayer(s.state).c.attributes;
  if (a) a.dex = dex;
  return s;
}
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
const answer = (s: S, value: unknown): StepResult => {
  const p = s.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return engine.step(s.state, { type: 'answer', promptId: p.id, value: value as Json });
};
/** Throws the item east; the step's message texts. */
function throwIt(s: S, id: EntityId): string[] {
  s.mod('nh:throw', { item: id });
  return textsOf(answer(s, 'e').events);
}
const gone = (s: { state: GameState }, id: EntityId): boolean => !s.state.entities[String(id)];
/** An awake monster that never moves, with plenty of hit points. */
function foe(s: S, def: string, x: number, y: number, hp = 300): EntityId {
  const id = addMon(s.state, def, x, y, { asleep: false });
  const e = s.state.entities[String(id)]!;
  e.c.hp = { cur: hp, max: hp };
  e.c.actor!.speed = 0;
  return id;
}
/** Runs `attempt` over seeds 1..max until it returns true; fails if it never does. */
function forSomeSeed(max: number, attempt: (seed: number) => boolean): void {
  let done = false;
  for (let seed = 1; seed <= max && !done; seed++) done = attempt(seed);
  expect(done).toBe(true);
}

describe('breaktest() by object', () => {
  const count = (def: string, n = 200, o: { artifact?: string } = {}): number => {
    const s = levelSetup(ROOM, 1);
    const id = s.give(def);
    const e = s.state.entities[String(id)]!;
    if (o.artifact) e.c.item!.artifact = o.artifact as DefId;
    let k = 0;
    for (let i = 0; i < n; i++) if (breaktest(s.ctx, e)) k++;
    return k;
  };

  test('glass, potions, the camera, eggs, pies, melons and venom break (1% resist)', () => {
    for (const def of [
      'nh:mirror',
      'nh:crystal_ball',
      'nh:lenses',
      'nh:expensive_camera',
      'nh:potion_of_water',
      'nh:egg',
      'nh:cream_pie',
      'nh:melon',
      'nh:splash_of_acid_venom',
      'nh:splash_of_blinding_venom',
      'nh:wand_of_light',
    ])
      expect(count(def), def).toBeGreaterThan(185);
  });

  test('gems (even glass ones), daggers and food do not', () => {
    for (const def of ['nh:worthless_piece_of_white_glass', 'nh:ruby', 'nh:dagger', 'nh:apple'])
      expect(count(def), def).toBe(0);
  });

  test('glass armor resists 90 times in 100', () => {
    const k = count('nh:crystal_plate_mail', 400);
    expect(k).toBeGreaterThan(15);
    expect(k).toBeLessThan(70);
  });
});

describe('thrown glass breaks where it lands (throwit(), breakobj())', () => {
  test('a mirror: "... shatters into a thousand pieces!" and 2 Luck', () => {
    forSomeSeed(5, (seed) => {
      const s = room(seed);
      const m = s.carry('nh:mirror');
      const luck = luckOf(s.state);
      const out = throwIt(s, m);
      if (!gone(s, m)) return false; // the 1% that resists
      expect(out.some((t) => /^The .+ shatters into a thousand pieces!$/.test(t))).toBe(true);
      expect(luckOf(s.state)).toBe(luck - 2);
      return true;
    });
  });

  test('a crystal ball and a pair of lenses shatter too', () => {
    for (const def of ['nh:crystal_ball', 'nh:lenses'])
      forSomeSeed(5, (seed) => {
        const s = room(seed);
        const id = s.carry(def);
        const out = throwIt(s, id);
        if (!gone(s, id)) return false;
        expect(out.some((t) => t.endsWith('into a thousand pieces!'))).toBe(true);
        return true;
      });
  });

  test('an expensive camera breaks and may release the picture-painting demon', () => {
    forSomeSeed(40, (seed) => {
      const s = room(seed);
      const cam = s.carry('nh:expensive_camera');
      const out = throwIt(s, cam);
      if (!out.includes('The picture-painting demon is released!')) return false;
      expect(gone(s, cam)).toBe(true);
      const demons = Object.values(s.state.entities).filter(
        (e) => e.def === 'nh:homunculus' || e.def === 'nh:imp',
      );
      expect(demons).toHaveLength(1);
      // an uncursed camera's demon is peaceful
      expect(demons[0]?.c.monster?.peaceful).toBe(true);
      return true;
    });
  });

  test('crystal plate mail only cracks (and lands)', () => {
    forSomeSeed(60, (seed) => {
      const s = room(seed);
      const id = s.carry('nh:crystal_plate_mail');
      throwIt(s, id);
      const it = s.state.entities[String(id)]?.c.item;
      expect(it).toBeDefined(); // never broken whole by one throw
      if (!it?.erosion?.e1) return false; // it resisted 9 times in 10
      expect(it.erosion.e1).toBe(1);
      expect(it.carriedBy ?? null).toBeNull();
      return true;
    });
  });

  test('a pyrolisk egg thrown at a monster explodes around it', () => {
    forSomeSeed(10, (seed) => {
      const s = room(seed);
      const egg = s.carry('nh:egg');
      s.state.entities[String(egg)]!.c.item!.corpseOf = 'nh:pyrolisk' as DefId;
      const p = getPlayer(s.state).c.pos!;
      const mon = foe(s, 'nh:jackal', p.x + 2, p.y);
      const out = throwIt(s, egg);
      if (!out.some((t) => t.startsWith('You hit the jackal with'))) return false; // a miss
      expect(gone(s, egg)).toBe(true);
      expect(out).toContain('The jackal is caught in the fireball!');
      expect(s.state.entities[String(mon)]!.c.hp!.cur).toBeLessThan(300);
      return true;
    });
  });

  test('a pyrolisk egg landing on the floor explodes there', () => {
    forSomeSeed(5, (seed) => {
      const s = room(seed);
      const egg = s.carry('nh:egg');
      s.state.entities[String(egg)]!.c.item!.corpseOf = 'nh:pyrolisk' as DefId;
      const out = throwIt(s, egg);
      if (!gone(s, egg)) return false;
      expect(out).toContain('Splat!');
      expect(out).toContain('Boom!');
      return true;
    });
  });
});

describe('the pyrolisk egg eaten (fprefx())', () => {
  test('it explodes at her and she does not eat it', () => {
    const s = room(1);
    const egg = s.carry('nh:egg');
    s.state.entities[String(egg)]!.c.item!.corpseOf = 'nh:pyrolisk' as DefId;
    const nutrition = getPlayer(s.state).c.hunger!.nutrition;
    const hp = getPlayer(s.state).c.hp!.cur;
    const out = s.text(s.mod('nh:eat', { item: egg }));
    expect(gone(s, egg)).toBe(true);
    expect(out).toContain('You are caught in the fireball!');
    expect(getPlayer(s.state).c.hp!.cur).toBeLessThan(hp);
    expect(getPlayer(s.state).c.hunger!.nutrition).toBeLessThanOrEqual(nutrition);
    expect(s.state.pendingPrompt).toBeFalsy();
  });
});

describe('kicked, shipped and wielded (hero_breaks(), ship_object(), hmon)', () => {
  test('a kicked mirror breaks (2 Luck)', () => {
    forSomeSeed(10, (seed) => {
      const s = room(seed);
      const p = getPlayer(s.state).c.pos!;
      const m = mksobj(s.ctx, obj('nh:mirror'), {
        init: false,
        at: { level: 'dlvl1', x: p.x + 1, y: p.y },
      });
      const luck = luckOf(s.state);
      const out = s.text(s.mod('nh:kick', { dir: 'e' }));
      if (!gone(s, m)) return false;
      expect(out.some((t) => t.endsWith('shatters into a thousand pieces!'))).toBe(true);
      expect(luckOf(s.state)).toBe(luck - 2);
      return true;
    });
  });

  test('an expensive camera falling down the stairs breaks: "You hear a muffled crash."', () => {
    forSomeSeed(40, (seed) => {
      const { state } = engine.newGame({ seed });
      for (const k of Object.keys(state.entities))
        if (state.entities[k]?.c.monster && Number(k) !== state.playerId) delete state.entities[k];
      const level = getLevel(state);
      const down = level.down!;
      const hero = getPlayer(state);
      hero.c.pos = { level: level.id, x: down.x, y: down.y };
      for (const e of inventoryOf(state, state.playerId)) delete state.entities[String(e.id)];
      engine.step(state, { type: 'wait' });
      const cam = mksobj(ctxFor(state), obj('nh:expensive_camera'), {
        init: false,
        carriedBy: state.playerId,
      });
      const r = engine.step(state, {
        type: 'mod',
        action: 'nh:drop' as DefId,
        args: { item: cam } as never,
      });
      if (!textsOf(r.events).includes('You hear a muffled crash.')) return false;
      expect(state.entities[String(cam)]).toBeUndefined();
      expect(isMigrating({ state }, cam)).toBe(false);
      return true;
    });
  });

  test('a wielded mirror breaks on a monster: "You break your mirror.  That\'s bad luck!"', () => {
    forSomeSeed(20, (seed) => {
      const s = room(seed);
      const m = s.carry('nh:mirror');
      s.mod('nh:wield', { item: m });
      const p = getPlayer(s.state).c.pos!;
      foe(s, 'nh:jackal', p.x + 1, p.y);
      const luck = luckOf(s.state);
      const out = s.text(s.step({ type: 'move', dir: 'e' } as PlayerAction));
      if (!gone(s, m)) return false; // a miss, or the 1%
      expect(out.some((t) => /^You break your .+\. {2}That's bad luck!$/.test(t))).toBe(true);
      expect(luckOf(s.state)).toBe(luck - 2);
      return true;
    });
  });
});

// A shop (interior 1..5 x 1..3) with a doorway in its east wall at 6,2 onto a floor corridor.
const SHOP = ['-------      ', '|.....|      ', '|.....o......', '|.....|      ', '-------      '];
const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'brk',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'brk:run',
      labelKey: 'brk',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const shopEngine = createEngine([vanillaMod, probeMod]);
function run(state: GameState, fn: (ctx: Ctx) => void): void {
  probe.fn = fn;
  shopEngine.step(state, { type: 'mod', action: 'brk:run' as DefId });
}
const ent = (s: GameState, id: EntityId): Entity => s.entities[String(id)] as Entity;

/** The shop, its stock gone, its keeper pinned (speed 0) at 1,1, the hero in the doorway. */
function shop(seed: number) {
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
  Object.assign(shk.c.pos!, { x: 1, y: 1 });
  Object.assign(getPlayer(s.state).c.pos!, { x: 6, y: 2 });
  run(s.state, (ctx) => checkSpecialRoom(ctx, false));
  const e = eshkOf(s, shkId)!;
  return { ...s, shk, e, shkn: render(shkName(e)) };
}

describe("a shop's mirror broken from outside (breakobj(), hero_caused)", () => {
  test('kicked from the doorway: owed, he gets angry, and 2 Luck', () => {
    forSomeSeed(10, (seed) => {
      const t = shop(seed);
      let id = 0;
      run(t.state, (ctx) => {
        id = mksobj(ctx, obj('nh:mirror'), { init: false, at: { level: 'dlvl1', x: 5, y: 1 } });
      });
      let costly = false;
      run(t.state, (ctx) => {
        costly = costlySpot(ctx, 5, 1);
      });
      expect(costly).toBe(true);
      const luck = luckOf(t.state);
      const out = textsOf(
        shopEngine.step(t.state, { type: 'mod', action: 'nh:kick', args: { dir: 'nw' } }).events,
      );
      if (t.state.entities[String(id)]) return false; // the 1% that resists
      const owe = out.findIndex((m) => m.startsWith(`You owe ${t.shkn} `));
      expect(owe).toBeGreaterThanOrEqual(0);
      expect(out.indexOf(`${t.shkn} gets angry!`)).toBeGreaterThan(owe);
      expect(t.shk.c.monster?.peaceful).toBe(false);
      expect(luckOf(t.state)).toBe(luck - 2);
      return true;
    });
  });
});
