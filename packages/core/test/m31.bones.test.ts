import { beforeEach, describe, expect, test } from 'vitest';
import { createEngine } from '../src/engine';
import { stateHash } from '../src/hash';
import { createHost } from '../src/host';
import { SAVE_VERSION } from '../src/save';
import { getLevel, getPlayer } from '../src/state';
import { BONES_FORMAT, type BonesFile, type BonesSource } from '../src/types/bones';
import type { PlayerAction } from '../src/types/action';
import type { DefId, Json, RngState } from '../src/types/common';
import type { Level } from '../src/types/level';
import type { Ctx, Mod, NewLevelAt } from '../src/types/mod';
import type { FromCore, Replay, SaveFile, ToCore } from '../src/types/protocol';
import type { GameState } from '../src/types/state';
import { terrainMod } from './helpers/fakeMods';

/**
 * m31 step 1: the core bones channel with a toy mod. Its `loadLevel` hook loads file
 * `L<dlevel>` (a `{ level, mark }` payload), draws three numbers, installs the level and puts a
 * marker entity on its up stairs; its actions go down, make a bones file of the current level
 * on a throwaway copy, and do nothing at the same cost (the twin of making bones).
 */
const ctl = {
  supply: true,
  installTwice: false,
  claimOnly: false,
  installThenRefuse: false,
  keep: false,
  hookAt: [] as NewLevelAt[],
  newLevels: [] as string[],
  afterHook: null as RngState | null,
  afterGoto: null as RngState | null,
  build: null as null | ((ctx: Ctx) => Json | null),
  offer: null as null | ((ctx: Ctx) => void),
  loaded: [] as (Json | null)[],
};

beforeEach(() => {
  ctl.supply = true;
  ctl.installTwice = false;
  ctl.claimOnly = false;
  ctl.installThenRefuse = false;
  ctl.keep = false;
  ctl.hookAt = [];
  ctl.newLevels = [];
  ctl.afterHook = null;
  ctl.afterGoto = null;
  ctl.build = null;
  ctl.offer = null;
  ctl.loaded = [];
});

const MARK = 'nh:hero';
const keyOf = (dlevel: number): string => `L${dlevel}`;

/** The payload the toy mod makes: the current level as it is on the copy, and a mark. */
const levelPayload = (ctx: Ctx): Json => ({
  level: JSON.parse(JSON.stringify(getLevel(ctx.state))) as Json,
  mark: 'dead',
});

const bonesMod: Mod = {
  id: 'bk',
  version: '1.0.0',
  register(api) {
    api.on('newLevel', (_ctx, level) => void ctl.newLevels.push(level.id));
    api.on('loadLevel', (ctx, at, install) => {
      ctl.hookAt.push(at);
      if (ctl.claimOnly && at.ref.dlevel > 1) return true;
      if (!ctl.supply) return false;
      const data = ctx.loadBones(keyOf(at.ref.dlevel), { keep: ctl.keep }) as {
        level: Level;
      } | null;
      if (!data) return false;
      for (let i = 0; i < 3; i++) ctx.rng.rn2(10);
      const level = install(data.level);
      if (ctl.installTwice) install(data.level);
      const up = level.up ?? { x: 1, y: 1 };
      ctx.spawn({ def: MARK, c: { pos: { level: level.id, x: up.x, y: up.y } } });
      ctl.afterHook = [...ctx.state.rng.core];
      return !ctl.installThenRefuse;
    });
    api.defineAction({
      id: 'bk:down',
      labelKey: 'a.down',
      handles: 'mod',
      offer: () => [],
      perform(ctx, a) {
        const dlevel = (a.type === 'mod' ? a.args : null) as number;
        ctx.goToLevel({ dungeon: 'core:dungeon', dlevel }, 'up');
        ctl.afterGoto = [...ctx.state.rng.core];
        return 12;
      },
    });
    api.defineAction({
      id: 'bk:die',
      labelKey: 'a.die',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        ctx.saveBones(keyOf(getLevel(ctx.state).dlevel), ctl.build ?? levelPayload, {
          replace: ctl.keep,
        });
        return 12;
      },
    });
    api.defineAction({
      id: 'bk:twin',
      labelKey: 'a.twin',
      handles: 'mod',
      offer: () => [],
      perform: () => 12,
    });
    api.defineAction({
      id: 'bk:load',
      labelKey: 'a.load',
      handles: 'mod',
      offer: () => [],
      perform(ctx, a) {
        const key = (a.type === 'mod' ? a.args : null) as string;
        ctl.loaded.push(ctx.loadBones(key, { keep: ctl.keep }));
        return 12;
      },
    });
    api.defineAction({
      id: 'bk:offer',
      labelKey: 'a.offer',
      handles: 'mod',
      offer(ctx) {
        ctl.offer?.(ctx);
        return [];
      },
      perform: () => 0,
    });
  },
};

