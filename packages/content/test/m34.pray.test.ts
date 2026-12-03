// m34 step 2: prayer and talking artifacts. A successful prayer on her own god's altar brings
// back a former pet whose corpse or statue kept its traits; a demon form may not pray to a lawful
// or neutral god; an undead form praying to a lawful god is turned back ("Vile creature, thou
// durst call upon me?"); offering a former pet's corpse ("So this is how you repay loyalty?");
// the Magic Mirror of Merlin and the Master Key of Thievery whisper rumors when applied or
// wielded. Seeds are searched for wary_dog()'s and pleased()'s draws; outcomes are asserted.
// ref: src/pray.c can_pray(), pray_revive(), prayer_done(), offer_corpse(); src/artifact.c
// arti_speak(); src/apply.c doapply(); src/wield.c ready_weapon()
import {
  cellIndex,
  getLevel,
  getPlayer,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { A_LAWFUL, P, T, hasIntrinsic, setU, uState } from '../src/index';
import { conductOf } from '../src/conduct';
import { initedog } from '../src/dog';
import { christenMonst, mgivenname } from '../src/mname';
import { makeStatue } from '../src/mondeath';
import { mtraitsOf, saveMtraits } from '../src/omonst';
import { polymon } from '../src/polyself';
import { upolyd } from '../src/upoly';
import { oname } from '../src/artistate';
import { addMon, playAs } from './helpers';
import { levelSetup, plainKit } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;
const ROOM = ['.........', '.........', '....@....', '.........', '.........'];

const cx = (s: S): Ctx => s.ctx as unknown as Ctx;
const ent = (s: S, id: EntityId): Entity | undefined => s.state.entities[String(id)];

/** The hero (a neutral human Valkyrie unless changed) in good standing on an altar of `altar`. */
function setup(altar: DefId | null, seed = 1): S {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  for (const k of Object.keys(s.state.entities))
    if (s.state.entities[k]?.c.monster) delete s.state.entities[k];
  if (altar) {
    const level = getLevel(s.state);
    let i = level.palette.indexOf(altar);
    if (i === -1) i = level.palette.push(altar) - 1;
    level.cells[cellIndex(level, s.here.x, s.here.y)] = i;
  }
  setU(s.ctx, { ublesscnt: 0, alignRecord: 5, luck: 0, ugangr: 0 });
  s.step({ type: 'wait' }); // see the level
  return s;
}

/** Prays, answering yes: the rendered messages of the whole prayer. */
function pray(s: S): string[] {
  const ask = s.mod('nh:pray');
  const p = s.state.pendingPrompt?.prompt;
  if (!p) return s.text(ask);
  const r = s.step({ type: 'answer', promptId: p.id, value: true });
  return [...s.text(ask), ...s.text(r)];
}

/** The traits of a pet kitten named Tibbles (the kitten itself is gone). */
function tibbles(s: S): ReturnType<typeof mtraitsOf> {
  const id = addMon(s.state, 'nh:kitten', s.here.x + 2, s.here.y);
  initedog(cx(s), id, true);
  christenMonst(cx(s), id, 'Tibbles');
  const t = mtraitsOf(cx(s), ent(s, id)!);
  delete s.state.entities[String(id)];
  return t;
}

/** A former pet's corpse at her feet. */
function petCorpse(s: S): EntityId {
  const t = tibbles(s);
  const c = s.floor('nh:corpse', { corpseOf: 'nh:kitten' as DefId });
  saveMtraits(cx(s), c, t);
  return c;
}

const kittens = (s: S): Entity[] =>
  Object.values(s.state.entities).filter((e) => e.def === 'nh:kitten' && e.c.monster);

describe('pray_revive()', () => {
  test("a successful prayer on her own god's altar revives a former pet's corpse there, named and tame", () => {
    let tame = 0;
    for (let seed = 1; seed <= 30 && tame === 0; seed++) {
      const s = setup(T.altar_neutral, seed);
      const c = petCorpse(s);
      const t = pray(s);
      expect(t).toContain('You are surrounded by a shimmering light.');
      expect(ent(s, c)).toBeUndefined();
      const k = kittens(s);
      expect(k).toHaveLength(1);
      expect(mgivenname(s.state, k[0]!.id)).toBe('Tibbles');
      if ((k[0]!.c.monster?.tame ?? 0) > 0) tame++;
    }
    expect(tame).toBe(1);
  });

  test("a corpse without traits, or prayer on another god's altar, revives nothing", () => {
    const s = setup(T.altar_neutral);
    const c = s.floor('nh:corpse', { corpseOf: 'nh:kitten' as DefId });
    pray(s);
    expect(ent(s, c)).toBeDefined();
    const s2 = setup(T.altar_lawful);
    const c2 = petCorpse(s2);
    pray(s2);
    expect(ent(s2, c2)).toBeDefined();
    expect(kittens(s2)).toHaveLength(0);
  });

  test("a stoned pet's statue on the altar comes back to life", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = setup(T.altar_neutral, seed);
      const id = addMon(s.state, 'nh:kitten', s.here.x + 2, s.here.y);
      initedog(cx(s), id, true);
      christenMonst(cx(s), id, 'Tibbles');
      const st = makeStatue(cx(s), ent(s, id)!, s.here);
      if (ent(s, st)?.def !== 'nh:statue') continue; // a tiny one may leave rocks
      delete s.state.entities[String(id)]; // (monstone() removes it)
      pray(s);
      expect(ent(s, st)).toBeUndefined();
      const k = kittens(s);
      expect(k).toHaveLength(1);
      expect(mgivenname(s.state, k[0]!.id)).toBe('Tibbles');
      return;
    }
    throw new Error('no statue in 20 seeds');
  });
});

