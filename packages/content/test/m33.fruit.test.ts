// m33 step 4: the fruit option and the fruit chain (names, wishes, eating, the juice lines,
// bones), the pet options (pettype, dogname, catname, horsename) and the role-play options
// pauper and nudist. Outcomes: what she is given, what things are called, what is said.
// ref: src/options.c optfn_fruit(), fruitadd(); src/objnam.c xname(), readobjnam(),
// fruit_from_name(); src/mkobj.c mksobj_init(); src/eat.c fprefx(); src/bones.c goodfruit();
// src/restore.c ghostfruit(); src/dog.c makedog(), pet_type(); src/u_init.c ini_inv(),
// knows_object(), pauper_reinit(); src/insight.c show_conduct(); src/worn.c setworn()
import {
  createEngine,
  getPlayer,
  inventoryOf,
  sortedEntities,
  type Ctx,
  type DefId,
  type EntityId,
  type GameState,
  type Json,
  type LevelRef,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { extractBones, importBones, type BonesData } from '../src/bonesfile';
import { showConduct } from '../src/doconduct';
import { edogOf } from '../src/dog';
import { enlightenment } from '../src/enlightenment';
import { currentFruit, fruitChain, fruitname } from '../src/fruit';
import { mksobj, wornSaddle } from '../src/items';
import { mgivenname } from '../src/mname';
import { xnameOf } from '../src/objnam';
import { isKnown } from '../src/o_init';
import { readobjnam, wishNames } from '../src/objnam_read';
import { messagesEn } from '../src/messages.en';
import { OPT } from '../src/opt';
import { isNudist } from '../src/roleplay';
import { achievements, recordAchievement } from '../src/achieve';
import { P_UNSKILLED, weaponSlots } from '../src/skills';
import { roleDefId, raceDefId, type RaceKey, type RoleKey } from '../src/urole';
import { mkWished } from '../src/wish';
import { vanillaMod } from '../src/index';
import { ctxFor, defs, engine, itemOf, levelSetup, obj, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

const SLIME = 'nh:slime_mold';

/** The strip with options set in play. */
function strip(opts: Record<string, Json> = {}): S {
  const s = levelSetup(['.@...']);
  for (const [id, value] of Object.entries(opts))
    s.step({ type: 'option', id: id as DefId, value });
  return s;
}

const name = (state: GameState, id: EntityId): string =>
  render(defs.itemName(state, state.entities[String(id)]!));

/** A new slime mold made as the game makes one (mksobj_init()), in her pack. */
const slimeMold = (s: S): EntityId =>
  mksobj(s.ctx, obj(SLIME), { init: true, carriedBy: s.state.playerId });

const eat = (s: S, id: EntityId): string[] => s.text(s.mod('nh:eat', { item: id }));

/** A new game as `role` with these new-game options. */
function newGame(role: RoleKey, options: Record<string, Json> = {}, seed = 1, race?: RaceKey) {
  return engine.newGame({
    seed,
    character: { role: roleDefId(role), ...(race ? { race: raceDefId(race) } : {}) },
    options,
  });
}

/** Her starting pet (the one tame monster), or undefined. */
const petOf = (state: GameState) =>
  sortedEntities(state).find((e) => e.c.monster?.tame && e.id !== state.playerId);

describe('the fruit option', () => {
  test('default: slime molds are "slime mold", the chain stays unwritten', () => {
    const s = strip();
    const m = slimeMold(s);
    expect(name(s.state, m)).toMatch(/slime molds?$/);
    expect((s.state.modData['nh'] as Record<string, Json>)['fruits']).toBeUndefined();
  });

  test('named in play before any is made: fruit 1 is renamed; names, stacks, the message', () => {
    const s = strip();
    const r = s.step({ type: 'option', id: OPT.fruit, value: ' kumquats ' });
    expect(s.text(r)).toEqual(['Fruit is now "kumquat".']);
    expect(s.state.options[OPT.fruit]).toBe('kumquat'); // singular, as pl_fruit
    expect(fruitChain(s.state)).toEqual([{ fid: 1, name: 'kumquat' }]);
    const m = slimeMold(s);
    itemOf(s.state, m).quantity = 1;
    expect(name(s.state, m)).toMatch(/^(uncursed )?kumquat$/);
    itemOf(s.state, m).quantity = 3;
    // the plural is the ui's makeplural() (the test renderer has none)
    expect(xnameOf(s.state, defs, s.state.entities[String(m)]!)).toEqual({
      key: 'obj.fruit.plural',
      params: { name: 'kumquat' },
    });
    expect(fruitname(s.ctx)).toBe('kumquat');
  });

  test('named again once one exists: a new fruit; the old slime mold keeps its name', () => {
    const s = strip({ [OPT.fruit]: 'kumquat' });
    const old = slimeMold(s);
    s.step({ type: 'option', id: OPT.fruit, value: 'durian' });
    expect(fruitChain(s.state).map((f) => f.name)).toEqual(['durian', 'kumquat']);
    const fresh = slimeMold(s);
    expect(name(s.state, old)).toMatch(/kumquats?$/);
    expect(name(s.state, fresh)).toMatch(/durians?$/);
    expect(itemOf(s.state, fresh).spe).toBe(currentFruit(s.state));
    // back to an existing name: no new fruit
    s.step({ type: 'option', id: OPT.fruit, value: 'kumquat' });
    expect(fruitChain(s.state)).toHaveLength(2);
    expect(currentFruit(s.state)).toBe(itemOf(s.state, old).spe);
  });

  test('a real food\'s name becomes "candied ..."; so do a corpse and a number', () => {
    for (const [typed, kept] of [
      ['apple', 'candied apple'],
      ['fruit', 'candied fruit'], // the slime mold object's name in play
      ['slime mold', 'slime mold'],
      ['newt corpse', 'candied newt corpse'],
      ['tin of spinach', 'candied tin of spinach'],
      ['42', 'candied 42'],
      ['cursed thing', 'candied cursed thing'],
    ] as const) {
      const s = strip({ [OPT.fruit]: typed });
      expect(s.state.options[OPT.fruit] ?? 'slime mold', typed).toBe(kept);
      expect(name(s.state, slimeMold(s)), typed).toContain(kept);
    }
  });

  test('a new game names fruit 1 before anything is made (no food names checked yet, as C)', () => {
    const { state } = newGame('valkyrie', { [OPT.fruit]: 'pears' });
    expect(state.options[OPT.fruit]).toBe('pear');
    expect(fruitChain(state)).toEqual([{ fid: 1, name: 'pear' }]);
    const tin = newGame('valkyrie', { [OPT.fruit]: 'tin of newt' }).state;
    expect(tin.options[OPT.fruit]).toBe('candied tin of newt');
    const { state: plain } = newGame('valkyrie', { [OPT.fruit]: 'slime molds' });
    expect(plain.options[OPT.fruit]).toBeUndefined(); // singular: the default again
    expect((plain.modData['nh'] as Record<string, Json>)['fruits']).toBeUndefined();
  });

  test('100 fruits named and the current one made: "isn\'t very fruitful", no change', () => {
    const s = strip();
    const chain = Array.from({ length: 100 }, (_, i) => ({ fid: 100 - i, name: `f${100 - i}` }));
    (s.state.modData['nh'] as Record<string, Json>)['fruits'] = { cur: 100, chain };
    s.state.options[OPT.fruit] = 'f100';
    const m = slimeMold(s);
    expect(itemOf(s.state, m).spe).toBe(100);
    const r = s.step({ type: 'option', id: OPT.fruit, value: 'durian' });
    expect(s.text(r)).toEqual(["Doing that so many times isn't very fruitful."]);
    expect(s.state.options[OPT.fruit]).toBe('f100');
    expect(fruitChain(s.state)).toHaveLength(100);
    // a fruit already named is fine
    s.step({ type: 'option', id: OPT.fruit, value: 'f7' });
    expect(currentFruit(s.state)).toBe(7);
  });

  test('a leading @, = or { is dropped (the message params read them)', () => {
    const s = strip({ [OPT.fruit]: '@foo' });
    expect(s.state.options[OPT.fruit]).toBe('foo');
  });

  test('eating: the current fruit is yummy, another fruit just delicious', () => {
    const s = strip({ [OPT.fruit]: 'kumquat' });
    const k = slimeMold(s);
    itemOf(s.state, k).buc = 'uncursed';
    s.step({ type: 'option', id: OPT.fruit, value: 'durian' });
    const d = slimeMold(s);
    itemOf(s.state, d).buc = 'uncursed';
    expect(eat(s, d)).toContain('My, this is a yummy durian!');
    expect(eat(s, k)).not.toContain('My, this is a yummy kumquat!');
  });

  test('the juice and the farm lines name the fruit ("slice of pizza": pizza)', () => {
    const s = strip({ [OPT.fruit]: 'slices of pizza' });
    expect(s.state.options[OPT.fruit]).toBe('slice of pizza');
    expect(fruitname(s.ctx)).toBe('pizza');
    const r = render({ key: 'potion.tastes_juice', params: { fruit: fruitname(s.ctx) } });
    expect(r).toBe('This tastes like pizza juice.');
  });
});

describe('wishing for a fruit', () => {
  test('by name, with a count and BUC: that fruit; "slime mold": the current fruit', () => {
    const s = strip({ [OPT.fruit]: 'kumquat' });
    slimeMold(s); // kumquat exists now
    s.step({ type: 'option', id: OPT.fruit, value: 'durian' });
    const names = wishNames(s.state, defs, messagesEn);
    const spec = readobjnam('2 blessed kumquats', names);
    if (spec === null || spec === 'nothing') throw new Error('no spec');
    expect(spec.what).toEqual({ kind: 'type', type: SLIME });
    expect(spec.blessed).toBe(true);
    expect(spec.cnt).toBe(2);
    const kumquat = fruitChain(s.state).find((f) => f.name === 'kumquat')!;
    expect(spec.ftype).toBe(kumquat.fid);
    const id = mkWished(s.ctx as unknown as Ctx, spec, { wizard: true })!;
    expect(itemOf(s.state, id).quantity).toBe(2);
    expect(xnameOf(s.state, defs, s.state.entities[String(id)]!)).toEqual({
      key: 'obj.fruit.plural',
      params: { name: 'kumquat' },
    });
    expect(itemOf(s.state, id).buc).toBe('blessed');
    const plain = readobjnam('slime mold', names);
    if (plain === null || plain === 'nothing') throw new Error('no spec');
    expect(plain.ftype).toBeNull();
    const id2 = mkWished(s.ctx as unknown as Ctx, plain, { wizard: true })!;
    expect(name(s.state, id2)).toMatch(/durians?$/);
  });

  test('a fruit name never hides a real object', () => {
    const s = strip({ [OPT.fruit]: 'dagger' });
    const spec = readobjnam('dagger', wishNames(s.state, defs, messagesEn));
    if (spec === null || spec === 'nothing') throw new Error('no spec');
    const what = spec.what;
    expect(what.kind === 'types' ? what.types : what.kind === 'type' ? [what.type] : []).toEqual([
      'nh:dagger',
    ]);
    expect(spec.ftype).toBeNull();
  });
});

/** An engine with a bones loader and two probe actions (quit, down to DL2). */
const pending: { ref: LevelRef | null; data: BonesData | null } = { ref: null, data: null };
const bonesMod: Mod = {
  id: 'fb',
  version: '1',
  register(api) {
    api.on('loadLevel', (ctx, at, install) => {
      const { ref, data } = pending;
      if (!ref || !data || at.ref.dungeon !== ref.dungeon || at.ref.dlevel !== ref.dlevel)
        return false;
      importBones(ctx, data, at, install);
      pending.data = null;
      return true;
    });
    api.defineAction({
      id: 'fb:quit',
      labelKey: 'fb',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        ctx.endGame({ kind: 'quit', killer: '', turn: ctx.state.turn, depth: 1, level: 1 });
        return 0;
      },
    });
    api.defineAction({
      id: 'fb:down',
      labelKey: 'fb',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        ctx.goToLevel({ dungeon: 'nh:main', dlevel: 2 }, 'down');
        return 0;
      },
    });
  },
};
const eng = createEngine([vanillaMod, bonesMod]);

