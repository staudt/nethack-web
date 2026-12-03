import { BONES_FORMAT, createHost, type BonesFile, type FromCore, type ToCore } from '@nh/core';
import { vanillaMod } from '@nh/content';
import { expect, test } from 'vitest';
import {
  createRemote,
  type BonesMessage,
  type ToWorker,
  type ViewMessage,
  type WorkerLike,
} from '../src/remote';

function simWorker(): WorkerLike {
  const listeners: ((e: { data: FromCore }) => void)[] = [];
  const host = createHost([vanillaMod], (m) => {
    const copy = structuredClone(m);
    queueMicrotask(() => listeners.forEach((l) => l({ data: copy })));
  });
  return {
    postMessage: (m: ToCore) => host.handle(structuredClone(m)),
    addEventListener: (_t, fn) => void listeners.push(fn),
  };
}

test('new, act, queries, errors', async () => {
  const r = createRemote(simWorker());
  const views: ViewMessage[] = [];
  r.onView((m) => views.push(m));
  r.newGame(1, 40, 15);
  await Promise.resolve();
  expect(views).toHaveLength(1);
  expect(views[0]?.view.kind).toBe('full');

  r.act({ type: 'wait' });
  await Promise.resolve();
  expect(views).toHaveLength(2);
  expect(views[1]?.view.kind).toBe('delta');

  const first = views[0]?.view;
  if (first?.kind !== 'full') throw new Error('expected full');
  const { x, y } = first.player;
  const d = await r.query.describe({ x, y });
  expect(d.visible).toBe(true);
  const offers = await r.query.actionsFor({ kind: 'self' });
  expect(offers.length).toBeGreaterThan(0);
  expect(await r.query.pathTo({ x, y })).toEqual(expect.anything());

  await expect(r.query.describe(undefined as never)).rejects.toThrow(/^query \d+:/);
});

test('errors without a query go to onError', async () => {
  const r = createRemote(simWorker());
  const errs: string[] = [];
  r.onError((e) => errs.push(e));
  r.act({ type: 'wait' });
  await Promise.resolve();
  expect(errs).toEqual(['No game in progress']);
});

test('save then load reproduces hash', async () => {
  const a = createRemote(simWorker());
  a.newGame(5, 40, 15);
  a.act({ type: 'wait' });
  a.act({ type: 'search' });
  const save = await a.save();
  const b = createRemote(simWorker());
  b.load(save);
  expect(await b.hash()).toBe(await a.hash());
});

test('choices before any game, then a new game with a character (m22 step 8)', async () => {
  const r = createRemote(simWorker());
  const ch = await r.choices();
  expect(ch.roles.map((x) => x.id)).toEqual([
    'nh:role_archeologist',
    'nh:role_barbarian',
    'nh:role_caveman',
    'nh:role_healer',
    'nh:role_knight',
    'nh:role_monk',
    'nh:role_priest',
    'nh:role_rogue',
    'nh:role_ranger',
    'nh:role_samurai',
    'nh:role_tourist',
    'nh:role_valkyrie',
    'nh:role_wizard',
  ]);
  expect(ch.races.map((x) => x.id)).toEqual([
    'nh:race_human',
    'nh:race_elf',
    'nh:race_dwarf',
    'nh:race_gnome',
    'nh:race_orc',
  ]);
  const views: ViewMessage[] = [];
  r.onView((m) => views.push(m));
  r.newGame(3, 80, 21, {
    role: 'nh:role_wizard',
    race: 'nh:race_elf',
    gender: 'male',
    name: 'Merlin',
  });
  await Promise.resolve();
  expect(views[0]?.events[0]).toEqual({
    type: 'msg',
    key: 'welcome',
    params: {
      name: '=Merlin',
      role: '@role.wizard',
      race: '@race.elf.adj',
      gender: '@gender.male',
      align: '@align.chaotic',
      who: {
        key: 'welcome.who.gender',
        params: { gender: '@gender.male', race: '@race.elf.adj', role: '@role.wizard' },
      },
    },
  });
  // the name travels in the protocol `new` to the replay header and the hero (the save)
  const file = JSON.parse(await r.save()) as {
    replay: { character: unknown };
    state: { playerId: number; entities: Record<string, { c: { player?: unknown } }> };
  };
  const character = {
    role: 'nh:role_wizard',
    race: 'nh:race_elf',
    gender: 'male',
    align: -1,
    name: 'Merlin',
  };
  expect(file.replay.character).toEqual(character);
  expect(file.state.entities[String(file.state.playerId)]?.c.player).toEqual(character);
});

test('an older save is refused with a clear error (m22 Q5: old saves are wiped)', async () => {
  const a = createRemote(simWorker());
  a.newGame(5, 40, 15);
  const save = JSON.parse(await a.save()) as Record<string, unknown>;
  save['version'] = 12;
  const b = createRemote(simWorker());
  const errs: string[] = [];
  b.onError((e) => errs.push(e));
  b.load(JSON.stringify(save));
  await Promise.resolve();
  expect(errs).toEqual([
    "This save was made by an older version of the game (save version 12, now 13) and can't be restored",
  ]);
});

test('m31: the bones pool goes with new and load; the bones message reaches onBones', () => {
  const posted: ToWorker[] = [];
  let listener: ((e: { data: FromCore }) => void) | null = null;
  const r = createRemote({
    postMessage: (m) => void posted.push(m),
    addEventListener: (_t, fn) => void (listener = fn),
  });
  const file: BonesFile = {
    format: BONES_FORMAT,
    version: 13,
    mods: [{ id: 'nh', version: '0.1.0' }],
    key: 'D0.5',
    turn: 100,
    data: null,
  };
  r.newGame(1, 80, 21, undefined, [file]);
  r.newGame(2, 80, 21, undefined, []);
  r.load('{}', [file]);
  r.load('{}');
  expect(posted.map((m) => ('bones' in m ? m.bones?.map((f) => f.key) : 'none'))).toEqual([
    ['D0.5'],
    'none',
    ['D0.5'],
    'none',
  ]);
  const got: BonesMessage[] = [];
  r.onBones((m) => got.push(m));
  const made = [{ file, replace: false }];
  (listener as unknown as (e: { data: FromCore }) => void)({
    data: { t: 'bones', made, used: ['D0.4'] },
  });
  expect(got).toEqual([{ made, used: ['D0.4'] }]);
});

test('m33: new games carry the option preferences; options() is a query', () => {
  const posted: ToWorker[] = [];
  const r = createRemote({
    postMessage: (m) => void posted.push(m),
    addEventListener: () => {},
  });
  r.newGame(1, 80, 21, undefined, undefined, { 'nh:autopickup': true });
  r.newGame(2, 80, 21, undefined, undefined, {});
  void r.query.options();
  expect(posted.map((m) => ('options' in m ? m.options : 'none'))).toEqual([
    { 'nh:autopickup': true },
    'none',
    'none',
  ]);
  expect(posted[2]).toMatchObject({ t: 'query', q: 'options', args: [] });
});
