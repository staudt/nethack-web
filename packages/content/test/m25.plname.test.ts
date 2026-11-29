// m25 step 3b: the player's name (C's plname, core's Character.name) where C prints it: the
// shopkeepers' and the Oracle's lines through plname(), the quest texts' %p, the scroll of
// amnesia's Maud, the self status line; the role's name in a game without one.
// ref: src/questpgr.c convert_arg(); src/read.c seffect_amnesia(); src/insight.c ustatusline()
import {
  createEngine,
  getPlayer,
  type Ctx,
  type DefId,
  type Entity,
  type GameEvent,
  type GameState,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { heroName, plname } from '../src/plname';
import { questParams } from '../src/questpgr';
import { seffectAmnesia } from '../src/seffect';
import { ustatusline } from '../src/zap';
import { render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'pn',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'pn:run',
      labelKey: 'pn',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const engine = createEngine([vanillaMod, probeMod]);
const run = (state: GameState, fn: (ctx: Ctx) => void): GameEvent[] => {
  probe.fn = fn;
  return engine.step(state, { type: 'mod', action: 'pn:run' as DefId }).events;
};
const texts = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render(e)] : []));
const game = (name?: string): GameState =>
  engine.newGame({ seed: 1, character: name !== undefined ? { name } : {} }).state;

describe('plname()', () => {
  test("her name as a proper name; the role's name in a game without one", () => {
    const named = game('Brunhilde');
    expect(heroName(named)).toBe('Brunhilde');
    expect(plname({ state: named, defs: engine.registry })).toBe('=Brunhilde');
    const plain = game();
    expect(heroName(plain)).toBeUndefined();
    expect(plname({ state: plain, defs: engine.registry })).toBe('@role.valkyrie');
  });

  test("the quest texts' %p is her name, capitalised by |C as typed", () => {
    const state = game('brunhilde');
    let p: ReturnType<typeof questParams> = {};
    run(state, (ctx) => {
      p = questParams(ctx);
    });
    expect(p['qp']).toBe('=brunhilde');
    expect(render({ key: 'quest.val.discourage.7', params: p })).toBe(
      '"Some instrument of Odin you are, brunhilde.  You are a weakling!"',
    );
    expect(render({ key: 'quest.arc.badalign.synopsis', params: p })).toMatch(/^\["Brunhilde, /);
  });
});

describe('the scroll of amnesia', () => {
  const scroll = { id: 0, def: 'nh:scroll_of_amnesia', c: { item: { buc: 'blessed' } } };
  const read = (state: GameState): string[] =>
    texts(run(state, (ctx) => void seffectAmnesia(ctx, scroll as unknown as Entity)));

  test('a player named Maud (any case, any ending) forgets everything else', () => {
    expect(read(game('maudlin'))).toEqual([
      'As your mind turns inward on itself, you forget everything else.',
    ]);
    const other = read(game('Brunhilde'));
    expect(other).toHaveLength(1);
    expect([
      'Who was that Maud person anyway?',
      'Thinking of Maud you forget everything else.',
    ]).toContain(other[0]);
  });
});

describe('ustatusline()', () => {
  test('"Status of <name> (<piousness> <alignment>)"', () => {
    const state = game('Brunhilde');
    expect(texts(run(state, (ctx) => ustatusline(ctx)))[0]).toMatch(
      /^Status of Brunhilde \(nominally neutral\): Level 1 {2}HP \d+\(\d+\) {2}AC \d+\.$/,
    );
    const nh = state.modData['nh'] as Record<string, Record<string, unknown>>;
    nh['u'] = { ...nh['u'], alignRecord: 3 };
    expect(texts(run(state, (ctx) => ustatusline(ctx)))[0]).toMatch(
      /^Status of Brunhilde \(neutral\):/,
    );
    nh['u'] = { ...nh['u'], alignRecord: -4 };
    expect(texts(run(state, (ctx) => ustatusline(ctx)))[0]).toMatch(
      /^Status of Brunhilde \(insufficiently neutral\):/,
    );
    expect(getPlayer(state).c.player?.name).toBe('Brunhilde');
  });
});