describe('bones carry the fruit by name', () => {
  test('a kumquat left by a dead hero is a kumquat in a game whose fruit is durian', () => {
    // the dead game: fruit kumquat, a slime mold on her level (and a default one, fruit 1)
    const dead = eng.newGame({ seed: 2, options: { [OPT.fruit]: 'kumquat' } }).state;
    const hero = getPlayer(dead);
    const ctx = ctxFor(dead);
    const k = mksobj(ctx, obj(SLIME), { init: true, at: { ...hero.c.pos! } });
    expect(name(dead, k)).toMatch(/kumquats?$/);
    const data = extractBones(dead, dead.currentLevel, dead.turn);
    // the receiving game: fruit durian, also fruit 1
    const live = eng.newGame({ seed: 3, options: { [OPT.fruit]: 'durian' } }).state;
    pending.ref = { dungeon: 'nh:main', dlevel: 2 };
    pending.data = data;
    eng.step(live, { type: 'mod', action: 'fb:down' as DefId });
    expect(pending.data).toBeNull(); // the bones level was loaded
    const molds = sortedEntities(live).filter(
      (e) => e.def === SLIME && e.c.pos?.level === live.currentLevel,
    );
    const names = molds.map((e) => name(live, e.id));
    expect(names.some((n) => /kumquats?$/.test(n))).toBe(true);
    expect(fruitChain(live).map((f) => f.name)).toContain('kumquat');
    expect(currentFruit(live)).toBe(1); // durian stays hers
    expect(fruitChain(live).find((f) => f.fid === 1)?.name).toBe('durian');
  });
});

