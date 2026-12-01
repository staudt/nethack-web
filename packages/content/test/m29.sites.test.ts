// m29 step 7: trap and portal sites. The vibrating square is "treated as if it were a type of
// terrain": `>` on it says "You can't go down here yet.", walking onto it asks nothing, travel
// crosses it and running does not stop in front of it, a teleport may land on it (as on a pit
// while levitating), and no Untrap offer names it; probing finds it ("You find the vibrating
// square!" on the invocation level); a pet approaches her when she stands next to a magic
// portal. Outcomes are asserted (a pet's approach over a range of seeds against the same seeds
// without the portal).
// ref: src/do.c dodown(); src/hack.c test_move(), avoid_moving_on_trap(),
// avoid_trap_andor_region(); src/trap.c immune_to_trap(); src/teleport.c teleok(),
// safe_teleds(); src/cmd.c here_cmd_menu(), there_cmd_menu_next2u(); src/zap.c zap_map(),
// zap_updown(); src/dogmove.c dog_goal()
import {
  createEngine,
  dungeonLayout,
  getLevel,
  getPlayer,
  type Ctx,
  type DefId,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
  type PlayerAction,
  type Trap,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { WAN, vanillaMod } from '../src/index';
import { initedog } from '../src/dog';
import { mksobj } from '../src/items';
import { MAGIC_PORTAL } from '../src/portal';
import { P, setIntrinsic } from '../src/props';
import { safeTeledsPos, teleok } from '../src/teleport';
import { TRAP } from '../src/trap';
import { addMon } from './helpers';
import { ctxFor, defs, obj, render } from './itemHelpers';
import { heroAt, mapSetup, runDir, travelTo } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'st',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'st:run',
      labelKey: 'st',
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
const withCtx = <T>(state: GameState, fn: (ctx: Ctx) => T): T => {
  let out: T | undefined;
  probe.fn = (ctx) => {
    out = fn(ctx);
  };
  engine.step(state, { type: 'mod', action: 'st:run' as DefId });
  return out as T;
};

type M = ReturnType<typeof mapSetup>;
const move = (dir: string): PlayerAction => ({ type: 'move', dir }) as PlayerAction;
const act = (m: M, a: PlayerAction): string[] => texts(engine.stepAll(m.state, a).events);
const putTrap = (m: M, def: DefId, x: number, y: number, seen = true): Trap => {
  const t: Trap = { def, x, y, seen };
  m.level.traps.push(t);
  return t;
};
const setHero = (m: M, x: number, y: number): void => {
  Object.assign(getPlayer(m.state).c.pos ?? {}, { x, y });
};
const actionIds = (m: M, target: Parameters<ReturnType<typeof engine.query>['actionsFor']>[0]) =>
  engine
    .query(m.state)
    .actionsFor(target)
    .map((o) => (o.action.type === 'mod' ? o.action.action : o.action.type));

/** A charged wand of `id` in her pack, its type not yet known. */
function wand(state: GameState, id: DefId): EntityId {
  delete state.appearances[id];
  const w = mksobj(ctxFor(state), obj(id), { init: false, carriedBy: state.playerId });
  const it = state.entities[String(w)]?.c.item;
  if (it) {
    it.spe = 8;
    it.buc = 'uncursed';
  }
  return w;
}

/** Zaps the wand in `dir` ('e', 'down', ...); the rendered messages. */
function zap(state: GameState, w: EntityId, dir: string): string[] {
  const r1 = engine.step(state, { type: 'mod', action: 'nh:zap' as DefId, args: { item: w } });
  const p = state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  const r2 = engine.step(state, { type: 'answer', promptId: p.id, value: dir });
  return [...texts(r1.events), ...texts(r2.events)];
}

const ROOM = ['---------', '|.......|', '|.......|', '|.......|', '---------'];
const LINE = ['------------', '|..........|', '------------'];

describe('the vibrating square as terrain', () => {
  test('`>` on it: "You can\'t go down here yet."; elsewhere "You can\'t go down here."', () => {
    const m = mapSetup(ROOM);
    setHero(m, 2, 2);
    putTrap(m, TRAP.vibrating, 2, 2);
    const down: PlayerAction = { type: 'mod', action: 'nh:down' as DefId };
    expect(act(m, down)).toEqual(["You can't go down here yet."]);
    setHero(m, 4, 2);
    expect(act(m, down)).toEqual(["You can't go down here."]);
  });

  test('walking onto it asks nothing (immune_to_trap()); onto a seen bear trap she is asked', () => {
    const m = mapSetup(ROOM);
    setHero(m, 2, 2);
    putTrap(m, TRAP.vibrating, 3, 2);
    putTrap(m, TRAP.bear, 3, 3);
    engine.stepAll(m.state, move('e'));
    expect(m.state.pendingPrompt).toBeNull();
    expect(heroAt(m.state)).toEqual({ x: 3, y: 2 });
    engine.stepAll(m.state, move('s'));
    expect(m.state.pendingPrompt?.prompt.id).toBe('trap-confirm');
    expect(heroAt(m.state)).toEqual({ x: 3, y: 2 });
  });

  test('travel crosses it; a seen bear trap in the same place blocks the way', () => {
    for (const [def, arrives] of [
      [TRAP.vibrating, true],
      [TRAP.bear, false],
    ] as const) {
      const m = mapSetup(LINE);
      setHero(m, 1, 1);
      putTrap(m, def, 5, 1);
      for (let i = 0; i < 10 && heroAt(m.state).x !== 10; i++) {
        const r = engine.stepAll(m.state, travelTo(10, 1));
        if (r.prompt) break;
      }
      expect(heroAt(m.state).x === 10).toBe(arrives);
      if (!arrives) expect(heroAt(m.state).x).toBeLessThan(5);
    }
  });

  test('a rush does not stop in front of it (it stops on it, as any trap there); a bear trap stops it in front', () => {
    for (const [def, stop] of [
      [TRAP.vibrating, 5],
      [TRAP.bear, 4],
    ] as const) {
      const m = mapSetup(LINE);
      setHero(m, 1, 1);
      putTrap(m, def, 5, 1);
      const r = engine.stepAll(m.state, runDir('e', 'rush'));
      expect(r.prompt).toBeNull();
      expect(heroAt(m.state)).toEqual({ x: stop, y: 1 });
    }
  });

  test('a teleport may land on it (teleok()); on a pit only while levitating', () => {
    const m = mapSetup(ROOM);
    setHero(m, 1, 1);
    putTrap(m, TRAP.vibrating, 3, 2);
    putTrap(m, TRAP.pit, 5, 2);
    putTrap(m, TRAP.bear, 6, 2);
    const ok = (x: number, y: number): boolean =>
      withCtx(m.state, (ctx) => teleok(ctx, getLevel(ctx.state), x, y, false));
    expect(ok(3, 2)).toBe(true);
    expect(ok(5, 2)).toBe(false);
    expect(ok(6, 2)).toBe(false);
    expect(ok(4, 2)).toBe(true);
    setIntrinsic(getPlayer(m.state), P.LEVITATION, true);
    expect(ok(5, 2)).toBe(true);
    expect(ok(6, 2)).toBe(false);
  });

  test('a random teleport with only trap squares free lands on it, never on the bear trap', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const m = mapSetup(['-----', '|@..|', '-----'], { seed });
      putTrap(m, TRAP.bear, 2, 1);
      putTrap(m, TRAP.vibrating, 3, 1);
      const p = withCtx(m.state, (ctx) => safeTeledsPos(ctx, getLevel(ctx.state)));
      // her own square is fine in the 40 random tries; else the square, not the backup trap
      expect([
        { x: 1, y: 1 },
        { x: 3, y: 1 },
      ]).toContainEqual(p);
    }
  });

  test('no Untrap offer on it or next to it; a bear trap next to her is offered', () => {
    const m = mapSetup(ROOM);
    setHero(m, 2, 2);
    putTrap(m, TRAP.vibrating, 2, 2);
    putTrap(m, TRAP.vibrating, 3, 2);
    expect(actionIds(m, { kind: 'self' })).not.toContain('nh:untrap');
    expect(actionIds(m, { kind: 'cell', pos: { x: 3, y: 2 } })).not.toContain('nh:untrap');
    putTrap(m, TRAP.bear, 2, 3);
    expect(actionIds(m, { kind: 'self' })).toContain('nh:untrap');
    expect(actionIds(m, { kind: 'cell', pos: { x: 2, y: 3 } })).toContain('nh:untrap');
  });
});

