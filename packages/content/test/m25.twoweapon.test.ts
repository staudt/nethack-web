// m25 step 1: two-weapon combat. #twoweapon (X) with can_twoweapon()'s refusals, the second blow
// of hitum(), the two-weapon skill's limits and its training, the inventory names, and the ways
// it ends (wielding, a shield refused, polymorph, slippery fingers, a cursed or dropped second
// weapon, x). Pinned monsters (speed 0, many hit points) and outcomes over many blows.
// ref: src/wield.c can_twoweapon(), drop_uswapwep(), dotwoweapon(), untwoweapon(),
// ready_weapon(); src/uhitm.c hitum(), hmon_hitmon_dmg_recalc(); src/weapon.c
// weapon_hit_bonus(), weapon_dam_bonus(); src/objnam.c doname_base(); src/do_wear.c glibr(),
// canwearobj(); src/polyself.c drop_weapon()
import {
  getPlayer,
  itemsAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { heroAttack, heroWeapon } from '../src/combat';
import { nhData } from '../src/items';
import { polymon } from '../src/polyself';
import { makeGlib } from '../src/glib';
import {
  P_BASIC,
  P_EXPERT,
  P_SKILLED,
  P_UNSKILLED,
  twoWeaponDamBonus,
  twoWeaponHitBonus,
} from '../src/skills';
import { glibr } from '../src/towel';
import { canTwoweapon } from '../src/twoweapon';
import { setSwapWep, swapWep, swapWepCursed, uTwoweap } from '../src/wield';
import { rndcurse } from '../src/sit';
import { addMon, playAs } from './helpers';
import { defs, engine, itemOf, levelSetup, plainKit, render } from './itemHelpers';

const ROOM = ['.........', '.........', '...@.....', '.........', '.........'];
type S = ReturnType<typeof levelSetup>;

/** A Valkyrie (spear wielded, dagger alternate) in a plain room, her small shield gone. */
function setup(seed = 1): S {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  for (const e of Object.values(s.state.entities))
    if (e?.c.item?.carriedBy === s.state.playerId && e.c.item.equipped === 'shield')
      delete s.state.entities[String(e.id)];
  const a = getPlayer(s.state).c.attributes;
  if (a) Object.assign(a, { str: 16, dex: 25 }); // dex 25: toggling never takes a move
  return s;
}

const ent = (s: S, id: EntityId): Entity => {
  const e = s.state.entities[String(id)];
  if (!e) throw new Error(`no entity ${id}`);
  return e;
};
const texts = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
/** The messages `fn` emits through the setup's context. */
function said(s: S, fn: () => void): string[] {
  const events = s.ctx.events as GameEvent[];
  const from = events.length;
  fn();
  return texts(events.slice(from));
}
const ctx = (s: S): Ctx => s.ctx as unknown as Ctx;
const selfOffers = (s: S): string[] =>
  engine
    .query(s.state)
    .actionsFor({ kind: 'self' })
    .flatMap((o) => (o.action.type === 'mod' ? [o.action.action as string] : []));
const itemOffers = (s: S, id: EntityId): string[] =>
  engine
    .query(s.state)
    .actionsFor({ kind: 'item', id })
    .flatMap((o) => (o.action.type === 'mod' ? [o.action.action as string] : []));

/** Carries a new `id` and makes it the wielded weapon. */
function wieldNew(s: S, id: string): EntityId {
  const e = s.carry(id);
  for (const w of Object.values(s.state.entities))
    if (w?.c.item?.carriedBy === s.state.playerId && w.c.item.equipped === 'weapon')
      w.c.item.equipped = null;
  itemOf(s.state, e).equipped = 'weapon';
  return e;
}

/** A pinned jackal east of the hero: speed 0 and 1000 hit points. */
function pin(s: S, def = 'nh:jackal'): EntityId {
  const id = addMon(s.state, def, 4, 2, { asleep: true });
  const e = ent(s, id);
  if (e.c.actor) e.c.actor.speed = 0;
  e.c.hp = { cur: 1000, max: 1000 };
  return id;
}

const X = (s: S) => s.text(s.mod('nh:twoweapon'));

describe('#twoweapon (X)', () => {
  test('a Valkyrie with a spear and a dagger begins and stops two-weapon combat', () => {
    const s = setup();
    const spear = s.byLetter('a');
    const dagger = s.byLetter('b');
    expect(selfOffers(s)).toContain('nh:twoweapon');
    expect(itemOffers(s, spear)).toContain('nh:twoweapon');
    expect(itemOffers(s, dagger)).toContain('nh:twoweapon');
    const t0 = s.state.turn;
    expect(X(s)).toEqual(['You begin two-weapon combat.']);
    expect(uTwoweap(s.state)).toBe(true);
    expect(s.state.turn).toBe(t0); // rnd(20) > Dex 25 never
    expect(render(defs.itemName(s.state, ent(s, spear)))).toMatch(/\(wielded in right hand\)$/);
    expect(render(defs.itemName(s.state, ent(s, dagger)))).toMatch(/\(wielded in left hand\)$/);
    const off = engine.query(s.state).actionsFor({ kind: 'self' });
    expect(
      off.find((o) => o.action.type === 'mod' && o.action.action === 'nh:twoweapon')?.labelKey,
    ).toBe('action.nh:twoweapon.off');
    expect(X(s)).toEqual(['You switch to your primary weapon.']);
    expect(uTwoweap(s.state)).toBe(false);
    expect(render(defs.itemName(s.state, ent(s, spear)))).toMatch(/\(weapon in right hand\)$/);
    expect(render(defs.itemName(s.state, ent(s, dagger)))).toMatch(
      /\(alternate weapon; not wielded\)$/,
    );
  });

  test('beginning takes a move when rnd(20) > Dex', () => {
    const s = setup();
    const a = getPlayer(s.state).c.attributes;
    if (a) a.dex = 3;
    let took = 0;
    for (let i = 0; i < 20; i++) {
      const t0 = s.state.turn;
      X(s); // on
      if (s.state.turn > t0) took++;
      X(s); // off, no time
    }
    expect(took).toBeGreaterThan(10); // 17 in 20 on average
  });

  test("a Healer's form cannot: refused, and not offered", () => {
    const s = setup();
    playAs(s.state, 'healer');
    expect(selfOffers(s)).not.toContain('nh:twoweapon');
    // "Healers aren't able to use two weapons at once." (the ui pluralizes the role)
    expect(s.mod('nh:twoweapon').events).toContainEqual({
      type: 'msg',
      key: 'twoweap.cant_role',
      params: { role: '@role.healer' },
    });
  });

  test('a form with one weapon attack cannot', () => {
    const s = setup();
    said(s, () => polymon(ctx(s), 'nh:hill_orc' as DefId, false));
    expect(X(s)).toEqual(["You can't use two weapons in your current form."]);
  });

  test('empty hands', () => {
    const s = setup();
    s.mod('nh:wield', { item: null });
    expect(X(s)).toEqual(['Your right hand is empty.']);
    setSwapWep(s.ctx, null);
    expect(X(s)).toEqual(['Your hands are empty.']);
    const s2 = setup();
    setSwapWep(s2.ctx, null);
    expect(X(s2)).toEqual(['Your left hand is empty.']);
  });

  test('unsuitable, two-handed, a shield, an artifact', () => {
    let s = setup();
    wieldNew(s, 'nh:bow');
    expect(X(s)[0]).toMatch(/^Your .*bow isn't a suitable primary weapon\.$/);
    s = setup();
    setSwapWep(s.ctx, s.carry('nh:dart', { quantity: 3 }));
    expect(X(s)).toEqual(["Your darts aren't suitable secondary weapons."]);
    s = setup();
    wieldNew(s, 'nh:two_handed_sword');
    expect(X(s)).toEqual(["Your two-handed sword isn't one-handed."]);
    s = setup();
    itemOf(s.state, s.carry('nh:small_shield')).equipped = 'shield';
    expect(X(s)).toEqual(["You can't use two weapons while wearing a shield."]);
    expect(itemOffers(s, s.byLetter('a'))).not.toContain('nh:twoweapon');
    s = setup();
    const sting = s.carry('nh:elven_dagger');
    itemOf(s.state, sting).artifact = 'nh:sting' as DefId;
    itemOf(s.state, sting).name = 'Sting';
    setSwapWep(s.ctx, sting);
    expect(X(s)[0]).toMatch(/resists being held second to another weapon!$/);
    expect(uTwoweap(s.state)).toBe(false);
  });

  test('a cursed second weapon, or slippery fingers, drop it', () => {
    let s = setup();
    const dagger = s.byLetter('b');
    itemOf(s.state, dagger).buc = 'cursed';
    expect(X(s)).toEqual(['Your dagger evades your grasp and drops from your left hand!']);
    expect(itemOf(s.state, dagger).carriedBy).toBeNull();
    expect(itemOf(s.state, dagger).known.buc).toBe(true);
    expect(swapWep(s.ctx)).toBeNull();
    s = setup();
    makeGlib(s.ctx, 10);
    expect(X(s)).toEqual(['Your dagger slips from your left hand!']);
    expect(uTwoweap(s.state)).toBe(false);
  });
});

describe('fighting with two weapons', () => {
  test('every attack strikes twice, and only two-weapon combat trains', () => {
    const s = setup();
    X(s);
    const jackal = pin(s);
    // (skill_init() starts a Basic skill at 20 practice points)
    const adv0 = { ...(nhData(s.ctx).skillAdvance ?? {}) };
    let both = 0;
    for (let i = 0; i < 60; i++) {
      const lines = said(s, () => heroAttack(ctx(s), jackal));
      const blows = lines.filter((l) => /^You (hit|miss) the jackal/.test(l));
      expect(blows).toHaveLength(2);
      if (lines.filter((l) => l.startsWith('You hit')).length === 2) both++;
      ent(s, jackal).c.hp = { cur: 1000, max: 1000 };
    }
    expect(both).toBeGreaterThan(0);
    const adv = nhData(s.ctx).skillAdvance ?? {};
    expect(adv['two_weapon'] ?? 0).toBeGreaterThan(adv0['two_weapon'] ?? 0);
    expect(adv['spear'] ?? 0).toBe(adv0['spear'] ?? 0);
    expect(adv['dagger'] ?? 0).toBe(adv0['dagger'] ?? 0);
  });

  test('without it, one blow per attack and the weapon skill trains', () => {
    const s = setup();
    const jackal = pin(s);
    const adv0 = { ...(nhData(s.ctx).skillAdvance ?? {}) };
    for (let i = 0; i < 40; i++) {
      const lines = said(s, () => heroAttack(ctx(s), jackal));
      expect(lines.filter((l) => /^You (hit|miss) the jackal/.test(l))).toHaveLength(1);
      ent(s, jackal).c.hp = { cur: 1000, max: 1000 };
    }
    const adv = nhData(s.ctx).skillAdvance ?? {};
    expect(adv['two_weapon'] ?? 0).toBe(adv0['two_weapon'] ?? 0);
    expect(adv['spear'] ?? 0).toBeGreaterThan(adv0['spear'] ?? 0);
  });

  test("each weapon takes the lower of its skill and two-weapon combat's, with its bonuses", () => {
    const s = setup();
    const skills = (nhData(s.ctx).skills ??= {});
    skills['spear'] = P_EXPERT;
    skills['dagger'] = P_BASIC;
    skills['two_weapon'] = P_SKILLED;
    X(s);
    expect(heroWeapon(ctx(s), ent(s, s.byLetter('a')))).toMatchObject({
      skill: P_SKILLED,
      twoweap: true,
    });
    expect(heroWeapon(ctx(s), ent(s, s.byLetter('b')))).toMatchObject({
      skill: P_BASIC,
      twoweap: true,
    });
    expect([P_UNSKILLED, P_BASIC, P_SKILLED, P_EXPERT].map(twoWeaponHitBonus)).toEqual([
      -9, -7, -5, -3,
    ]);
    expect([P_UNSKILLED, P_BASIC, P_SKILLED, P_EXPERT].map(twoWeaponDamBonus)).toEqual([
      -3, -1, 0, 1,
    ]);
    X(s); // off: the spear is Expert again
    expect(heroWeapon(ctx(s), ent(s, s.byLetter('a')))?.skill).toBe(P_EXPERT);
  });

  test('a second weapon cursed before the attack spasms and drops', () => {
    const s = setup();
    X(s);
    const jackal = pin(s);
    const dagger = s.byLetter('b');
    itemOf(s.state, dagger).buc = 'cursed';
    const lines = said(s, () => heroAttack(ctx(s), jackal));
    expect(lines[0]).toBe('Your left hand spasms and drops your dagger!');
    expect(lines.filter((l) => /^You (hit|miss) the jackal/.test(l))).toHaveLength(1);
    expect(itemOf(s.state, dagger).carriedBy).toBeNull();
  });
});

describe('the ways two-weapon combat ends', () => {
  test('wielding another weapon', () => {
    let s = setup();
    X(s);
    const ax = s.carry('nh:axe');
    expect(s.text(s.mod('nh:wield', { item: ax })).at(-1)).toBe(
      'You are no longer using two weapons at once.',
    );
    expect(uTwoweap(s.state)).toBe(false);
    s = setup();
    X(s);
    const big = s.carry('nh:two_handed_sword');
    expect(s.text(s.mod('nh:wield', { item: big })).at(-1)).toBe(
      'You can no longer wield two weapons at once.',
    );
  });

  test('a shield cannot be put on', () => {
    const s = setup();
    X(s);
    const shield = s.carry('nh:small_shield');
    expect(s.text(s.mod('nh:wear', { item: shield }))).toEqual([
      'You cannot wear a shield while wielding two weapons.',
    ]);
    expect(itemOf(s.state, shield).equipped).toBeNull();
  });

  test('x swaps the weapons and ends it silently, as 5.0', () => {
    const s = setup();
    X(s);
    expect(s.text(s.mod('nh:swap_weapon'))).toEqual([
      'b - an uncursed +0 dagger (weapon in right hand).',
      'a - an uncursed +1 spear (alternate weapon; not wielded).',
    ]);
    expect(uTwoweap(s.state)).toBe(false);
    s.mod('nh:swap_weapon'); // back: still off
    expect(uTwoweap(s.state)).toBe(false);
  });

  test('dropping the second weapon', () => {
    const s = setup();
    X(s);
    s.mod('nh:drop', { item: s.byLetter('b') });
    expect(uTwoweap(s.state)).toBe(false);
    s.mod('nh:pickup');
    expect(uTwoweap(s.state)).toBe(false);
  });

  test('polymorphing into a form with one weapon attack', () => {
    const s = setup();
    X(s);
    const lines = said(s, () => polymon(ctx(s), 'nh:hill_orc' as DefId, false));
    expect(lines).toContain('You can no longer wield two weapons at once.');
    expect(uTwoweap(s.state)).toBe(false);
  });

  test('a form that cannot wield drops both', () => {
    const s = setup();
    X(s);
    const events = s.ctx.events as GameEvent[];
    const from = events.length;
    polymon(ctx(s), 'nh:jackal' as DefId, false);
    // "You find you must drop your weapons!" (the ui pluralizes)
    expect(events.slice(from)).toContainEqual({
      type: 'msg',
      key: 'polyarm.must_drop_pl',
      params: { what: '@polyarm.drop', whose: '@polyarm.your', which: '@polyarm.weapon' },
    });
    const pos = getPlayer(s.state).c.pos;
    if (!pos) throw new Error('no pos');
    const here = itemsAt(defs, s.state, pos.level, pos.x, pos.y).map((e) => e.def);
    expect(here).toEqual(expect.arrayContaining(['nh:spear', 'nh:dagger']));
  });

  test('slippery fingers: the second weapon first, then the primary', () => {
    const s = setup();
    X(s);
    makeGlib(s.ctx, 10);
    expect(said(s, () => glibr(ctx(s)))).toEqual([
      'Your dagger slips from your left hand.',
      'Your spear also slips from your right hand.',
    ]);
    const s2 = setup();
    setSwapWep(s2.ctx, s2.carry('nh:spear'));
    X(s2);
    makeGlib(s2.ctx, 10);
    expect(said(s2, () => glibr(ctx(s2)))).toEqual([
      'Your spear slips from your left hand.',
      'Your other spear also slips from your right hand.',
    ]);
  });

  test('a curse drops the second weapon at once', () => {
    const s = setup();
    X(s);
    const dagger = s.byLetter('b');
    itemOf(s.state, dagger).buc = 'cursed';
    expect(said(s, () => swapWepCursed(ctx(s), dagger))).toEqual([
      'Your left hand spasms and drops your dagger!',
    ]);
    expect(itemOf(s.state, dagger).carriedBy).toBeNull();
    // rndcurse() reaches it too (the dagger may or may not be among the cursed)
    const s2 = setup();
    X(s2);
    for (let i = 0; i < 20 && uTwoweap(s2.state); i++) rndcurse(ctx(s2));
    expect(uTwoweap(s2.state)).toBe(false);
    expect(canTwoweapon(ctx(s2))).toBe(false);
  });
});

describe('a web, fought with two weapons', () => {
  /** A seen web east of her, two weapons of `a` and `b` (one-handed), two-weapon combat on. */
  function webSetup(a: string, b: string): S {
    const s = setup();
    getPlayer(s.state).c.attributes!.str = 18;
    s.state.levels['dlvl1']?.traps.push({ def: 'nh:web' as DefId, x: 4, y: 2, seen: true });
    wieldNew(s, a);
    setSwapWep(s.ctx, s.carry(b));
    X(s);
    expect(uTwoweap(s.state)).toBe(true);
    return s;
  }
  const fight = (s: S) => s.text(s.mod('nh:fight', { dir: 'e' }));
  const webThere = (s: S): boolean =>
    s.state.levels['dlvl1']?.traps.some((t) => t.x === 4 && t.y === 2) ?? false;

  test('neither a blade: both are named', () => {
    const s = webSetup('nh:club', 'nh:mace');
    expect(fight(s)).toEqual(["You can't cut a web with a club or a mace!"]);
    // the same kind twice: "You can't cut a web with clubs!" (the ui pluralizes)
    const s2 = webSetup('nh:club', 'nh:club');
    expect(s2.mod('nh:fight', { dir: 'e' }).events).toContainEqual({
      type: 'msg',
      key: 'web.cant_cut_with',
      params: { what: { key: 'web.plural', params: { what: '@skill.club' } } },
    });
  });

  test('the second weapon may be the blade, and two-weapon combat trains', () => {
    const s = webSetup('nh:club', 'nh:dagger');
    const before = nhData(s.ctx).skillAdvance?.['two_weapon'] ?? 0;
    for (let i = 0; i < 100 && webThere(s); i++) fight(s);
    expect(webThere(s)).toBe(false);
    expect(nhData(s.ctx).skillAdvance?.['two_weapon'] ?? 0).toBe(before + 1);
  });
});
