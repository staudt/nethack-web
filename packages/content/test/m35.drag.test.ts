// m35 step 3: dragging the ball and chain. Walking away from the ball drags the chain, then the
// ball (at the cost of two more moves); a burdened-beyond-burdened hero cannot drag it; the chain
// on a pit jerks her back; down the stairs the ball drags her ("The iron ball drags you
// downstairs!", "smacks into you!"); through a trap door it falls on her head (a hard helmet
// helps); the thrown attached ball pulls her after it; hurtling with the ball on the floor is a
// tug; a teleport within reach of the ball moves the chain only. Seeds are searched for the
// draws; outcomes are asserted.
// ref: src/ball.c drag_ball(), move_bc(), drop_ball(), ballfall(), drag_down(), litter();
// src/hack.c domove_core(); src/teleport.c teleds(); src/do.c goto_level(); src/dothrow.c
// throwit(), hurtle()
import {
  getLevel,
  getPlayer,
  inventoryOf,
  type Ctx,
  type DefId,
  type Entity,
  type GameState,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { bcOrder, punished, uball, uchain } from '../src/ballstate';
import { punish } from '../src/ball';
import { nearCapacity } from '../src/stats';
import { hurtle } from '../src/hurtle';
import { teleds } from '../src/trap';
import { ctxFor, defs, engine, itemOf, levelSetup, plainKit, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;
const ROOM = [
  '...............',
  '...............',
  '..@............',
  '...............',
  '...............',
];

/** The test ctx with `interrupt()` (nomul(0) callers outside an engine step). */
const cx = (s: { ctx: unknown }): Ctx => {
  const c = s.ctx as unknown as Ctx;
  if (!(c as Partial<Ctx>).interrupt) (c as { interrupt: () => void }).interrupt = () => {};
  return c;
};
const at = (e: Entity | null | undefined) => e?.c.pos && { x: e.c.pos.x, y: e.c.pos.y };
const heroAt = (state: GameState) => {
  const p = getPlayer(state).c.pos!;
  return { x: p.x, y: p.y };
};

/** A room as large as a generated level must be (a fall makes the level below like it). */
const BIG = [...ROOM, ...ROOM.map((r) => r.replace('@', '.'))].map((r) => r + '.....');

function setup(seed = 1, rows = ROOM): S {
  const s = levelSetup(rows, seed);
  plainKit(s.state);
  s.step({ type: 'wait' });
  punish(cx(s), null);
  return s;
}

const east = (s: S): string[] => s.text(s.step({ type: 'move', dir: 'e' }));

describe('drag_ball() on a walk', () => {
  test('the chain follows her, then the ball is dragged behind it', () => {
    const s = setup();
    const { x, y } = s.here;
    east(s); // still in reach: nothing moves
    expect(at(uchain(s.state))).toEqual({ x, y });
    east(s); // the chain comes between her and the ball
    expect(heroAt(s.state)).toEqual({ x: x + 2, y });
    expect(at(uball(s.state))).toEqual({ x, y });
    expect(at(uchain(s.state))).toEqual({ x: x + 1, y });
    const turn = s.state.turn;
    east(s); // out of reach: the ball is dragged to the chain's square, the chain to hers
    expect(heroAt(s.state)).toEqual({ x: x + 3, y });
    expect(at(uball(s.state))).toEqual({ x: x + 1, y });
    expect(at(uchain(s.state))).toEqual({ x: x + 2, y });
    expect(bcOrder(s.state)).toBe('differ');
    // dragging costs two more moves (nomul(-2))
    expect(s.state.turn - turn).toBeGreaterThanOrEqual(3);
  });

  test('a hero carrying the ball is followed by the chain alone', () => {
    const s = setup();
    s.mod('nh:pickup');
    const ball = uball(s.state)!;
    expect(ball.c.item?.carriedBy).toBe(s.state.playerId);
    for (let i = 0; i < 4; i++) east(s);
    const h = heroAt(s.state);
    expect(h).toEqual({ x: s.here.x + 4, y: s.here.y });
    const c = at(uchain(s.state))!;
    expect(Math.max(Math.abs(c.x - h.x), Math.abs(c.y - h.y))).toBeLessThanOrEqual(1);
  });

  test('stressed, she cannot carry all that and also drag the heavy iron ball', () => {
    const s = setup();
    east(s);
    east(s);
    while (nearCapacity(s.state, defs, s.state.playerId) < 2) s.carry('nh:heavy_iron_ball');
    const t = east(s);
    expect(t).toContain('You cannot carry all that and also drag the heavy iron ball.');
    expect(heroAt(s.state)).toEqual({ x: s.here.x + 2, y: s.here.y });
    expect(at(uball(s.state))).toEqual({ x: s.here.x, y: s.here.y });
  });

  test('the chain on a pit jerks her back onto it, the ball with her', () => {
    const s = setup();
    const { x, y } = s.here;
    east(s);
    east(s);
    getLevel(s.state).traps.push({ def: 'nh:pit' as DefId, x: x + 1, y, seen: true });
    const t = east(s);
    expect(t).toContain('You are jerked back by the iron ball!');
    expect(heroAt(s.state)).toEqual({ x: x + 1, y });
    expect(at(uball(s.state))).toEqual({ x: x + 1, y });
    expect(at(uchain(s.state))).toEqual({ x: x + 1, y });
  });
});

describe('teleds()', () => {
  test('a teleport within reach of the ball moves the chain only', () => {
    const s = setup();
    const { x, y } = s.here;
    teleds(cx(s), x + 2, y, { teleport: true });
    expect(heroAt(s.state)).toEqual({ x: x + 2, y });
    expect(at(uball(s.state))).toEqual({ x, y });
    expect(at(uchain(s.state))).toEqual({ x: x + 1, y });
  });

  test('a teleport out of reach brings the ball and chain to her new square', () => {
    const s = setup();
    const { x, y } = s.here;
    teleds(cx(s), x + 8, y + 1, { teleport: true });
    expect(at(uball(s.state))).toEqual({ x: x + 8, y: y + 1 });
    expect(at(uchain(s.state))).toEqual({ x: x + 8, y: y + 1 });
    expect(bcOrder(s.state)).toBe('chain');
  });
});

describe('hurtle()', () => {
  test('with the ball on the floor she only feels a tug', () => {
    const s = setup();
    const before = heroAt(s.state);
    const out: string[] = [];
    const ctx = cx(s);
    const emit = ctx.emit;
    ctx.emit = (e) => {
      if (e.type === 'msg')
        out.push(render({ key: e.key, ...(e.params ? { params: e.params } : {}) }));
      emit(e);
    };
    hurtle(ctx, 1, 0, 3, true);
    expect(out).toContain('You feel a tug from the iron ball.');
    expect(heroAt(s.state)).toEqual(before);
  });
});

describe('throwing the attached ball', () => {
  test('it flies at most 5 squares and pulls her to the square before it', () => {
    const s = setup();
    const { x, y } = s.here;
    const h = getPlayer(s.state);
    if (h.c.attributes) h.c.attributes.str = 18;
    s.mod('nh:pickup');
    const ball = uball(s.state)!;
    s.mod('nh:throw', { item: ball.id });
    const p = s.state.pendingPrompt?.prompt;
    if (!p) throw new Error('no prompt');
    engine.step(s.state, { type: 'answer', promptId: p.id, value: 'e' });
    expect(at(uball(s.state))).toEqual({ x: x + 5, y });
    expect(heroAt(s.state)).toEqual({ x: x + 4, y });
    expect(at(uchain(s.state))).toEqual({ x: x + 4, y });
    expect(punished(s.state)).toBe(true);
  });
});

describe('between levels', () => {
  function atStairs(seed: number) {
    const { state } = engine.newGame({ seed });
    for (const k of Object.keys(state.entities))
      if (state.entities[k]?.c.monster && Number(k) !== state.playerId) delete state.entities[k];
    const level = getLevel(state);
    const down = level.down!;
    const hero = getPlayer(state);
    hero.c.pos = { level: level.id, x: down.x, y: down.y };
    if (hero.c.hp) hero.c.hp = { cur: 500, max: 500 };
    const ctx = ctxFor(state);
    punish(ctx as unknown as Ctx, null);
    return { state, ctx, down };
  }
  const textOf = (r: ReturnType<typeof engine.step>): string[] =>
    r.events.flatMap((e) =>
      e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
    );

  test('down the stairs the ball drags her or smacks into her; it comes down at her feet', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40 && seen.size < 2; seed++) {
      const { state } = atStairs(seed);
      const hp = getPlayer(state).c.hp!.cur;
      const t = textOf(engine.step(state, { type: 'mod', action: 'nh:down' as DefId }));
      expect(state.currentLevel).toBe('dlvl2');
      expect(t).toContain('You fall down the stairs.');
      for (const line of ['The iron ball drags you downstairs!', 'The iron ball smacks into you!'])
        if (t.includes(line)) seen.add(line);
      expect(getPlayer(state).c.hp!.cur).toBeLessThan(hp);
      const h = heroAt(state);
      expect(at(uball(state))).toEqual(h);
      expect(at(uchain(state))).toEqual(h);
    }
    expect(seen.size).toBe(2);
  });

  test('a carried ball is let go of on the way down (lose your grip)', () => {
    const { state } = atStairs(3);
    engine.step(state, { type: 'mod', action: 'nh:pickup' as DefId });
    const ball = uball(state)!;
    expect(ball.c.item?.carriedBy).toBe(state.playerId);
    const t = textOf(engine.step(state, { type: 'mod', action: 'nh:down' as DefId }));
    expect(t).toContain('You lose your grip on the iron ball.');
    expect(inventoryOf(state, state.playerId).map((e) => e.id)).not.toContain(ball.id);
    expect(at(uball(state))).toEqual(heroAt(state));
    expect(bcOrder(state)).toBe('chain');
  });

  test('through a trap door the ball falls on her head; a hard helmet helps', () => {
    const hit = { bare: false, helmet: false };
    for (let seed = 1; seed <= 60 && !(hit.bare && hit.helmet); seed++) {
      for (const helmet of [false, true]) {
        const s = setup(seed, BIG);
        const { x, y } = s.here;
        if (helmet) itemOf(s.state, s.carry('nh:dwarvish_iron_helm')).equipped = 'helm';
        getLevel(s.state).traps.push({ def: 'nh:trap_door' as DefId, x: x + 1, y, seen: false });
        const t = east(s);
        if (s.state.currentLevel === 'dlvl1') continue; // escaped it
        const h = heroAt(s.state);
        expect(at(uball(s.state))).toEqual(h);
        expect(at(uchain(s.state))).toEqual(h);
        if (!t.includes('The iron ball falls on your head.')) continue;
        if (helmet) {
          expect(t).toContain('Fortunately, you are wearing a hard helmet.');
          hit.helmet = true;
        } else hit.bare = true;
      }
    }
    expect(hit).toEqual({ bare: true, helmet: true });
  });
});