const MODS: Mod[] = [terrainMod(), bonesMod];
const MOD_LIST = [
  { id: 'nh', version: '1.0.0' },
  { id: 'bk', version: '1.0.0' },
];
const act = (action: DefId, args: Json = null): PlayerAction => ({ type: 'mod', action, args });

/** A pool over `files`, handing each out once (as the host's and the testkit's are). */
function pool(files: BonesFile[]): BonesSource & { asked: string[] } {
  const left = [...files];
  const asked: string[] = [];
  return {
    asked,
    get(key) {
      asked.push(key);
      const i = left.findIndex((f) => f.key === key);
      return i === -1 ? null : (left.splice(i, 1)[0] ?? null);
    },
  };
}

/** A bones file of level `dlevel` of a source-less game of `seed` (made by the toy mod). */
function bonesOf(seed: number, dlevel: number): { file: BonesFile; level: Level } {
  ctl.supply = false;
  const engine = createEngine(MODS);
  const s = engine.newGame({ seed }).state;
  if (dlevel > 1) engine.step(s, act('bk:down', dlevel));
  const r = engine.step(s, act('bk:die'));
  ctl.supply = true;
  const made = r.bones?.made[0];
  if (!made) throw new Error('no bones made');
  return { file: made.file, level: JSON.parse(JSON.stringify(getLevel(s))) as Level };
}

