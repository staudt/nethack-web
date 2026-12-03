// m34 step 4: monsters learn her resistances at C's writers (a fire ant's bite on a
// fire-resistant hero: every monster that sees her learns it, and a red naga then has no ranged
// attack worth using), forget them when she takes off the item that gave one, monsters made in
// the Castle are wand-experienced and know its trap doors, and a new monster is not put on a
// square that would scare it (GP_CHECKSCARY) unless no other square is left. Outcomes asserted;
// monsters are pinned where they must not act.
// ref: src/uhitm.c mhitm_ad_fire(); src/mondata.c monstseesu(); src/worn.c setnotworn();
// src/mhitu.c ranged_attk_available(); src/makemon.c makemon(); src/teleport.c goodpos_onscary()
import {
  createEngine,
  entitiesAt,
  getLevel,
  getPlayer,
  inventoryOf,
  type Ctx,
  type DefId,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { makeEngrAt } from '../src/engr';
import { makemon } from '../src/generation';
import { mksobj } from '../src/items';
import { hasWandExp, paralyzeMonst } from '../src/mstate';
import { M_SEEN, mSeenres, monstseesu } from '../src/musestate';
import { rangedAttkAvailable } from '../src/mthrowu';
import { P, setIntrinsic } from '../src/props';
import { monKnowsTraps } from '../src/trapstate';
import { addMon } from './helpers';
import { itemOf, levelSetup, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'sr',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'sr:run',
      labelKey: 'sr',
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
const defs = eng.registry;
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return textsOf(eng.step(state, { type: 'mod', action: 'sr:run' as DefId }).events);
}

type S = ReturnType<typeof levelSetup>;
/** A lit room with the hero at (7, 2) and an empty pack. */
function make(rows: string[], seed = 1): S {
  const s = levelSetup(rows, seed);
  for (const e of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(e.id)];
  return s;
}
const ROOM = [
  '...............',
  '...............',
  '.......@.......',
  '...............',
  '...............',
];
function pinned(s: S, def: string, x: number, y: number): EntityId {
  const id = addMon(s.state, def, x, y);
  s.state.entities[String(id)]!.c.hp = { cur: 100, max: 100 };
  run(s.state, (ctx) => paralyzeMonst(ctx, id, 1000));
  return id;
}
const seen = (s: S, id: EntityId, bit: number): boolean => mSeenres({ state: s.state }, id, bit);

describe('monsters learn and forget her resistances', () => {
  test("a fire ant's bite on a fire-resistant hero: a red naga watching stops breathing fire", () => {
    const s = make(ROOM);
    setIntrinsic(getPlayer(s.state), P.FIRE_RES, true);
    const naga = pinned(s, 'nh:red_naga', 12, 2);
    const nagaDef = defs.monster('nh:red_naga' as DefId);
    run(s.state, (ctx) => expect(rangedAttkAvailable(ctx, naga, nagaDef)).toBe(true));
    const ant = addMon(s.state, 'nh:fire_ant', 8, 2);
    s.state.entities[String(ant)]!.c.hp = { cur: 100, max: 100 };
    let resisted = false;
    for (let i = 0; i < 200 && !resisted; i++) {
      if (s.text(s.mod('nh:waitanyway')).includes("The fire doesn't feel hot!")) resisted = true;
      getPlayer(s.state).c.hp = { cur: 500, max: 500 };
    }
    expect(resisted).toBe(true);
    expect(seen(s, ant, M_SEEN.fire)).toBe(true);
    expect(seen(s, naga, M_SEEN.fire)).toBe(true);
    // its only ranged attack is fire breath, which she resists
    run(s.state, (ctx) => expect(rangedAttkAvailable(ctx, naga, nagaDef)).toBe(false));
  });

  test('taking off a ring of fire resistance makes the watchers forget it', () => {
    const s = make(ROOM);
    const ring = mksobj(s.ctx, defs.object('nh:ring_of_fire_resistance' as DefId), {
      init: false,
      carriedBy: s.state.playerId,
    });
    itemOf(s.state, ring).buc = 'uncursed';
    s.mod('nh:puton', { item: ring });
    const p = s.state.pendingPrompt?.prompt;
    if (p) eng.step(s.state, { type: 'answer', promptId: p.id, value: 'l' as never });
    expect(itemOf(s.state, ring).equipped).not.toBeNull();
    const naga = pinned(s, 'nh:red_naga', 12, 2);
    run(s.state, (ctx) => monstseesu(ctx, M_SEEN.fire | M_SEEN.cold));
    expect(seen(s, naga, M_SEEN.fire)).toBe(true);
    s.mod('nh:remove', { item: ring });
    expect(itemOf(s.state, ring).equipped ?? null).toBeNull();
    expect(seen(s, naga, M_SEEN.fire)).toBe(false);
    expect(seen(s, naga, M_SEEN.cold)).toBe(true); // only what the ring gave
  });
});

describe('wand-experienced monsters', () => {
  test('monsters made in the Castle are wand-experienced and know its trap doors', () => {
    const { state } = eng.newGame({ seed: 3 });
    const dlevel = state.dungeons.find((d) => d.id === 'nh:main')!.levels!;
    run(state, (ctx) => ctx.goToLevel({ dungeon: 'nh:main', dlevel }, 'random'));
    expect(getLevel(state).def).toBe('nh:castle');
    const soldiers = Object.values(state.entities).filter(
      (e) => e.def === 'nh:soldier' && e.c.pos?.level === state.currentLevel,
    );
    expect(soldiers.length).toBeGreaterThan(0);
    for (const m of soldiers) {
      expect(hasWandExp({ state }, m.id)).toBe(true);
      expect(monKnowsTraps({ state }, m.id, 'nh:trap_door' as DefId)).toBe(true);
    }
    // a monster made on an ordinary level is not
    const s = make(ROOM);
    let id: EntityId | null = null;
    run(s.state, (ctx) => {
      id = makemon(ctx, defs.monster('nh:soldier' as DefId), { x: 2, y: 2 });
    });
    expect(id).not.toBeNull();
    expect(hasWandExp({ state: s.state }, id!)).toBe(false);
  });
});

describe('new monsters stay off scary squares (GP_CHECKSCARY)', () => {
  const NEAR = [
    [-1, -1],
    [0, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [0, 1],
  ] as const; // (1, 1) is left free
  /** Makes a `def` next to her (MM_ADJACENTOK at her square); where it lands. */
  function nextToHer(s: S, def: string): { x: number; y: number } {
    let id: EntityId | null = null;
    const h = getPlayer(s.state).c.pos!;
    run(s.state, (ctx) => {
      id = makemon(ctx, defs.monster(def as DefId), { x: h.x, y: h.y }, { adjacentOk: true });
    });
    expect(id).not.toBeNull();
    const p = s.state.entities[String(id)]!.c.pos!;
    return { x: p.x - h.x, y: p.y - h.y };
  }

  test('a jackal made next to her avoids the scrolls of scare monster; a human does not', () => {
    let humanOnScroll = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = make(ROOM, seed);
      for (const [dx, dy] of NEAR)
        s.floor('nh:scroll_of_scare_monster', { at: { ...s.here, x: 7 + dx, y: 2 + dy } });
      expect(nextToHer(s, 'nh:jackal')).toEqual({ x: 1, y: 1 });
      const p = nextToHer(s, 'nh:watchman');
      if (Math.max(Math.abs(p.x), Math.abs(p.y)) === 1 && !(p.x === 1 && p.y === 1))
        humanOnScroll++;
    }
    expect(humanOnScroll).toBeGreaterThan(0);
  });

  test('a jackal avoids Elbereth next to her', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = make(ROOM, seed);
      const level = getLevel(s.state);
      run(s.state, (ctx) => {
        for (const [dx, dy] of NEAR)
          makeEngrAt(ctx, level, 7 + dx, 2 + dy, 'Elbereth', null, 0, 'dust');
      });
      expect(nextToHer(s, 'nh:jackal')).toEqual({ x: 1, y: 1 });
    }
  });

  test('with only scary squares left, it still lands next to her', () => {
    const s = make(['...', '.@.', '...']);
    const h = getPlayer(s.state).c.pos!;
    for (const [dx, dy] of [...NEAR, [1, 1] as const])
      s.floor('nh:scroll_of_scare_monster', { at: { ...s.here, x: h.x + dx, y: h.y + dy } });
    const p = nextToHer(s, 'nh:jackal');
    expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBe(1);
    expect(
      entitiesAt(s.state, 'dlvl1', h.x + p.x, h.y + p.y).some(
        (e) => e.def === 'nh:scroll_of_scare_monster',
      ),
    ).toBe(true);
  });
});
