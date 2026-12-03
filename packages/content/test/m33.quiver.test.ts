// m33 step 5: the quiver. Q ("Ready") on items and herself, the questions about the wielded and
// alternate weapons (splitting off all but one, or all of them), wielding the quivered stack,
// the "(in quiver)" names, the starting ammunition, and the ways a stack leaves the quiver
// (dropped, thrown, put away, merged) or comes into it (addinv()'s quiver merge and its refill
// with a thrown weapon picked back up). Outcomes on a quiet strip of floor.
// ref: src/wield.c setuqwep(), ready_ok(), dowield(), doquiver_core(), uqwepgone(),
// wield_tool(); src/objnam.c doname_base(); src/u_init.c ini_inv_use_obj(); src/invent.c
// addinv_core0(), merged(); src/do.c drop(); src/read.c seffect_remove_curse()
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
import { setHowLost } from '../src/howlost';
import { addToInventory, placeOnFloor, removeFromInventory } from '../src/items';
import { isQuiver, setuqwep, uquiver } from '../src/quiver';
import { setSwapWep, swapWep } from '../src/wield';
import { roleDefId } from '../src/urole';
import { removeCurse } from '../src/read';
import { defs, engine, itemOf, levelSetup, render } from './itemHelpers';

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

const ent = (s: S, id: EntityId): Entity => {
  const e = s.state.entities[String(id)];
  if (!e) throw new Error(`no entity ${id}`);
  return e;
};
const name = (s: S, id: EntityId): string => render(defs.itemName(s.state, ent(s, id)));
const quiver = (s: S): Entity | null => uquiver({ state: s.state });
const wieldedOf = (s: S): Entity | undefined =>
  inventoryOf(s.state, s.state.playerId).find((o) => o.c.item?.equipped === 'weapon');
const mods = (s: S, target: { kind: 'self' } | { kind: 'item'; id: EntityId }): string[] =>
  engine
    .query(s.state)
    .actionsFor(target)
    .flatMap((o) => (o.action.type === 'mod' ? [o.action.action as string] : []));
const answer = (s: S, r: StepResult, value: Json): StepResult => {
  const id = r.prompt?.id;
  if (!id) throw new Error('no prompt');
  return s.step({ type: 'answer', promptId: id, value });
};

/** Carries `n` of `def` (uncursed +0), wielded when `wield`. */
function carry(s: S, def: string, n = 1, wield = false): EntityId {
  const id = s.carry(def, { quantity: n });
  const it = itemOf(s.state, id);
  Object.assign(it, { buc: 'uncursed', spe: 0 });
  it.known = { ...it.known, buc: true, spe: true };
  if (wield) it.equipped = 'weapon';
  return id;
}

describe('names', () => {
  test('bow ammo is "in quiver", other ammo and gems "in quiver pouch", the rest "at the ready"', () => {
    const s = strip();
    const arrows = carry(s, 'nh:arrow', 20);
    const bolts = carry(s, 'nh:crossbow_bolt', 5);
    const flint = carry(s, 'nh:flint_stone', 3);
    const darts = carry(s, 'nh:dart', 7);
    setuqwep(s.ctx, arrows);
    expect(name(s, arrows)).toMatch(/20 uncursed \+0 arrows \(in quiver\)$/);
    setuqwep(s.ctx, bolts);
    expect(name(s, bolts)).toMatch(/\(in quiver pouch\)$/);
    expect(name(s, arrows)).not.toContain('quiver');
    setuqwep(s.ctx, flint);
    expect(name(s, flint)).toMatch(/\(in quiver pouch\)$/);
    setuqwep(s.ctx, darts);
    expect(name(s, darts)).toMatch(/\(at the ready\)$/);
  });

  test('a Ranger starts with her +2 arrows in the quiver, the bow as her alternate weapon', () => {
    const state = engine.newGame({ seed: 3, character: { role: roleDefId('ranger') } }).state;
    const q = uquiver({ state });
    expect(q?.def).toBe('nh:arrow');
    expect(q?.c.item?.spe).toBe(2);
    expect(render(defs.itemName(state, q!))).toMatch(/\(in quiver\)$/);
    expect(swapWep({ state })?.def).toBe('nh:bow');
    // the other arrows stay in the pack
    const others = inventoryOf(state, state.playerId).filter(
      (o) => o.def === 'nh:arrow' && o.id !== q?.id,
    );
    expect(others).toHaveLength(1);
    expect(render(defs.itemName(state, others[0]!))).not.toContain('quiver');
  });

  test('a Valkyrie (no ammunition or missiles) starts with an empty quiver', () => {
    const state = engine.newGame({ seed: 3, character: { role: roleDefId('valkyrie') } }).state;
    expect(uquiver({ state })).toBeNull();
  });
});

