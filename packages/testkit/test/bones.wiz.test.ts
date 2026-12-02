// m31 step 6: wizard mode's bones questions as `wiz:bones` toggles ("Save bones?", "Replace
// it?", "Get bones?", "Unlink bones?"), and "This place seems familiar..." on a level that holds
// her own bones. ref: src/end.c really_done(); src/bones.c savebones(), getbones(),
// bones_include_name(); src/do.c goto_level(), familiar_level_msg()
import {
  P,
  makemon,
  mdamageu,
  numBones,
  setIntrinsic,
  setWizBones,
  vanillaMod,
  wizBones,
  wizardMod,
  type WizBonesKey,
} from '@nh/content';
import {
  createEngine,
  getLevel,
  getPlayer,
  type BonesFile,
  type BonesIO,
  type Character,
  type Ctx,
  type DefId,
  type GameEvent,
  type GameState,
  type Json,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { bonesSource, checkInvariants } from '../src/index';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'bw',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'bw:run',
      labelKey: 'bw',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};

const WIZ_MODS = [vanillaMod, wizardMod, probeMod];
const wizEngine = createEngine(WIZ_MODS);
type Eng = typeof wizEngine;

const run = (eng: Eng, state: GameState, fn: (ctx: Ctx) => void) => {
  probe.fn = fn;
  return eng.step(state, { type: 'mod', action: 'bw:run' as DefId });
};

const hero = (name: string): Partial<Character> => ({
  role: 'nh:role_valkyrie',
  race: 'nh:race_human',
  gender: 'female',
  name,
});

const DL5 = { dungeon: 'nh:main' as DefId, dlevel: 5 };

const toggle = (ctx: Ctx, set: Partial<Record<WizBonesKey, boolean>>): void => {
  for (const k of Object.keys(set).sort() as WizBonesKey[]) setWizBones(ctx, k, set[k] as boolean);
};

/** A wizard-mode Brunhilde dies on DL5 to a pinned jackal (toggles set first). */
function death(set: Partial<Record<WizBonesKey, boolean>> = {}): {
  state: GameState;
  made: BonesIO['made'];
} {
  const { state } = wizEngine.newGame({ seed: 1, character: hero('Brunhilde') });
  run(wizEngine, state, (ctx) => ctx.goToLevel(DL5, 'random'));
  run(wizEngine, state, (ctx) => {
    toggle(ctx, set);
    const p = getPlayer(ctx.state).c.pos;
    if (!p) throw new Error('no hero');
    const def = ctx.defs.monster('nh:jackal');
    const kid = makemon(ctx, def, p, { adjacentOk: true, asleep: true, nogroup: true });
    const killer = kid === null ? undefined : ctx.state.entities[String(kid)];
    if (!killer) throw new Error('no killer');
    if (killer.c.actor) killer.c.actor.speed = 0;
    mdamageu(ctx, 10000, '@nh:jackal', killer);
  });
  const r = wizEngine.step(state, { type: 'answer', promptId: 'die', value: true });
  expect(state.gameOver).not.toBeNull();
  return { state, made: r.bones?.made ?? [] };
}

const FILE = death().made[0]?.file as BonesFile;

interface Arrival {
  state: GameState;
  read: BonesIO['read'];
  events: GameEvent[];
}

/** A new wizard game handed `files` goes to DL5 (`prep` first, in the same step). */
function arrive(
  files: readonly BonesFile[],
  o: { seed?: number; name?: string; prep?: (ctx: Ctx) => void } = {},
): Arrival {
  const eng = createEngine(WIZ_MODS, { bones: bonesSource(files) });
  const { state } = eng.newGame({ seed: o.seed ?? 7, character: hero(o.name ?? 'Sigrid') });
  const r = run(eng as Eng, state, (ctx) => {
    o.prep?.(ctx);
    ctx.goToLevel(DL5, 'random');
  });
  return { state, read: r.bones?.read ?? [], events: r.events };
}

const FAMILIAR = [
  'bones.familiar.deja_vu',
  'bones.familiar.been_here',
  'bones.familiar.place',
  'bones.familiar.halu_different',
  'bones.familiar.halu_twisty',
  'bones.familiar.halu_conan',
];
const familiarKeys = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' && FAMILIAR.includes(e.key) ? [e.key] : []));
const nh = (state: GameState): Record<string, Json> =>
  (state.modData['nh'] ?? {}) as Record<string, Json>;

