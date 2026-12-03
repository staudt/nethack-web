// m33 step 8: #turn. ref: src/pray.c doturn(), maybe_turn_mon_iter()
import { getPlayer, type DefId, type GameState, type StepResult } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { P, isFleeing, setItimeout, setU, uState } from '../src/index';
import { A_CHAOTIC, A_LAWFUL } from '../src/aligntyp';
import { conductOf } from '../src/conduct';
import { forceLearnSpell } from '../src/spell';
import { pwOf, setPw } from '../src/uenergy';
import { addMon, playAs, setup } from './helpers';
import { render } from './itemHelpers';

const ROOM = ['-----------', '|.........|', '|.@.......|', '|.........|', '-----------'];
type Setup = ReturnType<typeof setup>;

const texts = (rs: StepResult[]): string[] =>
  rs.flatMap((r) => r.events).flatMap((e) => (e.type === 'msg' ? [render(e as never)] : []));

const turnUndead = (s: Setup): StepResult =>
  s.engine.step(s.state, { type: 'mod', action: 'nh:turn' as DefId });

const offered = (s: Setup): boolean =>
  s.engine
    .query(s.state)
    .actionsFor({ kind: 'self' })
    .some((o) => o.action.type === 'mod' && o.action.action === 'nh:turn');

const hero = (state: GameState) => getPlayer(state);
const setLevel = (s: Setup, lvl: number): void => {
  hero(s.state).c.experience!.level = lvl;
};

/** A hero of `role` and `align` at experience level `lvl`, next to a pinned kobold zombie. */
function withZombie(role: 'priest' | 'knight', align: number, lvl: number) {
  const s = setup(ROOM);
  playAs(s.state, role);
  setU({ state: s.state }, { alignType: align as never });
  setLevel(s, lvl);
  // mr 0: resist() never succeeds against it, whatever the seed
  const z = addMon(s.state, 'nh:kobold_zombie', 4, 2, { asleep: true });
  s.state.entities[String(z)]!.c.actor!.speed = 0;
  return { s, z };
}

