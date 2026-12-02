// m32 step 6: the amulets of guarding and flying, the bag of tricks and the ice box. Guarding:
// AC and MC 2 better, worn by monsters after life saving and reflection. Flying: "You are now in
// flight.", over water, "You land."/"You stop flying." as it comes off. The bag of tricks:
// applied it makes monsters with its charges, looted it bites. The ice box: what is inside does
// not rot until it comes out; a random one holds corpses. Outcome tests over seed searches.
// ref: src/do_wear.c Amulet_on(), Amulet_off(), find_ac(); src/worn.c find_mac(),
// m_dowear_type(); src/mhitu.c magic_negation(); src/makemon.c bagotricks(); src/pickup.c
// do_loot_cont(), in_container(), out_container(), removed_from_icebox(), mbag_explodes();
// src/mkobj.c mkbox_cnts(); src/read.c recharge(); src/objnam.c spellings[], o_ranges[]
import {
  getPlayer,
  inventoryOf,
  type Ctx,
  type DefId,
  type EntityId,
  type GameEvent,
  type GameState,
  type Json,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { bagotricks } from '../src/bagtricks';
import { startCorpseTimeout } from '../src/corpses';
import { findAc, findMac } from '../src/stats';
import { flying } from '../src/trapstate';
import { magicNegation } from '../src/mhitu';
import { mDoWear } from '../src/mongear';
import { P, setIntrinsic } from '../src/props';
import { searchesForItem } from '../src/musestate';
import { mkboxCnts, mksobjFull } from '../src/mkobj';
import { isKnown } from '../src/o_init';
import { readobjnam, wishNames } from '../src/objnam_read';
import { recharge } from '../src/seffect';
import { T, setTerrain } from '../src/terrain';
import { uinwater } from '../src/uwater';
import { messagesEn } from '../src/messages.en';
import { addMon } from './helpers';
import { ctxFor, defs, engine, itemOf, levelSetup, obj, plainKit, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

/** Amulets known by name (no shuffled appearance); the kit plain. */
function make(rows?: string[], seed = 1): S {
  const s = levelSetup(rows, seed);
  plainKit(s.state);
  for (const d of defs.objects) if (d.class === 'amulet') delete s.state.appearances[d.id];
  s.state.discovered = s.state.discovered.filter(
    (d) => d !== 'nh:amulet_of_guarding' && d !== 'nh:amulet_of_flying',
  );
  return s;
}
const hero = (s: S) => getPlayer(s.state);
const ent = (state: GameState, id: EntityId) => state.entities[String(id)];
const msgs = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) =>
    e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
  );
const answer = (s: S, value: unknown): StepResult => {
  const p = s.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return engine.step(s.state, { type: 'answer', promptId: p.id, value: value as never });
};
const offersFor = (s: S, target: Parameters<ReturnType<typeof engine.query>['actionsFor']>[0]) =>
  engine
    .query(s.state)
    .actionsFor(target)
    .map((o) => (o.action.type === 'mod' ? o.action.action : o.action.type));
/** A Ctx for the direct calls (events collected in `events`). */
function tctx(state: GameState): Ctx & { events: GameEvent[] } {
  return Object.assign(ctxFor(state), {
    interrupt: () => undefined,
    endGame: () => undefined,
  }) as unknown as Ctx & { events: GameEvent[] };
}
/** A Ctx whose schedule() puts the timer in the state as the engine's does. */
function timerCtx(state: GameState): Ctx & { events: GameEvent[] } {
  return Object.assign(tctx(state), {
    schedule(delay: number, kind: string, data: Json) {
      const t = { at: state.turn + delay, seq: state.seq++, kind: kind as DefId, data };
      const i = state.timers.findIndex((o) => o.at > t.at);
      state.timers.splice(i === -1 ? state.timers.length : i, 0, t);
    },
  });
}
const timersOf = (state: GameState, id: EntityId): string[] =>
  state.timers.filter((t) => (t.data as { id?: number } | null)?.id === id).map((t) => t.kind);