describe('m31 wizard mode: the bones questions', () => {
  test('wiz:bones lists the four answers (yes, no, yes, yes) and turns one over', () => {
    const { state } = wizEngine.newGame({ seed: 1, character: hero('Brunhilde') });
    const offer = wizEngine
      .query(state)
      .actionsFor({ kind: 'self' })
      .find((o) => o.action.type === 'mod' && o.action.action === 'wiz:bones');
    expect(offer?.labelKey).toBe('action.wiz:bones');
    wizEngine.step(state, offer?.action as never);
    const prompt = state.pendingPrompt?.prompt;
    expect(prompt?.id).toBe('wiz-bones');
    expect(prompt?.options?.map((o) => [o.value, o.params?.['v']])).toEqual([
      ['save', '@wiz.bones.yes'],
      ['replace', '@wiz.bones.no'],
      ['get', '@wiz.bones.yes'],
      ['unlink', '@wiz.bones.yes'],
    ]);
    const r = wizEngine.step(state, { type: 'answer', promptId: 'wiz-bones', value: 'replace' });
    expect(r.events).toContainEqual({
      type: 'msg',
      key: 'wiz.bones.set',
      params: { q: '@wiz.bones.q.replace', v: '@wiz.bones.yes' },
    });
    expect(wizBones(state)).toEqual({ save: true, replace: true, get: true, unlink: true });
    expect(state.turn).toBe(1); // no time taken
    // turned back: nothing stored
    wizEngine.step(state, offer?.action as never);
    wizEngine.step(state, { type: 'answer', promptId: 'wiz-bones', value: 'replace' });
    expect(wizBones(state).replace).toBe(false);
    expect(nh(state)['wizBones']).toEqual({});
  });

  test('"Save bones?" no: no file, and the game ends the same way', () => {
    expect(FILE.key).toBe('D0.5');
    const off = death({ save: false });
    expect(off.made).toEqual([]);
    // the same live game (the file is made on a copy): the RNG streams agree
    const on = death({ save: true });
    expect(on.made).toHaveLength(1);
    expect(off.state.rng).toEqual(on.state.rng);
    expect(off.state.gameOver).toEqual(on.state.gameOver);
  });

  test('"Replace it?" yes: the file may replace one of its key', () => {
    expect(death().made[0]?.replace).toBe(false);
    expect(death({ replace: true }).made[0]?.replace).toBe(true);
  });

  test('"Get bones?" no: the level is made as without the file, and the file is not used', () => {
    const prep = (ctx: Ctx): void => toggle(ctx, { get: false });
    const off = arrive([FILE], { prep });
    expect(off.read).toEqual([]);
    expect(numBones(off.state)).toBe(0);
    const none = arrive([], { prep });
    expect(getLevel(off.state)).toEqual(getLevel(none.state));
    expect(off.state.rng).toEqual(none.state.rng);
    // yes (the default) loads it
    expect(arrive([FILE]).read).toHaveLength(1);
  });

  test('"Unlink bones?" no: the loaded file is kept', () => {
    const kept = arrive([FILE], { prep: (ctx) => toggle(ctx, { unlink: false }) });
    expect(kept.read.map((r) => r.keep)).toEqual([true]);
    expect(numBones(kept.state)).toBe(1);
    expect(arrive([FILE]).read.map((r) => r.keep)).toEqual([false]);
  });
});

describe('m31 "This place seems familiar..."', () => {
  const SEEDS = Array.from({ length: 12 }, (_, i) => i + 1);

  test('her own bones: one familiar line or none (rn2(4)); another hero none', () => {
    // search seeds for a "This place looks familiar..." and for a silent arrival
    let place: GameEvent | undefined;
    let silent = false;
    for (let seed = 1; seed <= 40 && !(place && silent); seed++) {
      const a = arrive([FILE], { seed, name: 'Brunhilde' });
      expect(nh(a.state)['familiar']).toBeUndefined();
      // (a seed whose DL5 is the Oracle or a branch level has no D0.5 bones)
      if (a.read.length === 0) {
        expect(familiarKeys(a.events)).toEqual([]);
        continue;
      }
      const keys = familiarKeys(a.events);
      expect(keys.length).toBeLessThanOrEqual(1);
      for (const k of keys) expect(k).not.toMatch(/halu/);
      if (keys.length === 0) silent = true;
      place ??= a.events.find((e) => e.type === 'msg' && e.key === 'bones.familiar.place');
      if (!place) expect(checkInvariants(a.state, wizEngine.registry)).toEqual([]);
    }
    expect(silent).toBe(true);
    // the "looks"/"seems" word: she is not blind
    expect(place).toEqual({
      type: 'msg',
      key: 'bones.familiar.place',
      params: { looks: '@bones.familiar.looks' },
    });
    // Sigrid finds the bones but nothing familiar
    for (const seed of SEEDS.slice(0, 6)) {
      const b = arrive([FILE], { seed });
      expect(familiarKeys(b.events)).toEqual([]);
    }
    expect(arrive([FILE]).read).toHaveLength(1);
  });

  test('hallucinating, the lines are the strange ones', () => {
    const keys = SEEDS.flatMap((seed) =>
      familiarKeys(
        arrive([FILE], {
          seed,
          name: 'Brunhilde',
          prep: (ctx) => setIntrinsic(getPlayer(ctx.state), P.HALLUC, true),
        }).events,
      ),
    );
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) expect(k).toMatch(/^bones\.familiar\.halu_/);
  });

  test('no line on an ordinary level, nor where no bones were found', () => {
    const none = arrive([], { name: 'Brunhilde' });
    expect(familiarKeys(none.events)).toEqual([]);
    const off = arrive([FILE], { name: 'Brunhilde', prep: (ctx) => toggle(ctx, { get: false }) });
    expect(familiarKeys(off.events)).toEqual([]);
  });
});
