import { describe, expect, test } from 'vitest';
import { createEngine } from '../src/engine';
import { stateHash } from '../src/hash';
import { createHost } from '../src/host';
import { ModLoadError, loadMods } from '../src/registry';
import type { Json } from '../src/types/common';
import type { Mod, ModApi, OptionDef } from '../src/types/mod';
import type { FromCore, Replay, ToCore } from '../src/types/protocol';
import { fakeMod } from './helpers/fakeMod';

const ch = (...v: string[]) => v.map((value) => ({ value, labelKey: `opt.${value}` }));

/** One option of each kind, a new-game-only one, and a command that toggles the bool. */
const optMod: Mod = {
  id: 'op',
  version: '1',
  dependsOn: ['nh'],
  register(api) {
    api.defineOption({
      id: 'op:flag',
      labelKey: 'o.flag',
      kind: 'bool',
      default: false,
      when: 'game',
    });
    api.defineOption({
      id: 'op:mode',
      labelKey: 'o.mode',
      section: 'Behavior',
      kind: 'choice',
      choices: ch('a', 'b', 'c'),
      default: 'a',
      when: 'game',
    });
    api.defineOption({
      id: 'op:bits',
      labelKey: 'o.bits',
      kind: 'set',
      choices: ch('x', 'y', 'z'),
      default: ['z', 'x'],
      when: 'game',
    });
    api.defineOption({
      id: 'op:name',
      labelKey: 'o.name',
      helpKey: 'o.name.help',
      kind: 'text',
      maxLength: 5,
      default: 'slime',
      when: 'game',
      // no digits; spaces trimmed
      normalize: (v) => (/\d/.test(v as string) ? null : (v as string).trim()),
      changed: (ctx, value, old) =>
        ctx.emit({
          type: 'msg',
          key: 'o.renamed',
          params: { value: value as string, old: old as string },
        }),
    });
    api.defineOption({
      id: 'op:limit',
      labelKey: 'o.limit',
      kind: 'int',
      min: 0,
      max: 9,
      default: 5,
      when: 'game',
    });
    api.defineOption({
      id: 'op:pet',
      labelKey: 'o.pet',
      kind: 'choice',
      choices: ch('cat', 'dog'),
      default: 'cat',
      when: 'new',
    });
    api.defineAction({
      id: 'op:toggle',
      labelKey: 'a.toggle',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        ctx.setOption('op:flag', !(ctx.option('op:flag') as boolean));
        return 0;
      },
    });
    // what the newGame hooks see
    api.on('newGame', (ctx) => {
      ctx.state.modData['op'] = { pet: ctx.option('op:pet'), flag: ctx.option('op:flag') };
    });
  },
};
const MODS = [fakeMod, optMod];
const engine = createEngine(MODS);
const fresh = (options?: Record<string, Json>) =>
  engine.newGame({ seed: 7, ...(options ? { options } : {}) }).state;

describe('m33 options: the registry', () => {
  const reg = loadMods(MODS);

  test('options in registration order; a set default is kept sorted', () => {
    expect(reg.options.map((o) => o.id)).toEqual([
      'op:flag',
      'op:mode',
      'op:bits',
      'op:name',
      'op:limit',
      'op:pet',
    ]);
    expect(reg.option('op:bits').default).toEqual(['x', 'z']);
    expect(reg.hasOption('op:nope')).toBe(false);
    expect(() => reg.option('op:nope')).toThrow("Unknown option 'op:nope'");
  });

  const bad = (d: Partial<OptionDef>): string[] => {
    const m: Mod = {
      id: 'b',
      version: '1',
      register: (api: ModApi) =>
        api.defineOption({
          id: 'b:o',
          labelKey: 'l',
          kind: 'bool',
          default: true,
          when: 'game',
          ...d,
        } as OptionDef),
    };
    try {
      loadMods([m]);
    } catch (e) {
      expect(e).toBeInstanceOf(ModLoadError);
      return (e as ModLoadError).issues.map((i) => `${i.path}: ${i.reason}`);
    }
    return [];
  };

  test('defs are checked: namespaced id, kind, choices, bounds, default', () => {
    expect(bad({})).toEqual([]);
    expect(bad({ id: 'other:o' })[0]).toMatch(/^id: option id must be 'b:<name>'/);
    expect(bad({ kind: 'list' as never })).toEqual([
      'kind: must be one of bool, choice, set, text, int',
    ]);
    expect(bad({ when: 'later' as never })).toEqual(["when: must be 'game' or 'new'"]);
    expect(bad({ labelKey: '' })).toEqual(['labelKey: must be a non-empty string']);
    expect(bad({ default: 1 })).toEqual(['default: is not a valid bool value for this option']);
    expect(bad({ kind: 'choice', default: 'a' })).toEqual(['choices: must be a non-empty array']);
    expect(bad({ kind: 'choice', choices: ch('a', 'a'), default: 'a' })).toEqual([
      'choices[1].value: must be a distinct non-empty string',
    ]);
    expect(bad({ kind: 'choice', choices: ch('a'), default: 'b' })).toEqual([
      'default: is not a valid choice value for this option',
    ]);
    expect(bad({ choices: ch('a') })).toEqual(["choices: not allowed for kind 'bool'"]);
    expect(bad({ kind: 'set', choices: ch('a'), default: ['a', 'q'] })).toEqual([
      'default: is not a valid set value for this option',
    ]);
    expect(bad({ kind: 'int', min: 3, max: 1, default: 2 })).toEqual(['max: must be >= min']);
    expect(bad({ kind: 'int', min: 3, max: 8, default: 9 })).toEqual([
      'default: is not a valid int value for this option',
    ]);
    expect(bad({ kind: 'int', default: 1.5 })).toEqual([
      'default: is not a valid int value for this option',
    ]);
    expect(bad({ min: 1 })).toEqual(["min: not allowed for kind 'bool'"]);
    expect(bad({ kind: 'text', maxLength: 3, default: 'four' })).toEqual([
      'default: is not a valid text value for this option',
    ]);
    expect(bad({ kind: 'text', maxLength: 0, default: '' })).toEqual([
      'maxLength: must be an integer >= 1',
    ]);
  });
});

