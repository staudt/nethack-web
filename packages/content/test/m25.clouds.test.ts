// m25 step 10: the other clouds. A fog cloud's vapor on its square (not over a closed door or
// another cloud), the hezrou's stench and the steam vortex's vapor on the square they leave (a
// monster or the hero in that form), the steam vortex's death, poison gas leaving 1x1 clouds,
// boiling water's and a fountain's steam, and the Plane of Fire's fumaroles. Outcomes, not lucky
// seeds: monsters are pinned or only their first move is looked at, and each test holds for
// several seeds.
// ref: src/monmove.c m_everyturn_effect(), m_postmove_effect(); src/mon.c mondead();
// src/zap.c zap_over_floor(); src/mkmaze.c fumaroles()
import {
  cellIndex,
  createEngine,
  dungeonLayout,
  getLevel,
  getPlayer,
  type Ctx,
  type DefId,
  type GameEvent,
  type GameState,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { zapOverFloor } from '../src/buzz';
import { fireOverLiquid } from '../src/ice';
import { vanillaMod } from '../src/index';
import { setU } from '../src/luck';
import { PLANES, PLANE_LEVELS } from '../src/levelflags';
import { mondead, monsterDied } from '../src/mondeath';
import { paralyzeMonst, setCancelled } from '../src/mstate';
import { polymon } from '../src/polyself';
import { addCloud, levelClouds, validCloudPos, type GasCloud } from '../src/region';
import { levelTemperature } from '../src/temperature';
import { T, setTerrain, terrainIdAt } from '../src/terrain';
import { addMon } from './helpers';
import { levelSetup, plainKit, render, skipCall } from './itemHelpers';

const ROOM = [
  '...........',
  '...........',
  '...........',
  '.@.........',
  '...........',
  '...........',
  '...........',
];

const clouds = (st: GameState): readonly GasCloud[] => levelClouds(st, 'dlvl1');
const at = (st: GameState, x: number, y: number) => cellIndex(st.levels['dlvl1']!, x, y);
const cloudAt = (st: GameState, x: number, y: number): GasCloud | undefined =>
  clouds(st).find((c) => c.cells.includes(at(st, x, y)));

function room(seed = 1, rows = ROOM) {
  const s = levelSetup(rows, seed);
  plainKit(s.state);
  return s;
}

const texts = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));

describe('trails', () => {
  test('a fog cloud keeps a puff of vapor on its square, growing while it stays', () => {
    for (const seed of [1, 2, 3]) {
      const s = room(seed);
      const id = addMon(s.state, 'nh:fog_cloud', 6, 3, { asleep: true });
      paralyzeMonst(s.ctx, id, 100); // pinned
      for (let i = 0; i < 10; i++) {
        s.step({ type: 'mod', action: 'nh:waitanyway' });
        const c = cloudAt(s.state, 6, 3);
        expect(c?.damage).toBe(0);
        expect(c?.cells).toEqual([at(s.state, 6, 3)]);
      }
      // the fog cloud inside keeps its own vapor going: one cloud, never a second over it, its
      // time to live grown past rn1(3, 4) by 5 a turn up to 20
      expect(clouds(s.state)).toHaveLength(1);
      expect(clouds(s.state)[0]!.fault).toBeUndefined();
      expect(clouds(s.state)[0]!.ttl).toBeGreaterThanOrEqual(15);
    }
  });

  test('none on a closed door, none over another cloud', () => {
    const s = room();
    addMon(s.state, 'nh:fog_cloud', 6, 3, { asleep: true });
    setTerrain(s.state.levels['dlvl1']!, 6, 3, T.door_closed);
    addMon(s.state, 'nh:fog_cloud', 8, 5, { asleep: true });
    const gas: GasCloud = { cells: [at(s.state, 8, 5)], ttl: 30, damage: 8 };
    addCloud(s.ctx, 'dlvl1', gas);
    s.step({ type: 'mod', action: 'nh:waitanyway' });
    expect(cloudAt(s.state, 6, 3)).toBeUndefined();
    expect(clouds(s.state)).toEqual([gas]);
  });

  test('a hezrou leaves its stench where it was; a steam vortex vapor, unless cancelled', () => {
    for (const [kind, damage, cancel] of [
      ['nh:hezrou', 8, false],
      ['nh:steam_vortex', 0, false],
      ['nh:steam_vortex', null, true],
    ] as const) {
      for (const seed of [1, 2]) {
        const s = room(seed);
        const id = addMon(s.state, kind, 8, 3);
        s.state.entities[String(id)]!.c.hp = { cur: 200, max: 200 };
        if (cancel) setCancelled(s.ctx, id);
        const p = s.state.entities[String(id)]!.c.pos!;
        let moved = false;
        for (let i = 0; i < 6 && !moved; i++) {
          s.step({ type: 'mod', action: 'nh:waitanyway' });
          moved = p.x !== 8 || p.y !== 3;
        }
        expect(moved).toBe(true);
        const c = cloudAt(s.state, 8, 3);
        if (damage === null) expect(c).toBeUndefined();
        else {
          expect(c).toMatchObject({ cells: [at(s.state, 8, 3)], damage });
          expect(c!.fault).toBeUndefined();
        }
      }
    }
  });

  test('the hero as a hezrou leaves her stench behind; as a fog cloud, her vapor quietly', () => {
    const s = room();
    polymon(s.ctx as unknown as Ctx, 'nh:hezrou' as DefId, false);
    s.step({ type: 'move', dir: 'e' });
    expect(getPlayer(s.state).c.pos).toMatchObject({ x: 2, y: 3 });
    expect(cloudAt(s.state, 1, 3)).toMatchObject({ damage: 8, fault: true });
    expect(cloudAt(s.state, 2, 3)).toBeUndefined();

    const f = room();
    polymon(f.ctx as unknown as Ctx, 'nh:fog_cloud' as DefId, false);
    const r = f.step({ type: 'mod', action: 'nh:waitanyway' });
    expect(cloudAt(f.state, 1, 3)?.damage).toBe(0);
    expect(f.text(r).join(' ')).not.toContain('enveloped');
  });
});