/** A hostile awake monster with 20 hit points. */
function mon(state: GameState, x: number, y: number, def = 'nh:hill_orc'): EntityId {
  const id = addMon(state, def, x, y, { asleep: false, energy: 12 });
  const e = ent(state, id)!;
  e.c.hp = { cur: 20, max: 20 };
  e.c.monster!.level = 1;
  return id;
}
/** Gives the monster an uncursed object (worn when `worn`). */
function monGive(state: GameState, owner: EntityId, otyp: string, worn = false): EntityId {
  const id = mksobjFull(ctxFor(state), obj(otyp), { init: false, carriedBy: owner });
  itemOf(state, id).buc = 'uncursed';
  if (worn) itemOf(state, id).equipped = 'amulet';
  return id;
}

describe('the amulet of guarding', () => {
  test('worn, her AC and MC are 2 better; it is discovered; off, they are back', () => {
    const s = make();
    const ac0 = findAc(s.state, defs, s.state.playerId);
    const ctx = tctx(s.state);
    const mc0 = magicNegation(ctx);
    const a = s.carry('nh:amulet_of_guarding');
    const r = s.mod('nh:puton', { item: a });
    expect(s.text(r).join(' ')).toMatch(/amulet of guarding \(being worn\)/);
    expect(isKnown(s.state, defs, 'nh:amulet_of_guarding')).toBe(true);
    expect(findAc(s.state, defs, s.state.playerId)).toBe(ac0 - 2);
    // extrinsic Protection: +2 MC for the amulet (at most 3)
    expect(magicNegation(ctx)).toBe(Math.min(mc0 + 2, 3));
    s.mod('nh:remove', { item: a });
    expect(findAc(s.state, defs, s.state.playerId)).toBe(ac0);
    expect(magicNegation(ctx)).toBe(mc0);
  });

  test("a monster's worn one: AC 2 better and MC 2", () => {
    const s = make(['.........', '.@.......', '.........']);
    const id = mon(s.state, 5, 1);
    const ac0 = findMac(s.state, defs, id);
    const ctx = tctx(s.state);
    expect(magicNegation(ctx, id)).toBe(0);
    monGive(s.state, id, 'nh:amulet_of_guarding', true);
    expect(findMac(s.state, defs, id)).toBe(ac0 - 2);
    expect(magicNegation(ctx, id)).toBe(2);
  });

  test('monsters want it and wear it, but life saving or reflection first', () => {
    const s = make(['.........', '.@.......', '.........']);
    const ctx = tctx(s.state);
    const id = mon(s.state, 5, 1);
    const g = monGive(s.state, id, 'nh:amulet_of_guarding');
    expect(searchesForItem(ctx, ent(s.state, id)!, ent(s.state, g)!)).toBe(true);
    expect(mDoWear(ctx, id, false)).toBe(true);
    expect(itemOf(s.state, g).equipped).toBe('amulet');
    // another amulet of guarding is no better
    const g2 = monGive(s.state, id, 'nh:amulet_of_guarding');
    expect(mDoWear(ctx, id, false)).toBe(false);
    expect(itemOf(s.state, g2).equipped).toBeNull();
    // life saving replaces it
    const ls = monGive(s.state, id, 'nh:amulet_of_life_saving');
    expect(mDoWear(ctx, id, false)).toBe(true);
    expect(itemOf(s.state, ls).equipped).toBe('amulet');
    expect(itemOf(s.state, g).equipped).toBeNull();
    // and nothing replaces life saving
    expect(mDoWear(ctx, id, false)).toBe(false);
    // given both at once, reflection wins over guarding
    const id2 = mon(s.state, 6, 1);
    const g3 = monGive(s.state, id2, 'nh:amulet_of_guarding');
    const rf = monGive(s.state, id2, 'nh:amulet_of_reflection');
    expect(mDoWear(ctx, id2, false)).toBe(true);
    expect(itemOf(s.state, rf).equipped).toBe('amulet');
    expect(itemOf(s.state, g3).equipped).toBeNull();
  });
});

