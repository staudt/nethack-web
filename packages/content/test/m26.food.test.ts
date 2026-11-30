// m26 step 5: the missing foods. The seven rows (kelp frond, eucalyptus leaf, pear, melon, banana,
// slime mold, candy bar) and what they do: the slime mold's, pear's and the hallucinating eating
// lines, the eucalyptus leaf's cure and its whistle, the candy bar's milk and its wrapper (made,
// read, named), the hallucinating banana, the melon's splat, kelp's pair and the banana as pet
// food. Outcomes are asserted; random rolls are found over seeds or repeated tries.
import { getPlayer, itemsAt, type DefId, type EntityId } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { hungerData, initedog, isSick, makeSick, mksobj } from '../src/index';
import { addToInventory } from '../src/items';
import { messagesEn } from '../src/messages.en';
import { conductOf } from '../src/conduct';
import { ACCFOOD, DOGFOOD, MANFOOD, dogfood } from '../src/dog';
import { makeVomiting } from '../src/hunger';
import { readobjnam, wishNames } from '../src/objnam_read';
import { P, setItimeout } from '../src/props';
import { weaponDescr } from '../src/web';
import { addMon } from './helpers';
import { ctxFor, defs, engine, itemOf, levelSetup, obj, plainKit, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

function make(seed = 1, rows = ['.......', '...@...', '.......']): S {
  const s = levelSetup(rows, seed);
  plainKit(s.state);
  return s;
}
const ent = (s: S, id: EntityId) => s.state.entities[String(id)];
const eat = (s: S, id: EntityId): string[] => s.text(s.mod('nh:eat', { item: id }));
const halluc = (s: S): void => setItimeout(s.state, getPlayer(s.state), P.HALLUC, 100);
const offers = (s: S, id: EntityId) => engine.query(s.state).actionsFor({ kind: 'item', id });
const name = (s: S, id: EntityId): string => render(defs.itemName(s.state, ent(s, id)!));
/** A new item of `def` in her pack, with these item fields set before it can stack. */
function carry(s: S, def: string, it: { spe?: number; buc?: 'blessed' | 'cursed' }): EntityId {
  const id = s.give(def);
  Object.assign(itemOf(s.state, id), it);
  return addToInventory(s.ctx, s.state.playerId, id);
}

describe('the rows', () => {
  test('objects.h order among the foods, with their names', () => {
    const foods = defs.objects.filter((o) => o.class === 'food').map((o) => o.id);
    const order = [
      'nh:kelp_frond',
      'nh:eucalyptus_leaf',
      'nh:apple',
      'nh:orange',
      'nh:pear',
      'nh:melon',
      'nh:banana',
      'nh:carrot',
      'nh:sprig_of_wolfsbane',
      'nh:clove_of_garlic',
      'nh:slime_mold',
      'nh:lump_of_royal_jelly',
      'nh:cream_pie',
      'nh:candy_bar',
      'nh:fortune_cookie',
    ];
    expect(foods.filter((f) => order.includes(f))).toEqual(order);
    const s = make();
    expect(name(s, s.carry('nh:eucalyptus_leaf', { quantity: 2 }))).toBe('2 eucalyptus leaves');
    expect(name(s, s.carry('nh:slime_mold'))).toBe('slime mold');
  });

  test('kelp comes in ones and twos; a candy bar gets one of the twelve wrappers', () => {
    const kelp = new Set<number>();
    const wrappers = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = make(seed);
      kelp.add(itemOf(s.state, mksobj(s.ctx, obj('nh:kelp_frond'))).quantity);
      wrappers.add(itemOf(s.state, mksobj(s.ctx, obj('nh:candy_bar'))).spe);
    }
    expect([...kelp].sort()).toEqual([1, 2]);
    expect(Math.min(...wrappers)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...wrappers)).toBeLessThanOrEqual(12);
    expect(wrappers.size).toBeGreaterThan(5);
  });

  test('"kelp" and "eucalyptus" are wished for by their short names', () => {
    const s = make();
    const names = wishNames(s.state, defs, messagesEn);
    for (const [w, id] of [
      ['kelp', 'nh:kelp_frond'],
      ['eucalyptus', 'nh:eucalyptus_leaf'],
      ['candy bar', 'nh:candy_bar'],
    ] as const) {
      const spec = readobjnam(w, names);
      const what = spec !== null && spec !== 'nothing' ? spec.what : null;
      const types = what?.kind === 'type' ? [what.type] : what?.kind === 'types' ? what.types : [];
      expect(types, w).toEqual([id]);
    }
  });
});