describe('Q: readying', () => {
  test('"Ready" on a stack quivers it at no time and shows it; it is offered no more', () => {
    const s = strip();
    const arrows = carry(s, 'nh:arrow', 20);
    expect(mods(s, { kind: 'item', id: arrows })).toContain('nh:ready');
    expect(mods(s, { kind: 'item', id: arrows })).not.toContain('nh:unready');
    const t0 = s.state.turn;
    const r = s.mod('nh:ready', { item: arrows });
    expect(s.state.turn).toBe(t0);
    expect(quiver(s)?.id).toBe(arrows);
    expect(s.text(r)).toEqual([`${s.letterOf(arrows)} - 20 uncursed +0 arrows (in quiver).`]);
    expect(mods(s, { kind: 'item', id: arrows })).not.toContain('nh:ready');
    expect(mods(s, { kind: 'item', id: arrows })).toContain('nh:unready');
    // another stack takes its place
    const darts = carry(s, 'nh:dart', 4);
    s.mod('nh:ready', { item: darts });
    expect(quiver(s)?.id).toBe(darts);
    expect(name(s, arrows)).not.toContain('quiver');
  });

  test('"Un-ready" empties it; the self offer\'s menu lists the candidates and "no ammunition"', () => {
    const s = strip();
    const arrows = carry(s, 'nh:arrow', 20);
    s.carry('nh:apple');
    expect(mods(s, { kind: 'self' })).toContain('nh:ready');
    let r = s.mod('nh:ready');
    expect(r.prompt).toMatchObject({ kind: 'menu', key: 'ready.what' });
    expect(r.prompt?.options?.map((o) => o.value)).toEqual([arrows]); // no apple, no '-'
    answer(s, r, arrows);
    expect(quiver(s)?.id).toBe(arrows);
    r = s.mod('nh:ready');
    expect(r.prompt?.options?.map((o) => o.value)).toEqual(['-', arrows]);
    r = answer(s, r, '-');
    expect(s.text(r)).toEqual(['You now have no ammunition readied.']);
    expect(quiver(s)).toBeNull();
    s.mod('nh:ready', { item: arrows });
    r = s.mod('nh:unready', { item: null });
    expect(s.text(r)).toEqual(['You now have no ammunition readied.']);
    r = s.mod('nh:ready', { item: null });
    expect(s.text(r)).toEqual(['You already have no ammunition readied!']);
  });

  test('nothing to ready: no self offer', () => {
    const s = strip();
    s.carry('nh:apple');
    expect(mods(s, { kind: 'self' })).not.toContain('nh:ready');
  });

  test('the wielded stack: "Ready 4 of them?" yes leaves one wielded and quivers the rest', () => {
    const s = strip();
    const daggers = carry(s, 'nh:dagger', 5, true);
    const t0 = s.state.turn;
    let r = s.mod('nh:ready', { item: daggers });
    expect(s.text(r)).toEqual([]);
    expect(render({ key: r.prompt!.key, params: r.prompt!.params ?? {} })).toBe(
      'You are wielding 5 daggers.  Ready 4 of them?',
    );
    r = answer(s, r, true);
    expect(s.state.turn).toBe(t0); // no time: she still wields one
    expect(itemOf(s.state, daggers)).toMatchObject({ quantity: 1, equipped: 'weapon' });
    const q = quiver(s);
    expect(q?.id).not.toBe(daggers);
    expect(q?.c.item).toMatchObject({ quantity: 4, equipped: null });
    expect(q?.c.item?.letter).not.toBe(s.letterOf(daggers));
    expect(s.text(r)).toEqual([`${q?.c.item?.letter} - 4 uncursed +0 daggers (at the ready).`]);
  });

  test('the wielded stack: no, then "Ready all of them instead?" yes empties her hands (a turn)', () => {
    const s = strip();
    const daggers = carry(s, 'nh:dagger', 5, true);
    const t0 = s.state.turn;
    let r = s.mod('nh:ready', { item: daggers });
    r = answer(s, r, false);
    expect(r.prompt?.key).toBe('ready.all_instead');
    r = answer(s, r, true);
    expect(quiver(s)?.id).toBe(daggers);
    expect(wieldedOf(s)).toBeUndefined();
    expect(s.text(r)).toContain('You are now bare handed.'); // no gloves
    expect(s.state.turn).toBe(t0 + 1);
  });

  test('a single wielded dagger: declining keeps it wielded; q asks nothing more', () => {
    const s = strip();
    const dagger = carry(s, 'nh:dagger', 1, true);
    let r = s.mod('nh:ready', { item: dagger });
    expect(r.prompt?.key).toBe('ready.wielding_one');
    r = answer(s, r, false);
    expect(s.text(r)).toEqual(['Your dagger remains wielded.']);
    expect(wieldedOf(s)?.id).toBe(dagger);
    expect(quiver(s)).toBeNull();
    const t = strip();
    const five = carry(t, 'nh:dagger', 5, true);
    r = answer(t, t.mod('nh:ready', { item: five }), null);
    expect(r.prompt).toBeFalsy();
    expect(t.text(r)).toEqual([]);
    expect(itemOf(t.state, five)).toMatchObject({ quantity: 5, equipped: 'weapon' });
    expect(quiver(t)).toBeNull();
  });

  test('a welded weapon cannot be readied', () => {
    const s = strip();
    const dagger = carry(s, 'nh:dagger', 1, true);
    Object.assign(itemOf(s.state, dagger), { buc: 'cursed' });
    itemOf(s.state, dagger).known.buc = false;
    const t0 = s.state.turn;
    const r = s.mod('nh:ready', { item: dagger });
    expect(r.prompt).toBeFalsy();
    expect(s.msgKeys(r)[0]).toMatch(/^wield\.welded/);
    expect(s.state.turn).toBe(t0 + 1); // it was not known to be cursed: a turn
    expect(quiver(s)).toBeNull();
  });

  test('the alternate weapon: "That is your alternate weapon.  Ready it instead?"', () => {
    const s = strip();
    carry(s, 'nh:long_sword', 1, true);
    const dagger = carry(s, 'nh:dagger');
    setSwapWep(s.ctx, dagger);
    let r = s.mod('nh:ready', { item: dagger });
    expect(r.prompt?.key).toBe('ready.alt_one');
    r = answer(s, r, false);
    expect(s.text(r)).toEqual(['Your dagger remains as secondary weapon.']);
    answer(s, s.mod('nh:ready', { item: dagger }), true);
    expect(swapWep(s.ctx)).toBeNull();
    expect(quiver(s)?.id).toBe(dagger);
    expect(name(s, dagger)).toMatch(/\(at the ready\)$/);
  });
});

