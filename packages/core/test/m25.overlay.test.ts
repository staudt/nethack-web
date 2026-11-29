// M25 step 8: the PerceptionDef `overlays` and `xray` hooks (C's visible regions and X-ray range).
import { describe, expect, test } from 'vitest';
import { createEngine } from '../src/engine';
import { sightBlockers } from '../src/objects';
import { heroOverlays, heroXray } from '../src/perception';
import { createQuery } from '../src/query';
import { getLevel, getPlayer } from '../src/state';
import { buildSnapshot, diffSnapshot } from '../src/view';
import type { DefId, Json, Pos } from '../src/types/common';
import type { CellOverlay, Mod, MonsterDef } from '../src/types/mod';
import type { GameState } from '../src/types/state';
import { actionsMod, terrainMod } from './helpers/fakeMods';
import { addItem, objectsMod } from './helpers/objectMods';

const CLOUD: DefId = 'ov:cloud';

const monDef: MonsterDef = {
  id: 'ov:mon',
  nameKey: 'mon.ov',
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
  brain: 'ov:idle',
};

/** `modData.ov`: the overlays of the current level, the X-ray range, telepathy. */
type Flags = { cells?: CellOverlay[]; xray?: number; tele?: boolean };
const flags = (s: Readonly<GameState>): Flags => (s.modData['ov'] ?? {}) as Flags;
const set = (s: GameState, f: Flags): void => void (s.modData['ov'] = f as Json);

const ovMod: Mod = {
  id: 'ov',
  version: '1.0.0',
  register(api) {
    api.defineBrain({ id: 'ov:idle', act: () => undefined });
    api.defineMonster(monDef);
    api.defineAppearance({
      id: CLOUD,
      nameKey: CLOUD,
      class: 'rock',
      glyph: { ch: '#', fg: '#0f0' },
    });
    api.definePerception({
      id: 'ov:sight',
      overlays: (s, _d, level) => (level === s.currentLevel ? (flags(s).cells ?? []) : []),
      xray: (s) => flags(s).xray ?? 0,
      senses: (s) => flags(s).tele === true,
    });
  },
};

const engine = createEngine([terrainMod(), actionsMod(), objectsMod(), ovMod]);
const WAIT = { type: 'wait' } as const;
const view = (s: GameState) => buildSnapshot(engine.registry, s);
const query = (s: GameState) => createQuery(engine.registry, s);

/**
 * A fresh game whose current level is rebuilt as an open, lit floor with the hero at (10, 7);
 * `walls` are vertical wall cells. Its memory is cleared.
 */
