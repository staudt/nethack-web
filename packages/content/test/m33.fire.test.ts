// m33 step 6: firing as 5.0. `f` (the self "Fire") shoots the quiver; with an empty quiver a
// wielded polearm is applied, fire assist swaps to an alternate polearm, autoquiver fills it,
// else "You have no ammunition readied." and "What do you want to fire?"; quivered ammo without
// its launcher wielded makes fire assist swap to it or wield it (each a move) before the shot.
// The per-item "Fire" readies that stack first. Outcomes on a quiet strip of floor.
// ref: src/dothrow.c dofire(), autoquiver(), find_launcher(); src/wield.c doquiver_core();
// src/invent.c hold_another_object()
import {
  inventoryOf,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { OPT } from '../src/opt';
import { setuqwep, uquiver } from '../src/quiver';
import { setSwapWep, swapWep } from '../src/wield';
import { holdAnotherObject } from '../src/wish';
import { engine, itemOf, levelSetup } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

/** The strip `@.......` with an empty pack (no kit) and options set. */
function strip(opts: Record<string, Json> = {}): S {
  const s = levelSetup(['@.......']);
  for (const e of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(e.id)];
  setuqwep(s.ctx, null);
  setSwapWep(s.ctx, null);
  for (const [id, value] of Object.entries(opts))
    s.step({ type: 'option', id: id as DefId, value });
  return s;
}

const quiver = (s: S): Entity | null => uquiver({ state: s.state });
const wieldedOf = (s: S): Entity | undefined =>
  inventoryOf(s.state, s.state.playerId).find((o) => o.c.item?.equipped === 'weapon');
const answer = (s: S, r: StepResult, value: Json): StepResult => {
  const id = r.prompt?.id;
  if (!id) throw new Error('no prompt');
  return s.step({ type: 'answer', promptId: id, value });
};
/** `f`: the self offer, as the app's key sends it. */
function fire(s: S): StepResult {
  const o = engine
    .query(s.state)
    .actionsFor({ kind: 'self' })
    .find((x) => x.action.type === 'mod' && x.action.action === 'nh:fire');
  if (!o) throw new Error('no Fire offer');
  return s.step(o.action);
}
const quan = (s: S, id: EntityId): number => s.state.entities[String(id)]?.c.item?.quantity ?? 0;

/** Carries `n` of `def` (uncursed +0, known), wielded when `wield`. */
function carry(s: S, def: string, n = 1, wield = false): EntityId {
  const id = s.carry(def, { quantity: n });
  const it = itemOf(s.state, id);
  Object.assign(it, { buc: 'uncursed', spe: 0 });
  it.known = { ...it.known, buc: true, spe: true };
  if (wield) it.equipped = 'weapon';
  return id;
}

describe('f with a quiver', () => {
  test('the bow wielded and arrows quivered: "Fire arrows" asks only the direction', () => {
    const s = strip();
    carry(s, 'nh:bow', 1, true);
    const arrows = carry(s, 'nh:arrow', 10);
    setuqwep(s.ctx, arrows);
    const offer = engine
      .query(s.state)
      .actionsFor({ kind: 'self' })
      .find((x) => x.action.type === 'mod' && x.action.action === 'nh:fire');
    expect(offer?.labelKey).toBe('action.nh:fire_quiver');
    const t0 = s.state.turn;
    const r = fire(s);
    expect(r.prompt?.kind).toBe('direction');
    expect(s.text(r)).toEqual([]);
    answer(s, r, 'e');
    expect(quan(s, arrows)).toBeLessThan(10);
    expect(s.state.turn).toBe(t0 + 1);
  });

  test('cancelling the direction takes no time', () => {
    const s = strip();
    const darts = carry(s, 'nh:dart', 5);
    setuqwep(s.ctx, darts);
    const t0 = s.state.turn;
    answer(s, fire(s), null);
    expect(quan(s, darts)).toBe(5);
    expect(s.state.turn).toBe(t0);
  });
});

describe('f with an empty quiver', () => {
  test('"You have no ammunition readied.", then what to fire: the pick is readied and shot', () => {
    const s = strip();
    const daggers = carry(s, 'nh:dagger', 3);
    let r = fire(s);
    expect(s.msgKeys(r)).toEqual(['dofire.no_ammo']);
    expect(r.prompt?.key).toBe('dofire.what');
    r = answer(s, r, daggers);
    expect(quiver(s)?.id).toBe(daggers);
    expect(s.text(r)[0]).toMatch(/daggers \(at the ready\)\.$/);
    expect(r.prompt?.kind).toBe('direction');
    answer(s, r, 'e');
    expect(quan(s, daggers)).toBeLessThan(3);
  });

  test('the wielded dagger readied from the menu: one turn for the readying and the throw', () => {
    const s = strip();
    const dagger = carry(s, 'nh:dagger', 1, true);
    const t0 = s.state.turn;
    let r = answer(s, fire(s), dagger);
    expect(r.prompt?.key).toBe('ready.wielding_one');
    r = answer(s, r, true);
    expect(s.text(r)).toContain('You are now bare handed.');
    expect(r.prompt?.kind).toBe('direction');
    answer(s, r, 'e');
    expect(s.state.entities[String(dagger)]?.c.item?.carriedBy).not.toBe(s.state.playerId);
    expect(s.state.turn).toBe(t0 + 1);
  });

  test('declining to ready the wielded dagger fires nothing', () => {
    const s = strip();
    const dagger = carry(s, 'nh:dagger', 1, true);
    let r = answer(s, fire(s), dagger);
    r = answer(s, r, false);
    expect(r.prompt).toBeFalsy();
    expect(wieldedOf(s)?.id).toBe(dagger);
    expect(quiver(s)).toBeNull();
  });

  test('a wielded polearm is applied with no question', () => {
    const s = strip();
    carry(s, 'nh:glaive', 1, true);
    const t0 = s.state.turn;
    const r = fire(s);
    expect(r.prompt).toBeFalsy();
    expect(s.msgKeys(r)).not.toContain('dofire.no_ammo');
    expect(s.msgKeys(r).some((k) => k.startsWith('pole.'))).toBe(true);
    expect(s.state.turn).toBe(t0); // no target: "Don't know what to hit." costs nothing
  });

  test('fire assist swaps to an alternate polearm, then applies it (off: no ammunition)', () => {
    const s = strip();
    const sword = carry(s, 'nh:long_sword', 1, true);
    const glaive = carry(s, 'nh:glaive');
    setSwapWep(s.ctx, glaive);
    const t0 = s.state.turn;
    const r = fire(s);
    expect(wieldedOf(s)?.id).toBe(glaive);
    expect(swapWep(s.ctx)?.id).toBe(sword);
    expect(s.msgKeys(r).some((k) => k.startsWith('pole.'))).toBe(true);
    expect(s.state.turn).toBe(t0 + 1); // the swap's move

    const t = strip({ [OPT.fireassist]: false });
    carry(t, 'nh:long_sword', 1, true);
    const g = carry(t, 'nh:glaive');
    setSwapWep(t.ctx, g);
    const r2 = fire(t);
    expect(t.msgKeys(r2)).toEqual(['dofire.no_ammo']);
    expect(swapWep(t.ctx)?.id).toBe(g);
  });

  test('autoquiver fills it: ammo for the wielded launcher first ("You ready: ...")', () => {
    const s = strip({ [OPT.autoquiver]: true });
    carry(s, 'nh:bow', 1, true);
    carry(s, 'nh:dagger', 2);
    const arrows = carry(s, 'nh:arrow', 10);
    const r = fire(s);
    expect(quiver(s)?.id).toBe(arrows);
    expect(s.text(r)[0]).toMatch(/^You ready: . - 10 uncursed \+0 arrows\.$/);
    expect(r.prompt?.kind).toBe('direction');
  });

  test('autoquiver without the launcher: a dagger before mismatched arrows', () => {
    const s = strip({ [OPT.autoquiver]: true });
    carry(s, 'nh:arrow', 10);
    const daggers = carry(s, 'nh:dagger', 2);
    carry(s, 'nh:long_sword', 1, true);
    fire(s);
    expect(quiver(s)?.id).toBe(daggers);
  });

  test('autoquiver with nothing throwable: "You have nothing appropriate for your quiver."', () => {
    const s = strip({ [OPT.autoquiver]: true });
    carry(s, 'nh:long_sword', 1, true);
    const r = fire(s);
    expect(s.msgKeys(r)).toEqual(['dofire.nothing_appropriate']);
    expect(r.prompt?.key).toBe('dofire.what');
  });
});

describe('fire assist and the launcher', () => {
  test('the bow in the pack: swap the sword away, wield the bow (two moves), then the direction', () => {
    const s = strip();
    const sword = carry(s, 'nh:long_sword', 1, true);
    const bow = carry(s, 'nh:bow');
    const arrows = carry(s, 'nh:arrow', 10);
    setuqwep(s.ctx, arrows);
    const t0 = s.state.turn;
    const r = fire(s);
    expect(wieldedOf(s)?.id).toBe(bow);
    expect(swapWep(s.ctx)?.id).toBe(sword);
    expect(r.prompt?.kind).toBe('direction');
    expect(s.state.turn).toBe(t0 + 2);
    answer(s, r, 'e');
    expect(quan(s, arrows)).toBeLessThan(10);
    expect(s.state.turn).toBe(t0 + 3);
  });

  test('with pushweapon the bow is wielded at once and the sword pushed to the alternate slot', () => {
    const s = strip({ [OPT.pushweapon]: true });
    const sword = carry(s, 'nh:long_sword', 1, true);
    const bow = carry(s, 'nh:bow');
    setuqwep(s.ctx, carry(s, 'nh:arrow', 10));
    const t0 = s.state.turn;
    const r = fire(s);
    expect(wieldedOf(s)?.id).toBe(bow);
    expect(swapWep(s.ctx)?.id).toBe(sword);
    expect(r.prompt?.kind).toBe('direction');
    expect(s.state.turn).toBe(t0 + 1);
  });

  test('the bow as the alternate weapon: one swap, then the direction', () => {
    const s = strip();
    carry(s, 'nh:long_sword', 1, true);
    const bow = carry(s, 'nh:bow');
    setSwapWep(s.ctx, bow);
    setuqwep(s.ctx, carry(s, 'nh:arrow', 10));
    const t0 = s.state.turn;
    const r = fire(s);
    expect(wieldedOf(s)?.id).toBe(bow);
    expect(r.prompt?.kind).toBe('direction');
    expect(s.state.turn).toBe(t0 + 1);
  });

  test('a bow known to be cursed is not wielded; fire assist off throws the arrows by hand', () => {
    const s = strip();
    const sword = carry(s, 'nh:long_sword', 1, true);
    const bow = carry(s, 'nh:bow');
    itemOf(s.state, bow).buc = 'cursed';
    setuqwep(s.ctx, carry(s, 'nh:arrow', 10));
    let r = fire(s);
    expect(wieldedOf(s)?.id).toBe(sword);
    expect(r.prompt?.kind).toBe('direction');

    const t = strip({ [OPT.fireassist]: false });
    const sw = carry(t, 'nh:long_sword', 1, true);
    carry(t, 'nh:bow');
    setuqwep(t.ctx, carry(t, 'nh:arrow', 10));
    r = fire(t);
    expect(wieldedOf(t)?.id).toBe(sw);
    expect(r.prompt?.kind).toBe('direction');
  });
});

describe('the per-item Fire', () => {
  test('readies the darts in place of the quivered arrows, then asks the direction', () => {
    const s = strip();
    const arrows = carry(s, 'nh:arrow', 10);
    const darts = carry(s, 'nh:dart', 4);
    setuqwep(s.ctx, arrows);
    const r = s.mod('nh:fire', { item: darts });
    expect(quiver(s)?.id).toBe(darts);
    expect(s.text(r)[0]).toMatch(/4 uncursed \+0 darts \(at the ready\)\.$/);
    answer(s, r, 'e');
    expect(quan(s, darts)).toBeLessThan(4);
  });

  test('on the quivered stack it shoots at once, saying nothing first', () => {
    const s = strip();
    const darts = carry(s, 'nh:dart', 4);
    setuqwep(s.ctx, darts);
    const r = s.mod('nh:fire', { item: darts });
    expect(s.text(r)).toEqual([]);
    expect(r.prompt?.kind).toBe('direction');
  });
});

describe('the self offer', () => {
  test('offered with something to ready or a quiver; not with an empty pack', () => {
    const s = strip();
    const has = (): boolean =>
      engine
        .query(s.state)
        .actionsFor({ kind: 'self' })
        .some((x) => x.action.type === 'mod' && x.action.action === 'nh:fire');
    expect(has()).toBe(false);
    carry(s, 'nh:dagger');
    expect(has()).toBe(true);
  });
});

describe('hold_another_object() with autoquiver', () => {
  test('darts handed to her fill an empty quiver; off, they do not', () => {
    for (const on of [true, false]) {
      const s = strip({ [OPT.autoquiver]: on });
      const id = s.floor('nh:dart', { quantity: 3 });
      holdAnotherObject(s.ctx as unknown as Ctx, id, null);
      expect(quiver(s) !== null).toBe(on);
    }
  });
});
