// m33 step 7: the `count` action (C's multi) and ctx.multi()
import { beforeEach, describe, expect, test } from 'vitest';
import { MAX_COUNT, createEngine } from '../src/engine';
import { stateHash } from '../src/hash';
import type { PlayerAction } from '../src/types/action';
import type { DefId, Json } from '../src/types/common';
import type { GameState } from '../src/types/state';
import type { Mod } from '../src/types/mod';
import { actionsMod, terrainMod } from './helpers/fakeMods';

const ctl = {
  /** ctx.multi() seen by each performance of fk:tick */
  seen: [] as number[],
  cost: 12,
  interruptAt: 0,
  askAt: 0,
  walks: 0,
  walkMax: 100,
  startAt: 0,
};

beforeEach(() => {
  ctl.seen = [];
  ctl.cost = 12;
  ctl.interruptAt = 0;
  ctl.askAt = 0;
  ctl.walks = 0;
  ctl.walkMax = 100;
  ctl.startAt = 0;
});

const fkCount = (api: Parameters<Mod['register']>[0]): void => {
  api.defineAction({
    id: 'fk:tick',
    labelKey: 'a.tick',
    handles: 'mod',
    offer: () => [],
    perform(ctx) {
      ctl.seen.push(ctx.multi());
      const k = ctl.seen.length;
      if (k === ctl.interruptAt) {
        ctx.interrupt();
        ctl.seen.push(ctx.multi()); // nomul(0): no repeats left at once
      }
      if (k === ctl.askAt) ctx.ask({ id: 'p1', kind: 'yn', key: 'q' }, 'fk:tick', null);
      if (k === ctl.startAt)
        ctx.state.occupation = { action: { type: 'mod', action: 'fk:walk' }, data: null };
      return k === ctl.askAt ? 0 : ctl.cost;
    },
    answer: () => 0,
  });
  api.defineAction({
    id: 'fk:walk',
    labelKey: 'a.walk',
    handles: 'mod',
    offer: () => [],
    perform(ctx) {
      ctl.walks++;
      ctl.seen.push(ctx.multi());
      return 12;
    },
    continues: () => ctl.walks < ctl.walkMax,
  });
};

const engine = createEngine([terrainMod(), actionsMod(fkCount)]);
const fresh = (): GameState => engine.newGame({ seed: 5, width: 40, height: 15 }).state;
const mod = (action: DefId, args?: Json): PlayerAction =>
  args === undefined ? { type: 'mod', action } : { type: 'mod', action, args };
const count = (n: number, action: PlayerAction): PlayerAction => ({ type: 'count', n, action });
const CONT: PlayerAction = { type: 'continue' };

/** Sends the action, then `continue` while the step says so; the turns it took. */
function run(s: GameState, a: PlayerAction): number {
  const t = s.turn;
  let r = engine.step(s, a);
  for (let i = 0; r.continuing && i < 1000; i++) r = engine.step(s, CONT);
  return s.turn - t;
}