describe('m33 options: in a game', () => {
  test('a new game holds no settings; ctx.option() gives the defaults', () => {
    const s = fresh();
    expect(s.options).toEqual({});
    expect(s.modData['op']).toEqual({ pet: 'cat', flag: false });
    expect(
      engine
        .query(s)
        .options()
        .map((o) => [o.id, o.value]),
    ).toEqual([
      ['op:flag', false],
      ['op:mode', 'a'],
      ['op:bits', ['x', 'z']],
      ['op:name', 'slime'],
      ['op:limit', 5],
      ['op:pet', 'cat'],
    ]);
  });

  test('new-game options: the valid ones away from the default, before the newGame hooks', () => {
    const s = fresh({
      'op:pet': 'dog',
      'op:flag': true,
      'op:mode': 'a', // the default: not stored
      'op:limit': 12, // out of range: dropped
      'op:nope': 1, // unknown: dropped
      'op:bits': ['z', 'y'],
    });
    expect(s.options).toEqual({ 'op:bits': ['y', 'z'], 'op:flag': true, 'op:pet': 'dog' });
    expect(s.modData['op']).toEqual({ pet: 'dog', flag: true });
  });

  test('the option action sets and resets, takes no time and moves no monster', () => {
    const s = fresh();
    const turn = s.turn;
    const energy = JSON.stringify(s.entities);
    const r = engine.step(s, { type: 'option', id: 'op:limit', value: 2 });
    expect(r.events).toEqual([]);
    expect(s.options).toEqual({ 'op:limit': 2 });
    expect(s.turn).toBe(turn);
    expect(JSON.stringify(s.entities)).toBe(energy);
    engine.step(s, { type: 'option', id: 'op:bits', value: [] });
    expect(
      engine
        .query(s)
        .options()
        .find((o) => o.id === 'op:bits')?.value,
    ).toEqual([]);
    // back to the default: the setting goes
    engine.step(s, { type: 'option', id: 'op:limit', value: 5 });
    engine.step(s, { type: 'option', id: 'op:bits', value: ['z', 'x'] });
    expect(s.options).toEqual({});
    expect(s.turn).toBe(turn);
  });

  test('changed() runs on a change in play with the normalized value, not when nothing moved', () => {
    const s = fresh();
    const r = engine.step(s, { type: 'option', id: 'op:name', value: ' kiwi' });
    expect(s.options).toEqual({ 'op:name': 'kiwi' });
    expect(r.events).toEqual([
      { type: 'msg', key: 'o.renamed', params: { value: 'kiwi', old: 'slime' } },
    ]);
    expect(engine.step(s, { type: 'option', id: 'op:name', value: 'kiwi' }).events).toEqual([]);
  });

  test.each<[string, Json, string]>([
    ['op:nope', true, "Unknown option 'op:nope'"],
    ['op:pet', 'dog', "Option 'op:pet' can only be set for a new game"],
    ['op:flag', 'yes', 'Bad value "yes" for option \'op:flag\''],
    ['op:mode', 'd', 'Bad value'],
    ['op:bits', ['x', 'x'], 'Bad value'],
    ['op:bits', ['w'], 'Bad value'],
    ['op:bits', 'x', 'Bad value'],
    ['op:name', 'toolong', 'Bad value'],
    ['op:name', 'r2d2', 'Bad value'],
    ['op:limit', 10, 'Bad value'],
    ['op:limit', 1.5, 'Bad value'],
  ])('refused: %s = %j', (id, value, message) => {
    const s = fresh();
    const before = stateHash(s);
    expect(() =>
      engine.step(s, { type: 'option', id: id as `${string}:${string}`, value }),
    ).toThrow(message);
    expect(stateHash(s)).toBe(before);
  });

  test('ctx.setOption() from a mod command', () => {
    const s = fresh();
    engine.step(s, { type: 'mod', action: 'op:toggle' });
    expect(s.options).toEqual({ 'op:flag': true });
    engine.step(s, { type: 'mod', action: 'op:toggle' });
    expect(s.options).toEqual({});
  });

  test('no mod action may handle the option action', () => {
    const m: Mod = {
      id: 'x',
      version: '1',
      register: (api) =>
        api.defineAction({
          id: 'x:a',
          labelKey: 'l',
          handles: 'option',
          offer: () => [],
          perform: () => 0,
        }),
    };
    expect(() => loadMods([m])).toThrow(/handles: must be one of/);
  });

  test('a save round trip keeps the settings', () => {
    const s = fresh({ 'op:pet': 'dog' });
    engine.step(s, { type: 'option', id: 'op:mode', value: 'c' });
    const replay: Replay = {
      seed: 7,
      width: 80,
      height: 21,
      mods: s.mods,
      character: s.entities[String(s.playerId)]!.c.player!,
      actions: [{ type: 'option', id: 'op:mode', value: 'c' }],
      options: { 'op:pet': 'dog' },
    };
    const back = engine.load(engine.save(s, replay));
    expect(back.state.options).toEqual({ 'op:mode': 'c', 'op:pet': 'dog' });
    expect(back.replay.options).toEqual({ 'op:pet': 'dog' });
  });
});