describe('loadLevel: a mod supplies a level instead of generating it', () => {
  test('a level made at dlevel 3 is installed at dlevel 5: rewritten, blank memory, no newLevel', () => {
    const { file, level: was } = bonesOf(7, 3);
    expect(file.key).toBe('L3');
    const engine = createEngine(MODS, { bones: pool([{ ...file, key: 'L5' }]) });
    const s = engine.newGame({ seed: 11 }).state;
    ctl.newLevels = [];
    const r = engine.step(s, act('bk:down', 5));
    const level = getLevel(s);
    expect(s.currentLevel).toBe('dlvl5');
    expect([level.id, level.dungeon, level.dlevel, level.depth]).toEqual([
      'dlvl5',
      'core:dungeon',
      5,
      5,
    ]);
    expect(level.cells).toEqual(was.cells);
    expect(level.up).toEqual(was.up);
    // newMemory() at install; only what she sees on arrival is mapped
    expect(s.memory['dlvl5']?.length).toBe(level.width * level.height);
    expect(ctl.newLevels).toEqual([]);
    expect(ctl.hookAt.at(-1)).toEqual({
      id: 'dlvl5',
      ref: { dungeon: 'core:dungeon', dlevel: 5 },
      depth: 5,
      width: was.width,
      height: was.height,
    });
    // the hook's entity is there; the hero arrived on the installed up stairs
    const hero = getPlayer(s).c.pos;
    expect(hero).toEqual({ level: 'dlvl5', x: was.up?.x, y: was.up?.y });
    expect(r.bones?.read).toEqual([{ file: { ...file, key: 'L5' }, keep: false }]);
  });

  test('no generation draw after the hook: the RNG is where the hook left it', () => {
    const { file } = bonesOf(7, 3);
    const engine = createEngine(MODS, { bones: pool([{ ...file, key: 'L4' }]) });
    const s = engine.newGame({ seed: 11 }).state;
    engine.step(s, act('bk:down', 4));
    expect(ctl.afterHook).not.toBeNull();
    expect(ctl.afterGoto).toEqual(ctl.afterHook);
    // a level generated instead draws after the hook declines
    const before = [...s.rng.core];
    ctl.newLevels = [];
    engine.step(s, act('bk:down', 6));
    expect(ctl.newLevels).toEqual(['dlvl6']);
    expect(ctl.afterGoto).not.toEqual(before);
  });

  test('at new game the first level can be supplied', () => {
    const { file, level: was } = bonesOf(5, 2);
    const engine = createEngine(MODS, { bones: pool([{ ...file, key: 'L1' }]) });
    ctl.newLevels = [];
    const r = engine.newGame({ seed: 9 });
    const level = getLevel(r.state);
    expect([level.id, level.dlevel, level.depth]).toEqual(['dlvl1', 1, 1]);
    expect(level.cells).toEqual(was.cells);
    expect(ctl.newLevels).toEqual([]);
    expect(r.bones?.read.map((x) => x.file.key)).toEqual(['L1']);
    expect(r.events[0]).toMatchObject({ type: 'msg', key: 'welcome' });
  });

  test('a declined level is generated as before; the hook sees every first visit only', () => {
    const plain = createEngine([terrainMod()]).newGame({ seed: 3 }).state;
    ctl.supply = false;
    const engine = createEngine(MODS, { bones: pool([]) });
    const s = engine.newGame({ seed: 3 }).state;
    expect(stateHash({ ...s, mods: plain.mods })).toBe(stateHash(plain));
    engine.step(s, act('bk:down', 2));
    engine.step(s, act('bk:down', 1));
    engine.step(s, act('bk:down', 2));
    expect(ctl.hookAt.map((a) => a.id)).toEqual(['dlvl1', 'dlvl2']);
  });

  test('install twice, true without install, install then false, another size: all throw', () => {
    const { file } = bonesOf(7, 3);
    const run = (f: BonesFile) => {
      const engine = createEngine(MODS, { bones: pool([f]) });
      const s = engine.newGame({ seed: 11 }).state;
      return () => engine.step(s, act('bk:down', 3));
    };
    ctl.installTwice = true;
    expect(run(file)).toThrow(/already installed/);
    ctl.installTwice = false;
    ctl.installThenRefuse = true;
    expect(run(file)).toThrow(/returned false/);
    ctl.installThenRefuse = false;
    const data = file.data as unknown as { level: Level };
    const narrow = {
      ...file,
      data: { ...data, level: { ...data.level, width: 40 } },
    } as unknown as BonesFile;
    expect(run(narrow)).toThrow(/cannot be installed/);
    ctl.claimOnly = true;
    expect(run(file)).toThrow(/without installing/);
  });
});

describe('loadBones', () => {
  const file = (over: Partial<BonesFile> = {}): BonesFile => ({
    format: BONES_FORMAT,
    version: SAVE_VERSION,
    mods: MOD_LIST.map((m) => ({ ...m })),
    key: 'K',
    turn: 40,
    data: { n: 1 },
    ...over,
  });

  test('a usable file: its payload (a copy), recorded with keep', () => {
    const f = file();
    const src = pool([f]);
    ctl.supply = false;
    const engine = createEngine(MODS, { bones: src });
    const s = engine.newGame({ seed: 1 }).state;
    ctl.keep = true;
    const r = engine.step(s, act('bk:load', 'K'));
    expect(ctl.loaded).toEqual([{ n: 1 }]);
    expect(r.bones).toEqual({ read: [{ file: f, keep: true }], made: [] });
    (ctl.loaded[0] as { n: number }).n = 2;
    expect(f.data).toEqual({ n: 1 });
    // handed out once
    const again = engine.step(s, act('bk:load', 'K'));
    expect(ctl.loaded[1]).toBeNull();
    expect(again.bones).toBeUndefined();
  });

  test.each([
    ['another mod list', { mods: [{ id: 'nh', version: '1.0.0' }] }],
    ['another mod version', { mods: [MOD_LIST[0]!, { id: 'bk', version: '1.0.1' }] }],
    ['another save version', { version: SAVE_VERSION - 1 }],
    ['another format', { format: 'nh-ts' as typeof BONES_FORMAT }],
    ['another key', { key: 'J' }],
  ])('%s: null and no record', (_name, over) => {
    ctl.supply = false;
    const bad = { ...file(), ...over };
    const engine = createEngine(MODS, { bones: { get: () => bad } });
    const s = engine.newGame({ seed: 1 }).state;
    const r = engine.step(s, act('bk:load', 'K'));
    expect(ctl.loaded).toEqual([null]);
    expect(r.bones).toBeUndefined();
  });

  test('without a source no game finds bones', () => {
    ctl.supply = true;
    const engine = createEngine(MODS);
    const s = engine.newGame({ seed: 1 }).state;
    const r = engine.step(s, act('bk:load', 'K'));
    expect(ctl.loaded).toEqual([null]);
    expect(r.bones).toBeUndefined();
    expect(ctl.hookAt.map((a) => a.id)).toEqual(['dlvl1']);
  });
});