describe('the steam vortex dies', () => {
  test('rn2(10) + 5 squares of harmless vapor around where it died', () => {
    for (const seed of [1, 2, 3, 4]) {
      const s = room(seed);
      const id = addMon(s.state, 'nh:steam_vortex', 6, 3, { asleep: true });
      mondead(s.ctx as unknown as Ctx, id);
      expect(s.state.entities[String(id)]).toBeUndefined();
      expect(clouds(s.state)).toHaveLength(1);
      const c = clouds(s.state)[0]!;
      expect(c.damage).toBe(0);
      expect(c.cells[0]).toBe(at(s.state, 6, 3));
      expect(c.cells.length).toBeGreaterThanOrEqual(5);
      expect(c.cells.length).toBeLessThanOrEqual(14);
    }
  });

  test('killed by her too (a cloud at its square), but not turned to stone', () => {
    for (const stoned of [false, true]) {
      const s = room();
      const id = addMon(s.state, 'nh:steam_vortex', 6, 3, { asleep: true });
      monsterDied(s.ctx as unknown as Ctx, id, true, stoned);
      expect(s.state.entities[String(id)]).toBeUndefined();
      if (stoned) expect(clouds(s.state)).toEqual([]);
      else expect(cloudAt(s.state, 6, 3)?.damage).toBe(0);
    }
  });

  test('any other monster leaves none', () => {
    const s = room();
    const id = addMon(s.state, 'nh:fire_vortex', 6, 3, { asleep: true });
    mondead(s.ctx as unknown as Ctx, id);
    expect(clouds(s.state)).toEqual([]);
  });
});

describe('rays', () => {
  test('poison gas leaves a 1x1 cloud of 8 where a zap passes, hers when she breathed it', () => {
    const s = room(1, ['@....', '.....', '-----']);
    const level = s.state.levels['dlvl1']!;
    setTerrain(level, 0, 2, T.hwall);
    const ctx = s.ctx as unknown as Ctx;
    zapOverFloor(ctx, 'poison_gas', 3, 1);
    zapOverFloor(ctx, 'poison_gas', 4, 1, undefined, { damaged: false });
    zapOverFloor(ctx, 'poison_gas', 0, 2); // a wall: nothing
    expect(cloudAt(s.state, 3, 1)).toMatchObject({ cells: [at(s.state, 3, 1)], damage: 8 });
    expect(cloudAt(s.state, 3, 1)!.fault).toBeUndefined();
    expect(cloudAt(s.state, 4, 1)).toMatchObject({ damage: 8, fault: true });
    expect(clouds(s.state)).toHaveLength(2);
  });

  test('fire over a moat raises a puff of steam', () => {
    for (const seed of [1, 2, 3]) {
      const s = room(seed);
      const level = s.state.levels['dlvl1']!;
      setTerrain(level, 6, 3, T.moat);
      expect(fireOverLiquid(s.ctx as unknown as Ctx, level, 6, 3, true)).toBe(0);
      expect(terrainIdAt(level, 6, 3)).toBe(T.moat);
      const c = cloudAt(s.state, 6, 3)!;
      expect(c.damage).toBe(0);
      expect(c.cells.length).toBeGreaterThanOrEqual(1);
      expect(c.cells.length).toBeLessThanOrEqual(5);
      expect(texts(s.ctx.events)).toEqual(['Some water evaporates.']);
    }
  });

  test('when the steam envelops her, only that is said', () => {
    // a pool next to her and nothing else open but her square: the cloud reaches her when it
    // is bigger than one square
    let enveloped = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = room(seed, ['@.']);
      const level = s.state.levels['dlvl1']!;
      setTerrain(level, 1, 0, T.moat);
      fireOverLiquid(s.ctx as unknown as Ctx, level, 1, 0, true);
      const t = texts(s.ctx.events);
      const size = cloudAt(s.state, 1, 0)!.cells.length;
      if (size > 1) {
        enveloped++;
        expect(t).toEqual(['You are enveloped in a cloud of steam!']);
      } else expect(t).toEqual(['Some water evaporates.']);
    }
    expect(enveloped).toBeGreaterThan(0);
  });

  test('fire steams a fountain: "Steam billows from the fountain."', () => {
    let dried = 0;
    for (let seed = 1; seed <= 9; seed++) {
      const s = room(seed);
      const level = s.state.levels['dlvl1']!;
      setTerrain(level, 6, 3, T.fountain);
      expect(fireOverLiquid(s.ctx as unknown as Ctx, level, 6, 3, true)).toBe(-1);
      const c = cloudAt(s.state, 6, 3)!;
      expect(c.damage).toBe(0);
      expect(c.cells.length).toBeLessThanOrEqual(3);
      const t = texts(s.ctx.events);
      expect(t).toContain('Steam billows from the fountain.');
      // the steam over it hides the fountain drying up (dryup()'s S_cloud test)
      expect(t).not.toContain('The fountain dries up!');
      if (terrainIdAt(level, 6, 3) === T.floor) dried++;
      expect(validCloudPos(level, 6, 3)).toBe(true);
    }
    expect(dried).toBeGreaterThan(0);
  });
});