describe('m33 options: the protocol', () => {
  function make() {
    const out: FromCore[] = [];
    const host = createHost(MODS, (m) => void out.push(structuredClone(m)));
    const send = (m: ToCore): FromCore => {
      host.handle(structuredClone(m));
      return out[out.length - 1]!;
    };
    return { send };
  }

  test('choices carry the option defs with their defaults; queries list the game values', () => {
    const { send } = make();
    const c = send({ t: 'choices', id: 1 });
    if (c.t !== 'choices') throw new Error(c.t);
    expect(c.options.find((o) => o.id === 'op:name')).toEqual({
      id: 'op:name',
      labelKey: 'o.name',
      helpKey: 'o.name.help',
      kind: 'text',
      maxLength: 5,
      when: 'game',
      default: 'slime',
      value: 'slime',
    });
    send({ t: 'new', seed: 3, width: 80, height: 21, options: { 'op:pet': 'dog', 'op:x': 1 } });
    send({ t: 'act', action: { type: 'option', id: 'op:limit', value: 0 } });
    const q = send({ t: 'query', id: 2, q: 'options', args: [] });
    expect(
      q.t === 'reply' && (q.result as { id: string; value: Json }[]).map((o) => o.value),
    ).toEqual([false, 'a', ['x', 'z'], 'slime', 0, 'dog']);
  });

  test('the replay records the kept new-game options and the option actions; it reproduces', () => {
    const { send } = make();
    send({
      t: 'new',
      seed: 3,
      width: 80,
      height: 21,
      options: { 'op:pet': 'dog', 'op:flag': 'no' },
    });
    send({ t: 'act', action: { type: 'option', id: 'op:flag', value: true } });
    // refused: an error, not recorded
    expect(
      send({ t: 'act', action: { type: 'option', id: 'op:pet', value: 'cat' } }),
    ).toMatchObject({
      t: 'error',
    });
    send({ t: 'act', action: { type: 'wait' } });
    const saved = send({ t: 'save' });
    if (saved.t !== 'saved') throw new Error(saved.t);
    const { state, replay } = engine.load(saved.save);
    expect(replay.options).toEqual({ 'op:pet': 'dog' });
    expect(replay.actions).toEqual([
      { type: 'option', id: 'op:flag', value: true },
      { type: 'wait' },
    ]);
    const again = engine.newGame({
      seed: replay.seed,
      character: replay.character,
      options: replay.options!,
    });
    for (const a of replay.actions) engine.step(again.state, a);
    expect(stateHash(again.state)).toBe(stateHash(state));
    expect(state.options).toEqual({ 'op:flag': true, 'op:pet': 'dog' });
  });
});