describe('saveBones: savebones() on a throwaway copy', () => {
  test('the live state, RNG and events are untouched; the file is made from the copy', () => {
    ctl.supply = false;
    const engine = createEngine(MODS);
    const a2 = engine.newGame({ seed: 21 }).state;
    const b = engine.newGame({ seed: 21 }).state;
    ctl.build = (ctx) => {
      // the build may do anything a step does, on its copy: here, take the hero off the map
      const id = ctx.spawn({ def: MARK, c: {} });
      ctx.emit({ type: 'msg', key: 'bones.copy' });
      const draw = ctx.rng.rn2(1000);
      delete getPlayer(ctx.state).c.pos;
      return { spawned: id, draw, entities: Object.keys(ctx.state.entities).length };
    };
    const ra = engine.step(a2, act('bk:die'));
    const rb = engine.step(b, act('bk:twin'));
    expect(stateHash(a2)).toBe(stateHash(b));
    expect(a2.rng).toEqual(b.rng);
    expect(ra.events).toEqual(rb.events);
    expect(getPlayer(a2).c.pos).toBeDefined();
    expect(rb.bones).toBeUndefined();
    const made = ra.bones?.made ?? [];
    expect(made).toHaveLength(1);
    const f = made[0]!;
    expect(f.replace).toBe(false);
    expect(f.file).toMatchObject({
      format: BONES_FORMAT,
      version: SAVE_VERSION,
      mods: MOD_LIST,
      key: 'L1',
      turn: 1,
    });
    const data = f.file.data as { spawned: number; draw: number; entities: number };
    expect(data.spawned).toBe(a2.nextEntityId);
    expect(data.entities).toBe(Object.keys(a2.entities).length + 1);
    expect(ra.bones?.read).toEqual([]);
  });

  test('a null build makes no file; replace is passed on', () => {
    ctl.supply = false;
    const engine = createEngine(MODS);
    const s = engine.newGame({ seed: 2 }).state;
    ctl.build = () => null;
    expect(engine.step(s, act('bk:die')).bones).toBeUndefined();
    ctl.build = null;
    ctl.keep = true;
    expect(engine.step(s, act('bk:die')).bones?.made[0]?.replace).toBe(true);
  });

  test.each([
    ['ask', (c: Ctx) => c.ask({ id: 'a', kind: 'yn', key: 'k' }, 'bk:die', null)],
    ['endGame', (c: Ctx) => c.endGame({ kind: 'died', killer: 'x', turn: 1, depth: 1, level: 1 })],
    ['goToLevel', (c: Ctx) => c.goToLevel({ dungeon: 'core:dungeon', dlevel: 2 }, 'up')],
    ['loadBones', (c: Ctx) => c.loadBones('L1')],
    ['saveBones', (c: Ctx) => c.saveBones('L1', () => null)],
  ])('the build calling %s throws', (_name, call) => {
    ctl.supply = false;
    const engine = createEngine(MODS);
    const s = engine.newGame({ seed: 2 }).state;
    ctl.build = (c) => {
      call(c);
      return null;
    };
    expect(() => engine.step(s, act('bk:die'))).toThrow(/saveBones\(\) must not/);
  });

  test('stepAll gathers the files of every move', () => {
    ctl.supply = false;
    const engine = createEngine(MODS);
    const s = engine.newGame({ seed: 2 }).state;
    expect(engine.stepAll(s, act('bk:die')).bones?.made).toHaveLength(1);
    expect(engine.stepAll(s, act('bk:twin')).bones).toBeUndefined();
  });
});

