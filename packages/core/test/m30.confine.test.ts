// M30 step 8: the PerceptionDef `confine` hook (C's Underwater view: vision.c's Underwater
// branch, display.c under_water()).
import { describe, expect, test } from 'vitest';
import { createEngine } from '../src/engine';
import { heroConfine } from '../src/perception';
import { createQuery } from '../src/query';
import { getLevel, getPlayer } from '../src/state';
import { applyUpdate, buildSnapshot, diffSnapshot } from '../src/view';
import type { DefId, Json, Pos } from '../src/types/common';
import type { Mod, MonsterDef } from '../src/types/mod';
import type { GameState } from '../src/types/state';
import { actionsMod, terrainMod } from './helpers/fakeMods';
import { addItem, objectsMod } from './helpers/objectMods';

const monDef: MonsterDef = {
  id: 'cf:mon',
  nameKey: 'mon.cf',
  glyph: { ch: 'x', fg: '#f00' },
  level: 1,
  speed: 0,
  ac: 7,
  mr: 0,
  alignment: 0,
  attacks: [],
  size: 'small',
  flags: [],
  frequency: 1,
  group: null,
  genFlags: [],
  difficulty: 1,
  resists: [],
  conveys: [],
  weight: 100,
  nutrition: 100,
  brain: 'cf:idle',
};

/** `modData.cf`: the confined cells (absent: none), the X-ray range, blindness, telepathy. */
type Flags = { cells?: Pos[]; xray?: number; blind?: boolean; tele?: boolean };
const flags = (s: Readonly<GameState>): Flags => (s.modData['cf'] ?? {}) as Flags;
const set = (s: GameState, f: Flags): void => void (s.modData['cf'] = f as Json);

const cfMod: Mod = {
  id: 'cf',
  version: '1.0.0',
  register(api) {
    api.defineBrain({ id: 'cf:idle', act: () => undefined });
    api.defineMonster(monDef);
    api.definePerception({ id: 'cf:none', confine: () => null }); // null: the next def answers
    api.definePerception({
      id: 'cf:sight',
      confine: (s) => flags(s).cells ?? null,
      xray: (s) => flags(s).xray ?? 0,
      blind: (s) => flags(s).blind === true,
      senses: (s) => flags(s).tele === true,
    });
  },
};

const engine = createEngine([terrainMod(), actionsMod(), objectsMod(), cfMod]);
const WAIT = { type: 'wait' } as const;
const view = (s: GameState) => buildSnapshot(engine.registry, s);
const query = (s: GameState) => createQuery(engine.registry, s);

/** A lit, open floor with the hero at (10, 7), fully mapped by one look around. */
function arena(): GameState {
  const s = engine.newGame({ seed: 7, width: 30, height: 15 }).state;
  const level = getLevel(s);
  let floor = level.palette.indexOf('nh:floor' as DefId);
  if (floor < 0) floor = level.palette.push('nh:floor') - 1;
  level.cells = level.cells.map(() => floor);
  level.lit = level.lit.map(() => 1);
  level.traps = [];
  for (const id of Object.keys(s.entities)) {
    const e = s.entities[id];
    if (e && e.id !== s.playerId && e.c.pos) delete s.entities[id];
  }
  const pos = getPlayer(s).c.pos;
  if (!pos) throw new Error('no hero');
  pos.x = 10;
  pos.y = 7;
  s.memory = {};
  s.objectMemory = {};
  s.monsterMemory = {};
  engine.step(s, WAIT);
  return s;
}

const at = (s: GameState, x: number, y: number): number => y * getLevel(s).width + x;

function addMonster(s: GameState, p: Pos): number {
  const id = s.nextEntityId++;
  s.entities[String(id)] = {
    id,
    def: 'cf:mon',
    c: {
      pos: { level: s.currentLevel, x: p.x, y: p.y },
      monster: { level: 1, peaceful: false, asleep: true, lastHero: null },
    },
  };
  return id;
}