describe('eating them', () => {
  test('"My, this is a yummy slime mold!" ("primo" hallucinating)', () => {
    const s = make();
    expect(eat(s, s.carry('nh:slime_mold'))).toContain('My, this is a yummy slime mold!');
    halluc(s);
    expect(eat(s, s.carry('nh:slime_mold'))).toContain('My, this is a primo slime mold!');
  });

  test('a pear: "Core dumped." (hallucinating, the fake manual page\'s three lines)', () => {
    const s = make();
    expect(eat(s, s.carry('nh:pear'))).toContain('Core dumped.');
    halluc(s);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const t = eat(s, s.carry('nh:pear')).find((l) => l.endsWith('core dumped.'));
      expect(t).toBeDefined();
      seen.add(t!);
      getPlayer(s.state).c.hunger!.nutrition = 900;
    }
    expect(seen.has('Segmentation fault -- core dumped.')).toBe(true);
    expect(seen.has('Bus error -- core dumped.')).toBe(true);
    for (const t of seen)
      expect(
        ['Segmentation fault', 'Bus error', "Yo' mama"].map((x) => `${x} -- core dumped.`),
      ).toContain(t);
  });

  test('the others are delicious ("gnarly" hallucinating); the rations still bland', () => {
    const s = make();
    expect(eat(s, s.carry('nh:banana'))).toContain('This banana is delicious!');
    expect(eat(s, s.carry('nh:melon'))).toContain('This melon is delicious!');
    expect(eat(s, s.carry('nh:kelp_frond'))).toContain('This kelp frond is delicious!');
    halluc(s);
    expect(eat(s, s.carry('nh:banana'))).toContain('This banana is gnarly!');
    getPlayer(s.state).c.hunger!.nutrition = 100;
    const r = eat(s, s.carry('nh:food_ration'));
    expect(r).toContain('Oh wow, like, superior, man!');
  });

  test('a eucalyptus leaf cures sickness and vomiting, unless cursed', () => {
    const s = make();
    makeSick(s.ctx as never, 20, 'killer.food_poisoning', true);
    makeVomiting(s.ctx as never, 15, false);
    const t = eat(s, s.carry('nh:eucalyptus_leaf'));
    expect(t).toContain('You feel cured.  What a relief!');
    expect(t).toContain('You feel much less nauseated now.');
    expect(isSick(s.ctx)).toBe(false);
    expect(hungerData(s.ctx).vomiting).toBe(0);

    const c = make();
    makeSick(c.ctx as never, 20, 'killer.food_poisoning', true);
    makeVomiting(c.ctx as never, 15, false);
    const leaf = carry(c, 'nh:eucalyptus_leaf', { buc: 'cursed' });
    for (let i = 0; i < 4 && ent(c, leaf); i++) c.mod('nh:eat', { item: leaf });
    expect(isSick(c.ctx)).toBe(true);
    expect(hungerData(c.ctx).vomiting).toBeGreaterThan(0);
  });

  test("a candy bar's milk breaks vegan conduct, not vegetarian", () => {
    const s = make();
    expect(conductOf(s.state, 'unvegan')).toBe(0);
    eat(s, carry(s, 'nh:candy_bar', { spe: 3 }));
    expect(conductOf(s.state, 'unvegan')).toBe(1);
    expect(conductOf(s.state, 'unvegetarian')).toBe(0);
    eat(s, s.carry('nh:banana'));
    expect(conductOf(s.state, 'unvegan')).toBe(1);
  });
});