describe('the amulet of flying', () => {
  test('"You are now in flight."; off on the floor "You land."', () => {
    const s = make();
    const a = s.carry('nh:amulet_of_flying');
    const on = s.text(s.mod('nh:puton', { item: a }));
    expect(on).toContain('You are now in flight.');
    expect(on.join(' ')).toMatch(/amulet of flying \(being worn\)/);
    expect(flying(s.ctx)).toBe(true);
    const off = s.text(s.mod('nh:remove', { item: a }));
    expect(off).toContain('You land.');
    expect(flying(s.ctx)).toBe(false);
  });

  test('she flies over water and drops into it when it comes off there', () => {
    const s = make(['.....', '.@}..', '.....']);
    setTerrain(s.state.levels['dlvl1']!, 2, 1, T.pool);
    const a = s.carry('nh:amulet_of_flying');
    s.mod('nh:puton', { item: a });
    s.step({ type: 'move', dir: 'e' });
    expect(hero(s).c.pos).toMatchObject({ x: 2, y: 1 });
    expect(uinwater(s.ctx)).toBe(false);
    const off = s.text(s.mod('nh:remove', { item: a }));
    // into the water she goes (spoteffects(): she crawls out, or drowns)
    const stop = off.indexOf('You stop flying.');
    expect(stop).toBeGreaterThanOrEqual(0);
    expect(off.indexOf('You fall into the pool of water!')).toBeGreaterThan(stop);
  });

  test('levitating, it gives no flight ("You are now in flight." is not said)', () => {
    const s = make();
    const ring = s.carry('nh:ring_of_levitation');
    s.mod('nh:puton', { item: ring });
    if (s.state.pendingPrompt) answer(s, 'l');
    const a = s.carry('nh:amulet_of_flying');
    expect(s.text(s.mod('nh:puton', { item: a }))).not.toContain('You are now in flight.');
    expect(flying(s.ctx)).toBe(false);
  });
});

describe('wishing for them', () => {
  test('C\'s alternate spellings and the "bag" range', () => {
    const s = make();
    const names = wishNames(s.state, defs, messagesEn);
    const typeOf = (w: string): unknown => {
      const r = readobjnam(w, names);
      if (r === null || r === 'nothing') throw new Error(w);
      return r.what;
    };
    expect(typeOf('amulet of flight')).toMatchObject({ type: 'nh:amulet_of_flying' });
    expect(typeOf('amulet of protection')).toMatchObject({ type: 'nh:amulet_of_guarding' });
    expect(typeOf('bag')).toMatchObject({
      kind: 'types',
      types: ['nh:sack', 'nh:oilskin_sack', 'nh:bag_of_holding', 'nh:bag_of_tricks'],
    });
  });
});