describe('the Plane of Fire', () => {
  const engine = createEngine([vanillaMod]);
  const planeRef = (state: GameState) => {
    const sp = dungeonLayout(state, PLANES).special.find((x) => x.id === PLANE_LEVELS.fire)!;
    return { dungeon: PLANES, dlevel: sp.dlevel };
  };
  const probe = (state: GameState, fn: (ctx: Ctx) => void): string[] => {
    const mod: Mod = {
      id: 'cl',
      version: '1',
      register(api) {
        api.defineAction({
          id: 'cl:run',
          labelKey: 'cl',
          handles: 'mod',
          offer: () => [],
          perform(ctx) {
            fn(ctx);
            return 0;
          },
        });
      },
    };
    const eng = createEngine([vanillaMod, mod]);
    return texts(eng.step(state, { type: 'mod', action: 'cl:run' as DefId }).events);
  };

  test('it is hot, and its lava sends up clouds of gas, never her fault', () => {
    // (m27 step 1: seed 10's Plane of Fire put one of its random fire traps on its one-square
    // arrival region, where no random arrival is possible, as in NetHack: seed 11 instead)
    for (const seed of [9, 11]) {
      const { state } = engine.newGame({ seed });
      setU({ state }, { amuletWish: true });
      getPlayer(state).c.hp = { cur: 9999, max: 9999 };
      const t = probe(state, (ctx) => ctx.goToLevel(planeRef(state), 'random'));
      expect(t).toContain('It is hot here.');
      const level = getLevel(state);
      expect(levelTemperature({ state, defs: engine.registry }, level)).toBe(1);
      const turns: string[][] = [];
      // the game turns each wait took (asleep or paralysed, one wait is many turns)
      const spans: number[] = [];
      for (let i = 0; i < 30; i++) {
        const t0 = state.turn;
        skipCall(state); // an object used in her sight may ask for its type's name (trycall())
        turns.push(
          texts(engine.step(state, { type: 'mod', action: 'nh:waitanyway' }).events).filter((l) =>
            l.includes('whoosh'),
          ),
        );
        spans.push(state.turn - t0);
      }
      const heard = turns.flat();
      // the poison clouds (a steam vortex's vapor aside) rose from the lava
      const list = levelClouds(state, level.id).filter((c) => c.damage > 0);
      expect(list.length).toBeGreaterThan(0);
      for (const c of list) {
        expect(c.fault).toBeUndefined();
        expect(c.damage).toBeLessThanOrEqual(14);
        const x = c.cells[0]! % level.width;
        const y = Math.floor(c.cells[0]! / level.width);
        expect(terrainIdAt(level, x, y)).toBe(T.lava);
      }
      expect(heard.length).toBeGreaterThan(0);
      // Norep(): the same whoosh is not said on two turns running (two waits of one turn each)
      let pairs = 0;
      for (let i = 1; i < turns.length; i++) {
        if (spans[i - 1] !== 1 || spans[i] !== 1) continue;
        pairs++;
        for (const l of turns[i]!) expect(turns[i - 1]).not.toContain(l);
      }
      expect(pairs).toBeGreaterThan(10);
    }
  });
});
