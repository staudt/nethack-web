// m32 step 3: naming a type after using it. An unidentified object whose use showed nothing asks
// "Call a bubbly potion:" for its type (C's trycall()/docall()); the answer is stored as #call
// stores it and shows in the discoveries; a known or already called type asks nothing, Escape or
// an empty answer stores nothing, a pending prompt is never replaced. Outcome tests: the RNG
// only decides which roll a test reaches when it says so.
// ref: src/do.c trycall(), dosinkring(); src/do_name.c docall(); src/potion.c dopotion(),
// potion_dip(); src/read.c doread(); src/o_init.c dodiscovered()
import { type DefId, type EntityId, type StepResult } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { discover } from '../src/o_init';
import { nhData } from '../src/index';
import { T, setTerrain } from '../src/terrain';
import { trycall } from '../src/trycall';
import { defs, levelSetup, plainBottles, plainKit, render } from './itemHelpers';

const ROOM = ['.......', '.......', '...@...', '.......', '.......'];

function setup(seed = 1) {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  return s;
}
type Setup = ReturnType<typeof setup>;

const answer = (s: Setup, value: unknown): StepResult =>
  s.step({
    type: 'answer',
    promptId: s.state.pendingPrompt?.prompt.id ?? '',
    value: value as never,
  });

/** The pending prompt's text, rendered. */
const promptText = (s: Setup): string => {
  const p = s.state.pendingPrompt?.prompt;
  return p ? render({ key: p.key, ...(p.params ? { params: p.params } : {}) }) : '';
};

/** The appearance of a type, as "bubbly potion". */
const appName = (s: Setup, def: string): string =>
  render({ key: defs.appearance(s.state.appearances[def as DefId]!).nameKey });
const an = (w: string): string => `${/^[aeiou]/.test(w) ? 'an' : 'a'} ${w}`;

const called = (s: Setup): Record<string, string> | undefined => nhData(s.ctx).called;

/** The discoveries list, rendered line by line. */
function discoveries(s: Setup): string[] {
  const r = s.mod('nh:discoveries');
  const list = r.events.find((e) => e.type === 'list');
  return list && list.type === 'list' ? list.items.map((m) => render(m)) : [];
}

const SEE_INVIS = 'nh:potion_of_see_invisible';

describe('trycall after a quaff that showed nothing', () => {
  const quaff = (s: Setup, id: EntityId) => s.mod('nh:quaff', { item: id });

  test('an unidentified potion of see invisible asks for its type; the name is stored and listed', () => {
    const s = setup();
    plainBottles(s.state, SEE_INVIS);
    const p = s.carry(SEE_INVIS);
    const r = quaff(s, p);
    expect(r.prompt?.id).toBe('call-type');
    expect(r.prompt?.kind).toBe('text');
    expect(r.prompt?.maxLength).toBe(63);
    const app = appName(s, SEE_INVIS);
    expect(promptText(s)).toBe(`Call ${an(app)}:`);
    expect(s.state.entities[String(p)]).toBeUndefined(); // used up before the answer
    const done = answer(s, '  fizzy   one ');
    expect(done.prompt).toBeNull();
    expect(called(s)?.[SEE_INVIS]).toBe('fizzy one');
    expect(discoveries(s)).toContain(`  potion called fizzy one (${app})`);
    // a second one of the type: called already, nothing asked
    const r2 = quaff(s, s.carry(SEE_INVIS));
    expect(r2.prompt).toBeNull();
  });

  test('Escape and an empty answer store nothing', () => {
    for (const value of [null, '', '   ']) {
      const s = setup();
      plainBottles(s.state, SEE_INVIS);
      quaff(s, s.carry(SEE_INVIS));
      expect(s.state.pendingPrompt?.prompt.id).toBe('call-type');
      expect(answer(s, value).prompt).toBeNull();
      expect(called(s)?.[SEE_INVIS]).toBeUndefined();
      expect(discoveries(s).some((l) => l.includes('called'))).toBe(false);
    }
  });

  test('an identified type asks nothing', () => {
    const s = setup();
    plainBottles(s.state, SEE_INVIS);
    discover(s.ctx, SEE_INVIS as DefId);
    expect(quaff(s, s.carry(SEE_INVIS)).prompt).toBeNull();
  });

  test('a potion whose effect identified it asks nothing', () => {
    const s = setup();
    plainBottles(s.state, 'nh:potion_of_healing');
    s.hero.c.hp = { cur: 10, max: 500 };
    expect(quaff(s, s.carry('nh:potion_of_healing')).prompt).toBeNull();
    expect(s.state.discovered).toContain('nh:potion_of_healing');
  });

  test('a pending prompt is never replaced', () => {
    const s = setup();
    plainBottles(s.state, SEE_INVIS);
    const p = s.carry(SEE_INVIS);
    const pending = {
      prompt: { id: 'other', kind: 'yn' as const, key: 'x' },
      handler: 'nh:call' as DefId,
      data: null,
    };
    s.state.pendingPrompt = pending;
    const ctx = {
      ...s.ctx,
      ask: () => {
        throw new Error('asked');
      },
      interrupt: () => undefined,
    };
    trycall(ctx as never, s.state.entities[String(p)]!);
    expect(s.state.pendingPrompt).toBe(pending);
  });
});

describe('trycall after other uses', () => {
  test('a scroll of taming with no monster near asks for its type', () => {
    const s = setup();
    const sc = s.carry('nh:scroll_of_taming');
    const r = s.mod('nh:read', { item: sc });
    expect(r.prompt?.id).toBe('call-type');
    const app = render({
      key: defs.appearance(s.state.appearances['nh:scroll_of_taming' as DefId]!).nameKey,
    });
    expect(promptText(s)).toBe(`Call ${an(app)}:`);
    answer(s, 'tame?');
    expect(called(s)?.['nh:scroll_of_taming']).toBe('tame?');
  });

  test('a ring of searching down a sink asks for its type and comes back', () => {
    const s = setup();
    setTerrain(s.state.levels['dlvl1']!, 3, 2, T.sink);
    const ring = s.carry('nh:ring_of_searching');
    const r = s.mod('nh:drop', { item: ring });
    expect(s.text(r)[1]).toMatch(/^You thought .* got lost in the sink, but there it is!$/);
    expect(r.prompt?.id).toBe('call-type');
    const app = appName(s, 'nh:ring_of_searching');
    expect(promptText(s)).toBe(`Call ${an(app)}:`);
    answer(s, 'search?');
    expect(called(s)?.['nh:ring_of_searching']).toBe('search?');
  });

  test('a potion an amethyst changed asks for its old type', () => {
    const s = setup();
    const BOOZE = 'nh:potion_of_booze';
    plainBottles(s.state, BOOZE, 'nh:potion_of_fruit_juice');
    const booze = s.carry(BOOZE);
    const gem = s.carry('nh:amethyst');
    s.mod('nh:dip_into', { potion: booze });
    expect(s.state.pendingPrompt?.prompt.id).toBe('dip-into');
    const r = answer(s, gem);
    expect(s.text(r).some((l) => / turns /.test(l))).toBe(true);
    expect(r.prompt?.id).toBe('call-type');
    expect(promptText(s)).toBe(`Call ${an(appName(s, BOOZE))}:`);
    answer(s, 'booze?');
    expect(called(s)?.[BOOZE]).toBe('booze?');
    expect(called(s)?.['nh:potion_of_fruit_juice']).toBeUndefined();
  });
});
