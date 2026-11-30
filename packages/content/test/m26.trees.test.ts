// m26 step 6: trees and graves. Kicking a tree (it hurts, its fruit falls once, its killer bees
// swarm once, the low buzzing's warning), cutting one down with an axe (its fruit 1 time in 5, an
// elf's or Ranger's guilt), a tunneller going through one, and digging up a grave (the grave
// robber's guilt, a corpse, a zombie, a mummy or nothing). Each outcome is reached by burning RNG
// draws before the act (the same as a seed search) and recognised by its effect, never by a
// lucky seed.
// ref: src/mkobj.c rnd_treefruit_at(), mk_tt_object(); src/dokick.c kick_nondoor() IS_TREE;
// src/dig.c dig(), dighole(), dig_up_grave(), use_pick_axe(), use_pick_axe2(), mdig_tunnel()
import {
  createEngine,
  getPlayer,
  inventoryOf,
  itemsAt,
  sortedIds,
  trapAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Level,
  type Mod,
  type PlayerAction,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { TAINT_AGE } from '../src/corpses';
import { dig, dighole, digactualhole } from '../src/dig';
import { setDigging } from '../src/digstate';
import { engrAt } from '../src/engr';
import { makeGrave } from '../src/grave';
import { vanillaMod } from '../src/index';
import { mksobj } from '../src/items';
import { setU, uState } from '../src/luck';
import { mdigTunnel } from '../src/mdig';
import { TREE_FRUITS, rndTreefruitAt } from '../src/mkobj';
import { MPLAYERS } from '../src/mondata';
import { T, setTerrain, terrainIdAt } from '../src/terrain';
import { TREE_LOOT, setTreeBits, treeBits } from '../src/treestate';
import { TRAP } from '../src/trap';
import { wizTerrainWish } from '../src/wizard/terrainwish';
import { addMon } from './helpers';
import { defs, levelSetup, obj, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'tree-probe',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'tree-probe:run',
      labelKey: 'tree-probe',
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

const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) =>
    e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
  );

function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return textsOf(engine.step(state, { type: 'mod', action: 'tree-probe:run' }).events);
}

function perform(ctx: Ctx, a: PlayerAction & { type: 'mod' }): void {
  const def = ctx.defs.actions.find((d) => d.id === a.action);
  if (!def) throw new Error(`no action ${a.action}`);
  def.perform(ctx, a);
}
const kickEast = (ctx: Ctx) =>
  perform(ctx, { type: 'mod', action: 'nh:kick' as DefId, args: { dir: 'e' } });

interface Tried {
  state: GameState;
  text: string[];
}

/** Runs `act` on a copy of `state` after `k` burnt draws. */
function tryAt(state: GameState, k: number, act: (ctx: Ctx) => void): Tried {
  const st = structuredClone(state);
  const text = run(st, (ctx) => {
    for (let i = 0; i < k; i++) ctx.rng.rn2(2);
    act(ctx);
  });
  return { state: st, text };
}
const tries = (state: GameState, n: number, act: (ctx: Ctx) => void): Tried[] =>
  Array.from({ length: n }, (_, k) => tryAt(state, k, act));

const lvl = (st: GameState): Level => st.levels['dlvl1']!;
const allItems = (st: GameState): Entity[] =>
  sortedIds(st)
    .map((id) => st.entities[String(id)]!)
    .filter((e) => e.c.item && e.c.pos?.level === 'dlvl1');
const monsOf = (st: GameState, def: string): Entity[] =>
  sortedIds(st)
    .filter((id) => st.entities[String(id)]?.def === def && id !== st.playerId)
    .map((id) => st.entities[String(id)]!);

// The hero at 2,1 of a lit room, kicking east at the tree at 3,1.
const ROOM = ['..............', '..@...........', '..............', '..............'];
const E = { x: 3, y: 1 };

function treeRoom(o: { role?: string; race?: string } = {}) {
  const s = levelSetup(ROOM, 1);
  const a = getPlayer(s.state).c.attributes;
  if (a) Object.assign(a, { str: 18, dex: 14, con: 18 });
  const hp = getPlayer(s.state).c.hp;
  if (hp) Object.assign(hp, { cur: 500, max: 500 });
  setTerrain(lvl(s.state), E.x, E.y, T.tree);
  const pl = getPlayer(s.state).c.player;
  if (pl && o.role) pl.role = `nh:role_${o.role}` as DefId;
  if (pl && o.race) pl.race = `nh:race_${o.race}` as DefId;
  return s;
}