test.each([
  ['loadBones', (c: Ctx) => c.loadBones('L1')],
  ['saveBones', (c: Ctx) => c.saveBones('L1', () => null)],
])('offer() calling %s throws', (_name, call) => {
  ctl.supply = false;
  const s = createEngine(MODS).newGame({ seed: 1 }).state;
  ctl.offer = call;
  expect(() => createEngine(MODS).query(s).actionsFor({ kind: 'self' })).toThrow(
    /offer\(\) must not/,
  );
});

describe('host: the pool, the bones message and the replay', () => {
  function make() {
    const out: FromCore[] = [];
    const host = createHost(MODS, (m) => void out.push(structuredClone(m)));
    const send = (m: ToCore): FromCore[] => {
      const n = out.length;
      host.handle(structuredClone(m));
      return out.slice(n);
    };
    return { send };
  }

  test('new with a pool, a level found and a file made; the replay reproduces the hash', () => {
    const { file } = bonesOf(7, 3);
    const other = { ...file, key: 'L9' };
    const { send } = make();
    expect(
      send({
        t: 'new',
        seed: 4,
        width: 80,
        height: 21,
        bones: [{ ...file, key: 'L2' }, other],
      }).map((m) => m.t),
    ).toEqual(['view']);
    const found = send({ t: 'act', action: act('bk:down', 2) });
    expect(found.map((m) => m.t)).toEqual(['view', 'bones']);
    expect(found[1]).toEqual({ t: 'bones', made: [], used: ['L2'] });
    // read once: going down again finds nothing new
    expect(send({ t: 'act', action: act('bk:down', 3) }).map((m) => m.t)).toEqual(['view']);
    const died = send({ t: 'act', action: act('bk:die') });
    expect(died.map((m) => m.t)).toEqual(['view', 'bones']);
    const msg = died[1] as Extract<FromCore, { t: 'bones' }>;
    expect(msg.used).toEqual([]);
    expect(msg.made.map((m) => [m.file.key, m.replace])).toEqual([['L3', false]]);
    const hash = send({ t: 'hash' })[0] as Extract<FromCore, { t: 'hash' }>;
    const saved = send({ t: 'save' })[0] as Extract<FromCore, { t: 'saved' }>;
    const replay: Replay = (JSON.parse(saved.save) as SaveFile).replay;
    expect(replay.bones?.map((f) => f.key)).toEqual(['L2']);
    // replayed with its own files as the source (and nothing else)
    const engine = createEngine(MODS, { bones: pool(replay.bones ?? []) });
    const s: GameState = engine.newGame({
      seed: replay.seed,
      width: replay.width,
      height: replay.height,
      character: replay.character,
    }).state;
    for (const a of replay.actions) engine.step(s, a);
    expect(stateHash(s)).toBe(hash.hash);
    // without them the game differs
    const plain = createEngine(MODS);
    const bare = plain.newGame({ seed: replay.seed }).state;
    for (const a of replay.actions) plain.step(bare, a);
    expect(stateHash(bare)).not.toBe(hash.hash);
  });

  test('a file found at new game and kept: no used key; load takes a fresh pool', () => {
    const { file } = bonesOf(7, 3);
    const { send } = make();
    ctl.keep = true;
    const first = send({
      t: 'new',
      seed: 4,
      width: 80,
      height: 21,
      bones: [{ ...file, key: 'L1' }],
    });
    expect(first.map((m) => m.t)).toEqual(['view', 'bones']);
    expect(first[1]).toEqual({ t: 'bones', made: [], used: [] });
    ctl.keep = false;
    const saved = send({ t: 'save' })[0] as Extract<FromCore, { t: 'saved' }>;
    expect((JSON.parse(saved.save) as SaveFile).replay.bones).toHaveLength(1);
    expect(
      send({ t: 'load', save: saved.save, bones: [{ ...file, key: 'L2' }] }).map((m) => m.t),
    ).toEqual(['view']);
    expect(send({ t: 'act', action: act('bk:down', 2) })[1]).toEqual({
      t: 'bones',
      made: [],
      used: ['L2'],
    });
    const again = send({ t: 'save' })[0] as Extract<FromCore, { t: 'saved' }>;
    expect((JSON.parse(again.save) as SaveFile).replay.bones?.map((f) => f.key)).toEqual([
      'L1',
      'L2',
    ]);
  });
});