function arena(walls: Pos[] = [], lit = true): GameState {
  const s = engine.newGame({ seed: 7, width: 30, height: 15 }).state;
  const level = getLevel(s);
  const pal = (id: DefId): number => {
    const i = level.palette.indexOf(id);
    if (i >= 0) return i;
    level.palette.push(id);
    return level.palette.length - 1;
  };
  const floor = pal('nh:floor');
  const wall = pal('nh:vwall');
  level.cells = level.cells.map(() => floor);
  level.lit = level.lit.map(() => (lit ? 1 : 0));
  level.traps = [];
  for (const w of walls) level.cells[w.y * level.width + w.x] = wall;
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
const remembered = (s: GameState, x: number, y: number): number =>
  s.memory[s.currentLevel]?.[at(s, x, y)] ?? -1;

function addMonster(s: GameState, p: Pos): number {
  const id = s.nextEntityId++;
  s.entities[String(id)] = {
    id,
    def: 'ov:mon',
    c: {
      pos: { level: s.currentLevel, x: p.x, y: p.y },
      monster: { level: 1, peaceful: false, asleep: true, lastHero: null },
    },
  };
  return id;
}

describe('PerceptionDef.overlays', () => {
  test('an opaque overlay blocks sight; a transparent one does not', () => {
    const s = arena();
    expect(s.visible).toContain(at(s, 16, 7));
    set(s, { cells: [{ cell: at(s, 12, 7), id: CLOUD, opaque: true }] });
    engine.step(s, WAIT);
    // the cloud itself is in sight, the cells straight behind it are not
    expect(s.visible).toContain(at(s, 12, 7));
    expect(s.visible).not.toContain(at(s, 16, 7));
    expect(sightBlockers(engine.registry, s, s.currentLevel).has(at(s, 12, 7))).toBe(true);

    set(s, { cells: [{ cell: at(s, 12, 7), id: CLOUD }] });
    engine.step(s, WAIT);
    expect(s.visible).toContain(at(s, 16, 7));
    expect(sightBlockers(engine.registry, s, s.currentLevel).has(at(s, 12, 7))).toBe(false);
  });

  test('the overlay glyph is in the snapshot while in sight, never in memory', () => {
    const s = arena();
    const apple = addItem(s, 'ob:apple', { pos: { x: 13, y: 7 } });
    engine.step(s, WAIT);
    const before = view(s);
    expect(before.cells[at(s, 13, 7)]?.o).toBe('ob:apple');
    expect(before.legend[CLOUD]).toEqual({ ch: '#', fg: '#0f0' });

    // the apple is taken away under the cloud: she cannot see that
    set(s, { cells: [{ cell: at(s, 13, 7), id: CLOUD }] });
    delete s.entities[String(apple)];
    engine.step(s, WAIT);
    const v = view(s);
    const c = v.cells[at(s, 13, 7)];
    expect(c?.v).toBe(true);
    expect(c?.r).toBe(CLOUD);
    expect(c?.o).toBe('ob:apple'); // what she remembers there
    expect(s.objectMemory[s.currentLevel]?.[String(at(s, 13, 7))]).toBe('ob:apple');
    expect(diffSnapshot(before, v)).toMatchObject({ kind: 'delta' });
    const d = query(s).describe({ x: 13, y: 7 });
    expect(d.overlay).toBe(CLOUD);
    expect(d.objects).toEqual([]);
    expect(JSON.stringify(s.memory)).not.toContain(CLOUD);
    expect(JSON.stringify(s.objectMemory)).not.toContain(CLOUD);

    // the cloud goes: the cell is mapped again, and nothing of the cloud stays
    set(s, {});
    engine.step(s, WAIT);
    const after = view(s).cells[at(s, 13, 7)];
    expect(after?.r).toBeUndefined();
    expect(after?.o).toBeUndefined();
    expect(query(s).describe({ x: 13, y: 7 }).overlay).toBeUndefined();
  });

  test('an unmapped cell under a cloud stays unmapped; out of sight the overlay is gone', () => {
    const s = arena();
    // forget the cell, then cover it
    const i = at(s, 14, 9);
    const mem = s.memory[s.currentLevel];
    if (!mem) throw new Error('no memory');
    mem[i] = -1;
    set(s, { cells: [{ cell: i, id: CLOUD }] });
    engine.step(s, WAIT);
    expect(remembered(s, 14, 9)).toBe(-1);
    expect(view(s).cells[i]).toMatchObject({ g: null, v: true, r: CLOUD });
    // blind (no visible cell): no overlay shown
    s.visible = [];
    expect(view(s).cells[i]?.r).toBeUndefined();
  });

  test('a monster in a cloud shows only next to her or when sensed', () => {
    const s = arena();
    const near = addMonster(s, { x: 11, y: 7 });
    const far = addMonster(s, { x: 13, y: 7 });
    set(s, {
      cells: [
        { cell: at(s, 11, 7), id: CLOUD },
        { cell: at(s, 13, 7), id: CLOUD },
      ],
    });
    engine.step(s, WAIT);
    const ids = (): number[] => view(s).entities.map((e) => e.id);
    expect(ids()).toContain(near);
    expect(ids()).not.toContain(far);
    expect(query(s).describe({ x: 13, y: 7 }).entities).toEqual([]);
    expect(query(s).describe({ x: 11, y: 7 }).entities).toEqual([{ id: near, def: 'ov:mon' }]);
    expect(s.monsterMemory[s.currentLevel]?.[String(at(s, 13, 7))]).toBeUndefined();
    expect(s.monsterMemory[s.currentLevel]?.[String(at(s, 11, 7))]).toBe('ov:mon');
    // telepathy shows it over the cloud (mon_overrides_region(): sensemon())
    set(s, { ...flags(s), tele: true });
    engine.step(s, WAIT);
    expect(ids()).toContain(far);
    // so does X-ray within r * (r + 1): 9 <= 12 at range 3
    set(s, { cells: flags(s).cells ?? [], xray: 3 });
    engine.step(s, WAIT);
    expect(ids()).toContain(far);
    set(s, { cells: flags(s).cells ?? [] });
    engine.step(s, WAIT);
    expect(ids()).not.toContain(far);
  });

  test('a bad overlay id or cell is a mod error', () => {
    const s = arena();
    set(s, { cells: [{ cell: at(s, 12, 7), id: 'ov:mon' }] });
    expect(() => heroOverlays(engine.registry, s, s.currentLevel)).toThrow(/not an AppearanceDef/);
    set(s, { cells: [{ cell: -1, id: CLOUD }] });
    expect(() => heroOverlays(engine.registry, s, s.currentLevel)).toThrow(/not on level/);
  });

  test('the first overlay on a cell gives the glyph; any opaque one makes it opaque', () => {
    const s = arena();
    const i = at(s, 12, 7);
    set(s, {
      cells: [
        { cell: i, id: CLOUD },
        { cell: i, id: 'ob:ruby', opaque: true },
      ],
    });
    expect(heroOverlays(engine.registry, s, s.currentLevel).get(i)).toEqual({
      cell: i,
      id: CLOUD,
      opaque: true,
    });
  });
});

describe('PerceptionDef.xray', () => {
  // a wall column at x = 12 between the hero (10, 7) and the room behind it
  const wall = Array.from({ length: 15 }, (_, y) => ({ x: 12, y }));

  test('X-ray sees through a wall within its range, not beyond', () => {
    const s = arena(wall);
    expect(s.visible).not.toContain(at(s, 13, 7));
    const mon = addMonster(s, { x: 13, y: 7 });
    set(s, { xray: 3 });
    engine.step(s, WAIT);
    expect(heroXray(engine.registry, s)).toBe(3);
    expect(s.visible).toContain(at(s, 13, 7));
    expect(s.visible).toContain(at(s, 13, 6)); // circle_data[] row 1: half-width 3
    expect(s.visible).not.toContain(at(s, 13, 5)); // row 2: half-width 2
    expect(s.visible).not.toContain(at(s, 14, 7)); // 4 away: beyond the range
    expect(view(s).entities.map((e) => e.id)).toContain(mon);
    expect(remembered(s, 13, 7)).toBeGreaterThanOrEqual(0);
    set(s, {});
    engine.step(s, WAIT);
    expect(s.visible).not.toContain(at(s, 13, 7));
    expect(view(s).entities.map((e) => e.id)).not.toContain(mon);
  });

  test('X-ray sees in the dark', () => {
    const s = arena([], false);
    expect(s.visible).not.toContain(at(s, 12, 7));
    set(s, { xray: 2 });
    engine.step(s, WAIT);
    expect(s.visible).toContain(at(s, 12, 7));
    expect(s.visible).not.toContain(at(s, 13, 7));
  });

  test('the largest answer wins, clamped to 15', () => {
    const s = arena();
    set(s, { xray: 99 });
    expect(heroXray(engine.registry, s)).toBe(15);
    set(s, { xray: -4 });
    expect(heroXray(engine.registry, s)).toBe(0);
  });
});