describe('wielding the quivered stack', () => {
  test('"You have 20 arrows readied.  Wield one?" yes wields one, the rest stay quivered', () => {
    const s = strip();
    const arrows = carry(s, 'nh:arrow', 20);
    setuqwep(s.ctx, arrows);
    const r = s.mod('nh:wield', { item: arrows });
    expect(render({ key: r.prompt!.key, params: r.prompt!.params ?? {} })).toBe(
      'You have 20 arrows readied.  Wield one?',
    );
    answer(s, r, true);
    expect(itemOf(s.state, arrows).quantity).toBe(19);
    expect(quiver(s)?.id).toBe(arrows);
    expect(wieldedOf(s)?.c.item?.quantity).toBe(1);
    expect(wieldedOf(s)?.id).not.toBe(arrows);
  });

  test('no, then "Wield all of them instead?": yes takes them out of the quiver', () => {
    const s = strip();
    const arrows = carry(s, 'nh:arrow', 20);
    setuqwep(s.ctx, arrows);
    const r = answer(s, s.mod('nh:wield', { item: arrows }), false);
    expect(r.prompt?.key).toBe('wield.all_instead');
    answer(s, r, true);
    expect(quiver(s)).toBeNull();
    expect(wieldedOf(s)?.id).toBe(arrows);
    expect(name(s, arrows)).not.toContain('quiver');
  });

  test('a single quivered dagger: declining keeps it readied', () => {
    const s = strip();
    const dagger = carry(s, 'nh:dagger');
    setuqwep(s.ctx, dagger);
    let r = s.mod('nh:wield', { item: dagger });
    expect(r.prompt?.key).toBe('wield.readied_one');
    r = answer(s, r, false);
    expect(s.text(r)).toEqual(['Your dagger remains readied.']);
    expect(quiver(s)?.id).toBe(dagger);
    expect(wieldedOf(s)).toBeUndefined();
  });
});