describe('praying in an undead or demon form', () => {
  test('a lawful vampire hears "Vile creature" and falls apart into her own form', () => {
    const s = setup(null);
    setU(s.ctx, { alignType: A_LAWFUL });
    const hp = getPlayer(s.state).c.hp!.cur; // her own
    polymon(cx(s), 'nh:vampire' as DefId, false);
    expect(upolyd(s.state)).toBe(true);
    const t = pray(s);
    expect(t.some((l) => l.endsWith('"Vile creature, thou durst call upon me?"'))).toBe(true);
    expect(t).toContain('You feel like you are falling apart.');
    expect(t).not.toContain('You are surrounded by a shimmering light.');
    expect(upolyd(s.state)).toBe(false);
    const after = getPlayer(s.state).c.hp!.cur;
    expect(after).toBeLessThan(hp);
    expect(after).toBeGreaterThanOrEqual(hp - 20);
  });

  test('a demon may not pray to a lawful or neutral god: no time, no prayer', () => {
    for (const altar of [T.altar_lawful, T.altar_neutral]) {
      const s = setup(altar);
      polymon(cx(s), 'nh:horned_devil' as DefId, false);
      const turn = s.state.turn;
      const t = pray(s);
      const god = altar === T.altar_lawful ? 'lawful' : 'neutral';
      expect(t).toContain(`The very idea of praying to a ${god} god is repugnant to you.`);
      expect(t.some((l) => l.startsWith('You begin praying'))).toBe(false);
      expect(s.state.turn).toBe(turn);
      expect(conductOf(s.state, 'gnostic')).toBe(1); // (C breaks it all the same)
    }
  });

  test('a demon may pray to a chaotic god', () => {
    const s = setup(T.altar_chaotic);
    polymon(cx(s), 'nh:horned_devil' as DefId, false);
    const t = pray(s);
    expect(t.some((l) => l.startsWith('You begin praying'))).toBe(true);
  });
});

describe("offering a former pet's corpse", () => {
  test('"So this is how you repay loyalty?": -3 alignment, aggravate monster, the gods upset', () => {
    const s = setup(T.altar_neutral);
    const c = petCorpse(s);
    const r1 = s.mod('nh:offer');
    const p = s.state.pendingPrompt?.prompt;
    const t = p
      ? [...s.text(r1), ...s.text(s.step({ type: 'answer', promptId: p.id, value: c }))]
      : s.text(r1);
    expect(t).toContain('So this is how you repay loyalty?');
    expect(uState(s.state).alignRecord).toBe(2);
    expect(hasIntrinsic(getPlayer(s.state), P.AGGRAVATE_MONSTER)).toBe(true);
    expect(uState(s.state).ugangr).toBeGreaterThan(0); // gods_upset()
    expect(ent(s, c)).toBeDefined(); // not used up
  });
});

describe('talking artifacts', () => {
  // (not yet identified: "The looking glass named the Magic Mirror of Merlin whispers:", as C)
  test('applying the Magic Mirror of Merlin: it whispers a rumor, which takes a turn', () => {
    const s = setup(null);
    playAs(s.state, 'knight');
    const m = s.carry('nh:mirror');
    oname(cx(s), ent(s, m)!, 'The Magic Mirror of Merlin');
    expect(ent(s, m)!.c.item?.artifact).toBe('nh:magic_mirror_of_merlin');
    const r1 = s.mod('nh:apply', { item: m });
    const p = s.state.pendingPrompt?.prompt;
    expect(p?.kind).toBe('direction');
    expect(s.text(r1).some((l) => l.includes('whispers'))).toBe(false);
    const turn = s.state.turn;
    // cancelling the direction: C's doapply() still lets it speak
    const t = s.text(s.step({ type: 'answer', promptId: p!.id, value: null }));
    expect(t).toContain('The looking glass named the Magic Mirror of Merlin whispers:');
    const line = t[t.indexOf('The looking glass named the Magic Mirror of Merlin whispers:') + 1];
    expect(line).toMatch(/^".+"$/);
    expect(s.state.turn).toBe(turn + 1);
  });

  test('an ordinary mirror says nothing', () => {
    const s = setup(null);
    const m = s.carry('nh:mirror');
    s.mod('nh:apply', { item: m });
    const p = s.state.pendingPrompt?.prompt;
    const turn = s.state.turn;
    const t = s.text(s.step({ type: 'answer', promptId: p!.id, value: null }));
    expect(t.some((l) => l.includes('whispers'))).toBe(false);
    expect(s.state.turn).toBe(turn);
  });

  test('wielding the Master Key of Thievery: it whispers', () => {
    const s = setup(null);
    playAs(s.state, 'rogue');
    const k = s.carry('nh:skeleton_key');
    oname(cx(s), ent(s, k)!, 'The Master Key of Thievery');
    expect(ent(s, k)!.c.item?.artifact).toBe('nh:master_key_of_thievery');
    const t = s.text(s.mod('nh:wield', { item: k }));
    expect(ent(s, k)!.c.item?.equipped).toBe('weapon');
    expect(t).toContain('The key named the Master Key of Thievery whispers:');
  });

  test('applying the Master Key: it whispers once the lock questions end', () => {
    const s = setup(null);
    playAs(s.state, 'rogue');
    const k = s.carry('nh:skeleton_key');
    oname(cx(s), ent(s, k)!, 'The Master Key of Thievery');
    s.mod('nh:apply', { item: k });
    const p = s.state.pendingPrompt?.prompt;
    expect(p?.id).toBe('lock-direction');
    const t = s.text(s.step({ type: 'answer', promptId: p!.id, value: 'e' }));
    expect(t).toContain('The key named the Master Key of Thievery whispers:');
  });
});
