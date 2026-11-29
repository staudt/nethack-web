// m25 step 2: attribute exercise. ref: src/attrib.c exercise(), exerper(), exerchk()
import { describe, expect, test } from 'vitest';
import { getPlayer, type GameState } from '@nh/core';
import { aexe, exercise, nextAttribCheck, setAexe, type ExAttr } from '../src/exercise';
import { exerchk } from '../src/exerchk';
import { abase, setAbase } from '../src/attrstate';
import { setUpoly } from '../src/upoly';
import { discover, isKnown } from '../src/o_init';
import { keys, room } from './m9helpers';

const hero = (s: GameState) => getPlayer(s);

/** The hero in a lit room on a turn when exerper() checks nothing (not a multiple of 5). */
function game(seed = 1) {
  const r = room(seed);
  r.state.turn = 601;
  return r;
}

function polymorph(state: GameState): void {
  setUpoly(state, {
    form: 'nh:newt',
    mtimedone: 50,
    uhp: { cur: 10, max: 10 },
    mfemale: true,
    macurr: { ...hero(state).c.attributes! },
  });
}

describe('exercise()', () => {
  test('a gain adds 0 or 1, never at 18 or more; a loss takes 0 or 1', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { ctx, state } = game(seed);
      const a = hero(state).c.attributes!;
      a.dex = 18;
      for (let i = 0; i < 10; i++) exercise(ctx, 'dex', true);
      expect(aexe(state, 'dex')).toBe(0);
      a.wis = 3;
      for (let i = 0; i < 10; i++) exercise(ctx, 'wis', true);
      expect(aexe(state, 'wis')).toBeGreaterThan(0);
      expect(aexe(state, 'wis')).toBeLessThanOrEqual(10);
      for (let i = 0; i < 10; i++) exercise(ctx, 'con', false);
      expect(aexe(state, 'con')).toBeLessThanOrEqual(0);
      expect(aexe(state, 'con')).toBeGreaterThanOrEqual(-10);
    }
  });

  test('accumulates no further at AVAL (50), and never for Int or Cha', () => {
    const { ctx, state } = game();
    hero(state).c.attributes!.str = 3;
    setAexe(ctx, 'str', 50);
    setAexe(ctx, 'con', -50);
    for (let i = 0; i < 20; i++) {
      exercise(ctx, 'str', true);
      exercise(ctx, 'con', false);
      exercise(ctx, 'int', true);
      exercise(ctx, 'cha', false);
    }
    expect(aexe(state, 'str')).toBe(50);
    expect(aexe(state, 'con')).toBe(-50);
    expect(aexe(state, 'int')).toBe(0);
    expect((state.modData['nh'] as { aexe?: object }).aexe).toEqual({ str: 50, con: -50 });
  });

  test('no physical exercise while polymorphed; Wisdom still counts', () => {
    const { ctx, state } = game();
    const a = hero(state).c.attributes!;
    a.str = a.wis = 3;
    polymorph(state);
    for (let i = 0; i < 30; i++) {
      exercise(ctx, 'str', true);
      exercise(ctx, 'wis', true);
    }
    expect(aexe(state, 'str')).toBe(0);
    expect(aexe(state, 'wis')).toBeGreaterThan(0);
  });
});

