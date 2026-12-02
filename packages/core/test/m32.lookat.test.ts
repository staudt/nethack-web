// M32 step 2: the optional `PerceptionDef.lookAt` hook and `Description.entities[].name`.
import { describe, expect, test } from 'vitest';
import { createEngine } from '../src/engine';
import { createQuery } from '../src/query';
import { getLevel } from '../src/state';
import type { DefId, Json, Pos } from '../src/types/common';
import type { Mod, MonsterDef } from '../src/types/mod';
import type { GameState } from '../src/types/state';
import { actionsMod, terrainMod } from './helpers/fakeMods';
import { heroPos, objectsMod } from './helpers/objectMods';

const monDef = (name: string): MonsterDef => ({
  id: `la:${name}`,
  nameKey: `mon.${name}`,
  glyph: { ch: 'x', fg: '#f00' },
  level: 1,
  speed: 12,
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
  brain: 'la:idle',
});

/** `shown`: entity id -> the id it is shown as; `quiet`: the hook answers null. */
type Flags = { shown?: Record<string, DefId>; quiet?: boolean };
const flags = (s: Readonly<GameState>): Flags => (s.modData['la'] ?? {}) as Flags;
const set = (s: GameState, f: Flags): void => void (s.modData['la'] = f as Json);

/** Mod 'la': a disguise switch and a far-look hook that names every creature by its id. */
const laMod: Mod = {
  id: 'la',
  version: '1.0.0',
  register(api) {
    api.defineBrain({ id: 'la:idle', act: () => undefined });
    api.defineMonster(monDef('mon'));
    api.defineAppearance({
      id: 'la:disguise',
      nameKey: 'la.disguise',
      class: 'rock',
      glyph: { ch: ']', fg: '#fff' },
    });
    api.definePerception({
      id: 'la:disguiser',
      shownAs: (s, _d, e) => flags(s).shown?.[String(e.id)] ?? null,
    });
    // a def with no answer first: the first non-null answer wins
    api.definePerception({ id: 'la:none', lookAt: () => null });
    api.definePerception({
      id: 'la:look',
      lookAt: (s, _d, e) =>
        flags(s).quiet ? null : { key: 'la.look', params: { id: e.id, def: e.def } },
    });
    // a later answer loses to the first
    api.definePerception({ id: 'la:late', lookAt: () => ({ key: 'la.late' }) });
  },
};

const engine = createEngine([terrainMod(), actionsMod(), objectsMod(), laMod]);
const bare = createEngine([terrainMod(), actionsMod(), objectsMod()]);
const fresh = (e = engine): GameState => e.newGame({ seed: 5, width: 40, height: 15 }).state;

function addMonster(s: GameState, p: Pos): number {
  const id = s.nextEntityId++;
  s.entities[String(id)] = {
    id,
    def: 'la:mon',
    c: {
      pos: { level: s.currentLevel, x: p.x, y: p.y },
      monster: { level: 1, peaceful: false, asleep: true, lastHero: null },
    },
  };
  return id;
}

function nextToHero(s: GameState): Pos {
  const p = heroPos(s);
  const level = getLevel(s);
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const q = { x: p.x + dx, y: p.y + dy };
    if (s.visible.includes(q.y * level.width + q.x)) return q;
  }
  throw new Error('no visible neighbour');
}

describe('m32 PerceptionDef.lookAt (ref: src/pager.c lookat())', () => {
  test('a creature shown as itself gets the first non-null answer as its name', () => {
    const s = fresh();
    const p = nextToHero(s);
    const id = addMonster(s, p);
    expect(createQuery(engine.registry, s).describe(p).entities).toEqual([
      { id, def: 'la:mon', name: { key: 'la.look', params: { id, def: 'la:mon' } } },
    ]);
  });

  test('the hero is asked too', () => {
    const s = fresh();
    const [me] = createQuery(engine.registry, s).describe(heroPos(s)).entities;
    expect(me?.name).toEqual({ key: 'la.look', params: { id: s.playerId, def: me?.def ?? '' } });
  });

  test('a disguised creature gets no name (its true kind never leaks)', () => {
    const s = fresh();
    const p = nextToHero(s);
    const id = addMonster(s, p);
    set(s, { shown: { [String(id)]: 'la:disguise' } });
    expect(createQuery(engine.registry, s).describe(p).entities).toEqual([
      { id, def: 'la:disguise' },
    ]);
  });

  test('without the hook (or with null answers before a later one) the old shape stays', () => {
    const s = fresh();
    const p = nextToHero(s);
    addMonster(s, p);
    set(s, { quiet: true });
    expect(createQuery(engine.registry, s).describe(p).entities[0]?.name).toEqual({
      key: 'la.late',
    });
    const b = fresh(bare);
    expect(createQuery(bare.registry, b).describe(heroPos(b)).entities).toEqual([
      { id: b.playerId, def: b.entities[String(b.playerId)]?.def },
    ]);
  });
});