describe('rnd_treefruit_at()', () => {
  test('one of the five tree fruits, its own stack at the spot', () => {
    const s = treeRoom();
    const seen = new Set<string>();
    run(s.state, (ctx) => {
      for (let i = 0; i < 200; i++) {
        const f = rndTreefruitAt(ctx, { level: 'dlvl1', x: 5, y: 2 });
        seen.add(f.def);
        expect(f.c.pos).toMatchObject({ x: 5, y: 2 });
      }
    });
    expect([...seen].sort()).toEqual([...TREE_FRUITS].sort());
    // place_object(): never merged into the pile
    const pile = itemsAt(defs, s.state, 'dlvl1', 5, 2);
    expect(pile).toHaveLength(200);
  });
});

describe('kicking a tree', () => {
  test('"Kick the tree" is offered next to her', () => {
    const s = treeRoom();
    s.step({ type: 'wait' });
    const q = engine.query(s.state);
    expect(
      q.actionsFor({ kind: 'cell', pos: E }).some((o) => o.labelKey === 'action.nh:kick_tree'),
    ).toBe(true);
    expect(render({ key: 'killer.kick.tree' })).toBe('kicking a tree');
  });

  test('it hurts 2 times in 3 (the buzzing a warning); else its fruit falls, once', () => {
    const s = treeRoom();
    let ouch = 0;
    let buzz = 0;
    let fruit = 0;
    let caught = 0;
    for (const t of tries(s.state, 150, kickEast)) {
      const bits = treeBits(t.state, 'dlvl1', E.x, E.y);
      if (t.text.includes('Ouch!  That hurts!')) {
        ouch++;
        if (t.text[0] === 'You hear a low buzzing.') buzz++;
        else expect(t.text[0]).toBe('Ouch!  That hurts!');
        expect(bits).toBe(0);
        expect(allItems(t.state)).toHaveLength(0);
      } else if (/ fall from the tree!$/.test(t.text[0] ?? '')) {
        fruit++;
        expect(bits).toBe(TREE_LOOT.LOOTED);
        const items = allItems(t.state);
        const kinds = new Set(items.map((e) => e.def));
        expect(kinds.size).toBe(1);
        expect(TREE_FRUITS).toContain(items[0]!.def);
        const n = items.reduce((a, e) => a + (e.c.item?.quantity ?? 0), 0);
        expect(n).toBeGreaterThanOrEqual(2);
        expect(n).toBeLessThanOrEqual(8);
        // the ones still in the tree are those "caught in the branches"
        const inTree = itemsAt(defs, t.state, 'dlvl1', E.x, E.y).reduce(
          (a, e) => a + (e.c.item?.quantity ?? 0),
          0,
        );
        const m = t.text
          .map((x) => /^(\d+) .* got caught in the branches\.$/.exec(x))
          .find(Boolean);
        if (m) {
          caught++;
          expect(Number(m[1])).toBe(inTree);
        } else expect(inTree).toBe(0);
      } else {
        // the swarm (1 time in 67)
        expect(t.text[0]).toBe("You've attracted the tree's former occupants!");
      }
    }
    expect(ouch).toBeGreaterThan(80);
    expect(buzz).toBeGreaterThan(3);
    expect(buzz).toBeLessThan(40);
    expect(fruit).toBeGreaterThan(30);
    // in the open every piece flies at least a square
    expect(caught).toBe(0);
  });

  test('a tree walled in keeps what cannot fly out "caught in the branches"', () => {
    const s = treeRoom();
    for (const [x, y] of [
      [2, 0],
      [3, 0],
      [4, 0],
      [4, 1],
      [2, 2],
      [3, 2],
      [4, 2],
    ] as const)
      setTerrain(lvl(s.state), x, y, T.stone);
    let caught = 0;
    for (const t of tries(s.state, 150, kickEast)) {
      if (!/ fall from the tree!$/.test(t.text[0] ?? '')) continue;
      const total = allItems(t.state).reduce((a, e) => a + (e.c.item?.quantity ?? 0), 0);
      const inTree = itemsAt(defs, t.state, 'dlvl1', E.x, E.y).reduce(
        (a, e) => a + (e.c.item?.quantity ?? 0),
        0,
      );
      // only westward, onto (or past) her square
      expect(total - inTree).toBe(
        allItems(t.state)
          .filter((e) => e.c.pos!.x < E.x)
          .reduce((a, e) => a + (e.c.item?.quantity ?? 0), 0),
      );
      const m = t.text
        .map((x) => /^(\d+) (.*) got caught in the branches\.$/.exec(x))
        .find(Boolean);
      if (!m) {
        expect(inTree).toBe(0);
        continue;
      }
      caught++;
      expect(Number(m[1])).toBe(inTree);
      const name = itemsAt(defs, t.state, 'dlvl1', E.x, E.y)[0]!;
      expect(m[2]).toMatch(new RegExp(defs.object(name.def).id.slice(3, 6)));
    }
    expect(caught).toBeGreaterThan(20);
  });

  test('once looted, the bees come out 1 time in 3, once', () => {
    const s = treeRoom();
    setTreeBits(s.ctx, 'dlvl1', E.x, E.y, TREE_LOOT.LOOTED);
    let swarm = 0;
    for (const t of tries(s.state, 60, kickEast)) {
      if (t.text.includes('Ouch!  That hurts!')) {
        expect(monsOf(t.state, 'nh:killer_bee')).toHaveLength(0);
        continue;
      }
      swarm++;
      expect(t.text).toEqual(["You've attracted the tree's former occupants!"]);
      const bees = monsOf(t.state, 'nh:killer_bee');
      // rnl(4) + 2 of them, angry, around the tree
      expect(bees.length).toBeGreaterThanOrEqual(2);
      expect(bees.length).toBeLessThanOrEqual(5);
      for (const b of bees) {
        expect(b.c.monster?.peaceful).toBeFalsy();
        expect(terrainIdAt(lvl(t.state), b.c.pos!.x, b.c.pos!.y)).not.toBe(T.tree);
      }
      expect(treeBits(t.state, 'dlvl1', E.x, E.y)).toBe(TREE_LOOT.LOOTED | TREE_LOOT.SWARM);
    }
    expect(swarm).toBeGreaterThan(8);
    expect(swarm).toBeLessThan(35);
  });

  test('a looted and swarmed tree only hurts, without a warning', () => {
    const s = treeRoom();
    setTreeBits(s.ctx, 'dlvl1', E.x, E.y, TREE_LOOT.LOOTED | TREE_LOOT.SWARM);
    for (const t of tries(s.state, 40, kickEast)) {
      expect(t.text[0]).toBe('Ouch!  That hurts!');
      expect(allItems(t.state)).toHaveLength(0);
    }
  });

  test('the wizard\'s "looted tree" has neither fruit nor bees left', () => {
    const s = treeRoom();
    run(s.state, (ctx) => wizTerrainWish(ctx, 'looted tree'));
    const hp = getPlayer(s.state).c.pos!;
    expect(treeBits(s.state, 'dlvl1', hp.x, hp.y)).toBe(TREE_LOOT.LOOTED | TREE_LOOT.SWARM);
    run(s.state, (ctx) => wizTerrainWish(ctx, 'fountain'));
    expect(treeBits(s.state, 'dlvl1', hp.x, hp.y)).toBe(0);
    expect(s.state.modData['nh']).not.toHaveProperty('trees');
  });
});

