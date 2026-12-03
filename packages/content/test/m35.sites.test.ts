// m35 step 4: the other Punished sites. A nymph steals the ball (or takes off the chain); a
// polymorph into a fog cloud slips out of the chain; burying the ball tethers her to it (moves
// within the chain's reach, "You are chained to the buried ball.", digging it up or wrenching it
// free chains her again; remove curse and the nymph's #monster); an engulfer takes the ball and
// chain off the map and they come back at her feet when she is expelled; a wand of opening at
// herself unlocks the chain; a scatter shatters it. Outcomes are asserted; the draws that decide
// them (steal()'s rn2(4)) are searched.
// ref: src/steal.c steal(); src/polyself.c polymon(), doremove(); src/dig.c bury_an_obj(),
// buried_ball(), buried_ball_to_punishment(), buried_ball_to_freedom(), unearth_objs();
// src/hack.c trapmove() TT_BURIEDBALL; src/read.c seffect_remove_curse(); src/mhitu.c gulpmu();
// src/zap.c zapyourself() WAN_OPENING, bhito(); src/explode.c scatter()
import { getPlayer, inventoryOf, itemsAt, type Ctx, type DefId, type Entity } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { punished, uball, uchain, HEAVY_IRON_BALL } from '../src/ballstate';
import { buriedBall, punish } from '../src/ball';
import { buryObjs, unearthObjs } from '../src/bury';
import { steal } from '../src/steal';
import { polymon } from '../src/polyself';
import { gulpmu } from '../src/mhitu';
import { expels } from '../src/engulf';
import { scatter } from '../src/scatter';
import { utrap } from '../src/trapstate';
import { domonability } from '../src/monability';
import { buriedAt } from '../src/buriedstate';
import { addMon } from './helpers';
import { defs, levelSetup, plainKit, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;
const ROOM = [
  '...............',
  '...............',
  '......@........',
  '...............',
  '...............',
];

const cx = (s: { ctx: unknown }): Ctx => {
  const c = s.ctx as unknown as Ctx;
  if (!(c as Partial<Ctx>).interrupt) (c as { interrupt: () => void }).interrupt = () => {};
  return c;
};
const at = (e: Entity | null | undefined) => e?.c.pos && { x: e.c.pos.x, y: e.c.pos.y };
const heroAt = (s: S) => {
  const p = getPlayer(s.state).c.pos!;
  return { x: p.x, y: p.y };
};
/** The messages emitted by `fn` (outside an engine step), rendered. */
function said(s: S, fn: () => void): string[] {
  const c = cx(s);
  const out: string[] = [];
  const emit = c.emit.bind(c);
  (c as { emit: Ctx['emit'] }).emit = (ev) => {
    if (ev.type === 'msg')
      out.push(render({ key: ev.key, ...(ev.params ? { params: ev.params } : {}) }));
    emit(ev);
  };
  try {
    fn();
  } finally {
    (c as { emit: Ctx['emit'] }).emit = emit;
  }
  return out;
}

function setup(seed = 1): S {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  s.step({ type: 'wait' });
  punish(cx(s), null);
  return s;
}

const east = (s: S): string[] => s.text(s.step({ type: 'move', dir: 'e' }));
const west = (s: S): string[] => s.text(s.step({ type: 'move', dir: 'w' }));

describe('theft', () => {
  test('a nymph steals the carried ball: she takes off the chain first', () => {
    const s = setup();
    for (const e of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(e.id)];
    const ball = uball(s.state)!;
    const chain = uchain(s.state)!;
    s.mod('nh:pickup');
    expect(ball.c.item?.carriedBy).toBe(s.state.playerId);
    const nymph = addMon(s.state, 'nh:water_nymph', s.here.x + 1, s.here.y);
    const t = said(s, () => steal(cx(s), s.state.entities[String(nymph)]!));
    expect(t[0]).toMatch(/takes off the iron chain \(attached to you\)\.$/);
    expect(t).toContain('She stole a heavy iron ball.');
    expect(punished(s.state)).toBe(false);
    expect(s.state.entities[String(chain.id)]).toBeUndefined();
    expect(ball.c.item?.carriedBy).toBe(nymph);
  });

  test('with nothing to steal a nymph takes off the chain 3 times in 4', () => {
    let freed = 0;
    let kept = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = setup(seed);
      for (const e of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(e.id)];
      const ball = uball(s.state)!;
      const nymph = addMon(s.state, 'nh:water_nymph', s.here.x + 1, s.here.y);
      const t = said(s, () => steal(cx(s), s.state.entities[String(nymph)]!));
      if (punished(s.state)) {
        kept++;
        expect(t.join(' ')).toMatch(/nothing to steal/);
      } else {
        freed++;
        expect(t[0]).toMatch(/takes off the iron chain/);
        // the ball stays on the floor, unattached
        expect(at(ball)).toEqual({ x: s.here.x, y: s.here.y });
      }
    }
    expect(freed).toBeGreaterThan(0);
    expect(kept).toBeGreaterThan(0);
  });
});

describe('polymorph', () => {
  test('a fog cloud slips out of the iron chain', () => {
    const s = setup();
    const ball = uball(s.state)!;
    const t = said(s, () => polymon(cx(s), 'nh:fog_cloud' as DefId, false));
    expect(t).toContain('You slip out of the iron chain.');
    expect(punished(s.state)).toBe(false);
    expect(at(s.state.entities[String(ball.id)])).toEqual({ x: s.here.x, y: s.here.y });
  });

  test("a nymph's #monster unlocks the chain", () => {
    const s = setup();
    polymon(cx(s), 'nh:water_nymph' as DefId, false);
    expect(domonability(cx(s))).toBeGreaterThan(0);
    expect(punished(s.state)).toBe(false);
  });
});