describe('the bag of tricks', () => {
  test('it is applied (an offer) and looted on the floor (an offer)', () => {
    const s = make();
    const bag = s.carry('nh:bag_of_tricks');
    expect(offersFor(s, { kind: 'item', id: bag })).toContain('nh:apply');
    const floor = s.floor('nh:bag_of_tricks');
    expect(offersFor(s, { kind: 'self' })).toContain('nh:loot');
    expect(floor).toBeGreaterThan(0);
  });

  test('applied: a charge makes 1 to 8 monsters next to her; seen, the bag is known', () => {
    let seenKnown = false;
    let many = false;
    for (let seed = 1; seed <= 80 && !(seenKnown && many); seed++) {
      const s = make(['.......', '.......', '...@...', '.......', '.......'], seed);
      const bag = s.carry('nh:bag_of_tricks');
      itemOf(s.state, bag).spe = 5;
      const before = Object.values(s.state.entities).filter((e) => e.c.monster).length;
      const t0 = s.state.turn;
      s.mod('nh:apply', { item: bag });
      expect(s.state.turn).toBeGreaterThan(t0);
      expect(itemOf(s.state, bag).spe).toBe(4);
      const made = Object.values(s.state.entities).filter((e) => e.c.monster).length - before;
      expect(made).toBeGreaterThanOrEqual(1);
      expect(made).toBeLessThanOrEqual(8);
      if (made > 1) many = true;
      if (isKnown(s.state, defs, 'nh:bag_of_tricks')) seenKnown = true;
    }
    expect(seenKnown).toBe(true);
    expect(many).toBe(true);
  });

  test('blind, she sees none: "Nothing seems to happen." and the bag stays unknown', () => {
    const s = make(['.......', '.......', '...@...', '.......', '.......']);
    setIntrinsic(hero(s), P.BLINDED, true);
    s.step({ type: 'wait' }); // her sight goes
    const bag = s.carry('nh:bag_of_tricks');
    itemOf(s.state, bag).spe = 2;
    const ctx = tctx(s.state);
    expect(bagotricks(ctx, ent(s.state, bag)!)).toBeGreaterThanOrEqual(1);
    expect(msgs(ctx.events)).toEqual(['Nothing seems to happen.']);
    expect(isKnown(s.state, defs, 'nh:bag_of_tricks')).toBe(false);
    expect(itemOf(s.state, bag).spe).toBe(1);
  });

  test('empty: "Nothing happens."; a known empty one is then named "empty"', () => {
    const s = make();
    const bag = s.carry('nh:bag_of_tricks');
    itemOf(s.state, bag).spe = 0;
    expect(s.text(s.mod('nh:apply', { item: bag }))).toEqual(['Nothing happens.']);
    s.state.discovered.push('nh:bag_of_tricks' as DefId);
    s.mod('nh:apply', { item: bag });
    expect(render(defs.itemName(s.state, ent(s.state, bag)!))).toBe('empty bag of tricks');
  });

  test('looting it bites: 1 to 10 damage, the bag known, a turn used', () => {
    const s = make();
    const bag = s.floor('nh:bag_of_tricks');
    const hp0 = hero(s).c.hp!.cur;
    const t0 = s.state.turn;
    const r = s.mod('nh:loot', { box: bag });
    expect(s.text(r).slice(0, 2)).toEqual([
      'You carefully open the bag...',
      'It develops a huge set of teeth and bites you!',
    ]);
    const lost = hp0 - hero(s).c.hp!.cur;
    expect(lost).toBeGreaterThanOrEqual(1);
    expect(lost).toBeLessThanOrEqual(10);
    expect(isKnown(s.state, defs, 'nh:bag_of_tricks')).toBe(true);
    expect(s.state.pendingPrompt).toBeNull();
    expect(s.state.turn).toBeGreaterThan(t0);
  });

  test('a charged one put into a bag of holding blows it up; an empty one does not', () => {
    const s = make();
    const boh = s.carry('nh:bag_of_holding');
    const empty = s.carry('nh:bag_of_tricks');
    itemOf(s.state, empty).spe = 0;
    s.mod('nh:apply', { item: boh });
    answer(s, 'i');
    answer(s, [empty]);
    expect(itemOf(s.state, empty).containedIn).toBe(boh);
    const charged = s.carry('nh:bag_of_tricks');
    itemOf(s.state, charged).spe = 3;
    s.mod('nh:apply', { item: boh });
    answer(s, 'i');
    const r = answer(s, [charged]);
    expect(s.text(r)[0]).toBe('As you put a bag inside, you are blasted by a magical explosion!');
    expect(ent(s.state, boh)).toBeUndefined();
  });

  test('made with 3 to 20 charges; recharging adds to them (cursed: none left)', () => {
    const s = make();
    const ctx = tctx(s.state);
    for (let i = 0; i < 40; i++) {
      const id = mksobjFull(ctx, obj('nh:bag_of_tricks'), { carriedBy: s.state.playerId });
      const spe = itemOf(s.state, id).spe;
      expect(spe).toBeGreaterThanOrEqual(3);
      expect(spe).toBeLessThanOrEqual(20);
      // nothing is made inside it
      expect(Object.values(s.state.entities).some((e) => e.c.item?.containedIn === id)).toBe(false);
    }
    const bag = s.carry('nh:bag_of_tricks');
    itemOf(s.state, bag).spe = 1;
    recharge(ctx, ent(s.state, bag)!, 0);
    expect(itemOf(s.state, bag).spe).toBeGreaterThanOrEqual(3);
    expect(itemOf(s.state, bag).spe).toBeLessThanOrEqual(7);
    recharge(ctx, ent(s.state, bag)!, -1);
    expect(itemOf(s.state, bag).spe).toBe(0);
  });
});

