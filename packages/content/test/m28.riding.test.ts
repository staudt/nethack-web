// m28 step 2: riding around. Her speed from the steed (u_calc_moveamt()), the riding skill
// trained every 100 moves (exercise_steed()), the steed's own turn (hunger, eating at her square,
// Conflict throwing her), a steed that won't move (stucksteed()), Flying and Swimming from the
// steed, an unskilled rider who cannot reach the floor, a strong steed's carrying capacity,
// Stealth lost on the ground, wounded legs meaning the steed's, and a grounded steed walking
// into water. Outcomes are asserted; rolls are searched or forced.
// ref: src/allmain.c u_calc_moveamt(); src/mon.c mcalcmove(); src/steed.c stucksteed(),
// exercise_steed(), rider_cant_reach(); src/dogmove.c dog_move(); src/engrave.c
// can_reach_floor(); src/hack.c weight_cap(), pooleffects(); src/polyself.c steed_vs_stealth();
// src/do.c legs_in_no_shape(), heal_legs()
import {
  createEngine,
  getPlayer,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type Mod,
  type PlayerAction,
  type StepResult,
  cellIndex,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { edogOf, initedog, meating } from '../src/dog';
import { putSaddleOnMon } from '../src/saddle';
import { clearUmoved, riding, setUmoved, steedState } from '../src/steedstate';
import { mountSteed } from '../src/steed';
import { exerciseSteed } from '../src/steedmove';
import { heroStealthy } from '../src/stealth';
import { heroMovement, weightCap } from '../src/stats';
import { canReachFloor } from '../src/reach';
import { flying } from '../src/trapstate';
import { swimming } from '../src/uwater';
import { P, setIntrinsic, setItimeout } from '../src/props';
import { mksobj, nhData } from '../src/items';
import { T } from '../src/terrain';
import { addMon, playAs } from './helpers';
import { obj, plainKit, render } from './itemHelpers';
import { mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'rt',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'rt:run',
      labelKey: 'rt',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const eng = createEngine([vanillaMod, probeMod]);
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
const texts = (r: StepResult): string[] => textsOf(r.events);

type M = ReturnType<typeof mapSetup>;
const ROOM = ['-------------', '|...........|', '|...@.......|', '|...........|', '-------------'];

function run(m: M, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(eng.step(m.state, { type: 'mod', action: 'rt:run' as DefId }));
}
const step = (m: M, a: PlayerAction): StepResult => eng.stepAll(m.state, a);
const act = (m: M, action: string, args?: Record<string, unknown>): StepResult =>
  step(m, { type: 'mod', action: action as DefId, ...(args ? { args: args as never } : {}) });
const hero = (m: M): Entity => getPlayer(m.state);
const at = (m: M) => ({ x: hero(m).c.pos!.x, y: hero(m).c.pos!.y });
const ent = (m: M, id: EntityId): Entity | undefined => m.state.entities[String(id)];
const wait = (m: M): StepResult => step(m, { type: 'wait' });

/** A Knight (experience level 20: she never slips) in a lit room, at (4, 2). */
function make(rows = ROOM, seed = 1): M {
  const m = mapSetup(rows, { seed });
  plainKit(m.state);
  playAs(m.state, 'knight');
  const h = hero(m);
  h.c.hp = { cur: 500, max: 500 };
  h.c.experience!.level = 20;
  return m;
}

/** A tame saddled monster (a pet with its record) east of her, `speed` its actor's speed. */
function steedAt(m: M, def = 'nh:pony', speed = 12, x = 5, y = 2): EntityId {
  const id = addMon(m.state, def, x, y, { peaceful: true });
  const e = ent(m, id)!;
  e.c.monster!.level = 3;
  e.c.hp = { cur: 40, max: 40 };
  e.c.actor!.speed = speed;
  run(m, (ctx) => {
    initedog(ctx, id, true);
    putSaddleOnMon(ctx, null, id);
  });
  e.c.monster!.tame = 20;
  return id;
}

/** Mounts the steed east of her (forced: no slip). */
function mounted(m: M, def = 'nh:pony', speed = 12): EntityId {
  const id = steedAt(m, def, speed, at(m).x + 1, at(m).y);
  run(m, (ctx) => void mountSteed(ctx, ent(m, id)!, true));
  expect(steedState(m.state)?.id).toBe(id);
  return id;
}

function terrain(m: M, x: number, y: number, id: string): void {
  let i = m.level.palette.indexOf(id as DefId);
  if (i === -1) i = m.level.palette.push(id as DefId) - 1;
  m.level.cells[cellIndex(m.level, x, y)] = i;
}

describe('her speed', () => {
  test("moving, the steed's speed (her own does not add); resting, her own", () => {
    const m = make();
    const id = mounted(m, 'nh:pony', 24);
    setIntrinsic(hero(m), P.FAST, true);
    const got: number[] = [];
    run(m, (ctx) => {
      setUmoved(ctx);
      for (let i = 0; i < 20; i++) got.push(heroMovement(ctx, ctx.state.playerId));
    });
    // a speed-24 steed: always 24 (a multiple of 12 is not rounded), Fast ignored
    expect(new Set(got)).toEqual(new Set([24]));
    got.length = 0;
    run(m, (ctx) => {
      clearUmoved(ctx);
      for (let i = 0; i < 60; i++) got.push(heroMovement(ctx, ctx.state.playerId));
    });
    // her own 12, sometimes 24 for intrinsic Fast
    expect(new Set(got)).toEqual(new Set([12, 24]));
    // a slow steed: 6 rounds to 0 or 12
    ent(m, id)!.c.actor!.speed = 6;
    got.length = 0;
    run(m, (ctx) => {
      setUmoved(ctx);
      for (let i = 0; i < 60; i++) got.push(heroMovement(ctx, ctx.state.playerId));
    });
    expect(new Set(got)).toEqual(new Set([0, 12]));
  });

  test('walking on a fast steed takes half the turns; on a slow one about twice as many', () => {
    // seed 3 (2 until m35 step 6): seed 1's slow steed rounds up often enough to take 8 turns
    // after m31 step 4, seed 2's after m35 step 6
    const turnsFor = (speed: number | null): number => {
      const m = make(ROOM, 3);
      if (speed !== null) mounted(m, 'nh:pony', speed);
      const t0 = m.state.turn;
      for (let i = 0; i < 6; i++) step(m, { type: 'move', dir: i % 2 ? 'w' : 'e' });
      return m.state.turn - t0;
    };
    const foot = turnsFor(null);
    expect(foot).toBe(6);
    expect(turnsFor(24)).toBeLessThanOrEqual(4);
    expect(turnsFor(6)).toBeGreaterThanOrEqual(9);
  });

  test('u.umoved: set by a move while riding, cleared by the next command', () => {
    const m = make();
    mounted(m);
    step(m, { type: 'move', dir: 'e' });
    expect(at(m)).toEqual({ x: 6, y: 2 });
    expect(steedState(m.state)?.umoved).toBe(true);
    wait(m);
    expect(steedState(m.state)?.umoved).toBeUndefined();
  });
});

describe('the riding skill', () => {
  test('every 100 moves on the steed is one practice point', () => {
    const m = make();
    mounted(m);
    const adv = () => nhData({ state: m.state }).skillAdvance?.['riding'] ?? 0;
    const before = adv();
    run(m, (ctx) => {
      for (let i = 0; i < 99; i++) exerciseSteed(ctx);
    });
    expect(steedState(m.state)?.rideTurns).toBe(99);
    expect(adv()).toBe(before);
    step(m, { type: 'move', dir: 'e' });
    expect(adv()).toBe(before + 1);
    expect(steedState(m.state)?.rideTurns).toBeUndefined();
    step(m, { type: 'move', dir: 'w' });
    expect(steedState(m.state)?.rideTurns).toBe(1);
  });
});

describe("the steed's own turn", () => {
  test('hungry it is confused, then it starves under her and she is on foot', () => {
    const m = make();
    const id = mounted(m);
    const e = edogOf({ state: m.state }, id)!;
    e.hungrytime = m.state.turn - 600; // past DOG_WEAK (500)
    const t1 = texts(wait(m));
    expect(t1).toContain('The saddled pony is confused from hunger.');
    expect(riding(m.state)).toBe(true);
    e.hungrytime = m.state.turn - 800; // past DOG_STARVE (750)
    const t2 = texts(wait(m));
    expect(t2).toContain('The saddled pony starves.');
    expect(ent(m, id)).toBeUndefined();
    expect(riding(m.state)).toBe(false);
  });

  test('it eats what lies on her square, and will not take the stairs while eating', () => {
    const m = make(['-------', '|.....|', '|..@>.|', '|.....|', '-------']);
    const id = mounted(m);
    const h = hero(m).c.pos!;
    run(m, (ctx) => void mksobj(ctx, obj('nh:apple'), { init: false, at: { ...h } }));
    const t = texts(wait(m));
    expect(t).toContain('The saddled pony eats an apple.');
    expect(meating({ state: m.state }, id)).toBeGreaterThan(0);
    // she stands on the down stairs now (the pony's square was east of her)
    expect(m.level.cells[cellIndex(m.level, h.x, h.y)]).toBe(
      m.level.palette.indexOf(T.stairs_down),
    );
    const r = act(m, 'nh:down');
    expect(texts(r)).toContain('Your pony is still eating.');
    expect(m.state.currentLevel).toBe('dlvl1');
  });

  test('Conflict: the steed throws her off', () => {
    let thrown = false;
    for (let seed = 1; seed <= 10 && !thrown; seed++) {
      const m = make(ROOM, seed);
      mounted(m);
      setIntrinsic(hero(m), P.CONFLICT, true);
      for (let i = 0; i < 10 && riding(m.state); i++) {
        const t = texts(wait(m));
        if (!riding(m.state)) {
          expect(t).toContain('You are thrown off of the saddled pony!');
          thrown = true;
        }
      }
    }
    expect(thrown).toBe(true);
  });

  test('regeneration: the steed heals on turns divisible by 20', () => {
    const m = make();
    const id = mounted(m);
    ent(m, id)!.c.hp = { cur: 10, max: 40 };
    for (let i = 0; i < 21; i++) wait(m);
    expect(ent(m, id)!.c.hp!.cur).toBeGreaterThan(10);
  });

  test('a steed that can\'t move: "Your pony won\'t move!" and the move is spent', () => {
    const m = make();
    const id = mounted(m);
    ent(m, id)!.c.monster!.asleep = true;
    const t0 = m.state.turn;
    const r = step(m, { type: 'move', dir: 'e' });
    expect(texts(r)).toContain("Your pony won't move!");
    expect(at(m)).toEqual({ x: 5, y: 2 });
    expect(m.state.turn).toBeGreaterThan(t0);
  });
});

describe('Flying and Swimming from the steed', () => {
  test('a flying steed carries her over water; a pony walks in and she is thrown clear', () => {
    const rows = ['-------', '|.....|', '|.@...|', '|.....|', '-------'];
    // a red dragon (a flyer): she flies, and stays mounted and dry over the pool
    const m = make(rows);
    mounted(m, 'nh:red_dragon');
    expect(run(m, (ctx) => void expect(flying(ctx)).toBe(true))).toEqual([]);
    terrain(m, 4, 2, T.pool);
    step(m, { type: 'move', dir: 'e' });
    expect(at(m)).toEqual({ x: 4, y: 2 });
    expect(riding(m.state)).toBe(true);
    // a pony: it walks into the water, she is dismounted (generic) onto dry land
    const p = make(rows);
    const id = mounted(p);
    expect(run(p, (ctx) => void expect(flying(ctx)).toBe(false))).toEqual([]);
    terrain(p, 4, 2, T.pool);
    const r = step(p, { type: 'move', dir: 'e' });
    // "Really step into the water?" (paranoid_confirm:swim)
    const q = p.state.pendingPrompt?.prompt;
    const t = q
      ? texts(eng.stepAll(p.state, { type: 'answer', promptId: q.id, value: true }))
      : texts(r);
    expect(riding(p.state)).toBe(false);
    const hp = at(p);
    expect(p.level.palette[p.level.cells[cellIndex(p.level, hp.x, hp.y)]!]).not.toBe(T.pool);
    expect(t).toContain('The saddled pony falls into the water!');
    expect(ent(p, id)).toBeUndefined(); // it cannot swim
  });

  test('a swimming steed makes her Swimming', () => {
    const m = make();
    mounted(m, 'nh:pony');
    run(m, (ctx) => {
      expect(swimming(ctx)).toBe(false);
      const st = ctx.state.modData['nh'] as { steed: { swimmer?: true } };
      st.steed.swimmer = true;
      expect(swimming(ctx)).toBe(true);
    });
  });
});

describe('reaching the floor', () => {
  test('an unskilled rider cannot pick up or loot; a Basic one can', () => {
    const m = make();
    mounted(m);
    const h = hero(m).c.pos!;
    run(m, (ctx) => void mksobj(ctx, obj('nh:apple'), { init: false, at: { ...h } }));
    run(m, (ctx) => void mksobj(ctx, obj('nh:large_box'), { init: false, at: { ...h } }));
    const skills = (nhData({ state: m.state }).skills ??= {});
    skills['riding'] = 2; // Basic (a Knight starts there)
    expect(run(m, (ctx) => void expect(canReachFloor(ctx)).toBe(true))).toEqual([]);
    skills['riding'] = 1; // Unskilled
    expect(run(m, (ctx) => void expect(canReachFloor(ctx)).toBe(false))).toEqual([]);
    const cant = "You aren't skilled enough to reach from your pony.";
    expect(texts(act(m, 'nh:pickup'))).toEqual([cant]);
    const box = Object.values(m.state.entities).find((e) => e?.def === 'nh:large_box')!;
    expect(texts(act(m, 'nh:loot', { box: box.id }))).toEqual([cant]);
  });

  test('she eats only what she carries from the saddle, and cannot sit', () => {
    const m = make();
    mounted(m);
    const h = hero(m).c.pos!;
    run(m, (ctx) => void mksobj(ctx, obj('nh:apple'), { init: false, at: { ...h } }));
    const offers = eng.query(m.state).actionsFor({ kind: 'self' });
    expect(offers.some((o) => o.labelKey === 'action.nh:eat_here')).toBe(false);
    expect(texts(act(m, 'nh:sit'))).toEqual(['You are already sitting on the saddled pony.']);
  });
});

describe('carrying, Stealth and wounded legs', () => {
  test('a strong steed lets her carry the most', () => {
    const m = make();
    const own = weightCap(m.state, eng.registry, m.state.playerId);
    expect(own).toBeLessThan(1000);
    mounted(m); // a pony is strongmonst()
    expect(weightCap(m.state, eng.registry, m.state.playerId)).toBe(1000);
  });

  test('riding on the ground blocks her Stealth; a flying steed does not', () => {
    const m = make();
    setIntrinsic(hero(m), P.STEALTH, true);
    expect(run(m, (ctx) => void expect(heroStealthy(ctx)).toBe(true))).toEqual([]);
    mounted(m);
    expect(run(m, (ctx) => void expect(heroStealthy(ctx)).toBe(false))).toEqual([]);
    const d = make();
    setIntrinsic(hero(d), P.STEALTH, true);
    mounted(d, 'nh:red_dragon');
    expect(run(d, (ctx) => void expect(heroStealthy(ctx)).toBe(true))).toEqual([]);
  });

  test('wounded legs are the steed\'s: no "leg feels better", and it is in no shape to jump', () => {
    const m = make();
    mounted(m);
    setIntrinsic(hero(m), P.JUMPING, true); // a Knight's
    setItimeout(m.state, hero(m), P.WOUNDED_LEGS, 30);
    expect(texts(act(m, 'nh:jump'))).toContain('The saddled pony is in no shape for jumping.');
    setItimeout(m.state, hero(m), P.WOUNDED_LEGS, 1);
    const t = [...texts(wait(m)), ...texts(wait(m))];
    expect(t.some((s) => s.includes('feels better') || s.includes('feel better'))).toBe(false);
  });
});
