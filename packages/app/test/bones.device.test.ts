// m31 step 5: the device keeps the bones files. A game of the worker's mod host dies and leaves a
// file; the app stores it; a second game, handed the pool, finds it and the app deletes it. Stale
// files (another format or save version) go when the pool is read, files of another mod list stay,
// and a stored file is never replaced unless the game asks (ref: src/files.c delete_bonesfile();
// doc/Guidebook `bones`).
import { makemon, mdamageu, vanillaMod, wizardMod } from '@nh/content';
import {
  BONES_FORMAT,
  getPlayer,
  SAVE_VERSION,
  type BonesFile,
  type Character,
  type DefId,
  type FromCore,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import {
  bonesMessage,
  bonesSlot,
  loadBonesPool,
  storeBones,
  usableBones,
  type BonesStore,
} from '../src/bones';
import { createModHost } from '../src/modhost';
import type { ToWorker } from '../src/remote';

/** The IndexedDB-free store: a record, listed in key order as IndexedDB lists. */
function memoryStore(init: Record<string, unknown> = {}): BonesStore & {
  data: Record<string, unknown>;
} {
  const data: Record<string, unknown> = structuredClone(init);
  return {
    data,
    list: () =>
      Promise.resolve(
        Object.keys(data)
          .sort()
          .map((k): [string, unknown] => [k, structuredClone(data[k])]),
      ),
    get: (slot) => Promise.resolve(structuredClone(data[slot])),
    put: (slot, file) => {
      data[slot] = structuredClone(file);
      return Promise.resolve();
    },
    remove: (slot) => {
      delete data[slot];
      return Promise.resolve();
    },
  };
}

/** A game mod whose action kills her: a pinned jackal's bite for all her hit points. */
const dieMod: Mod = {
  id: 'bd',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'bd:die',
      labelKey: 'bd',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        const hero = getPlayer(ctx.state);
        const p = hero.c.pos;
        if (!p) throw new Error('no hero');
        const kid = makemon(ctx, ctx.defs.monster('nh:jackal'), p, {
          adjacentOk: true,
          asleep: true,
          nogroup: true,
        });
        const killer = kid === null ? undefined : ctx.state.entities[String(kid)];
        if (!killer) throw new Error('no killer');
        if (killer.c.actor) killer.c.actor.speed = 0;
        mdamageu(ctx, 10000, '@nh:jackal', killer);
        return 0;
      },
    });
  },
};

const IDS = ['nh', 'wiz', 'bd'];
const HERO: Partial<Character> = {
  role: 'nh:role_valkyrie',
  race: 'nh:race_human',
  gender: 'female',
  name: 'Brunhilde',
};

/** The worker side as worker.ts builds it, with the dying mod known. */
function worker() {
  const out: FromCore[] = [];
  const host = createModHost({ nh: vanillaMod, wiz: wizardMod, bd: dieMod }, ['nh'], (m) =>
    out.push(structuredClone(m)),
  );
  const send = (m: ToWorker): FromCore[] => {
    const from = out.length;
    host.handle(structuredClone(m));
    const got = out.slice(from);
    const err = got.find((o) => o.t === 'error');
    if (err?.t === 'error') throw new Error(err.message);
    return got;
  };
  return { send };
}
const bonesOf = (msgs: FromCore[]) => {
  const m = msgs.find((o) => o.t === 'bones');
  return m?.t === 'bones' ? m : null;
};

/** A wizard-mode game dies on DL1 (wizard mode always leaves bones); the core's message. */
function dyingGame() {
  const w = worker();
  w.send({ t: 'mods', ids: IDS });
  w.send({ t: 'new', seed: 3, width: 80, height: 21, character: HERO });
  const died = w.send({ t: 'act', action: { type: 'mod', action: 'bd:die' as DefId } });
  const view = died.find((o) => o.t === 'view');
  expect(view?.t === 'view' ? view.prompt?.id : null).toBe('die');
  const end = w.send({ t: 'act', action: { type: 'answer', promptId: 'die', value: true } });
  const m = bonesOf(end);
  if (!m) throw new Error('no bones message');
  return m;
}

const file = (o: Partial<BonesFile> = {}): BonesFile => ({
  format: BONES_FORMAT,
  version: SAVE_VERSION,
  mods: [{ id: 'nh', version: '0.1.0' }],
  key: 'D0.5',
  turn: 100,
  data: { v: 1 },
  ...o,
});

