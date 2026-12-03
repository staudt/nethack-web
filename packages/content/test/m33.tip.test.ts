// m33 step 9: #tip. ref: src/pickup.c dotip(), tipcontainer(), tipcontainer_gettarget(),
// tipcontainer_checks()
import {
  contents,
  getPlayer,
  itemsAt,
  putIn,
  type EntityId,
  type GameState,
  type Json,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { isBoxTrapped, setBoxTrapped } from '../src/btrapstate';
import { howLost } from '../src/howlost';
import { P, setItimeout } from '../src/props';
import { discover } from '../src/o_init';
import { defs, engine, itemOf, levelSetup, obj } from './itemHelpers';
import { mksobj } from '../src/items';

type S = ReturnType<typeof levelSetup>;

const tip = (s: S, id: EntityId): StepResult => s.mod('nh:tip', { item: id });
const answer = (s: S, r: StepResult, value: Json): StepResult => {
  const id = r.prompt?.id;
  if (!id) throw new Error('no prompt');
  return s.step({ type: 'answer', promptId: id, value });
};
const offers = (s: S, target: { kind: 'self' } | { kind: 'item'; id: EntityId }) =>
  engine
    .query(s.state)
    .actionsFor(target)
    .filter((o) => o.action.type === 'mod' && o.action.action === 'nh:tip');
const floorIds = (s: S): EntityId[] =>
  itemsAt(defs, s.state, s.here.level, s.here.x, s.here.y).map((e) => e.id);

/** A plain uncursed object put into `box`. */
function stash(s: S, box: EntityId, def: string, quantity = 1): EntityId {
  const id = mksobj(s.ctx, obj(def), { init: false, quantity });
  Object.assign(itemOf(s.state, id), { buc: 'uncursed' });
  putIn(defs, s.state, box, id);
  return id;
}
const plain = (s: S, id: EntityId): EntityId => {
  Object.assign(itemOf(s.state, id), { buc: 'uncursed', locked: false });
  return id;
};
const turnOf = (state: GameState): number => state.turn;

describe('#tip', () => {
  test('a chest at her feet: offered on herself; its contents spill onto the floor', () => {
    const s = levelSetup();
    const chest = plain(s, s.floor('nh:chest'));
    const dagger = stash(s, chest, 'nh:dagger');
    const apple = stash(s, chest, 'nh:apple');
    const self = offers(s, { kind: 'self' });
    expect(self).toHaveLength(1);
    const t0 = turnOf(s.state);
    const r = tip(s, chest);
    const text = s.text(r);
    expect(text).toContain('Objects spill out:');
    // newest first, as C's container chain
    expect(text).toEqual(['Objects spill out:', 'an apple,', 'a dagger.']);
    expect(contents(s.state, chest)).toHaveLength(0);
    expect(floorIds(s)).toEqual(expect.arrayContaining([chest, dagger, apple]));
    expect(howLost(s.state, dagger)).toBe('dropped');
    expect(turnOf(s.state)).toBeGreaterThan(t0);
  });

  test('a locked chest is not tipped, and an empty one says so', () => {
    const s = levelSetup();
    const chest = plain(s, s.floor('nh:chest'));
    const dagger = stash(s, chest, 'nh:dagger');
    itemOf(s.state, chest).locked = true;
    expect(s.text(tip(s, chest))).toContain('The chest is locked.');
    expect(contents(s.state, chest).map((e) => e.id)).toEqual([dagger]);
    const sack = plain(s, s.carry('nh:sack'));
    expect(s.text(tip(s, sack))).toContain('The bag is empty.');
  });

  test('a carried sack into another carried sack: the menu, then the contents tumble in', () => {
    const s = levelSetup();
    const sack = plain(s, s.carry('nh:sack'));
    const bag = plain(s, s.carry('nh:oilskin_sack'));
    const dagger = stash(s, sack, 'nh:dagger');
    expect(offers(s, { kind: 'item', id: sack })).toHaveLength(1);
    const r = tip(s, sack);
    expect(r.prompt?.key).toBe('tip.where');
    const values = r.prompt?.options?.map((o) => o.value);
    expect(values).toEqual(['-', bag]);
    const r2 = answer(s, r, bag);
    expect(s.text(r2)).toContain('An object tumbles into the bag.');
    expect(itemOf(s.state, dagger).containedIn).toBe(bag);
    expect(contents(s.state, sack)).toHaveLength(0);
  });

  test('the same menu answered with the floor spills it at her feet', () => {
    const s = levelSetup();
    const sack = plain(s, s.carry('nh:sack'));
    plain(s, s.carry('nh:oilskin_sack'));
    const dagger = stash(s, sack, 'nh:dagger');
    answer(s, tip(s, sack), '-');
    expect(floorIds(s)).toContain(dagger);
  });

  test('a known horn of plenty is emptied of every charge onto the floor', () => {
    const s = levelSetup();
    const horn = plain(s, s.carry('nh:horn_of_plenty'));
    expect(offers(s, { kind: 'item', id: horn })).toHaveLength(0); // unknown: not offered
    discover(s.ctx, 'nh:horn_of_plenty' as never);
    expect(offers(s, { kind: 'item', id: horn })).toHaveLength(1);
    itemOf(s.state, horn).spe = 3;
    const before = floorIds(s).length;
    const text = s.text(tip(s, horn));
    expect(itemOf(s.state, horn).spe).toBe(0);
    expect(text.filter((m) => / spills? out\.$/.test(m))).toHaveLength(3);
    expect(text.filter((m) => / drops? to the floor\.$/.test(m))).toHaveLength(3);
    // three objects (a stack may merge with another: at least two piles)
    expect(floorIds(s).length).toBeGreaterThan(before);
    // tipped again: "Nothing happens."
    expect(s.text(tip(s, horn))).toContain('Nothing happens.');
  });

  test('a bag of tricks is emptied: its charges become monsters', () => {
    const s = levelSetup(['.......', '.......', '...@...', '.......', '.......']);
    const bag = plain(s, s.carry('nh:bag_of_tricks'));
    itemOf(s.state, bag).spe = 2;
    const monsters = (): number =>
      Object.values(s.state.entities).filter((e) => e.c.monster && e.id !== s.state.playerId)
        .length;
    const m0 = monsters();
    tip(s, bag);
    expect(itemOf(s.state, bag).spe).toBe(0);
    expect(monsters()).toBeGreaterThanOrEqual(m0 + 2);
  });

  test('a can of grease spills some grease and uses a charge', () => {
    const s = levelSetup();
    const can = plain(s, s.carry('nh:can_of_grease'));
    itemOf(s.state, can).spe = 2;
    expect(offers(s, { kind: 'item', id: can })).toHaveLength(1);
    expect(s.text(tip(s, can))).toContain('Some grease spills onto the floor.');
    expect(itemOf(s.state, can).spe).toBe(1);
  });

  test('a trapped chest goes off instead of spilling', () => {
    const s = levelSetup();
    const chest = plain(s, s.floor('nh:chest'));
    stash(s, chest, 'nh:dagger');
    setBoxTrapped(s.ctx, chest, true);
    const text = s.text(tip(s, chest));
    // the trap is one-shot (whatever it did, even blowing the chest up)
    expect(isBoxTrapped(s.state, chest)).toBe(false);
    expect(text.some((m) => m.startsWith('An object spills out'))).toBe(false);
  });

  test('levitating, she cannot tip a floor container', () => {
    const s = levelSetup();
    const chest = plain(s, s.floor('nh:chest'));
    stash(s, chest, 'nh:dagger');
    const hero = getPlayer(s.state);
    setItimeout(s.state, hero, P.LEVITATION, 50);
    const text = s.text(tip(s, chest));
    expect(text).toContain("You can't reach the floor.");
    expect(contents(s.state, chest)).toHaveLength(1);
  });
});