describe('PerceptionDef.confine', () => {
  test('confined to two cells, the view shows those and the hero only; lifting it restores it', () => {
    const s = arena();
    const apple = addItem(s, 'ob:apple', { pos: { x: 15, y: 7 } });
    const far = addMonster(s, { x: 14, y: 9 });
    engine.step(s, WAIT);
    const before = view(s);
    expect(before.cells[at(s, 15, 7)]).toMatchObject({ g: 'nh:floor', v: true, o: 'ob:apple' });
    expect(before.entities.map((e) => e.id)).toContain(far);
    const memBefore = JSON.stringify(s.memory);

    set(s, {
      cells: [
        { x: 11, y: 7 },
        { x: 11, y: 8 },
      ],
    });
    engine.step(s, WAIT);
    expect(s.visible).toEqual([at(s, 11, 7), at(s, 11, 8)]);
    const v = view(s);
    const shown = v.cells.flatMap((c, i) => (c.g !== null || c.v ? [i] : []));
    expect(shown).toEqual([at(s, 10, 7), at(s, 11, 7), at(s, 11, 8)]);
    expect(v.cells[at(s, 11, 7)]).toEqual({ g: 'nh:floor', v: true });
    expect(v.cells[at(s, 10, 7)]).toEqual({ g: 'nh:floor', v: false }); // her own, remembered
    expect(v.cells[at(s, 15, 7)]).toEqual({ g: null, v: false });
    expect(v.entities.map((e) => e.id)).toEqual([s.playerId]);
    // describe() and actionsFor() agree with the blank map
    expect(query(s).describe({ x: 15, y: 7 })).toMatchObject({
      terrain: null,
      remembered: false,
      objects: [],
    });
    expect(query(s).describe({ x: 11, y: 7 }).terrain).toBe('nh:floor');
    expect(query(s).actionsFor({ kind: 'entity', id: far })).toEqual([]);

    // what changes out there while she is under is not mapped, and memory is untouched
    delete s.entities[String(apple)];
    engine.step(s, WAIT);
    expect(JSON.stringify(s.memory)).toBe(memBefore);
    expect(s.objectMemory[s.currentLevel]?.[String(at(s, 15, 7))]).toBe('ob:apple');

    // surfacing: the remembered map comes back, then the fresh look maps the apple's absence
    const under = view(s);
    set(s, {});
    engine.step(s, WAIT);
    const after = view(s);
    expect(after.cells[at(s, 15, 7)]).toEqual({ g: 'nh:floor', v: true });
    expect(after.entities.map((e) => e.id)).toContain(far);
    const d = diffSnapshot(under, after);
    expect(d.kind).toBe('delta');
    expect(applyUpdate(under, d)).toEqual(after);
  });

  test('positions off the level are dropped; the first non-null answer wins', () => {
    const s = arena();
    set(s, {
      cells: [
        { x: -1, y: 7 },
        { x: 11, y: 7 },
        { x: 11, y: 7 },
        { x: 99, y: 2 },
      ],
    });
    expect(heroConfine(engine.registry, s)).toEqual([at(s, 11, 7)]);
    set(s, { cells: [] });
    expect(heroConfine(engine.registry, s)).toEqual([]);
    set(s, {});
    expect(heroConfine(engine.registry, s)).toBeNull();
  });

  test('a monster next to her outside the confined cells is not shown, even when sensed', () => {
    const s = arena();
    const land = addMonster(s, { x: 9, y: 7 });
    const water = addMonster(s, { x: 11, y: 7 });
    set(s, {
      cells: [
        { x: 10, y: 7 },
        { x: 11, y: 7 },
      ],
      tele: true,
    });
    engine.step(s, WAIT);
    const ids = view(s).entities.map((e) => e.id);
    expect(ids).toContain(water);
    expect(ids).not.toContain(land);
    expect(query(s).describe({ x: 9, y: 7 }).entities).toEqual([]);
    expect(s.monsterMemory[s.currentLevel]?.[String(at(s, 9, 7))]).toBeUndefined();
  });

  test('X-ray adds its circle to sight, but the view still shows only the confined cells', () => {
    const s = arena();
    const mon = addMonster(s, { x: 12, y: 7 });
    s.memory = {};
    set(s, { cells: [{ x: 10, y: 7 }], xray: 2 });
    engine.step(s, WAIT);
    expect(s.visible).toContain(at(s, 12, 7));
    expect(s.visible).toContain(at(s, 10, 7));
    // in sight (cansee()), but not drawn or mapped (newsym() returns)
    expect(view(s).entities.map((e) => e.id)).not.toContain(mon);
    expect(view(s).cells[at(s, 12, 7)]).toEqual({ g: null, v: false });
    expect(s.memory[s.currentLevel]?.[at(s, 12, 7)]).toBe(-1);
    expect(s.memory[s.currentLevel]?.[at(s, 10, 7)]).not.toBe(-1);
  });

  test('blind and confined: no cell is in sight, the confined cells show what she remembers', () => {
    const s = arena();
    set(s, {
      cells: [
        { x: 10, y: 7 },
        { x: 11, y: 7 },
      ],
      blind: true,
    });
    engine.step(s, WAIT);
    expect(s.visible).toEqual([]);
    const v = view(s);
    expect(v.cells[at(s, 11, 7)]).toEqual({ g: 'nh:floor', v: false });
    expect(v.cells[at(s, 12, 7)]).toEqual({ g: null, v: false });
  });
});