/** An item in her pack, wielded when `wield`. */
function tool(state: GameState, id: string, wield: boolean): EntityId {
  let made = 0;
  run(state, (c) => {
    made = mksobj(c, obj(id), { init: false, carriedBy: state.playerId });
  });
  const it = state.entities[String(made)]!.c.item!;
  it.buc = 'uncursed';
  if (wield) {
    for (const o of inventoryOf(state, state.playerId))
      if (o.c.item?.equipped === 'weapon') o.c.item.equipped = null;
    it.equipped = 'weapon';
  }
  return made;
}

/** The effort at which the next swing breaks through. */
function digState(state: GameState, x: number, y: number, down: boolean, effort: number): void {
  run(state, (ctx) =>
    setDigging(ctx, {
      level: 'dlvl1',
      x,
      y,
      down,
      effort,
      warned: false,
      quiet: false,
      lastdigtime: 0,
      didmsg: true,
    }),
  );
}

describe('cutting down a tree', () => {
  test('an axe is applied ("chop") and offered on the tree; a pick is not', () => {
    const s = treeRoom();
    const axe = tool(s.state, 'nh:axe', false);
    s.step({ type: 'wait' });
    const offers = engine.query(s.state).actionsFor({ kind: 'cell', pos: E });
    const chop = offers.find((o) => o.labelKey === 'action.nh:chop');
    expect(chop?.action).toMatchObject({ args: { item: axe, dir: 'e' } });
    // tapping it wields the axe, then the swing starts on the next move
    const out: string[] = [];
    let r = engine.step(s.state, chop!.action);
    out.push(...textsOf(r.events));
    for (let i = 0; i < 300 && r.continuing && !s.state.pendingPrompt; i++) {
      r = engine.step(s.state, { type: 'continue' });
      out.push(...textsOf(r.events));
    }
    expect(out).toContain('You start cutting the tree.');
    expect(out).toContain('You cut down the tree.');
    expect(terrainIdAt(lvl(s.state), E.x, E.y)).toBe(T.floor);

    const p = treeRoom();
    const pick = tool(p.state, 'nh:pick_axe', true);
    p.step({ type: 'wait' });
    expect(
      engine
        .query(p.state)
        .actionsFor({ kind: 'cell', pos: E })
        .some((o) => (o.action as { args?: { item?: unknown } }).args?.item === pick),
    ).toBe(false);
  });

  test('applying an axe asks where to chop; down it merely scratches the floor', () => {
    const s = treeRoom();
    const axe = tool(s.state, 'nh:axe', true);
    engine.step(s.state, { type: 'mod', action: 'nh:apply' as DefId, args: { item: axe } });
    const prompt = s.state.pendingPrompt?.prompt;
    expect(prompt?.key).toBe('dig.direction_chop');
    expect(render({ key: 'dig.direction_chop' })).toBe('In what direction do you want to chop?');
    const r = engine.step(s.state, { type: 'answer', promptId: prompt!.id, value: 'down' });
    expect(textsOf(r.events)).toContain('Your axe merely scratches the floor.');
  });

  test('the tree becomes floor, its bits cleared; fruit 1 time in 5', () => {
    const s = treeRoom();
    tool(s.state, 'nh:axe', true);
    setTreeBits(s.ctx, 'dlvl1', E.x, E.y, TREE_LOOT.LOOTED);
    digState(s.state, E.x, E.y, false, 200);
    let fruit = 0;
    for (const t of tries(s.state, 100, (ctx) => dig(ctx))) {
      expect(t.text).toContain('You cut down the tree.');
      expect(terrainIdAt(lvl(t.state), E.x, E.y)).toBe(T.floor);
      expect(treeBits(t.state, 'dlvl1', E.x, E.y)).toBe(0);
      const pile = itemsAt(defs, t.state, 'dlvl1', E.x, E.y);
      if (pile.length) {
        fruit++;
        expect(pile).toHaveLength(1);
        expect(TREE_FRUITS).toContain(pile[0]!.def);
      }
      // a Valkyrie feels no guilt
      expect(uState(t.state).alignRecord).toBe(uState(s.state).alignRecord);
    }
    expect(fruit).toBeGreaterThan(8);
    expect(fruit).toBeLessThan(35);
  });

  test('an elf or a Ranger loses one alignment point', () => {
    for (const o of [{ race: 'elf' }, { role: 'ranger' }]) {
      const s = treeRoom(o);
      setU(s.ctx, { alignRecord: 5 });
      tool(s.state, 'nh:axe', true);
      digState(s.state, E.x, E.y, false, 200);
      const t = tryAt(s.state, 0, (ctx) => dig(ctx));
      expect(t.text).toContain('You cut down the tree.');
      expect(uState(t.state).alignRecord, JSON.stringify(o)).toBe(4);
    }
  });
});