describe('exerchk()', () => {
  test('first tests at turn 600, then every rn1(200, 800) turns', () => {
    const { ctx, state } = game();
    expect(nextAttribCheck(state)).toBe(600);
    state.turn = 599;
    exerchk(ctx);
    expect(nextAttribCheck(state)).toBe(600);
    state.turn = 601;
    exerchk(ctx);
    const next = nextAttribCheck(state);
    expect(next).toBeGreaterThanOrEqual(1400);
    expect(next).toBeLessThan(1600);
    state.turn = next - 1;
    exerchk(ctx);
    expect(nextAttribCheck(state)).toBe(next);
  });

  test('waits while the hero is helpless', () => {
    const { ctx, state } = game();
    hero(state).c.helpless = { until: 700, reasonKey: 'helpless.sleeping' };
    exerchk(ctx);
    expect(nextAttribCheck(state)).toBe(600);
  });

  const cases: [ExAttr, number, string][] = [
    ['str', 1, 'exercise.gain.str'],
    ['str', -1, 'exercise.loss.str'],
    ['wis', 1, 'exercise.gain.wis'],
    ['wis', -1, 'exercise.loss.wis'],
    ['dex', 1, 'exercise.gain.dex'],
    ['dex', -1, 'exercise.loss.dex'],
    ['con', 1, 'exercise.gain.con'],
    ['con', -1, 'exercise.loss.con'],
  ];
  test.each(cases)('%s by %i: the attribute moves with its message', (attr, sign, key) => {
    let changed = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { ctx, state } = game(seed);
      setAbase(ctx, attr, 12);
      setAexe(ctx, attr, 40 * sign);
      exerchk(ctx);
      const moved = abase(state, attr) === 12 + sign;
      // either the attribute moved, with the message and the accumulator cleared, or nothing
      // happened and the accumulator halved
      expect(keys(ctx).includes(key), `seed ${seed}`).toBe(moved);
      expect(aexe(state, attr), `seed ${seed}`).toBe(moved ? 0 : 20 * sign);
      if (moved) changed++;
    }
    expect(changed).toBeGreaterThan(0);
  });

  test('no change past 18 by exercise or below the minimum by abuse; still halves', () => {
    const { ctx, state } = game();
    setAbase(ctx, 'dex', 18);
    setAexe(ctx, 'dex', 45);
    setAbase(ctx, 'con', 3);
    setAexe(ctx, 'con', -45);
    exerchk(ctx);
    expect(abase(state, 'dex')).toBe(18);
    expect(abase(state, 'con')).toBe(3);
    expect(aexe(state, 'dex')).toBe(22);
    expect(aexe(state, 'con')).toBe(-22);
    expect(keys(ctx).filter((k) => k.startsWith('exercise.'))).toEqual([]);
  });

  test('while polymorphed only Wisdom moves; the rest wears off', () => {
    let wisMoved = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const { ctx, state } = game(seed);
      polymorph(state);
      setAbase(ctx, 'str', 12);
      setAbase(ctx, 'wis', 12);
      setAexe(ctx, 'str', 48);
      setAexe(ctx, 'wis', 48);
      exerchk(ctx);
      expect(abase(state, 'str')).toBe(12);
      expect(aexe(state, 'str')).toBe(24);
      if (abase(state, 'wis') === 13) wisMoved++;
    }
    expect(wisMoved).toBeGreaterThan(0);
  });

  test('a successful adjattrib() clears the accumulator', async () => {
    const { adjattrib } = await import('../src/attrstate');
    const { ctx, state } = game();
    setAbase(ctx, 'con', 12);
    setAexe(ctx, 'con', -30);
    expect(adjattrib(ctx, 'con', 1, false)).toBe(true);
    expect(aexe(state, 'con')).toBe(0);
  });
});

describe('exerper()', () => {
  test('every 10 turns a fed hero exercises Con; a Satiated one abuses Dex', () => {
    const { ctx, state } = game();
    hero(state).c.attributes!.con = 3;
    hero(state).c.attributes!.dex = 10;
    hero(state).c.hunger = { nutrition: 900, state: 'not_hungry' };
    for (let t = 0; t < 20; t++) {
      state.turn = 10 * (t + 1);
      exerchk(ctx);
    }
    expect(aexe(state, 'con')).toBeGreaterThan(0);
    expect(aexe(state, 'dex')).toBe(0);
    hero(state).c.hunger = { nutrition: 1500, state: 'satiated' };
    for (let t = 0; t < 20; t++) {
      state.turn = 10 * (t + 21);
      exerchk(ctx);
    }
    expect(aexe(state, 'dex')).toBeLessThan(0);
  });
});

describe('exercise sites', () => {
  test('exerchk() waits while she runs or travels', () => {
    for (const action of ['nh:run', 'nh:travel'] as const) {
      const { ctx, state } = game();
      setAexe(ctx, 'con', 40);
      state.occupation = { action: { type: 'mod', action }, data: null };
      exerchk(ctx);
      expect(nextAttribCheck(state)).toBe(600);
      expect(aexe(state, 'con')).toBe(40);
    }
  });

  test('a worn dunce cap holds Wisdom at the check: no change and no line', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const r = room(seed);
      const cap = r.carry('nh:dunce_cap');
      r.mod('nh:wear', { item: cap });
      expect(hero(r.state).c.attributes!.wis).toBe(6);
      r.state.turn = 601;
      setAbase(r.ctx, 'wis', 10);
      setAexe(r.ctx, 'wis', 49);
      exerchk(r.ctx);
      expect(hero(r.state).c.attributes!.wis).toBe(6);
      expect(aexe(r.state, 'wis')).toBe(24);
      expect(keys(r.ctx).filter((k) => k.startsWith('exercise.') || k.startsWith('attr.'))).toEqual(
        [],
      );
    }
  });

  test('identifying a new type exercises Wisdom; a known type and the starting kit do not', () => {
    let gained = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { ctx, state } = game(seed);
      hero(state).c.attributes!.wis = 3;
      const [a, b] = ['nh:potion_of_sleeping', 'nh:scroll_of_light'] as const;
      expect(isKnown(state, ctx.defs, ctx.defs.object(a))).toBe(false);
      expect(isKnown(state, ctx.defs, ctx.defs.object(b))).toBe(false);
      discover(ctx, a);
      const after = aexe(state, 'wis');
      expect(after).toBeGreaterThanOrEqual(0);
      expect(after).toBeLessThanOrEqual(1);
      gained += after;
      discover(ctx, a); // already known
      discover(ctx, b, false); // discover_object(.., credit_hero FALSE)
      expect(isKnown(state, ctx.defs, ctx.defs.object(b))).toBe(true);
      expect(aexe(state, 'wis')).toBe(after);
    }
    expect(gained).toBeGreaterThan(0);
  });
});