describe("the candy bar's wrapper", () => {
  test('#read: "The wrapper reads: \\"Apollo\\"." (literate, a move); a blank one takes none', () => {
    const s = make();
    const bar = carry(s, 'nh:candy_bar', { spe: 1 });
    expect(
      offers(s, bar).some((o) => o.action.type === 'mod' && o.action.action === 'nh:read'),
    ).toBe(true);
    const t0 = s.state.turn;
    expect(s.text(s.mod('nh:read', { item: bar }))).toEqual(['The wrapper reads: "Apollo".']);
    expect(conductOf(s.state, 'literate')).toBe(1);
    expect(s.state.turn).toBe(t0 + 1);
    expect(s.text(s.mod('nh:read', { item: carry(s, 'nh:candy_bar', { spe: 12 }) }))).toEqual([
      'The wrapper reads: "Wonka Bar".',
    ]);
    const blank = carry(s, 'nh:candy_bar', { spe: 0 });
    const t1 = s.state.turn;
    expect(s.text(s.mod('nh:read', { item: blank }))).toEqual([
      "The candy bar's wrapper is blank.",
    ]);
    expect(s.state.turn).toBe(t1);
    expect(conductOf(s.state, 'literate')).toBe(2);
  });

  test('blind, she cannot feel it', () => {
    const s = make();
    setItimeout(s.state, getPlayer(s.state), P.BLINDED, 50);
    expect(s.text(s.mod('nh:read', { item: carry(s, 'nh:candy_bar', { spe: 2 }) }))).toEqual([
      "You can't feel any Braille writing.",
    ]);
    expect(conductOf(s.state, 'literate')).toBe(0);
  });

  test('bars with different wrappers do not stack; once the game is over the name shows it', () => {
    const s = make();
    const a = carry(s, 'nh:candy_bar', { spe: 2 });
    const b = carry(s, 'nh:candy_bar', { spe: 5 });
    expect(a).not.toBe(b);
    expect(name(s, a)).toBe('candy bar');
    s.state.gameOver = { kind: 'died', killer: '', turn: 1, depth: 1, level: 1 };
    expect(name(s, a)).toBe('candy bar labeled "Moon Crunchy"');
    expect(name(s, b)).toBe('candy bar labeled "The Small Bar"');
  });
});

describe('the eucalyptus leaf as a whistle', () => {
  test('offered as "Use this leaf as a whistle"; a tin whistle unless blessed', () => {
    const s = make();
    const leaf = s.carry('nh:eucalyptus_leaf');
    const apply = offers(s, leaf).find(
      (o) => o.action.type === 'mod' && o.action.action === 'nh:apply',
    );
    expect(apply?.labelKey).toBe('action.nh:apply.leaf');
    expect(render({ key: apply!.labelKey })).toBe('Use this leaf as a whistle');
    expect(s.text(s.mod('nh:apply', { item: leaf }))).toEqual([
      'You produce a high whistling sound.',
    ]);
    itemOf(s.state, leaf).buc = 'cursed';
    expect(s.text(s.mod('nh:apply', { item: leaf }))).toEqual([
      'You produce a shrill whistling sound.',
    ]);
  });

  test('blessed, a magic whistle brings her pet; its blessing wears off 1 time in 49', () => {
    const s = make(1, ['.........', '...@.....', '.........']);
    const pet = addMon(s.state, 'nh:kitten', 8, 2);
    initedog(Object.assign(ctxFor(s.state), { interrupt() {}, endGame() {} }) as never, pet, true);
    const leaf = carry(s, 'nh:eucalyptus_leaf', { buc: 'blessed' });
    const t = s.text(s.mod('nh:apply', { item: leaf }));
    expect(t[0]).toBe('You produce a strange whistling sound.');
    const p = ent(s, pet)!.c.pos!;
    expect(Math.max(Math.abs(p.x - 3), Math.abs(p.y - 1))).toBe(1);
    let glowed: string[] | null = null;
    for (let i = 0; i < 600 && !glowed; i++) {
      const r = s.text(s.mod('nh:apply', { item: leaf }));
      if (r.includes('Your eucalyptus leaf glows brown.')) glowed = r;
      else expect(itemOf(s.state, leaf).buc).toBe('blessed');
    }
    expect(glowed?.[0]).toBe('You produce a strange whistling sound.');
    expect(itemOf(s.state, leaf)).toMatchObject({ buc: 'uncursed', known: { buc: true } });
    expect(s.text(s.mod('nh:apply', { item: leaf }))).toEqual([
      'You produce a high whistling sound.',
    ]);
  });
});

