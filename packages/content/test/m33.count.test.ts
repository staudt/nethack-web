// m33 step 7: counted commands (core's `count`, C's multi), the `m` prefix (`nh:movem`) and
// safe_wait. Outcomes on a lit strip of floor with pinned monsters: a counted search runs its
// turns or stops for a hostile, a counted walk walks, safe_wait refuses a plain wait next to a
// hostile and "Wait anyway" waits, the `m` move bumps a peaceful monster.
// ref: src/cmd.c parse(), rhack(), set_occupation(), timed_occupation(), do_reqmenu();
// src/allmain.c moveloop_core(), interrupt_multi(), regen_hp(); src/do.c donull(),
// cmd_safety_prevention(); src/detect.c dosearch(); src/monmove.c dochugw(); src/hack.c
// domove_bump_mon(); src/pickup.c pickup()
import {
  getPlayer,
  inventoryOf,
  type DefId,
  type EntityId,
  type Json,
  type PlayerAction,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { OPT } from '../src/opt';
import { P } from '../src/props';
import { addMon } from './helpers';
import { engine, levelSetup } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

/** The strip: the hero at 0,0, with options set. */
function strip(opts: Record<string, Json> = {}, rows = ['@...............']): S {
  const s = levelSetup(rows);
  for (const [id, value] of Object.entries(opts))
    s.step({ type: 'option', id: id as DefId, value });
  return s;
}

const count = (n: number, action: PlayerAction): PlayerAction => ({ type: 'count', n, action });
const SEARCH: PlayerAction = { type: 'search' };
const WAIT: PlayerAction = { type: 'wait' };
const heroX = (s: S): number => getPlayer(s.state).c.pos?.x ?? -1;
const searches = (r: StepResult): number => r.events.filter((e) => e.type === 'searched').length;

/** A hostile jackal at x,0 that cannot move (pinned: speed 0, awake). */
function pinned(s: S, x: number, o: { peaceful?: boolean } = {}): EntityId {
  const id = addMon(s.state, 'nh:jackal', x, 0, o);
  const a = s.state.entities[String(id)]?.c.actor;
  if (a) a.speed = 0;
  return id;
}

const selfOffers = (s: S): string[] =>
  engine
    .query(s.state)
    .actionsFor({ kind: 'self' })
    .flatMap((o) => (o.action.type === 'mod' ? [o.action.action] : []));

describe('counted commands', () => {
  test('a count of 20 searches 20 turns on a quiet strip', () => {
    const s = strip();
    const t0 = s.state.turn;
    const r = s.step(count(20, SEARCH));
    expect(searches(r)).toBe(20);
    expect(s.state.turn).toBe(t0 + 20);
    expect(s.state.occupation).toBeNull();
  });

  test('a hostile coming into view stops a counted search ("You stop searching.")', () => {
    const s = strip({}, ['@..........................']);
    addMon(s.state, 'nh:jackal', 26, 0); // awake, out of reach (distance 26 > BOLT_LIM + 1)
    const t0 = s.state.turn;
    const r = s.step(count(50, SEARCH));
    expect(s.msgKeys(r)).toContain('occupation.stop_search');
    expect(s.state.turn - t0).toBeLessThan(50);
    expect(s.state.occupation).toBeNull();
  });

  test('a counted search next to a hostile is not refused; it stops after the second', () => {
    const s = strip();
    pinned(s, 1);
    const t0 = s.state.turn;
    const r = s.step(count(10, SEARCH));
    expect(s.msgKeys(r)).not.toContain('safewait.monster_search');
    // C: the first search comes from rhack(), the second from the occupation, then
    // monster_nearby() stops it
    expect(searches(r)).toBe(2);
    expect(s.state.turn).toBe(t0 + 2);
    expect(s.msgKeys(r)).toContain('occupation.stop_search');
  });

  test('a counted wait stops when she is healed ("You are in full health.")', () => {
    const s = strip();
    const h = getPlayer(s.state);
    h.c.hp = { cur: 499, max: 500 };
    const t0 = s.state.turn;
    const r = s.step(count(500, WAIT));
    expect(s.msgKeys(r)).toContain('multi.full_health');
    expect(h.c.hp.cur).toBe(500);
    expect(s.state.turn - t0).toBeLessThan(500);
    // healed without a count: no message
    h.c.hp = { cur: 499, max: 500 };
    const keys: string[] = [];
    for (let i = 0; i < 200 && h.c.hp.cur < 500; i++) keys.push(...s.msgKeys(s.step(WAIT)));
    expect(h.c.hp.cur).toBe(500);
    expect(keys).not.toContain('multi.full_health');
  });

  test('a count of 5 walks 5 squares', () => {
    const s = strip();
    const t0 = s.state.turn;
    s.step(count(5, { type: 'move', dir: 'e' }));
    expect(heroX(s)).toBe(5);
    expect(s.state.turn).toBe(t0 + 5);
  });

  test('a counted walk picks nothing up on the way, only where it ends (multi && !run)', () => {
    const s = strip({ [OPT.autopickup]: true });
    const on = s.give('nh:gold_piece', { at: { level: 'dlvl1', x: 2, y: 0 }, quantity: 3 });
    const end = s.give('nh:apple', { at: { level: 'dlvl1', x: 3, y: 0 } });
    s.step(count(3, { type: 'move', dir: 'e' }));
    expect(heroX(s)).toBe(3);
    const mine = inventoryOf(s.state, s.state.playerId).map((o) => o.id);
    expect(mine).not.toContain(on);
    expect(s.state.entities[String(on)]?.c.pos).toMatchObject({ x: 2, y: 0 });
    expect(mine).toContain(end);
  });
});

describe('safe_wait', () => {
  test('waiting next to a hostile is refused and takes no time; "Wait anyway" waits', () => {
    const s = strip();
    pinned(s, 1);
    const t0 = s.state.turn;
    const r = s.step(WAIT);
    expect(s.text(r)).toEqual(['Are you waiting to get hit?']);
    expect(s.state.turn).toBe(t0);
    const r2 = s.step(SEARCH);
    expect(s.text(r2)).toEqual(['You already found a monster.']);
    expect(searches(r2)).toBe(0);
    expect(s.state.turn).toBe(t0);
    expect(selfOffers(s)).toEqual(expect.arrayContaining(['nh:waitanyway', 'nh:searchanyway']));
    s.mod('nh:waitanyway');
    expect(s.state.turn).toBe(t0 + 1);
    expect(searches(s.mod('nh:searchanyway'))).toBe(1);
    expect(s.state.turn).toBe(t0 + 2);
  });

  test('not refused with no hostile near, next to a peaceful one, or with safe_wait off', () => {
    const quiet = strip();
    const t0 = quiet.state.turn;
    quiet.step(WAIT);
    expect(quiet.state.turn).toBe(t0 + 1);
    expect(selfOffers(quiet)).not.toContain('nh:waitanyway');
    const peace = strip();
    pinned(peace, 1, { peaceful: true });
    const t1 = peace.state.turn;
    peace.step(WAIT);
    expect(peace.state.turn).toBe(t1 + 1);
    const off = strip({ [OPT.safeWait]: false });
    pinned(off, 1);
    const t2 = off.state.turn;
    off.step(WAIT);
    expect(off.state.turn).toBe(t2 + 1);
    expect(selfOffers(off)).not.toContain('nh:waitanyway');
  });

  test('a deadly property refuses it: "Waiting doesn\'t feel like a good idea right now."', () => {
    const s = strip();
    const h = getPlayer(s.state);
    h.c.props = { ...(h.c.props ?? {}), [P.STRANGLED]: { timeout: 5 } } as never;
    const t0 = s.state.turn;
    expect(s.text(s.step(WAIT))).toEqual(["Waiting doesn't feel like a good idea right now."]);
    expect(s.text(s.step(SEARCH))).toEqual(["Searching doesn't feel like a good idea right now."]);
    expect(s.state.turn).toBe(t0);
  });
});

describe('the m prefix (nh:movem)', () => {
  const cellOffers = (s: S, x: number) =>
    engine.query(s.state).actionsFor({ kind: 'cell', pos: { x, y: 0 } });

  test('"Move into the jackal" bumps a peaceful monster: "Pardon me", no swap, no attack', () => {
    const s = strip();
    const j = pinned(s, 1, { peaceful: true });
    const o = cellOffers(s, 1).find((x) => x.labelKey === 'action.nh:movem');
    expect(o?.action).toEqual({ type: 'mod', action: 'nh:movem', args: { dir: 'e' } });
    const t0 = s.state.turn;
    const r = s.step(o!.action);
    expect(s.text(r)).toEqual(['Pardon me, jackal.']);
    expect(heroX(s)).toBe(0);
    expect(s.state.turn).toBe(t0 + 1);
    expect(s.state.entities[String(j)]?.c.hp?.cur).toBe(5);
    expect(s.state.entities[String(j)]?.c.monster?.peaceful).toBe(true);
  });

  test('not offered for a hostile one or an empty square', () => {
    const s = strip();
    pinned(s, 1);
    expect(cellOffers(s, 1).some((x) => x.labelKey === 'action.nh:movem')).toBe(false);
    const e = strip();
    expect(
      cellOffers(e, 1).some((x) => x.action.type === 'mod' && x.action.action === 'nh:movem'),
    ).toBe(false);
  });

  test('"Step there without picking up" over objects while autopickup is on', () => {
    const off = strip();
    off.give('nh:dagger', { at: { level: 'dlvl1', x: 1, y: 0 } });
    off.step(WAIT); // she sees it
    expect(cellOffers(off, 1).some((x) => x.labelKey === 'action.nh:movem.nopick')).toBe(false);
    const s = strip({ [OPT.autopickup]: true });
    const d = s.give('nh:dagger', { at: { level: 'dlvl1', x: 1, y: 0 } });
    s.step(WAIT);
    const o = cellOffers(s, 1).find((x) => x.labelKey === 'action.nh:movem.nopick');
    expect(o).toBeDefined();
    s.step(o!.action);
    expect(heroX(s)).toBe(1);
    expect(s.state.entities[String(d)]?.c.item?.carriedBy ?? null).toBeNull();
  });
});