describe('#turn', () => {
  test('a Valkyrie without the spell is not offered it; typed, it refuses at no cost', () => {
    const s = setup(ROOM);
    expect(offered(s)).toBe(false);
    const turn = s.state.turn;
    const t = texts([turnUndead(s)]);
    expect(t).toContain("You don't know how to turn undead!");
    expect(s.state.turn).toBe(turn);
    expect(conductOf(s.state, 'gnostic')).toBe(0);
  });

  test('a spell knower is offered it, and it casts the spell', () => {
    const s = setup(ROOM);
    forceLearnSpell({ state: s.state }, 'nh:spellbook_of_turn_undead' as DefId);
    setPw({ state: s.state }, { uen: 100, uenmax: 100, uenpeak: 100 });
    expect(offered(s)).toBe(true);
    const t = texts([turnUndead(s)]);
    // spelleffects(): the energy is spent (half of it on a failure, which a Valkyrie may meet)
    expect(t).not.toContain("You don't know how to turn undead!");
    expect(pwOf(s.state).uen).toBeLessThan(100);
    expect(conductOf(s.state, 'gnostic')).toBe(0);
  });

  test('a low-level Priest makes the undead flee, breaks atheism and is helpless a while', () => {
    const { s, z } = withZombie('priest', A_LAWFUL, 1);
    expect(offered(s)).toBe(true);
    const t0 = s.state.turn;
    const t = texts([turnUndead(s)]);
    expect(t.some((m) => /^Calling upon .+, you chant an arcane formula\.$/.test(m))).toBe(true);
    const mon = s.state.entities[String(z)];
    expect(mon?.c.monster?.asleep).toBe(false);
    expect(isFleeing({ state: s.state }, z)).toBe(true);
    expect(conductOf(s.state, 'gnostic')).toBe(1);
    // the move and nomul(-(5 - (1 - 1) / 6)): five more, then "You can move again."
    expect(s.state.turn - t0).toBe(6);
    expect(t).toContain('You can move again.');
  });

  test('at level 6 a lawful Knight destroys a zombie; a chaotic one pacifies it', () => {
    const k = withZombie('knight', A_LAWFUL, 6);
    expect(offered(k.s)).toBe(true);
    turnUndead(k.s);
    expect(k.s.state.entities[String(k.z)]?.c.monster).toBeUndefined();

    const c = withZombie('priest', A_CHAOTIC, 6);
    turnUndead(c.s);
    expect(c.s.state.entities[String(c.z)]?.c.monster?.peaceful).toBe(true);
  });

  test('a mummy needs level 8: at 6 it is never destroyed, only scared', () => {
    // mr 20: it resists sometimes, so try seeds until both cases are seen
    let fled = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = setup(ROOM, seed);
      playAs(s.state, 'priest');
      setU({ state: s.state }, { alignType: A_LAWFUL as never });
      setLevel(s, 6);
      const m = addMon(s.state, 'nh:kobold_mummy', 4, 2);
      s.state.entities[String(m)]!.c.actor!.speed = 0;
      turnUndead(s);
      expect(s.state.entities[String(m)]?.c.monster).toBeDefined();
      if (isFleeing({ state: s.state }, m)) fled++;
    }
    expect(fled).toBeGreaterThan(0);
  });

  test('confused, the voice falters: the undead wake and do not flee', () => {
    const { s, z } = withZombie('priest', A_LAWFUL, 6);
    setItimeout(s.state, hero(s.state), P.CONFUSION, 20);
    const t = texts([turnUndead(s)]);
    expect(t).toContain('Unfortunately, your voice falters.');
    const mon = s.state.entities[String(z)];
    expect(mon?.c.monster?.asleep).toBe(false);
    expect(isFleeing({ state: s.state }, z)).toBe(false);
  });

  test('strangled, she cannot call; only the first (conduct-breaking) try takes a move', () => {
    const { s, z } = withZombie('priest', A_LAWFUL, 6);
    setItimeout(s.state, hero(s.state), P.STRANGLED, 5);
    const t0 = s.state.turn;
    const t = texts([turnUndead(s)]);
    expect(
      t.some((m) => /^You are not able to call upon .+ to turn aside evilness\.$/.test(m)),
    ).toBe(true);
    expect(s.state.turn).toBeGreaterThan(t0);
    const t1 = s.state.turn;
    turnUndead(s);
    expect(s.state.turn).toBe(t1);
    expect(conductOf(s.state, 'gnostic')).toBe(2);
    expect(s.state.entities[String(z)]?.c.monster).toBeDefined();
  });

  test('an angry god ignores her and the level wakes up', () => {
    const { s, z } = withZombie('knight', A_LAWFUL, 6);
    setU({ state: s.state }, { ugangr: 7 });
    const t = texts([turnUndead(s)]);
    expect(t.some((m) => /^For some reason, .+ seems to ignore you\.$/.test(m))).toBe(true);
    const mon = s.state.entities[String(z)];
    expect(mon?.c.monster?.asleep).toBe(false); // aggravate()
    expect(isFleeing({ state: s.state }, z)).toBe(false);
    expect(uState(s.state).ugangr).toBe(7);
  });

  test('walls stop it, and the living are not affected', () => {
    const s = setup(['-----------', '|.@...|...|', '|.....|...|', '-----------']);
    playAs(s.state, 'priest');
    setLevel(s, 6);
    const behind = addMon(s.state, 'nh:kobold_zombie', 8, 1, { asleep: true });
    const living = addMon(s.state, 'nh:jackal', 4, 2, { asleep: true });
    for (const id of [behind, living]) s.state.entities[String(id)]!.c.actor!.speed = 0;
    turnUndead(s);
    expect(s.state.entities[String(behind)]?.c.monster?.asleep).toBe(true);
    expect(s.state.entities[String(living)]?.c.monster?.asleep).toBe(true);
    expect(isFleeing({ state: s.state }, living)).toBe(false);
  });
});