describe('m31 the device', () => {
  test('a death is stored; the next game finds it and the file is deleted', async () => {
    const store = memoryStore();
    const m = dyingGame();
    expect(m.made).toHaveLength(1);
    expect(m.used).toEqual([]);
    await bonesMessage(store, IDS, m, true);
    const slot = bonesSlot(IDS, 'D0.1');
    expect(Object.keys(store.data)).toEqual([slot]);
    expect(usableBones(store.data[slot])).toBe(true);

    // a normal game's pool does not have it (another mod list); it stays on the device
    expect(await loadBonesPool(store, ['nh'])).toEqual([]);
    const pool = await loadBonesPool(store, IDS);
    expect(pool.map((f) => f.key)).toEqual(['D0.1']);

    // a new game of the same mods, handed the pool, makes DL1 from it (wizard mode always gets)
    const w = worker();
    w.send({ t: 'mods', ids: IDS });
    const got = w.send({
      t: 'new',
      seed: 9,
      width: 80,
      height: 21,
      character: { ...HERO, name: 'Sigrid' },
      bones: pool,
    });
    const used = bonesOf(got);
    expect(used?.used).toEqual(['D0.1']);
    const saved = w.send({ t: 'save' })[0];
    const replay = saved?.t === 'saved' ? (JSON.parse(saved.save) as { replay: unknown }) : null;
    expect((replay?.replay as { bones?: BonesFile[] }).bones?.map((f) => f.key)).toEqual(['D0.1']);
    if (!used) throw new Error('no bones message');
    await bonesMessage(store, IDS, used, true);
    expect(store.data).toEqual({});

    // a third game: no pool, an ordinary DL1 (no message)
    const w3 = worker();
    w3.send({ t: 'mods', ids: IDS });
    const pool3 = await loadBonesPool(store, IDS);
    expect(pool3).toEqual([]);
    expect(bonesOf(w3.send({ t: 'new', seed: 9, width: 80, height: 21, character: HERO }))).toBe(
      null,
    );
  });

  test('the bones option off stores nothing (used files still go)', async () => {
    const store = memoryStore({ [bonesSlot(IDS, 'D0.3')]: file({ key: 'D0.3' }) });
    const m = dyingGame();
    await bonesMessage(store, IDS, { made: m.made, used: ['D0.3'] }, false);
    expect(store.data).toEqual({});
  });

  test('the pool: stale formats and versions deleted, other mod lists kept', async () => {
    const nh = (key: string) => bonesSlot(['nh'], key);
    const store = memoryStore({
      [nh('D0.5')]: file(),
      [nh('D0.6')]: file({ key: 'D0.6', version: SAVE_VERSION - 1 }),
      [nh('D0.7')]: { ...file({ key: 'D0.7' }), format: 'other' },
      [nh('D0.8')]: 'garbage',
      [nh('M0.2')]: file({ key: 'M0.2' }),
      [bonesSlot(['nh', 'wiz'], 'D0.5')]: file({
        mods: [
          { id: 'nh', version: '0.1.0' },
          { id: 'wiz', version: '0.1.0' },
        ],
      }),
    });
    const pool = await loadBonesPool(store, ['nh']);
    expect(pool.map((f) => f.key)).toEqual(['D0.5', 'M0.2']);
    expect(Object.keys(store.data).sort()).toEqual(
      [nh('D0.5'), nh('M0.2'), bonesSlot(['nh', 'wiz'], 'D0.5')].sort(),
    );
  });

  test('a stored file is never replaced unless asked; a stale one is', async () => {
    const slot = bonesSlot(['nh'], 'D0.5');
    const store = memoryStore({ [slot]: file({ turn: 100 }) });
    await storeBones(store, [{ file: file({ turn: 200 }), replace: false }]);
    expect((store.data[slot] as BonesFile).turn).toBe(100);
    await storeBones(store, [{ file: file({ turn: 300 }), replace: true }]);
    expect((store.data[slot] as BonesFile).turn).toBe(300);
    // a file of an older save version or another version of the same mods is stale: replaced
    store.data[slot] = file({ turn: 100, version: SAVE_VERSION - 1 });
    await storeBones(store, [{ file: file({ turn: 400 }), replace: false }]);
    expect((store.data[slot] as BonesFile).turn).toBe(400);
    store.data[slot] = file({ turn: 100, mods: [{ id: 'nh', version: '0.0.9' }] });
    await storeBones(store, [{ file: file({ turn: 500 }), replace: false }]);
    expect((store.data[slot] as BonesFile).turn).toBe(500);
    // two made in one step for one key: the first stays
    const two = memoryStore();
    await storeBones(two, [
      { file: file({ turn: 1 }), replace: false },
      { file: file({ turn: 2 }), replace: false },
    ]);
    expect((two.data[slot] as BonesFile).turn).toBe(1);
  });

  test('a failing store gives an empty pool and never throws', async () => {
    const broken: BonesStore = {
      list: () => Promise.reject(new Error('blocked')),
      get: () => Promise.reject(new Error('blocked')),
      put: () => Promise.reject(new Error('blocked')),
      remove: () => Promise.reject(new Error('blocked')),
    };
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      expect(await loadBonesPool(broken, ['nh'])).toEqual([]);
      await expect(
        bonesMessage(
          broken,
          ['nh'],
          { made: [{ file: file(), replace: false }], used: ['D0.5'] },
          true,
        ),
      ).resolves.toBeUndefined();
    } finally {
      console.warn = warn;
    }
  });
});
