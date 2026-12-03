import { vanillaMod } from '@nh/content';
import { createEngine, createHost, stateHash, type FromCore, type ToCore } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { recordGame, runReplay, soak, soakKitMod } from '../src/index';
import { randomActions } from './helpers/actions';

// a seed whose random walk meets no question (a known trap's "Really step onto it?") in its 400
// actions, with and without m17 step 1's Gehennom layout; 20240609 before m17 step 1
const SEED = 20240612;
const W = 80;
const H = 21;
const allActions = randomActions(400, 99);
/** The random script may get the hero killed; only actions up to the game's end are applied. */
const actions = (() => {
  const engine = createEngine([vanillaMod]);
  const { state } = engine.newGame({ seed: SEED, width: W, height: H });
  let n = 0;
  while (n < allActions.length && !state.gameOver) engine.step(state, allActions[n++] as never);
  return allActions.slice(0, n);
})();

function directHash(): string {
  const engine = createEngine([vanillaMod]);
  const { state } = engine.newGame({ seed: SEED, width: W, height: H });
  for (const a of actions) engine.step(state, a);
  return stateHash(state);
}

/** A host behind a simulated worker boundary: every message is structuredClone'd both ways. */
function workerHost(): { send(m: ToCore): FromCore[] } {
  let out: FromCore[] = [];
  const host = createHost([vanillaMod], (m) => out.push(structuredClone(m)));
  return {
    send(m) {
      out = [];
      host.handle(structuredClone(m));
      return out;
    },
  };
}

function hashOf(h: ReturnType<typeof workerHost>): string {
  const r = h.send({ t: 'hash' });
  const m = r[0];
  if (m?.t !== 'hash') throw new Error(`expected hash, got ${JSON.stringify(m)}`);
  return m.hash;
}

describe('determinism', () => {
  test('same seed and actions: engine twice and via the worker message path', () => {
    const a = directHash();
    const b = directHash();
    const host = workerHost();
    host.send({ t: 'new', seed: SEED, width: W, height: H });
    for (const action of actions) {
      const r = host.send({ t: 'act', action });
      expect(r.some((m) => m.t === 'error')).toBe(false);
    }
    expect(a).toBe(b);
    expect(hashOf(host)).toBe(a);
  });

  test('save mid-way, load in a fresh host, continue: same final hash', () => {
    const expected = directHash();
    const host = workerHost();
    host.send({ t: 'new', seed: SEED, width: W, height: H });
    const half = Math.trunc(actions.length / 2);
    for (const action of actions.slice(0, half)) host.send({ t: 'act', action });
    const saved = host.send({ t: 'save' })[0];
    if (saved?.t !== 'saved') throw new Error('no save');
    const midHash = hashOf(host);

    const fresh = workerHost();
    const loaded = fresh.send({ t: 'load', save: saved.save });
    expect(loaded[0]?.t).toBe('view');
    expect(hashOf(fresh)).toBe(midHash);
    for (const action of actions.slice(half)) {
      expect(fresh.send({ t: 'act', action }).some((m) => m.t === 'error')).toBe(false);
    }
    expect(hashOf(fresh)).toBe(expected);
  });
});

describe('determinism of a soak with kicks, fires and text answers', () => {
  const MODS = [vanillaMod, soakKitMod];
  // a seed whose run kicks, fires and answers counts (re-picked when the game stream changes)
  // (20261105 replaced 20261111 in m35 step 6, whose handedness draw at new game stopped its
  // firing; of 20261100..20261129, 20261105, 20261106, 20261108, 20261113, 20261118, 20261121,
  // 20261128 and 20261129 fire both ways, and 20261105 does all three both ways)
  // (20261111 replaced 20261110 in m27 step 2, whose fill rooms and fills reshape some Dungeons
  // of Doom levels: 20261110 stopped firing with them; of 20261100..20261125, 20261101..20261103,
  // 20261107, 20261109, 20261111, 20261114, 20261119, 20261120, 20261122 and 20261125 do all three
  // with them, and 20261111 also with the step's PORTED entries off)
  // (20261110 replaced 20261091 in m27 step 1, whose themed-room draw reshapes every Dungeons of
  // Doom level: 20261091 stopped answering counts and firing with it; of 20261085..20261112,
  // 20261088, 20261090, 20261097, 20261107 and 20261109..20261112 do all three with it, and
  // 20261110..20261112 also with the step's level changes off; 20261091 does with and without m26 step 3's kicks of boxes and features and their offers:
  // 20261090 stopped firing with them, and of 20261091, 20261094, 20261095, 20261099, 20261101 and
  // 20261104 all do both ways; 20261090 does with and without m26 step 2's dosounds() draws: 20261089 stopped firing with
  // them, and of 20261090..20261104 20261090, 20261091, 20261094, 20261095, 20261099, 20261101 and
  // 20261104 do with them; 20261089 does with and without m24 step 3's quest dungeon draws: 20261086 stopped firing
  // with them, and of 20261086..20261093 only 20261089 and 20261090 fire with them; 20261086 does with and without m20 step 2's "What do you want to name?" menu, which shifts
  // the bot's picks: 20261085 stopped answering counts with it; 20261085 does with and without
  // m22 step 2's eight kit object rows; 20261083 stopped firing
  // with them; 20261083 did with and without m21 step 1's Rogue level and Fort Ludios layout draws;
  // 20261082 stopped firing with them; 20261082 does with and without m19 step 1's 17 object rows; 20261079 stopped firing with
  // them); 20261079 before m19 step 1 (it did with and without m18 step 3's ring of protection
  // from shape changers;
  // 20261073 stopped firing with it); 20261073 before m18 step 3 (it did with and without m16
  // step 7's grave roll); 20261054 before m16 step 7 (it
  // stopped firing), 20261050 before m16 step 6 (it
  // stopped firing), 20261048 before m15 step 9 (it
  // stopped firing), 20261047 before m12 step 6 (it stopped firing), 20261044 before m12 step 5 (it stopped
  // firing), 20261043 before m11 step 8 (it stopped kicking or firing), 20261042 before m11 step 7 (it stopped answering counts), 20261041 before m11 step 5 and
  // 20261039 before m11 step 3 (their runs stopped firing)
  const SOAK_SEED = 20261105;
  const run = soak(MODS, { seed: SOAK_SEED, turns: 400, botSeed: 7, width: W, height: H });

  test('the run exercised kicks, fires and count answers', () => {
    expect(run.violations).toBeNull();
    expect(run.kicks).toBeGreaterThan(0);
    expect(run.fired).toBeGreaterThan(0);
    expect(run.countAnswers).toBeGreaterThan(0);
    expect(run.log.some((a) => a.type === 'answer' && typeof a.value === 'string')).toBe(true);
  });

  test('replays to the same hash, direct and through the worker host', () => {
    const rec = recordGame(MODS, { seed: SOAK_SEED, width: W, height: H }, run.log);
    expect(rec.hash).toBe(run.finalHash);
    expect(runReplay(MODS, rec).hash).toBe(run.finalHash);

    let out: FromCore[] = [];
    const host = createHost(MODS, (m) => out.push(structuredClone(m)));
    const send = (m: ToCore): FromCore[] => {
      out = [];
      host.handle(structuredClone(m));
      return out;
    };
    send({ t: 'new', seed: SOAK_SEED, width: W, height: H });
    for (const action of run.log) {
      expect(send({ t: 'act', action }).some((m) => m.t === 'error')).toBe(false);
    }
    const h = send({ t: 'hash' })[0];
    expect(h?.t === 'hash' ? h.hash : null).toBe(run.finalHash);
  });
});