describe('the hallucinating banana', () => {
  test('applied only while hallucinating: "It rings! ... But no-one answers."', () => {
    const s = make();
    const banana = s.carry('nh:banana');
    const applies = () =>
      offers(s, banana).some((o) => o.action.type === 'mod' && o.action.action === 'nh:apply');
    expect(applies()).toBe(false);
    halluc(s);
    expect(applies()).toBe(true);
    expect(s.text(s.mod('nh:apply', { item: banana }))).toEqual([
      'It rings! ... But no-one answers.',
    ]);
    expect(ent(s, banana)).toBeDefined();
  });
});

describe("the melon's splat", () => {
  test('thrown, "Splat!" where it lands, and gone (unless it resists, 1 in 100)', () => {
    let splats = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = make(seed, ['.......', '.@.....', '.......']);
      const melon = s.carry('nh:melon');
      const t = s.mod('nh:throw', { item: melon });
      const r = s.text(s.step({ type: 'answer', promptId: t.prompt!.id, value: 'e' }));
      const left = Object.values(s.state.entities).filter((e) => e?.def === 'nh:melon');
      if (r.includes('Splat!')) {
        splats++;
        expect(left).toHaveLength(0);
      } else expect(left).toHaveLength(1);
    }
    expect(splats).toBeGreaterThanOrEqual(5);
  });

  test('kicked, it splats too', () => {
    let splats = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = make(seed, ['.......', '...@...', '.......']);
      const melon = s.give('nh:melon', { at: { level: 'dlvl1', x: 4, y: 1 } });
      const r = s.text(s.mod('nh:kick', { dir: 'e' }));
      if (r.includes('Splat!')) {
        splats++;
        expect(ent(s, melon)).toBeUndefined();
        expect(itemsAt(s.ctx.defs, s.state, 'dlvl1', 4, 1)).toHaveLength(0);
      }
    }
    expect(splats).toBeGreaterThan(0);
  });
});

describe('other uses', () => {
  test('a banana: what monkeys like best; a yeti or a kitten takes it only starving', () => {
    const s = make();
    const ctx = ctxFor(s.state);
    const banana = ent(s, s.give('nh:banana', { at: s.here }))!;
    const want = (def: string): number => dogfood(ctx, ent(s, addMon(s.state, def, 5, 0))!, banana);
    expect(want('nh:monkey')).toBe(DOGFOOD);
    expect(want('nh:yeti')).toBe(MANFOOD);
    expect(want('nh:kitten')).toBe(MANFOOD);
    expect(want('nh:pony')).toBe(ACCFOOD);
  });

  test('a flint stone in a sling is a "stone" (is_graystone())', () => {
    expect(weaponDescr({ defs }, { id: 1, def: 'nh:flint_stone' as DefId, c: {} })).toBe(
      '@web.descr.stone',
    );
    expect(weaponDescr({ defs }, { id: 1, def: 'nh:ruby' as DefId, c: {} })).toBe('@web.descr.gem');
  });
});