describe('leaving and entering the quiver', () => {
  test('dropping the quivered stack empties the quiver; the message does not say "in quiver"', () => {
    const s = strip();
    const arrows = carry(s, 'nh:arrow', 20);
    setuqwep(s.ctx, arrows);
    const r = s.mod('nh:drop', { item: arrows });
    expect(s.text(r)).toEqual(['You drop 20 uncursed +0 arrows.']);
    expect(quiver(s)).toBeNull();
    expect(isQuiver(s.state, ent(s, arrows))).toBe(false);
  });

  test('throwing one of two quivered daggers keeps the other quivered; the last one empties it', () => {
    const s = strip();
    const daggers = carry(s, 'nh:dagger', 2);
    setuqwep(s.ctx, daggers);
    let r = s.mod('nh:throw', { item: daggers });
    answer(s, r, 'e');
    expect(quiver(s)?.id).toBe(daggers);
    expect(itemOf(s.state, daggers).quantity).toBe(1);
    r = s.mod('nh:throw', { item: daggers });
    answer(s, r, 'e');
    expect(quiver(s)).toBeNull();
  });

  test('picked-up arrows join the quivered stack before any other', () => {
    const s = strip();
    const wielded = carry(s, 'nh:arrow', 1, true);
    // a second stack of the same arrows (carrying it would merge it into the first)
    const arrows = s.floor('nh:arrow', { quantity: 10 });
    Object.assign(itemOf(s.state, arrows), { buc: 'uncursed', spe: 0 });
    itemOf(s.state, arrows).known = { ...itemOf(s.state, arrows).known, buc: true, spe: true };
    addToInventory(s.ctx, s.state.playerId, arrows, { nomerge: true });
    setuqwep(s.ctx, arrows);
    const more = s.floor('nh:arrow', { quantity: 5 });
    Object.assign(itemOf(s.state, more), { buc: 'uncursed', spe: 0 });
    itemOf(s.state, more).known = { ...itemOf(s.state, more).known, buc: true, spe: true };
    expect(addToInventory(s.ctx, s.state.playerId, more)).toBe(arrows);
    expect(itemOf(s.state, arrows).quantity).toBe(15);
    expect(itemOf(s.state, wielded).quantity).toBe(1);
  });

  test('a thrown dagger picked back up fills an empty quiver (pickup_thrown)', () => {
    const cases: [Record<string, Json>, string, boolean, boolean][] = [
      [{}, 'nh:dagger', false, true],
      [{}, 'nh:arrow', false, true],
      [{}, 'nh:aklys', false, false], // it must be wielded to be thrown again
      [{}, 'nh:long_sword', false, false], // not a throwing weapon
      [{}, 'nh:dagger', true, false], // the quiver is not empty
      [{ [OPT.pickupThrown]: false }, 'nh:dagger', false, false],
    ];
    for (const [opts, def, full, quivered] of cases) {
      const s = strip(opts);
      if (full) setuqwep(s.ctx, carry(s, 'nh:dart', 3));
      const id = s.floor(def);
      setHowLost(s.ctx, id, 'thrown');
      addToInventory(s.ctx, s.state.playerId, id);
      expect(quiver(s)?.id === id, `${def} ${JSON.stringify(opts)} ${full}`).toBe(quivered);
    }
    // not when it was only dropped
    const s = strip();
    const id = s.floor('nh:dagger');
    setHowLost(s.ctx, id, 'dropped');
    addToInventory(s.ctx, s.state.playerId, id);
    expect(quiver(s)).toBeNull();
  });

  test('a quivered stack that falls to the floor and comes back is not quivered again', () => {
    const s = strip();
    const arrows = carry(s, 'nh:arrow', 20);
    setuqwep(s.ctx, arrows);
    removeFromInventory(s.ctx, arrows);
    placeOnFloor(s.ctx, arrows, 'dlvl1', 0, 0);
    expect(quiver(s)).toBeNull();
    addToInventory(s.ctx, s.state.playerId, arrows);
    expect(quiver(s)).toBeNull();
  });

  test('wielding a quivered weapon-tool to apply it takes it out of the quiver', async () => {
    const { wieldTool } = await import('../src/itemactions');
    const s = strip();
    const pick = carry(s, 'nh:pick_axe');
    setuqwep(s.ctx, pick);
    expect(wieldTool(s.ctx as unknown as Ctx, ent(s, pick), 'swing')).toBe(true);
    expect(quiver(s)).toBeNull();
    expect(wieldedOf(s)?.id).toBe(pick);
  });
});

describe('remove curse', () => {
  test('uncurses a quivered stack of arrows (mergeable weapons) but not a quivered gem without a sling', () => {
    const s = strip();
    const arrows = carry(s, 'nh:arrow', 20);
    const flint = carry(s, 'nh:flint_stone', 3);
    itemOf(s.state, arrows).buc = 'cursed';
    itemOf(s.state, flint).buc = 'cursed';
    setuqwep(s.ctx, arrows);
    removeCurse(s.ctx as unknown as Ctx, 'uncursed', false, null);
    expect(itemOf(s.state, arrows).buc).toBe('uncursed');
    setuqwep(s.ctx, flint);
    removeCurse(s.ctx as unknown as Ctx, 'uncursed', false, null);
    expect(itemOf(s.state, flint).buc).toBe('cursed');
    carry(s, 'nh:sling', 1, true);
    removeCurse(s.ctx as unknown as Ctx, 'uncursed', false, null);
    expect(itemOf(s.state, flint).buc).toBe('uncursed');
  });
});
