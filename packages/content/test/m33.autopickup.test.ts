// m33 step 3: autopickup and its options (pickup_types, pickup_thrown, pickup_stolen,
// dropped_nopick, pickup_burden, pile_limit), `how_lost`, the `@` toggle and mention_decor.
// Outcomes on a quiet strip of floor: the hero walks onto what lies there.
// ref: src/pickup.c pickup(), autopick(), autopick_testobj(), check_here(), describe_decor(),
// lift_object(); src/invent.c look_here(), mergable(), addinv_core0(); src/options.c
// dotogglepickup(); src/steal.c mpickobj(); src/do.c drop(); src/dothrow.c throwit()
import {
  getPlayer,
  inventoryOf,
  sortedIds,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { OPT } from '../src/opt';
import { howLost, setHowLost } from '../src/howlost';
import { prevDecor } from '../src/decorstate';
import { addToInventory, mergable, placeOnFloor, splitStack } from '../src/items';
import { mksobj } from '../src/items';
import { weightCap } from '../src/stats';
import { setUpoly } from '../src/upoly';
import { notake } from '../src/mondata';
import { checkSpecialRoom, eshkOf, stockShops } from '../src/index';
import { T } from '../src/terrain';
import { addMon, setup } from './helpers';
import { ctxFor, defs, engine, levelSetup, obj, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

/** The strip `@.....`: the hero at 0,0 with options set. */
function strip(opts: Record<string, Json> = {}, rows = ['@.....']): S {
  const s = levelSetup(rows);
  for (const [id, value] of Object.entries(opts))
    s.step({ type: 'option', id: id as DefId, value });
  return s;
}

/** A new object at x,y of the strip. */
const at = (s: S, id: string, x: number, o: { quantity?: number } = {}): EntityId =>
  s.give(id, { at: { level: 'dlvl1', x, y: 0 }, ...o });

const carried = (s: S, id: EntityId): boolean =>
  s.state.entities[String(id)]?.c.item?.carriedBy === s.state.playerId ||
  inventoryOf(s.state, s.state.playerId).some((o) => o.id === id);

const east = (s: S): StepResult => s.step({ type: 'move', dir: 'e' });

/** The ids of the carried objects of `def`. */
const carriedOf = (s: S, def: string): Entity[] =>
  inventoryOf(s.state, s.state.playerId).filter((o) => o.def === def);

describe('autopickup', () => {
  test('off (the default): she only looks', () => {
    const s = strip();
    const g = at(s, 'nh:gold_piece', 1, { quantity: 5 });
    const r = east(s);
    expect(s.msgKeys(r)).toContain('look.one');
    expect(carried(s, g)).toBe(false);
  });

  test('on, all classes: everything here is taken with no extra time, then nothing to see', () => {
    const s = strip({ [OPT.autopickup]: true });
    const apple = at(s, 'nh:apple', 1);
    at(s, 'nh:gold_piece', 1, { quantity: 5 });
    const t0 = s.state.turn;
    const r = east(s);
    expect(s.state.turn).toBe(t0 + 1); // the move only
    expect(carried(s, apple)).toBe(true);
    expect(carriedOf(s, 'nh:gold_piece')).toHaveLength(1);
    expect(s.msgKeys(r)).not.toContain('look.one');
    expect(s.msgKeys(r).filter((k) => k === 'inv.item')).toHaveLength(2);
  });

  test("pickup_types '$': gold is taken, the dagger stays and is seen", () => {
    const s = strip({ [OPT.autopickup]: true, [OPT.pickupTypes]: ['$'] });
    at(s, 'nh:gold_piece', 1, { quantity: 5 });
    const d = at(s, 'nh:dagger', 1);
    const r = east(s);
    expect(carriedOf(s, 'nh:gold_piece')).toHaveLength(1);
    expect(carried(s, d)).toBe(false);
    expect(s.msgKeys(r)).toContain('look.one');
  });

  test('pickup_thrown: her thrown dagger is taken back though weapons are not in pickup_types', () => {
    for (const thrownOpt of [true, false]) {
      const s = strip({
        [OPT.autopickup]: true,
        [OPT.pickupTypes]: ['$'],
        [OPT.pickupThrown]: thrownOpt,
      });
      const d = s.carry('nh:knife');
      s.mod('nh:throw', { item: d });
      const prompt = s.state.pendingPrompt;
      if (prompt) s.step({ type: 'answer', promptId: prompt.prompt.id, value: 'e' });
      // it lies somewhere east of her, marked as thrown
      const lying = sortedIds(s.state)
        .map((id) => s.state.entities[String(id)])
        .find((e) => e?.def === 'nh:knife' && e.c.pos);
      expect(lying).toBeDefined();
      expect(howLost(s.state, lying!.id)).toBe('thrown');
      // walk there
      const x = lying!.c.pos!.x;
      for (let i = 0; i < 6 && getPlayer(s.state).c.pos!.x < x; i++) east(s);
      expect(carried(s, lying!.id)).toBe(thrownOpt);
      // taken back, it is no longer "thrown"
      if (thrownOpt) expect(howLost(s.state, lying!.id)).toBeNull();
    }
  });

  test('dropped_nopick: what she dropped stays, unless the option is off', () => {
    for (const nopick of [true, false]) {
      const s = strip({ [OPT.autopickup]: true, [OPT.droppedNopick]: nopick });
      const a = s.carry('nh:apple');
      s.mod('nh:drop', { item: a });
      expect(howLost(s.state, a)).toBe('dropped');
      s.step({ type: 'move', dir: 'e' });
      s.step({ type: 'move', dir: 'w' });
      expect(carried(s, a)).toBe(!nopick);
    }
  });

  test('pickup_stolen: an object a monster stole and lost is taken back whatever its class', () => {
    const s = strip({ [OPT.autopickup]: true, [OPT.pickupTypes]: ['$'] });
    const d = at(s, 'nh:knife', 1);
    setHowLost(s.ctx, d, 'stolen');
    east(s);
    expect(carried(s, d)).toBe(true);
    expect(howLost(s.state, d)).toBeNull();
  });

  test('an exploding object is never taken', () => {
    const s = strip({ [OPT.autopickup]: true });
    const p = at(s, 'nh:potion_of_oil', 1);
    setHowLost(s.ctx, p, 'exploding');
    east(s);
    expect(carried(s, p)).toBe(false);
  });

  test('the `m` prefix and travel take nothing and do not look', () => {
    const s = strip({ [OPT.autopickup]: true });
    s.step({ type: 'wait' }); // see the strip: travel goes over remembered cells
    const g = at(s, 'nh:apple', 2);
    const keys = s.msgKeys(s.mod('nh:travel', { x: 4, y: 0 }));
    for (let i = 0; i < 10 && s.state.occupation; i++)
      keys.push(...s.msgKeys(s.step({ type: 'continue' })));
    expect(getPlayer(s.state).c.pos?.x).toBe(4);
    expect(carried(s, g)).toBe(false);
    expect(keys).not.toContain('look.one');
  });

  test('running stops where autopickup took something', () => {
    const s = strip({ [OPT.autopickup]: true });
    const g = at(s, 'nh:apple', 2);
    s.mod('nh:run', { dir: 'e', mode: 'rush' });
    for (let i = 0; i < 10 && s.state.occupation; i++) s.step({ type: 'continue' });
    expect(carried(s, g)).toBe(true);
    expect(getPlayer(s.state).c.pos?.x).toBe(2);
  });

  test('a form that cannot take things: "You are physically incapable of picking anything up."', () => {
    const form = defs.monsters.find((m) => notake(m));
    expect(form).toBeDefined();
    const s = strip();
    const h = getPlayer(s.state);
    setUpoly(s.state, {
      form: form!.id,
      mtimedone: 0,
      uhp: h.c.hp!,
      mfemale: true,
      macurr: { ...h.c.attributes! },
    });
    const a = at(s, 'nh:apple', 1);
    const r = east(s);
    expect(carried(s, a)).toBe(false);
    expect(s.msgKeys(r)).toEqual(expect.arrayContaining(['look.one', 'pickup.incapable']));
  });

  test('the burden question is not asked: an object that would ask it stays', () => {
    const s = strip({ [OPT.autopickup]: true, [OPT.pickupBurden]: 'unencumbered' });
    for (const o of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(o.id)];
    const cap = weightCap(s.state, defs, s.state.playerId);
    const rocks = at(s, 'nh:rock', 1, { quantity: Math.trunc(cap / 10) + 1 });
    const r = east(s);
    expect(s.state.pendingPrompt).toBeNull();
    expect(carried(s, rocks)).toBe(false);
    expect(s.msgKeys(r)).toContain('look.one');
  });
});

describe('pickup_burden (the manual pick-up)', () => {
  /** Rocks just heavy enough to make her Burdened, at her feet; her pack emptied. */
  function burdening(burden?: string) {
    const s = strip(burden ? { [OPT.pickupBurden]: burden } : {});
    for (const o of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(o.id)];
    const cap = weightCap(s.state, defs, s.state.playerId);
    const rocks = s.floor('nh:rock', { quantity: Math.trunc(cap / 10) + 1 });
    return { s, rocks, r: s.mod('nh:pickup') };
  }

  test('Stressed (the default): Burdened needs no question', () => {
    const { s, rocks, r } = burdening();
    expect(s.state.pendingPrompt).toBeNull();
    expect(carried(s, rocks)).toBe(true);
    expect(s.msgKeys(r)).toContain('inv.item');
  });

  test('Unencumbered: "You have a little trouble lifting ...  Continue?"', () => {
    const { s, rocks, r } = burdening('unencumbered');
    expect(r.prompt?.key).toBe('pickup.confirm');
    expect(render({ key: r.prompt!.key, params: r.prompt!.params ?? {} })).toMatch(
      /^You have a little trouble lifting \d+ rocks\. {2}Continue\?$/,
    );
    expect(carried(s, rocks)).toBe(false);
  });
});

describe('pile_limit', () => {
  test('2: two objects are "There are two objects here."; 0 lists any number', () => {
    const s = strip({ [OPT.pileLimit]: 2 });
    at(s, 'nh:apple', 1);
    at(s, 'nh:dagger', 1);
    expect(s.msgKeys(east(s))).toContain('look.two');
    const t = strip({ [OPT.pileLimit]: 0 });
    for (const id of ['nh:apple', 'nh:dagger', 'nh:arrow', 'nh:carrot', 'nh:orange', 'nh:pear'])
      at(t, id, 1);
    const keys = t.msgKeys(east(t));
    expect(keys).toContain('look.things');
    expect(keys.filter((k) => k === 'look.item')).toHaveLength(6);
  });

  test('1 with one object: "There is an object here."; after autopickup "another"', () => {
    const s = strip({ [OPT.pileLimit]: 1 });
    at(s, 'nh:apple', 1);
    expect(s.msgKeys(east(s))).toContain('look.an_object');
    const t = strip({ [OPT.pileLimit]: 1, [OPT.autopickup]: true, [OPT.pickupTypes]: ['$'] });
    at(t, 'nh:gold_piece', 1, { quantity: 3 });
    at(t, 'nh:apple', 1);
    expect(t.msgKeys(east(t))).toContain('look.another_object');
  });

  test('5 or more after autopickup: "There are several more objects here."', () => {
    const s = strip({ [OPT.autopickup]: true, [OPT.pickupTypes]: ['$'] });
    at(s, 'nh:gold_piece', 1, { quantity: 3 });
    for (const id of ['nh:apple', 'nh:dagger', 'nh:arrow', 'nh:carrot', 'nh:orange']) at(s, id, 1);
    expect(s.msgKeys(east(s))).toContain('look.several_more');
  });
});

describe('the `@` toggle', () => {
  test('offered on herself with the state; the messages; no time', () => {
    const s = strip({ [OPT.pickupTypes]: ['?', '$'] });
    const offer = () =>
      engine
        .query(s.state)
        .actionsFor({ kind: 'self' })
        .find((o) => o.action.type === 'mod' && o.action.action === 'nh:togglepickup');
    expect(offer()?.labelKey).toBe('action.nh:togglepickup.off');
    const t0 = s.state.turn;
    const on = s.mod('nh:togglepickup');
    expect(s.text(on)).toEqual(['Autopickup: ON, for $? objects.']);
    expect(s.state.options[OPT.autopickup]).toBe(true);
    expect(offer()?.labelKey).toBe('action.nh:togglepickup.on');
    expect(s.text(s.mod('nh:togglepickup'))).toEqual(['Autopickup: OFF.']);
    expect(s.state.turn).toBe(t0);
    s.step({ type: 'option', id: OPT.pickupTypes, value: [] });
    expect(s.text(s.mod('nh:togglepickup'))).toEqual(['Autopickup: ON, for all objects.']);
  });
});

describe('how_lost', () => {
  test('a split stack keeps it; stacks lost different ways do not merge', () => {
    const s = strip();
    const a = at(s, 'nh:arrow', 1, { quantity: 4 });
    setHowLost(s.ctx, a, 'thrown');
    const part = splitStack(s.ctx, a, 1);
    expect(howLost(s.state, part)).toBe('thrown');
    const b = at(s, 'nh:arrow', 2, { quantity: 2 });
    const ea = s.state.entities[String(a)]!;
    const eb = s.state.entities[String(b)]!;
    // a stack lost some way takes only the same; a plain one takes any (C's argument order)
    expect(mergable(defs, ea, eb, s.state)).toBe(false);
    expect(mergable(defs, eb, ea, s.state)).toBe(true);
    setHowLost(s.ctx, b, 'dropped');
    expect(mergable(defs, ea, eb, s.state)).toBe(false);
    setHowLost(s.ctx, b, 'thrown');
    expect(mergable(defs, ea, eb, s.state)).toBe(true);
    setHowLost(s.ctx, b, 'exploding');
    expect(mergable(defs, eb, eb, s.state)).toBe(false);
  });

  test('a monster picking up: thrown becomes stolen, dropped is forgotten; a pet changes nothing', () => {
    const s = strip();
    const jackal = addMon(s.state, 'nh:jackal', 3, 0);
    const t = at(s, 'nh:dagger', 3);
    const d = at(s, 'nh:apple', 3);
    setHowLost(s.ctx, t, 'thrown');
    setHowLost(s.ctx, d, 'dropped');
    addToInventory(s.ctx, jackal, t);
    addToInventory(s.ctx, jackal, d);
    expect(howLost(s.state, t)).toBe('stolen');
    expect(howLost(s.state, d)).toBeNull();
    const pet = addMon(s.state, 'nh:little_dog', 4, 0);
    s.state.entities[String(pet)]!.c.monster!.tame = 10;
    const t2 = at(s, 'nh:arrow', 4);
    setHowLost(s.ctx, t2, 'thrown');
    addToInventory(s.ctx, pet, t2);
    expect(howLost(s.state, t2)).toBe('thrown');
    // dropped by the pet, still hers to take back
    placeOnFloor(s.ctx, t2, 'dlvl1', 4, 0);
    expect(howLost(s.state, t2)).toBe('thrown');
  });
});

describe('mention_decor', () => {
  /** A strip with a fountain at 2,0 and a doorway at 4,0. */
  function decor(on: boolean) {
    const s = strip({ [OPT.mentionDecor]: on }, ['@......']);
    const level = s.state.levels['dlvl1']!;
    const put = (x: number, id: DefId): void => {
      let i = level.palette.indexOf(id);
      if (i < 0) i = level.palette.push(id) - 1;
      level.cells[x] = i;
    };
    put(2, T.fountain);
    put(4, 'nh:doorway' as DefId);
    return s;
  }

  // (the fountain's sounds may come in between: only the look lines count)
  const looks = (s: S, r: StepResult): string[] =>
    s.text(r).filter((l) => !l.startsWith('You hear'));

  test('on: "There is a fountain here." each time; floor and a doorway say nothing', () => {
    const s = decor(true);
    expect(looks(s, east(s))).toEqual([]);
    expect(looks(s, east(s))).toEqual(['There is a fountain here.']);
    expect(looks(s, east(s))).toEqual([]);
    expect(looks(s, east(s))).toEqual([]); // the doorway
    s.step({ type: 'move', dir: 'w' });
    expect(looks(s, s.step({ type: 'move', dir: 'w' }))).toEqual(['There is a fountain here.']);
  });

  test('on, with objects there: the fountain once, then the objects', () => {
    const s = decor(true);
    at(s, 'nh:apple', 2);
    east(s);
    expect(looks(s, east(s))).toEqual(['There is a fountain here.', 'You see here an apple.']);
  });

  test('off: nothing is said or remembered', () => {
    const s = decor(false);
    east(s);
    expect(looks(s, east(s))).toEqual([]);
    expect(prevDecor(s.state)).toBeNull();
  });
});

describe('autopickup in a shop', () => {
  // A shop (interior 1..5 x 1..3) with a doorway in its east wall at 6,2.
  const MAP = ['------- -----', '|.....| |...|', '|.....o.o...|', '|.....| |...|', '------- -----'];

  test('goods for sale stay; what is no charge is taken', () => {
    const s = setup(MAP, 1);
    s.level.rooms = [
      { lx: 1, ly: 1, hx: 5, hy: 3, lit: true, type: 'nh:shop' as DefId },
      { lx: 9, ly: 1, hx: 11, hy: 3, lit: true },
    ];
    const ctx = ctxFor(s.state) as unknown as Ctx;
    stockShops(ctx, s.level);
    for (const id of sortedIds(s.state)) {
      const o = s.state.entities[String(id)];
      if ((o?.c.item && o.c.pos) || o?.def.endsWith('_mimic')) delete s.state.entities[String(id)];
    }
    const shk = sortedIds(s.state).find((id) => eshkOf(s, id) !== null);
    const se = shk === undefined ? undefined : s.state.entities[String(shk)];
    if (!se?.c.actor) throw new Error('no shopkeeper');
    se.c.actor.speed = 0;
    se.c.actor.energy = 0;
    for (const o of inventoryOf(s.state, se.id))
      if (defs.object(o.def).class === 'potion') delete s.state.entities[String(o.id)];
    const hero = getPlayer(s.state);
    Object.assign(hero.c.pos!, { x: 3, y: 2 });
    checkSpecialRoom(ctx, false);
    s.engine.step(s.state, { type: 'option', id: OPT.autopickup, value: true });
    const make = (def: string, x: number): EntityId =>
      mksobj(ctx, obj(def), { init: false, at: { level: 'dlvl1', x, y: 2 } });
    const sale = make('nh:apple', 2);
    const free = make('nh:carrot', 1);
    s.state.entities[String(free)]!.c.item!.noCharge = true;
    s.engine.step(s.state, { type: 'move', dir: 'w' });
    expect(s.state.entities[String(sale)]?.c.item?.carriedBy ?? null).toBeNull();
    s.engine.step(s.state, { type: 'move', dir: 'w' });
    expect(s.state.entities[String(free)]?.c.item?.carriedBy).toBe(s.state.playerId);
  });
});
