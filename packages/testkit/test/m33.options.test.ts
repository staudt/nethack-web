import { vanillaMod } from '@nh/content';
import { describe, expect, test } from 'vitest';
import { optionsKitMod, recordGame, runReplay, runScenario } from '../src/index';
import { randomActions } from './helpers/actions';

const MODS = [vanillaMod, optionsKitMod];

describe('m33 options through the testkit', () => {
  test('the replay keeps the valid new-game options and the option actions; it reproduces', () => {
    const actions = [
      ...randomActions(20, 3),
      { type: 'option' as const, id: 'kit:mode' as const, value: 'c' },
      { type: 'option' as const, id: 'kit:name' as const, value: 'rex' },
      ...randomActions(20, 4),
    ];
    const rec = recordGame(
      MODS,
      {
        // (seed 6 until m35 step 1, whose new object rows move the stream: its random walk then
        // asks to step onto a known trap; of seeds 1..20 every other passes)
        seed: 7,
        width: 80,
        height: 21,
        options: { 'kit:pet': 'dog', 'kit:flag': false, 'kit:limit': 99, 'nh:gone': 1 },
      },
      actions,
    );
    expect(rec.options).toEqual({ 'kit:pet': 'dog' });
    const out = runReplay(MODS, rec);
    expect(out.hash).toBe(rec.hash);
    expect(out.state.options).toEqual({ 'kit:mode': 'c', 'kit:name': 'rex', 'kit:pet': 'dog' });
    // without the new-game options the game differs
    const { options: _o, ...bare } = rec;
    expect(runReplay(MODS, bare).hash).not.toBe(rec.hash);
  });

  test('a scenario starts with its options; an option reaches game logic; setting takes no time', () => {
    runScenario(
      MODS,
      (s) => {
        s.check((state, query) => {
          expect(state.options).toEqual({ 'kit:flag': true });
          expect(query.options().find((o) => o.id === 'kit:flag')?.value).toBe(true);
        });
        s.act({ type: 'mod', action: 'kit:echo' });
        s.expectEvent({ type: 'msg', key: 'kit.echo', params: { on: 1 } });
        s.expectTurn(1);
        s.act({ type: 'option', id: 'kit:flag', value: false });
        s.expectTurn(1);
        s.act({ type: 'mod', action: 'kit:echo' });
        s.expectEvent({ type: 'msg', key: 'kit.echo', params: { on: 0 } });
        s.act({ type: 'option', id: 'kit:name', value: 'moe' });
        s.expectEvent({ type: 'msg', key: 'kit.renamed', params: { name: 'moe' } });
        s.check((state) => expect(state.options).toEqual({ 'kit:name': 'moe' }));
      },
      { options: { 'kit:flag': true } },
    );
  });
});
