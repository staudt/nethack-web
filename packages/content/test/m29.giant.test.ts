// m29 step 6: the hero as a giant. Polymorphed into a hill giant she pushes a boulder "With
// little effort", maneuvers over one that won't move (Sokoban guilt), steps over one by the
// "Step over" offer (C's `m<dir>`), picks boulders up (none weigh anything for her until she
// changes back), throws them (a hit on a pinned monster, the boulder landing; into a pit it
// fills it), is let out of a pit a boulder fills and jumps over boulders; a tiny form squeezes
// onto one, a wall-walking form walks onto one; back in human form "It's too heavy." Outcomes
// are asserted: the throw's hit is certain (a sleeping, immobile target), not a searched seed.
// ref: src/hack.c could_move_onto_boulder(), dopush(), cannot_push(), moverock_core(),
// inv_weight(), domove_swap_with_pet(); src/pickup.c lift_object(); src/dothrow.c throw_obj(),
// throwit(), thitmonst(); src/do.c flooreffects(); src/apply.c check_jump()
import {
  createEngine,
  getPlayer,
  inventoryOf,
  itemsAt,
  type Ctx,
  type DefId,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
  type PlayerAction,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { BOULDER } from '../src/boulder';
import { boulderFlooreffects } from '../src/flooreffects';
import { throwObj } from '../src/dothrow';
import { mksobj } from '../src/items';
import { isValidJumpPos } from '../src/jump';
import { polymon, rehumanize } from '../src/polyself';
import { invWeight } from '../src/stats';
import { TRAP } from '../src/trap';
import { setUtrap, utrap } from '../src/trapstate';
import { luckOf } from '../src/luck';
import { addMon } from './helpers';
import { obj, render } from './itemHelpers';
import { heroAt, mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'pg',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'pg:run',
      labelKey: 'pg',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const engine = createEngine([vanillaMod, probeMod]);
const texts = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
const withCtx = (state: GameState, fn: (ctx: Ctx) => void): string[] => {
  probe.fn = fn;
  return texts(engine.step(state, { type: 'mod', action: 'pg:run' as DefId }).events);
};

type M = ReturnType<typeof mapSetup>;
const move = (dir: string): PlayerAction => ({ type: 'move', dir }) as PlayerAction;
function act(m: M, a: PlayerAction): { texts: string[]; turns: number } {
  const t0 = m.state.turn;
  const r = engine.stepAll(m.state, a);
  return { texts: texts(r.events), turns: m.state.turn - t0 };
}
const boulder = (m: M, x: number, y: number): EntityId =>
  mksobj(m.ctx, obj(BOULDER), { init: false, at: { level: 'dlvl1', x, y } });
const bouldersAt = (m: M, x: number, y: number): number =>
  itemsAt(engine.registry, m.state, 'dlvl1', x, y).filter((e) => e.def === BOULDER).length;
const carried = (m: M): number =>
  inventoryOf(m.state, m.state.playerId).filter((e) => e.def === BOULDER).length;
const offers = (m: M, target: Parameters<ReturnType<typeof engine.query>['actionsFor']>[0]) =>
  engine.query(m.state).actionsFor(target);
const weightNow = (m: M): number => invWeight(m.state, engine.registry, m.state.playerId);

/** Empties her pack, so that no form is overloaded by it. */
function emptyPack(m: M): void {
  for (const e of inventoryOf(m.state, m.state.playerId)) delete m.state.entities[String(e.id)];
}
/** Polymorphs her into `form` with an empty pack, then refreshes vision (the boulders seen). */
function become(m: M, form: string): void {
  emptyPack(m);
  withCtx(m.state, (ctx) => void polymon(ctx, form as DefId, false));
  act(m, { type: 'wait' } as PlayerAction);
}

const ROOM = ['----------', '|........|', '|.@......|', '|........|', '----------'];

describe('pushing as a giant', () => {
  test('"With little effort you move the boulder."', () => {
    const m = mapSetup(ROOM);
    boulder(m, 3, 2);
    become(m, 'nh:hill_giant');
    const r = act(m, move('e'));
    expect(r.texts).toContain('With little effort you move the boulder.');
    expect(heroAt(m.state)).toEqual({ x: 3, y: 2 });
    expect(bouldersAt(m, 4, 2)).toBe(1);
  });

  test('a boulder that will not move: she maneuvers over it onto its square', () => {
    const m = mapSetup(['-----', '|.@.|', '-----']);
    boulder(m, 3, 1); // the wall behind it
    become(m, 'nh:hill_giant');
    const r = act(m, move('e'));
    expect(r.texts).toEqual([
      'You try to move the boulder, but in vain.',
      'However, you maneuver over it and could pick it up.',
      'You see here a boulder.',
    ]);
    expect(heroAt(m.state)).toEqual({ x: 3, y: 1 });
    expect(bouldersAt(m, 3, 1)).toBe(1);
    expect(r.turns).toBe(1);
  });

  test('with autopickup on (m33): "However, you easily pick it up." and she does', () => {
    const m = mapSetup(['-----', '|.@.|', '-----']);
    boulder(m, 3, 1);
    become(m, 'nh:hill_giant');
    act(m, { type: 'option', id: 'nh:autopickup' as DefId, value: true } as PlayerAction);
    const r = act(m, move('e'));
    expect(r.texts.slice(0, 2)).toEqual([
      'You try to move the boulder, but in vain.',
      'However, you easily pick it up.',
    ]);
    expect(heroAt(m.state)).toEqual({ x: 3, y: 1 });
    expect(bouldersAt(m, 3, 1)).toBe(0);
  });

  test('in Sokoban she cannot pick it up, and maneuvering over it costs Luck', () => {
    const m = mapSetup(['-----', '|.@.|', '-----']);
    m.state.levels['dlvl1']!.sokoban = true;
    boulder(m, 3, 1);
    become(m, 'nh:hill_giant');
    const luck = luckOf(m.state);
    const r = act(m, move('e'));
    expect(r.texts).toContain('However, you maneuver over it.');
    expect(heroAt(m.state)).toEqual({ x: 3, y: 1 });
    expect(luckOf(m.state)).toBe(luck - 1);
  });

  test('a human still pushes with great effort and stays put behind a blocked boulder', () => {
    const m = mapSetup(['-----', '|.@.|', '-----']);
    boulder(m, 3, 1);
    act(m, { type: 'wait' } as PlayerAction);
    const r = act(m, move('e'));
    expect(r.texts).toEqual(['You try to move the boulder, but in vain.']);
    expect(heroAt(m.state)).toEqual({ x: 2, y: 1 });
  });
});

describe('"Step over" (the m prefix)', () => {
  test('offered to a giant next to a boulder she knows of; stepping over does not push it', () => {
    const m = mapSetup(ROOM);
    boulder(m, 3, 2);
    become(m, 'nh:hill_giant');
    const o = offers(m, { kind: 'cell', pos: { x: 3, y: 2 } });
    const step = o.find((x) => x.labelKey === 'action.nh:stepover');
    expect(step).toBeDefined();
    const r = act(m, step!.action);
    // the `m` prefix: pickup(1) with context.nopick, no look (only the engraving)
    expect(r.texts).toEqual(['You step over a boulder here.']);
    expect(heroAt(m.state)).toEqual({ x: 3, y: 2 });
    expect(bouldersAt(m, 3, 2)).toBe(1);
    expect(bouldersAt(m, 4, 2)).toBe(0);
    expect(r.turns).toBe(1);
    // standing on it, her pet cannot swap onto the boulder's square with her
    // (a safe monster is "in the way" 1 time in 7 first: try until the swap is attempted)
    const kitten = addMon(m.state, 'nh:kitten', 2, 2, { peaceful: true });
    const k = m.state.entities[String(kitten)]!;
    k.c.monster!.tame = 10;
    k.c.actor!.speed = 0;
    const said: string[] = [];
    for (let i = 0; i < 30 && said.length === 0; i++) {
      const s = act(m, move('w'));
      said.push(...s.texts.filter((t) => t.includes("won't fit")));
      expect(heroAt(m.state)).toEqual({ x: 3, y: 2 });
      expect(k.c.pos).toMatchObject({ x: 2, y: 2 });
    }
    expect(said).toEqual(["You stop.  Your kitten won't fit into the same spot that you're at."]);
  });

  test('not offered to a human, nor into a diagonal squeeze between rock', () => {
    const m = mapSetup(ROOM);
    boulder(m, 3, 2);
    act(m, { type: 'wait' } as PlayerAction);
    const human = offers(m, { kind: 'cell', pos: { x: 3, y: 2 } });
    expect(human.some((x) => x.labelKey === 'action.nh:stepover')).toBe(false);
    // a boulder in a diagonal gap: (1,1) to (2,2) passes between the walls at (2,1) and (1,2)
    const gm = mapSetup(['------', '|@-..|', '|-...|', '------']);
    boulder(gm, 2, 2);
    become(gm, 'nh:hill_giant');
    const d = offers(gm, { kind: 'cell', pos: { x: 2, y: 2 } });
    expect(d.some((x) => x.labelKey === 'action.nh:stepover')).toBe(false);
    // with one side open it is no squeeze
    const open = mapSetup(['------', '|@...|', '|-...|', '------']);
    boulder(open, 2, 2);
    become(open, 'nh:hill_giant');
    const o = offers(open, { kind: 'cell', pos: { x: 2, y: 2 } });
    expect(o.some((x) => x.labelKey === 'action.nh:stepover')).toBe(true);
  });
});

describe('lifting, carrying and throwing boulders', () => {
  test('"Pick up" a boulder; three weigh nothing, and weigh again in human form', () => {
    const m = mapSetup(ROOM);
    const human = mapSetup(ROOM);
    boulder(human, 2, 2);
    expect(offers(human, { kind: 'self' }).some((o) => o.labelKey === 'action.nh:pickup')).toBe(
      false,
    );
    become(m, 'nh:hill_giant');
    const w0 = weightNow(m);
    for (let i = 0; i < 3; i++) {
      boulder(m, 2, 2);
      const pick = offers(m, { kind: 'self' }).find((o) => o.labelKey === 'action.nh:pickup');
      expect(pick).toBeDefined();
      act(m, pick!.action);
    }
    expect(carried(m)).toBe(3);
    expect(bouldersAt(m, 2, 2)).toBe(0);
    expect(weightNow(m)).toBe(w0);
    withCtx(m.state, (ctx) => rehumanize(ctx));
    expect(weightNow(m)).toBeGreaterThan(w0 + 3 * 5000);
  });

  test('in Sokoban: "You cannot get your hand around this boulder."', () => {
    const m = mapSetup(ROOM);
    become(m, 'nh:hill_giant');
    m.state.levels['dlvl1']!.sokoban = true;
    boulder(m, 2, 2);
    expect(offers(m, { kind: 'self' }).some((o) => o.labelKey === 'action.nh:pickup')).toBe(false);
    const r = act(m, { type: 'mod', action: 'nh:pickup' } as PlayerAction);
    expect(r.texts).toContain('You cannot get your hand around this boulder.');
    expect(carried(m)).toBe(0);
  });

  test('thrown at a sleeping mold it hits; the boulder lands on its square', () => {
    const m = mapSetup(ROOM, { seed: 3 }); // seed: the to-hit roll hits (seed 1 misses since m31 step 4, 2 since m35 step 6)
    become(m, 'nh:hill_giant');
    getPlayer(m.state).c.experience!.level = 10;
    const mold = addMon(m.state, 'nh:yellow_mold', 6, 2);
    const e = m.state.entities[String(mold)]!;
    e.c.hp = { cur: 200, max: 200 };
    e.c.monster!.asleep = true;
    const b = boulder(m, 2, 2);
    act(m, { type: 'mod', action: 'nh:pickup' } as PlayerAction);
    expect(carried(m)).toBe(1);
    act(m, { type: 'mod', action: 'nh:throw', args: { item: b } } as PlayerAction);
    const r = act(m, {
      type: 'answer',
      promptId: m.state.pendingPrompt!.prompt.id,
      value: 'e',
    } as PlayerAction);
    expect(r.texts).toContain('The boulder hits the yellow mold!');
    expect(e.c.hp.cur).toBeLessThan(200);
    expect(bouldersAt(m, 6, 2)).toBe(1);
    expect(carried(m)).toBe(0);
  });

  test('thrown toward a wall behind a pit, it lands in the pit and fills it', () => {
    const m = mapSetup(['-------', '|.@..|-', '-------']);
    become(m, 'nh:hill_giant');
    m.state.levels['dlvl1']!.traps.push({ def: TRAP.pit, x: 4, y: 1, seen: true } as never);
    const b = boulder(m, 2, 1);
    act(m, { type: 'mod', action: 'nh:pickup' } as PlayerAction);
    act(m, { type: 'mod', action: 'nh:throw', args: { item: b } } as PlayerAction);
    const r = act(m, {
      type: 'answer',
      promptId: m.state.pendingPrompt!.prompt.id,
      value: 'e',
    } as PlayerAction);
    expect(r.texts).toContain('The boulder fills a pit.');
    expect(m.state.levels['dlvl1']!.traps.some((t) => t.x === 4 && t.y === 1)).toBe(false);
    expect(bouldersAt(m, 4, 1)).toBe(0);
  });

  test('back in human form: overloaded, and "It\'s too heavy." (the move spent)', () => {
    const m = mapSetup(ROOM);
    become(m, 'nh:hill_giant');
    const b = boulder(m, 2, 2);
    act(m, { type: 'mod', action: 'nh:pickup' } as PlayerAction);
    withCtx(m.state, (ctx) => rehumanize(ctx));
    // #throw stops at check_capacity() first, as in NetHack
    const r0 = act(m, { type: 'mod', action: 'nh:throw', args: { item: b } } as PlayerAction);
    expect(r0.texts).toContain("You can't do that while carrying so much stuff.");
    let used = 0;
    const r = withCtx(m.state, (ctx) => {
      used = throwObj(ctx, ctx.state.entities[String(b)]!, 'e');
    });
    expect(r).toEqual(["It's too heavy."]);
    expect(used).toBeGreaterThan(0);
    expect(carried(m)).toBe(1);
  });
});

describe('other forms and other sites', () => {
  test('a tiny form is too small to push and squeezes onto the boulder', () => {
    const m = mapSetup(ROOM);
    boulder(m, 3, 2);
    become(m, 'nh:newt');
    const r = act(m, move('e'));
    expect(r.texts).toEqual([
      "You're too small to push that boulder.",
      'However, you can squeeze yourself into a small opening.',
      'You see here a boulder.',
    ]);
    expect(heroAt(m.state)).toEqual({ x: 3, y: 2 });
    expect(bouldersAt(m, 3, 2)).toBe(1);
  });

  test('a wall-walking form walks onto a boulder without pushing it', () => {
    const m = mapSetup(ROOM);
    boulder(m, 3, 2);
    become(m, 'nh:xorn');
    const r = act(m, move('e'));
    expect(r.texts).toEqual(['You see here a boulder.']);
    expect(heroAt(m.state)).toEqual({ x: 3, y: 2 });
    expect(bouldersAt(m, 3, 2)).toBe(1);
  });

  test('a boulder filling her pit lets a giant out instead of squishing her', () => {
    const m = mapSetup(ROOM);
    become(m, 'nh:hill_giant');
    m.state.levels['dlvl1']!.traps.push({ def: TRAP.pit, x: 2, y: 2, seen: true } as never);
    const hp0 = getPlayer(m.state).c.hp!.cur;
    const out = withCtx(m.state, (ctx) => {
      setUtrap(ctx, 5, 'pit');
      const b = m.state.entities[String(boulder(m, 2, 2))]!;
      delete b.c.pos;
      expect(boulderFlooreffects(ctx, b, 2, 2, 'fall')).toBe(true);
      expect(utrap(ctx)).toBe(null);
    });
    expect(out).toEqual(['The boulder falls into the pit with you.', 'The boulder fills a pit.']);
    expect(getPlayer(m.state).c.hp!.cur).toBe(hp0);
  });

  test('a giant may jump onto a boulder; anyone else may not', () => {
    const m = mapSetup(ROOM);
    boulder(m, 4, 2); // (one behind it would be out of sight: boulders block it for giants too)
    act(m, { type: 'wait' } as PlayerAction);
    let ok = true;
    withCtx(m.state, (ctx) => void (ok = isValidJumpPos(ctx, 4, 2, 1, false)));
    expect(ok).toBe(false);
    become(m, 'nh:hill_giant');
    withCtx(m.state, (ctx) => void (ok = isValidJumpPos(ctx, 4, 2, 1, false)));
    expect(ok).toBe(true);
  });
});