describe('the ice box', () => {
  /** A carried newt corpse with its rot timer running. */
  function corpse(s: S): EntityId {
    const c = s.carry('nh:corpse', { corpseOf: 'nh:newt' as DefId });
    startCorpseTimeout(timerCtx(s.state), c);
    return c;
  }

  test('a corpse inside does not rot; taken out it keeps the age it had and rots again', () => {
    const s = make();
    const box = s.floor('nh:ice_box');
    const c = corpse(s);
    expect(timersOf(s.state, c)).toEqual(['nh:rot_corpse']);
    const made = itemOf(s.state, c).age!;
    for (let i = 0; i < 3; i++) s.step({ type: 'wait' });
    const putTurn = s.state.turn;
    s.mod('nh:loot', { box });
    answer(s, 'i');
    answer(s, [c]);
    expect(itemOf(s.state, c).containedIn).toBe(box);
    expect(timersOf(s.state, c)).toEqual([]);
    expect(itemOf(s.state, c).age).toBe(putTurn - made); // its actual age
    // long past its rotting time, it is still there
    s.state.turn += 400;
    s.step({ type: 'wait' });
    expect(ent(s.state, c)).toBeDefined();
    const outTurn = s.state.turn;
    s.mod('nh:loot', { box });
    answer(s, 'o');
    answer(s, [{ value: c }]);
    expect(itemOf(s.state, c).carriedBy).toBe(s.state.playerId);
    expect(timersOf(s.state, c)).toEqual(['nh:rot_corpse']);
    // as old as when it went in
    expect(outTurn - itemOf(s.state, c).age!).toBe(putTurn - made);
  });

  test('a random one holds up to 20 fresh corpses with no timers', () => {
    let some = false;
    for (let seed = 1; seed <= 20 && !some; seed++) {
      const s = make(undefined, seed);
      const ctx = timerCtx(s.state);
      const box = mksobjFull(ctx, obj('nh:ice_box'), { at: s.here });
      const inside = Object.values(s.state.entities).filter((e) => e.c.item?.containedIn === box);
      expect(inside.length).toBeLessThanOrEqual(20);
      for (const e of inside) {
        expect(e.def).toBe('nh:corpse');
        expect(e.c.item?.age).toBe(0);
        expect(timersOf(s.state, e.id)).toEqual([]);
      }
      if (inside.length > 0) some = true;
    }
    expect(some).toBe(true);
  });

  test('it cannot go into another container', () => {
    const s = make();
    const sack = s.carry('nh:sack');
    const box = s.carry('nh:ice_box');
    s.mod('nh:apply', { item: sack });
    answer(s, 'i');
    const r = answer(s, [box]);
    expect(s.text(r)[0]).toBe('You cannot fit the ice box into the bag.');
    expect(inventoryOf(s.state, s.state.playerId).some((e) => e.id === box)).toBe(true);
  });

  test('mkboxCnts() fills only the ice box with corpses', () => {
    const s = make();
    const ctx = timerCtx(s.state);
    const box = mksobjFull(ctx, obj('nh:ice_box'), { init: false, at: s.here });
    mkboxCnts(ctx, box, { level: 'dlvl1', inMklev: false });
    for (const e of Object.values(s.state.entities))
      if (e.c.item?.containedIn === box) expect(e.def).toBe('nh:corpse');
  });
});