describe('the pet options', () => {
  test('pettype dog and dogname: a little dog named Rex', () => {
    const { state } = newGame('valkyrie', { [OPT.pettype]: 'dog', [OPT.dogname]: 'Rex' });
    const pet = petOf(state)!;
    expect(pet.def).toBe('nh:little_dog');
    expect(mgivenname(state, pet.id)).toBe('Rex');
    expect(edogOf({ state }, pet.id)).toBeTruthy();
  });

  test('pettype cat and catname; none: no pet', () => {
    const { state } = newGame('healer', { [OPT.pettype]: 'cat', [OPT.catname]: 'Tom' });
    const pet = petOf(state)!;
    expect(pet.def).toBe('nh:kitten');
    expect(mgivenname(state, pet.id)).toBe('Tom');
    expect(petOf(newGame('healer', { [OPT.pettype]: 'none' }).state)).toBeUndefined();
  });

  test("the role's pet wins over pettype; default dog names; horsename; a pauper's bare pony", () => {
    const wiz = newGame('wizard', { [OPT.pettype]: 'dog' }).state;
    expect(petOf(wiz)?.def).toBe('nh:kitten');
    const sam = newGame('samurai', {}, 1, 'human').state;
    expect(mgivenname(sam, petOf(sam)!.id)).toBe('Hachi');
    const sam2 = newGame('samurai', { [OPT.dogname]: 'Pochi' }, 1, 'human').state;
    expect(mgivenname(sam2, petOf(sam2)!.id)).toBe('Pochi');
    const kn = newGame('knight', { [OPT.horsename]: 'Silver' }, 1, 'human').state;
    const pony = petOf(kn)!;
    expect(pony.def).toBe('nh:pony');
    expect(mgivenname(kn, pony.id)).toBe('Silver');
    expect(wornSaddle(kn, pony.id)).not.toBeNull();
    const poor = newGame('knight', { [OPT.pauper]: true }, 1, 'human').state;
    expect(petOf(poor)?.def).toBe('nh:pony');
    expect(wornSaddle(poor, petOf(poor)!.id)).toBeNull();
  });
});

