// m35 step 5: objects falling to the level below. A dagger dropped on the down stairs falls 1
// time in 3 ("The dagger falls down the stairs.") and lies by the up stairs below when she gets
// there; a thrown dagger landing on a seen hole, a kicked one flying over the down stairs; a
// potion falling breaks ("You hear a muffled crash."); a boulder plugging a hole knocks the
// objects there down ("From the impact"); falling through a trap door takes some of her square's
// objects with her, to her feet; nothing falls on the quest's home level before the leader allows
// it; a falling bag keeps its contents and a greased dagger its grease (the entity travels).
// Seeds are searched for the draws; outcomes are asserted.
// ref: src/dokick.c ship_object(), impact_drop(), down_gate(), drop_to(), obj_delivery();
// src/do.c dropx(), goto_level(); src/dothrow.c throwit(); src/zap.c bhit()
import {
  allContents,
  getLevel,
  getPlayer,
  inventoryOf,
  putIn,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameState,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { setGreased, isGreased } from '../src/greasestate';
import { mksobj } from '../src/items';
import { isMigrating, migrObjRec, migratingObjs } from '../src/objmigrate';
import { downGate, shipObject } from '../src/shipobj';
import { T, setTerrain } from '../src/terrain';
import { ctxFor, engine, levelSetup, obj, render } from './itemHelpers';

const textOf = (r: ReturnType<typeof engine.step>): string[] =>
  r.events.flatMap((e) =>
    e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
  );
const at = (e: Entity | undefined) =>
  e?.c.pos && { level: e.c.pos.level, x: e.c.pos.x, y: e.c.pos.y };

/** A generated DL1, its monsters gone, the hero on the down stairs. */
function atStairs(seed: number) {
  const { state } = engine.newGame({ seed });
  for (const k of Object.keys(state.entities))
    if (state.entities[k]?.c.monster && Number(k) !== state.playerId) delete state.entities[k];
  const level = getLevel(state);
  const down = level.down!;
  const hero = getPlayer(state);
  hero.c.pos = { level: level.id, x: down.x, y: down.y };
  if (hero.c.hp) hero.c.hp = { cur: 500, max: 500 };
  // an empty pack (nothing for a new dagger to merge with), and her view from the stairs
  for (const e of inventoryOf(state, state.playerId)) delete state.entities[String(e.id)];
  engine.step(state, { type: 'wait' });
  const ctx = ctxFor(state);
  const carry = (id: string, o: Parameters<typeof mksobj>[2] = {}): EntityId =>
    mksobj(ctx, obj(id), { init: false, carriedBy: state.playerId, ...o });
  const step = (action: string, args?: Record<string, unknown>) =>
    textOf(
      engine.step(state, {
        type: 'mod',
        action: action as DefId,
        ...(args ? { args: args as never } : {}),
      }),
    );
  return { state, ctx, down, carry, step };
}

const ent = (state: GameState, id: EntityId): Entity | undefined => state.entities[String(id)];

describe('dropping on the down stairs', () => {
  test('a dagger falls 1 time in 3 and lies by the up stairs below; else it stays', () => {
    const seen = { fell: false, stayed: false };
    for (let seed = 1; seed <= 30 && !(seen.fell && seen.stayed); seed++) {
      const s = atStairs(seed);
      const dagger = s.carry('nh:dagger');
      const t = s.step('nh:drop', { item: dagger });
      if (isMigrating({ state: s.state }, dagger)) {
        seen.fell = true;
        expect(t).toContain('The dagger falls down the stairs.');
        expect(ent(s.state, dagger)?.c.pos).toBeUndefined();
        expect(migrObjRec({ state: s.state }, dagger)).toMatchObject({
          to: 'dlvl2',
          via: 'stairs_up',
          from: 'dlvl1',
        });
        s.step('nh:down');
        expect(s.state.currentLevel).toBe('dlvl2');
        const up = getLevel(s.state).up!;
        expect(at(ent(s.state, dagger))).toEqual({ level: 'dlvl2', x: up.x, y: up.y });
        expect(isMigrating({ state: s.state }, dagger)).toBe(false);
      } else {
        seen.stayed = true;
        expect(t.join(' ')).not.toContain('falls down');
        expect(at(ent(s.state, dagger))).toEqual({ level: 'dlvl1', x: s.down.x, y: s.down.y });
      }
    }
    expect(seen).toEqual({ fell: true, stayed: true });
  });

  test('a potion that falls breaks: "You hear a muffled crash."', () => {
    let done = false;
    for (let seed = 1; seed <= 40 && !done; seed++) {
      const s = atStairs(seed);
      const potion = s.carry('nh:potion_of_water');
      const t = s.step('nh:drop', { item: potion });
      if (!t.some((l) => l.includes('falls down the stairs'))) continue;
      if (ent(s.state, potion)) continue; // the 1% that resists
      done = true;
      expect(t).toContain('You hear a muffled crash.');
    }
    expect(done).toBe(true);
  });

  test('a bag keeps its contents and a greased dagger its grease on the way down', () => {
    let done = false;
    for (let seed = 1; seed <= 40 && !done; seed++) {
      const s = atStairs(seed);
      const bag = s.carry('nh:sack');
      const inside = mksobj(s.ctx, obj('nh:arrow'), { init: false });
      putIn(engine.registry, s.state, bag, inside);
      const dagger = s.carry('nh:dagger');
      setGreased(s.ctx, dagger, true);
      s.step('nh:drop', { item: bag });
      s.step('nh:drop', { item: dagger });
      if (!isMigrating({ state: s.state }, bag) || !isMigrating({ state: s.state }, dagger))
        continue;
      done = true;
      s.step('nh:down');
      const up = getLevel(s.state).up!;
      expect(at(ent(s.state, bag))).toEqual({ level: 'dlvl2', x: up.x, y: up.y });
      expect(allContents(s.state, bag)).toEqual([inside]);
      expect(isGreased(s.state, dagger)).toBe(true);
    }
    expect(done).toBe(true);
  });

  test('on the quest home level, before the leader allows it, nothing falls', () => {
    const s = atStairs(1);
    const level = getLevel(s.state);
    expect(downGate(s.ctx as unknown as Ctx, s.down.x, s.down.y)).toEqual({
      via: 'stairs_up',
      gate: 'stairs',
    });
    // make this level the quest's home: its def is the quest start, in the quest dungeon
    const quest = s.state.dungeons.find((d) => d.id === 'nh:quest');
    expect(quest).toBeDefined();
    level.dungeon = 'nh:quest';
    (level as { def?: DefId }).def = 'nh:qstart' as DefId;
    expect(downGate(s.ctx as unknown as Ctx, s.down.x, s.down.y)).toBeNull();
    const dagger = s.carry('nh:dagger');
    for (let i = 0; i < 6; i++) {
      // never: dropping and picking it up again draws nothing here
      expect(
        shipObject(s.ctx as unknown as Ctx, ent(s.state, dagger)!, s.down.x, s.down.y, false),
      ).toBe(false);
    }
  });
});

/** A room with a seen hole or the down stairs `dx` squares east of her. */
function room(seed: number) {
  const ROW = '.........';
  const rows = [ROW, ROW, '..@......', ROW, ROW, ROW, ROW, ROW, ROW, ROW, ROW, ROW];
  const s = levelSetup(
    rows.map((r) => r + '.'.repeat(30)),
    seed,
  );
  return s;
}

describe('thrown and kicked objects', () => {
  test('a dagger thrown onto a seen hole may fall through it', () => {
    const seen = { fell: false, stayed: false };
    for (let seed = 1; seed <= 40 && !(seen.fell && seen.stayed); seed++) {
      const s = room(seed);
      const { x, y } = s.here;
      // a wall stops it on the hole three squares east
      const level = getLevel(s.state);
      for (let yy = 0; yy < level.height; yy++) setTerrain(level, x + 4, yy, T.stone);
      level.traps.push({ def: 'nh:hole' as DefId, x: x + 3, y, seen: true });
      // (no kit dagger for the new one to merge with: the thrown one keeps its id)
      for (const e of inventoryOf(s.state, s.state.playerId))
        if (e.def === 'nh:dagger') delete s.state.entities[String(e.id)];
      const dagger = s.carry('nh:dagger');
      s.mod('nh:throw', { item: dagger });
      const p = s.state.pendingPrompt?.prompt;
      if (!p) throw new Error('no prompt');
      const t = s.text(engine.step(s.state, { type: 'answer', promptId: p.id, value: 'e' }));
      if (isMigrating({ state: s.state }, dagger)) {
        seen.fell = true;
        expect(t).toContain('The dagger falls through the hole.');
        expect(migrObjRec({ state: s.state }, dagger)).toMatchObject({
          to: 'dlvl2',
          via: 'random',
        });
      } else if (at(ent(s.state, dagger))?.x === x + 3) seen.stayed = true;
    }
    expect(seen).toEqual({ fell: true, stayed: true });
  });

  test('a kicked dagger flying over the down stairs may fall down them', () => {
    let done = false;
    for (let seed = 1; seed <= 60 && !done; seed++) {
      const s = room(seed);
      const { x, y } = s.here;
      const level = getLevel(s.state);
      level.palette.push(T.stairs_down);
      setTerrain(level, x + 2, y, T.stairs_down);
      level.down = { x: x + 2, y };
      const hero = getPlayer(s.state);
      if (hero.c.attributes) hero.c.attributes.str = 18;
      const dagger = s.floor('nh:dagger', { at: { level: 'dlvl1', x: x + 1, y } });
      const t = s.text(s.mod('nh:kick', { dir: 'e' }));
      if (!isMigrating({ state: s.state }, dagger)) continue;
      done = true;
      expect(t).toContain('The dagger falls down the stairs.');
      expect(migrObjRec({ state: s.state }, dagger)).toMatchObject({
        to: 'dlvl2',
        via: 'stairs_up',
      });
    }
    expect(done).toBe(true);
  });
});

describe('impact_drop()', () => {
  test('a boulder onto a seen hole plugs it and may knock the objects there down', () => {
    let done = false;
    for (let seed = 1; seed <= 40 && !done; seed++) {
      const s = room(seed);
      const { x, y } = s.here;
      const ctx = s.ctx as unknown as Ctx;
      getLevel(s.state).traps.push({ def: 'nh:hole' as DefId, x: x + 1, y, seen: true });
      const pile = ['nh:dagger', 'nh:arrow', 'nh:apple', 'nh:rock'].map((id) =>
        s.floor(id, { at: { level: 'dlvl1', x: x + 1, y } }),
      );
      const boulder = ent(s.state, mksobj(s.ctx, obj('nh:boulder'), { init: false }))!;
      // the boulder never falls (the caller fills the hole with it)
      expect(shipObject(ctx, boulder, x + 1, y, false)).toBe(false);
      const fell = pile.filter((id) => isMigrating({ state: s.state }, id));
      if (fell.length === 0) continue;
      done = true;
      const t = s.ctx.events.flatMap((e) =>
        e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
      );
      expect(t).toContain(
        fell.length === 4
          ? 'From the impact, the other objects fall.'
          : fell.length === 1
            ? 'From the impact, another object falls.'
            : 'From the impact, other objects fall.',
      );
      expect(boulder.c.pos).toBeUndefined();
      expect(isMigrating({ state: s.state }, boulder.id)).toBe(false);
    }
    expect(done).toBe(true);
  });

  test('falling through a trap door takes some of her square objects with her, to her feet', () => {
    let done = false;
    for (let seed = 1; seed <= 40 && !done; seed++) {
      const s = room(seed);
      const { x, y } = s.here;
      // unseen, so she walks onto it (fall_through() makes it seen before the objects go)
      getLevel(s.state).traps.push({ def: 'nh:trap_door' as DefId, x: x + 1, y, seen: false });
      const pile = ['nh:dagger', 'nh:arrow', 'nh:apple', 'nh:orange', 'nh:pear', 'nh:knife'].map(
        (id) => s.floor(id, { at: { level: 'dlvl1', x: x + 1, y } }),
      );
      s.step({ type: 'move', dir: 'e' });
      if (s.state.currentLevel === 'dlvl1') continue;
      const hp = getPlayer(s.state).c.pos!;
      const came = pile.filter((id) => ent(s.state, id)?.c.pos?.level === hp.level);
      const stayed = pile.filter((id) => ent(s.state, id)?.c.pos?.level === 'dlvl1');
      if (came.length === 0 || stayed.length === 0) continue;
      done = true;
      for (const id of came) expect(at(ent(s.state, id))).toEqual(hp);
      expect(came.length + stayed.length).toBe(pile.length);
      expect(pile.some((id) => isMigrating({ state: s.state }, id))).toBe(false);
      expect(migratingObjs({ state: s.state }, hp.level)).toEqual([]);
      expect(inventoryOf(s.state, s.state.playerId).some((e) => pile.includes(e.id))).toBe(false);
    }
    expect(done).toBe(true);
  });
});