describe('probing finds traps', () => {
  test('zapped down on the invocation level: "You find the vibrating square!"', () => {
    const m = mapSetup(ROOM);
    setHero(m, 2, 2);
    const t = putTrap(m, TRAP.vibrating, 2, 2, false);
    const n = dungeonLayout(m.state, 'nh:gehennom').levels ?? 0;
    Object.assign(m.level, { dungeon: 'nh:gehennom', dlevel: n - 1 });
    const out = zap(m.state, wand(m.state, WAN.probing), 'down');
    expect(out).toEqual(
      expect.arrayContaining(['You find the vibrating square!', 'You probe beneath the floor.']),
    );
    expect(out.indexOf('You find the vibrating square!')).toBeLessThan(
      out.indexOf('You probe beneath the floor.'),
    );
    expect(t.seen).toBe(true);
  });

  test('elsewhere "You find a vibrating square."; a lateral zap finds a hidden trap once', () => {
    const m = mapSetup(ROOM);
    setHero(m, 2, 2);
    putTrap(m, TRAP.vibrating, 2, 2, false);
    const w = wand(m.state, WAN.probing);
    expect(zap(m.state, w, 'down')).toContain('You find a vibrating square.');
    const t = putTrap(m, TRAP.tele, 5, 2, false);
    expect(zap(m.state, w, 'e')).toContain('You find a teleportation trap.');
    expect(t.seen).toBe(true);
    expect(zap(m.state, w, 'e')).not.toContain('You find a teleportation trap.');
  });
});

describe('pets and magic portals', () => {
  test('next to a magic portal a pet always comes to her; without it not always', () => {
    const adjacent = (withPortal: boolean): boolean[] =>
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((seed) => {
        const m = mapSetup(ROOM, { seed });
        setHero(m, 5, 2);
        if (withPortal) putTrap(m, MAGIC_PORTAL, 6, 2, false);
        const id = addMon(m.state, 'nh:kitten', 3, 2);
        const pet = m.state.entities[String(id)]!;
        pet.c.monster!.level = defs.monster('nh:kitten' as DefId).level;
        pet.c.hp = { cur: 12, max: 12 };
        pet.c.actor!.speed = 12; // one move a turn
        withCtx(m.state, (ctx) => initedog(ctx, id, true));
        // (a new monster first moves on the second turn)
        for (let i = 0; i < 3; i++) engine.stepAll(m.state, { type: 'wait' });
        const p = pet.c.pos!;
        return Math.max(Math.abs(p.x - 5), Math.abs(p.y - 2)) <= 1;
      });
    expect(adjacent(true).every(Boolean)).toBe(true);
    expect(adjacent(false).every(Boolean)).toBe(false);
  });
});