describe('pauper and nudist', () => {
  test('a pauper starts with nothing, knowing nothing, unskilled, two slots', () => {
    const { state } = newGame('valkyrie', { [OPT.pauper]: true }, 1, 'human');
    expect(inventoryOf(state, state.playerId)).toEqual([]);
    // a Valkyrie knows the ordinary armor (knows_class()): not a pauper
    expect(isKnown(state, defs, defs.object('nh:dwarvish_iron_helm'))).toBe(false);
    const rich = newGame('valkyrie', {}, 1, 'human').state;
    expect(isKnown(rich, defs, defs.object('nh:dwarvish_iron_helm'))).toBe(true);
    const nh = state.modData['nh'] as { skills?: Record<string, number> };
    expect(Object.values(nh.skills ?? {}).every((l) => l <= P_UNSKILLED)).toBe(true);
    expect(weaponSlots({ state })).toBe(2);
    expect(isNudist(state)).toBe(true); // pauper implies nudist
    const lines = showConduct(ctxFor(state) as unknown as Ctx, false).map((m) => render(m));
    expect(lines).toContain('You are without possessions.');
    expect(lines).toContain('You have been faithfully nudist.');
  });

  test("a pauper Wizard knows the force bolt book, a Priest holy water's potion", () => {
    const wiz = newGame('wizard', { [OPT.pauper]: true }, 1, 'human').state;
    expect(isKnown(wiz, defs, defs.object('nh:spellbook_of_force_bolt'))).toBe(true);
    expect(isKnown(wiz, defs, defs.object('nh:spellbook_of_sleep'))).toBe(false);
    const pri = newGame('priest', { [OPT.pauper]: true }, 1, 'human').state;
    expect(isKnown(pri, defs, defs.object('nh:potion_of_water'))).toBe(true);
    expect(isKnown(pri, defs, defs.object('nh:spellbook_of_protection'))).toBe(true);
  });

  test('a nudist gets her kit without armor; wearing armor ends the conduct', () => {
    const { state } = newGame('valkyrie', { [OPT.nudist]: true }, 1, 'human');
    const inv = inventoryOf(state, state.playerId);
    expect(inv.some((o) => o.def === 'nh:dagger')).toBe(true);
    expect(inv.some((o) => defs.object(o.def).class === 'armor')).toBe(false);
    expect(isNudist(state)).toBe(true);
    const ctx = ctxFor(state) as unknown as Ctx;
    expect(showConduct(ctx, false).map((m) => render(m))).toContain(
      'You have been faithfully nudist.',
    );
    expect(enlightenment(ctx).map((m) => render(m))).toContain('You do not wear any armor.');
    // she puts on a shield: the conduct is gone
    const sh = mksobj(ctxFor(state), obj('nh:small_shield'), {
      init: false,
      carriedBy: state.playerId,
    });
    itemOf(state, sh).equipped = 'shield';
    engine.step(state, { type: 'mod', action: 'nh:conduct' as DefId });
    expect(isNudist(state)).toBe(false);
    expect(showConduct(ctx, false).map((m) => render(m))).not.toContain(
      'You have been faithfully nudist.',
    );
  });

  test('the end: a nudist with an achievement has gone without any armor (ACH_NUDE)', () => {
    for (const nudist of [true, false]) {
      const { state } = eng.newGame({
        seed: 1,
        character: { role: roleDefId('valkyrie'), race: raceDefId('human') },
        options: { [OPT.nudist]: nudist },
      });
      recordAchievement({ state }, 'mine');
      eng.step(state, { type: 'mod', action: 'fb:quit' as DefId });
      expect(state.gameOver).not.toBeNull();
      expect(achievements(state).includes('nude'), String(nudist)).toBe(nudist);
    }
  });

  test('without the options: no such lines', () => {
    const { state } = newGame('valkyrie', {}, 1, 'human');
    expect(isNudist(state)).toBe(false);
    const lines = showConduct(ctxFor(state) as unknown as Ctx, false).map((m) => render(m));
    expect(lines.some((l) => /possessions|nudist/.test(l))).toBe(false);
  });
});