describe('the count action (C multi)', () => {
  test('performs the action n times, one per step; ctx.multi() counts down to 0', () => {
    const s = fresh();
    const r = engine.step(s, count(4, mod('fk:tick')));
    expect(r.continuing).toBe(true);
    expect(s.occupation).toEqual({ action: mod('fk:tick'), data: null, count: 3 });
    expect(run(s, CONT)).toBe(3);
    expect(ctl.seen).toEqual([3, 2, 1, 0]);
    expect(s.occupation).toBeNull();
  });

  test('a count of 1 is one performance with multi 0 and no occupation left', () => {
    const s = fresh();
    expect(engine.step(s, count(1, mod('fk:tick'))).continuing).toBe(false);
    expect(ctl.seen).toEqual([0]);
  });

  test('without a count ctx.multi() is 0', () => {
    const s = fresh();
    engine.step(s, mod('fk:tick'));
    engine.step(s, mod('fk:walk'));
    expect(ctl.seen).toEqual([0, 0]);
  });

  test('an interrupt ends it (and multi reads 0 at once)', () => {
    ctl.interruptAt = 2;
    const s = fresh();
    expect(run(s, count(10, mod('fk:tick')))).toBe(2);
    expect(ctl.seen).toEqual([9, 8, 0]);
    expect(s.occupation).toBeNull();
  });

  test('a performance that takes no time ends it', () => {
    ctl.cost = 0;
    const s = fresh();
    expect(engine.step(s, count(5, mod('fk:tick'))).continuing).toBe(false);
    expect(ctl.seen).toEqual([4]);
  });

  test('a prompt ends it', () => {
    ctl.askAt = 3;
    const s = fresh();
    run(s, count(10, mod('fk:tick')));
    expect(ctl.seen).toHaveLength(3);
    expect(s.occupation).toBeNull();
    expect(s.pendingPrompt?.prompt.id).toBe('p1');
  });

  test('another action cancels it', () => {
    const s = fresh();
    engine.step(s, count(10, mod('fk:tick')));
    engine.step(s, { type: 'wait' });
    expect(s.occupation).toBeNull();
    expect(engine.step(s, CONT).continuing).toBe(false);
    expect(ctl.seen).toEqual([9]);
  });

  test('a multi-turn action is capped at n moves, and its own continues still stops it', () => {
    const s = fresh();
    expect(run(s, count(3, mod('fk:walk')))).toBe(3);
    expect(ctl.walks).toBe(3);
    expect(ctl.seen).toEqual([2, 1, 0]);
    ctl.walks = 0;
    ctl.walkMax = 2;
    run(s, count(10, mod('fk:walk')));
    expect(ctl.walks).toBe(2);
  });

  test('an action that starts another occupation ends the count; that occupation goes on by its own continues', () => {
    ctl.startAt = 1;
    ctl.walkMax = 2;
    const s = fresh();
    run(s, count(10, mod('fk:tick')));
    expect(ctl.seen).toEqual([9, 0, 0]); // the tick, then two walks without a count
    expect(ctl.walks).toBe(2);
  });

  test('a counted move repeats the move', () => {
    const s = fresh();
    const hero = (): Json => {
      const p = s.entities[String(s.playerId)]?.c.pos;
      return p ? { x: p.x, y: p.y } : null;
    };
    const before = hero();
    engine.step(s, count(2, { type: 'move', dir: 'e' }));
    expect(s.occupation?.action).toEqual({ type: 'move', dir: 'e' });
    engine.step(s, CONT);
    expect(s.occupation).toBeNull();
    expect(hero()).not.toEqual(before);
  });

  test('bad counts and uncountable actions throw before anything changes', () => {
    const s = fresh();
    const h = stateHash(s);
    for (const n of [0, -1, 1.5, MAX_COUNT + 1, Number.NaN])
      expect(() => engine.step(s, count(n, mod('fk:tick')))).toThrow(RangeError);
    for (const a of [
      count(2, mod('fk:tick')),
      { type: 'option', id: 'nh:x', value: true },
      { type: 'answer', promptId: 'p', value: null },
      CONT,
    ] as PlayerAction[])
      expect(() => engine.step(s, count(2, a))).toThrow(/cannot repeat/);
    expect(stateHash(s)).toBe(h);
    expect(ctl.seen).toEqual([]);
    expect(() => engine.step(s, count(MAX_COUNT, mod('fk:tick')))).not.toThrow();
  });

  test('a counted state saves, loads and goes on the same', () => {
    const a = fresh();
    engine.step(a, count(5, mod('fk:tick')));
    const replay = {
      seed: 5,
      width: 40,
      height: 15,
      mods: [],
      character: {
        role: 'nh:hero' as const,
        race: 'nh:race_human' as const,
        gender: 'female' as const,
        align: 0 as const,
      },
      actions: [],
    };
    const b = engine.load(engine.save(a, replay)).state;
    expect(b.occupation).toEqual({ action: mod('fk:tick'), data: null, count: 4 });
    run(a, CONT);
    run(b, CONT);
    expect(stateHash(b)).toBe(stateHash(a));
  });
});
