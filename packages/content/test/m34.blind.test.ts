// m34 step 3: monster blindness at C's sites and the mind flayer's psychic blast. A camera flash
// blinds a monster for rnd(1 + 50 / dist2) turns (for good at point blank) and it sees again
// after the count; a lightning ray of 3+ dice blinds; a blind carnivore takes a carrot as food;
// probing says "blind"; a mind flayer's wave locks on to a telepathic hero and to monsters of
// the other side, and soothes from a peaceful one. Monsters are pinned (paralysed); outcomes are
// asserted. ref: src/uhitm.c flash_hits_mon(); src/zap.c zhitm(); src/dog.c dogfood();
// src/insight.c mstatusline(); src/monmove.c mind_blast(), dochug()
import {
  createEngine,
  getPlayer,
  inventoryOf,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { zhitm } from '../src/buzz';
import { DOGFOOD, MANFOOD, dogfood, initedog } from '../src/dog';
import { mksobj } from '../src/items';
import { mindBlast } from '../src/mindblast';
import { mblinded, mcansee, paralyzeMonst, setMblinded } from '../src/mstate';
import { P, makeBlinded, setIntrinsic } from '../src/props';
import { flashHitsMon, probeMonster } from '../src/zap';
import { addMon } from './helpers';
import { itemOf, levelSetup, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'bl',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'bl:run',
      labelKey: 'bl',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const eng = createEngine([vanillaMod, probeMod]);
const defs = eng.registry;
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return textsOf(eng.step(state, { type: 'mod', action: 'bl:run' as DefId }).events);
}

type S = ReturnType<typeof levelSetup>;
const ROOM = [
  '...............',
  '...............',
  '.......@.......',
  '...............',
  '...............',
];
/** A lit room with the hero at (7, 2), no monsters and an empty pack. */
function make(seed = 1): S {
  const s = levelSetup(ROOM, seed);
  for (const e of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(e.id)];
  return s;
}
const ent = (s: S, id: EntityId): Entity => s.state.entities[String(id)]!;
/** A monster that cannot move (paralysed) at (x, y) with `hp` hit points. */
function pinned(
  s: S,
  def: string,
  x: number,
  y: number,
  o: { tame?: boolean; peaceful?: boolean; hp?: number } = {},
): EntityId {
  const id = addMon(s.state, def, x, y, { peaceful: o.peaceful ?? false });
  const hp = o.hp ?? 100;
  ent(s, id).c.hp = { cur: hp, max: hp };
  run(s.state, (ctx) => {
    paralyzeMonst(ctx, id, 1000);
    if (o.tame) {
      ent(s, id).c.monster!.tame = 10;
      initedog(ctx, id, true);
    }
  });
  return id;
}
const waitAnyway = (s: S): string[] => s.text(s.mod('nh:waitanyway'));
function applyDir(s: S, tool: EntityId, dir: string): string[] {
  const first = s.text(s.mod('nh:apply', { item: tool }));
  const p = s.state.pendingPrompt?.prompt;
  if (!p) return first;
  return [...first, ...s.text(s.step({ type: 'answer', promptId: p.id, value: dir as never }))];
}
function camera(s: S): EntityId {
  const e = s.carry('nh:expensive_camera');
  const it = itemOf(s.state, e);
  it.buc = 'uncursed';
  it.spe = 10;
  return e;
}

describe('a camera flash blinds', () => {
  test('a jackal three squares away is blinded for a few turns, then sees again', () => {
    const s = make();
    const j = pinned(s, 'nh:jackal', 10, 2); // dist2 9: rnd(1 + 50 / 9) turns, no fleeing
    // the flash itself (the camera's use takes the turn, whose countdown may end a 1-turn blindness)
    const out = run(s.state, (ctx) => flashHitsMon(ctx, ent(s, j)));
    expect(out).toContain('The jackal is blinded by the flash!');
    expect(mcansee({ state: s.state }, j)).toBe(false);
    const n = mblinded({ state: s.state }, j);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(6);
    // probing tells it is blind
    expect(run(s.state, (ctx) => probeMonster(ctx, ent(s, j))).join(' ')).toContain(', blind');
    for (let i = 0; i < 7; i++) waitAnyway(s);
    expect(mcansee({ state: s.state }, j)).toBe(true);
    expect(run(s.state, (ctx) => probeMonster(ctx, ent(s, j))).join(' ')).not.toContain(', blind');
  });

  test('at point blank it is blinded for good; flashing a blind one only lights it', () => {
    const s = make();
    const cam = camera(s);
    const j = pinned(s, 'nh:jackal', 8, 2);
    applyDir(s, cam, 'e');
    expect(mcansee({ state: s.state }, j)).toBe(false);
    expect(mblinded({ state: s.state }, j)).toBe(0); // 0 turns: permanent
    for (let i = 0; i < 30; i++) waitAnyway(s);
    expect(mcansee({ state: s.state }, j)).toBe(false);
    // resists_blnd(): already blind
    expect(applyDir(s, cam, 'e')).toContain('The flash of light shines on the jackal.');
  });
});

describe('lightning blinds', () => {
  test('a ray of three or more dice blinds the monster it hits, two dice do not', () => {
    const s = make();
    const a = pinned(s, 'nh:jackal', 10, 2, { hp: 500 });
    const b = pinned(s, 'nh:jackal', 4, 2, { hp: 500 });
    run(s.state, (ctx) => {
      zhitm(ctx, ent(s, a), 'lightning', 6, false, true);
      zhitm(ctx, ent(s, b), 'lightning', 2, false, true);
    });
    expect(mcansee({ state: s.state }, a)).toBe(false);
    const n = mblinded({ state: s.state }, a);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(n).toBeLessThanOrEqual(50);
    expect(mcansee({ state: s.state }, b)).toBe(true);
  });
});

describe('a blind pet', () => {
  test('a temporarily blind carnivore takes a carrot as food', () => {
    const s = make();
    const k = pinned(s, 'nh:kitten', 8, 2, { tame: true });
    const carrot = mksobj(s.ctx, defs.object('nh:carrot' as DefId), {
      init: false,
      at: { level: 'dlvl1', x: 9, y: 2 },
    });
    const df = (): number => dogfood({ state: s.state, defs }, ent(s, k), ent(s, carrot));
    expect(df()).toBe(MANFOOD);
    setMblinded(s.ctx as unknown as Ctx, k, 20);
    expect(df()).toBe(DOGFOOD);
  });
});

describe("the mind flayer's psychic blast", () => {
  test('it locks on to a telepathic blind hero and to a monster of the other side', () => {
    const s = make();
    const f = pinned(s, 'nh:mind_flayer', 11, 2);
    // a peaceful floating eye, telepathic and temporarily blind: always locked on to
    const eye = pinned(s, 'nh:floating_eye', 3, 2, { peaceful: true, hp: 200 });
    run(s.state, (ctx) => {
      setIntrinsic(getPlayer(s.state), P.TELEPAT, true);
      makeBlinded(ctx, 50, false);
      setMblinded(ctx, eye, 10);
    });
    const hp = getPlayer(s.state).c.hp!.cur;
    const out = run(s.state, (ctx) => mindBlast(ctx, ent(s, f)));
    expect(out).toContain('A wave of psychic energy pours over you!');
    expect(out).toContain('It locks on to your telepathy!');
    const lost = hp - getPlayer(s.state).c.hp!.cur;
    expect(lost).toBeGreaterThanOrEqual(1);
    expect(lost).toBeLessThanOrEqual(15);
    expect(ent(s, eye).c.hp!.cur).toBeLessThan(200);
    expect(ent(s, eye).c.hp!.cur).toBeGreaterThanOrEqual(185);
  });

  test('far away she senses only a faint wave', () => {
    const s = levelSetup(['@.........................'], 1);
    for (const e of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(e.id)];
    const f = pinned(s, 'nh:mind_flayer', 20, 0);
    const hp = getPlayer(s.state).c.hp!.cur;
    const out = run(s.state, (ctx) => mindBlast(ctx, ent(s, f)));
    expect(out).toContain('You sense a faint wave of psychic energy.');
    expect(out).not.toContain('A wave of psychic energy pours over you!');
    expect(getPlayer(s.state).c.hp!.cur).toBe(hp);
  });

  test('a peaceful mind flayer next to her blasts now and then: it feels quite soothing', () => {
    const s = make();
    const f = addMon(s.state, 'nh:mind_flayer', 9, 2, { peaceful: true });
    ent(s, f).c.hp = { cur: 100, max: 100 };
    const hp = getPlayer(s.state).c.hp!.cur;
    const seen: string[] = [];
    for (let i = 0; i < 200 && !seen.includes('It feels quite soothing.'); i++)
      seen.push(...waitAnyway(s));
    expect(seen).toContain('A wave of psychic energy pours over you!');
    expect(seen).toContain('It feels quite soothing.');
    expect(getPlayer(s.state).c.hp!.cur).toBe(hp);
  });
});