describe('the buried ball', () => {
  /** Buries her ball where it lies: she is tethered to it. */
  function bury(s: S): Entity {
    const ball = uball(s.state)!;
    const t = said(s, () => buryObjs(cx(s), s.here.x, s.here.y));
    expect(t).toContain('The iron ball gets buried!');
    return ball;
  }

  test('burying the ball tethers her; she moves within reach only', () => {
    const s = setup();
    const ball = bury(s);
    expect(punished(s.state)).toBe(false);
    expect(utrap(cx(s))?.type).toBe('buriedball');
    expect(buriedAt(s.state, s.here.level, s.here.x, s.here.y).map((e) => e.id)).toContain(ball.id);
    expect(buriedBall(cx(s))?.ball.id).toBe(ball.id);
    // no chain on the map
    const here = itemsAt(defs, s.state, s.here.level, s.here.x, s.here.y);
    expect(here).toHaveLength(0);
    expect(east(s)).toContain("You move within the chain's reach.");
    expect(heroAt(s)).toEqual({ x: s.here.x + 1, y: s.here.y });
    expect(east(s)).toContain('You are chained to the buried ball.');
    expect(heroAt(s)).toEqual({ x: s.here.x + 1, y: s.here.y });
    west(s);
    expect(heroAt(s)).toEqual({ x: s.here.x, y: s.here.y });
  });

  test('she wrenches the ball free in the end: it is hers again', () => {
    const s = setup();
    const ball = bury(s);
    east(s);
    let t: string[] = [];
    for (let i = 0; i < 80 && utrap(cx(s)); i++) t = east(s);
    expect(t).toContain('You finally wrench the ball free.');
    expect(punished(s.state)).toBe(true);
    expect(uball(s.state)?.id).toBe(ball.id);
    expect(at(uball(s.state))).toEqual(heroAt(s));
    expect(at(uchain(s.state))).toEqual(heroAt(s));
  });

  test('digging the ball up chains her again', () => {
    const s = setup();
    const ball = bury(s);
    unearthObjs(cx(s), s.here.x, s.here.y);
    expect(utrap(cx(s))).toBeNull();
    expect(punished(s.state)).toBe(true);
    expect(uball(s.state)?.id).toBe(ball.id);
    expect(at(uchain(s.state))).toEqual(heroAt(s));
  });

  test('remove curse frees her: "The clasp on your leg vanishes."', () => {
    const s = setup();
    const ball = bury(s);
    const t = s.text(s.mod('nh:read', { item: s.carry('nh:scroll_of_remove_curse') }));
    expect(t).toContain('The clasp on your leg vanishes.');
    expect(utrap(cx(s))).toBeNull();
    expect(punished(s.state)).toBe(false);
    // unburied where it was, attached to nothing
    expect(at(s.state.entities[String(ball.id)])).toEqual({ x: s.here.x, y: s.here.y });
  });

  test('a nymph form: "The ball and chain are buried firmly in the floor."', () => {
    const s = setup();
    bury(s);
    polymon(cx(s), 'nh:water_nymph' as DefId, false);
    const t = said(s, () => domonability(cx(s)));
    expect(t).toContain('The ball and chain are buried firmly in the floor.');
    expect(utrap(cx(s))?.type).toBe('buriedball');
  });
});

describe('engulfing', () => {
  test('swallowed, the ball and chain leave the map; expelled, they are at her feet', () => {
    const s = setup();
    const ball = uball(s.state)!;
    const chain = uchain(s.state)!;
    const id = addMon(s.state, 'nh:fog_cloud', s.here.x + 1, s.here.y);
    const mon = s.state.entities[String(id)]!;
    const atk = defs.monster('nh:fog_cloud' as DefId).attacks.find((a) => a.at === 'engulf')!;
    getPlayer(s.state).c.hp = { cur: 200, max: 200 };
    gulpmu(cx(s), mon, atk);
    expect(chain.c.pos).toBeUndefined();
    expect(ball.c.pos).toBeUndefined();
    expect(punished(s.state)).toBe(true);
    expels(cx(s), mon, false);
    const h = heroAt(s);
    expect(at(chain)).toEqual(h);
    expect(at(ball)).toEqual(h);
  });
});

describe('zaps and blasts', () => {
  test('a wand of opening at herself unlocks the chain', () => {
    const s = setup();
    const wand = s.carry('nh:wand_of_opening');
    const it = s.state.entities[String(wand)]?.c.item;
    if (it) it.spe = 5;
    const r = s.mod('nh:zap', { item: wand });
    const p = s.state.pendingPrompt?.prompt;
    if (p) s.step({ type: 'answer', promptId: p.id, value: 'self' });
    else void r;
    expect(punished(s.state)).toBe(false);
  });

  test('a scatter at the ball and chain: "The chain shatters!"', () => {
    const s = setup();
    const ball = uball(s.state)!;
    const t = said(s, () => scatter(cx(s), s.here.x, s.here.y, 1, {}));
    expect(t).toContain('The chain shatters!');
    expect(punished(s.state)).toBe(false);
    expect(s.state.entities[String(ball.id)]?.def).toBe(HEAVY_IRON_BALL);
  });
});