describe('a tunneller through a tree', () => {
  test('the tree becomes floor and leaves a fruit 1 time in 3', () => {
    const s = treeRoom();
    const dwarf = addMon(s.state, 'nh:dwarf', E.x, E.y, { asleep: true });
    setTreeBits(s.ctx, 'dlvl1', E.x, E.y, TREE_LOOT.SWARM);
    let fruit = 0;
    for (const t of tries(s.state, 90, (ctx) =>
      mdigTunnel(ctx, ctx.state.entities[String(dwarf)]!),
    )) {
      expect(terrainIdAt(lvl(t.state), E.x, E.y)).toBe(T.floor);
      expect(treeBits(t.state, 'dlvl1', E.x, E.y)).toBe(0);
      const pile = itemsAt(defs, t.state, 'dlvl1', E.x, E.y);
      if (pile.length) {
        fruit++;
        expect(TREE_FRUITS).toContain(pile[0]!.def);
      }
    }
    expect(fruit).toBeGreaterThan(15);
    expect(fruit).toBeLessThan(50);
  });
});

describe('digging up a grave', () => {
  const HERE = { x: 2, y: 1 };
  function graveRoom(o: { role?: string } = {}) {
    const s = treeRoom(o);
    run(s.state, (ctx) => makeGrave(ctx, lvl(ctx.state), HERE.x, HERE.y, 'Here lies a test.'));
    return s;
  }

  test('"Dig down" is offered on her grave; the pit, then the grave dug up', () => {
    const s = graveRoom();
    setU(s.ctx, { alignType: 0, alignRecord: 5 });
    tool(s.state, 'nh:pick_axe', true);
    s.step({ type: 'wait' });
    expect(
      engine
        .query(s.state)
        .actionsFor({ kind: 'self' })
        .some((o) => o.labelKey === 'action.nh:dig_down'),
    ).toBe(true);
    digState(s.state, HERE.x, HERE.y, true, 60);
    const kinds = { corpse: 0, zombie: 0, mummy: 0, empty: 0 };
    for (const t of tries(s.state, 100, (ctx) => dig(ctx))) {
      const l = lvl(t.state);
      expect(t.text[0]).toBe('You dig a pit in the floor.');
      expect(terrainIdAt(l, HERE.x, HERE.y)).toBe(T.floor);
      expect(trapAt(l, HERE.x, HERE.y)?.def).toBe(TRAP.pit);
      expect(engrAt({ state: t.state }, l, HERE.x, HERE.y)).toBeNull();
      // a neutral Valkyrie: no guilt, but Wisdom is abused (no line)
      expect(t.text).toHaveLength(2);
      expect(uState(t.state).alignRecord).toBe(5);
      const line = t.text[1];
      const near = sortedIds(t.state)
        .map((id) => t.state.entities[String(id)]!)
        .filter((e) => e.c.monster && e.id !== t.state.playerId);
      if (line === 'You unearth a corpse.') {
        kinds.corpse++;
        const c = itemsAt(defs, t.state, 'dlvl1', HERE.x, HERE.y);
        expect(c.map((e) => e.def)).toEqual(['nh:corpse']);
        expect(MPLAYERS).toContain(c[0]!.c.item?.corpseOf);
        // an *OLD* corpse
        expect(c[0]!.c.item!.age!).toBeLessThanOrEqual(t.state.turn - TAINT_AGE);
      } else if (line === "The grave's owner is very upset!") {
        kinds.zombie++;
        expect(near).toHaveLength(1);
        expect(defs.monster(near[0]!.def).glyph.ch).toBe('Z');
      } else if (line === "You've disturbed a tomb!") {
        kinds.mummy++;
        expect(near).toHaveLength(1);
        expect(defs.monster(near[0]!.def).glyph.ch).toBe('M');
      } else {
        expect(line).toBe('The grave is unoccupied.  Strange...');
        kinds.empty++;
        expect(near).toHaveLength(0);
      }
    }
    // 2 in 5, 1 in 5 each
    expect(kinds.corpse).toBeGreaterThan(25);
    expect(kinds.zombie).toBeGreaterThan(8);
    expect(kinds.mummy).toBeGreaterThan(8);
    expect(kinds.empty).toBeGreaterThan(8);
  });

  test('the grave robber: an Archeologist, a Samurai, a lawful', () => {
    const cases: [string | undefined, number, number, number, string][] = [
      ['archeologist', 1, 5, 2, 'You feel like a despicable grave-robber!'],
      ['samurai', 1, 5, 4, 'You disturb the honorable dead!'],
      [undefined, 1, 5, 4, 'You have violated the sanctity of this grave!'],
      [undefined, 1, -10, -10, 'You have violated the sanctity of this grave!'],
      ['archeologist', -1, 5, 8, 'You feel like a despicable grave-robber!'],
    ];
    for (const [role, alignType, record, after, line] of cases) {
      const s = graveRoom(role ? { role } : {});
      setU(s.ctx, { alignType, alignRecord: record });
      const t = tryAt(s.state, 0, (ctx) => dighole(ctx, false, true));
      expect(t.text[1], `${role} ${alignType}`).toBe(line);
      expect(uState(t.state).alignRecord, `${role} ${alignType}`).toBe(after);
    }
  });

  test('a zapped wand of digging digs it up too; a broken wand only pits it', () => {
    const s = graveRoom();
    const t = tryAt(s.state, 0, (ctx) => dighole(ctx, false, true));
    expect(t.text[0]).toBe('You dig a pit in the floor.');
    expect(terrainIdAt(lvl(t.state), HERE.x, HERE.y)).toBe(T.floor);
    // digactualhole() BY_OBJECT on a grave next to her: floor with a pit, the epitaph kept
    run(s.state, (ctx) => makeGrave(ctx, lvl(ctx.state), 2, 2, 'Another one.'));
    const b = tryAt(s.state, 0, (ctx) => digactualhole(ctx, 2, 2, false, 'pit'));
    const l = lvl(b.state);
    expect(terrainIdAt(l, 2, 2)).toBe(T.floor);
    expect(trapAt(l, 2, 2)?.def).toBe(TRAP.pit);
    expect(b.text.some((x) => /unearth|upset|tomb|unoccupied/.test(x))).toBe(false);
  });
});
