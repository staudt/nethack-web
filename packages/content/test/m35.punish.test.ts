// m35 step 2: punishment. The scroll of punishment chains her (the ball and chain at her feet,
// the chain on top), a second one makes the ball heavier, an amorphous or whirly form lets them
// fall away; an angry god's case 6 punishes; prayer (TROUBLE_PUNISHED) and remove curse free her;
// she cannot pick up the chain; the ball and chain go with her down the stairs (step 3: a
// carried ball is let go of unless welded); a bones level
// keeps no record; enlightenment and far look say "chained to a heavy iron ball". Seeds are
// searched for angrygods()'s roll; outcomes are asserted.
// ref: src/read.c punish(), unpunish(), seffect_punishment(), seffect_remove_curse(); src/ball.c
// placebc(), unplacebc(), bc_order(); src/pray.c in_trouble(), fix_worst_trouble(), angrygods();
// src/do.c goto_level(); src/bones.c savebones(); src/insight.c; src/pager.c self_lookat()
import {
  getLevel,
  getPlayer,
  inventoryOf,
  itemsAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameState,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { setU, uState } from '../src/index';
import {
  bcOrder,
  bcUnplaced,
  punished,
  uball,
  uchain,
  HEAVY_IRON_BALL,
  IRON_CHAIN,
} from '../src/ballstate';
import { placebc, punish, unplacebc } from '../src/ball';
import { weight, mksobj } from '../src/items';
import { angrygods, inTrouble } from '../src/pray';
import { savebones } from '../src/bones';
import { statusEnlightenment } from '../src/enlightenment';
import { selfLookat } from '../src/lookat';
import { polymon } from '../src/polyself';
import { monWouldTakeItem } from '../src/mongear';
import { P, setItimeout } from '../src/props';
import { addMon } from './helpers';
import { ctxFor, defs, engine, levelSetup, plainKit, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;
const ROOM = ['.........', '.........', '....@....', '.........', '.........'];

const cx = (s: { ctx: unknown }): Ctx => s.ctx as unknown as Ctx;
const ent = (s: { state: GameState }, id: EntityId): Entity | undefined =>
  s.state.entities[String(id)];
const name = (s: GameState, e: Entity): string => render(defs.itemName(s, e) as never);

function setup(seed = 1): S {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  setU(s.ctx, { ublesscnt: 0, alignRecord: 5, luck: 0, ugangr: 0 });
  s.step({ type: 'wait' });
  return s;
}

/** Reads a carried scroll of punishment of `buc`: the rendered messages. */
function readScroll(s: S, buc: 'blessed' | 'uncursed' | 'cursed' = 'uncursed'): string[] {
  const id = s.carry('nh:scroll_of_punishment');
  const it = ent(s, id)?.c.item;
  if (it) it.buc = buc;
  return s.text(s.mod('nh:read', { item: id }));
}

const at = (e: Entity | null | undefined) => e?.c.pos && { x: e.c.pos.x, y: e.c.pos.y };

describe('punish()', () => {
  test('the scroll chains her: ball and chain at her feet, the chain on top', () => {
    const s = setup();
    const t = readScroll(s);
    expect(t).toContain('You are being punished for your misbehavior!');
    expect(punished(s.state)).toBe(true);
    const ball = uball(s.state);
    const chain = uchain(s.state);
    expect(ball?.def).toBe(HEAVY_IRON_BALL);
    expect(chain?.def).toBe(IRON_CHAIN);
    expect(at(ball)).toEqual({ x: s.here.x, y: s.here.y });
    expect(at(chain)).toEqual({ x: s.here.x, y: s.here.y });
    expect(bcOrder(s.state)).toBe('chain');
    expect(name(s.state, chain!)).toMatch(/iron chain \(attached to you\)$/);
    expect(name(s.state, ball!)).toMatch(/heavy iron ball \(chained to you\)$/);
  });

  test('confused or blessed: "You feel guilty." and nothing else', () => {
    const s = setup();
    expect(readScroll(s, 'blessed')).toContain('You feel guilty.');
    expect(punished(s.state)).toBe(false);
    const s2 = setup();
    setItimeout(s2.state, getPlayer(s2.state), P.CONFUSION, 20);
    expect(readScroll(s2)).toContain('You feel guilty.');
    expect(punished(s2.state)).toBe(false);
  });

  test('a second scroll makes the ball heavier: +160, +320 when cursed', () => {
    const s = setup();
    readScroll(s);
    const ball = uball(s.state)!;
    expect(weight(defs, ball, s.state)).toBe(480);
    expect(readScroll(s)).toContain('Your iron ball gets heavier.');
    expect(weight(defs, ball, s.state)).toBe(640);
    readScroll(s, 'cursed');
    expect(weight(defs, ball, s.state)).toBe(960);
    expect(name(s.state, ball)).toMatch(/very heavy iron ball \(chained to you\)$/);
    // still one ball and one chain
    const here = itemsAt(defs, s.state, s.here.level, s.here.x, s.here.y);
    expect(here.filter((e) => e.def === HEAVY_IRON_BALL)).toHaveLength(1);
    expect(here.filter((e) => e.def === IRON_CHAIN)).toHaveLength(1);
  });

  test('a whirly form: "A ball and chain appears, then falls away." and the ball drops', () => {
    const s = setup();
    polymon(cx(s), 'nh:fog_cloud' as DefId, false);
    const t = readScroll(s);
    expect(t).toContain('A ball and chain appears, then falls away.');
    expect(punished(s.state)).toBe(false);
    const here = itemsAt(defs, s.state, s.here.level, s.here.x, s.here.y);
    expect(here.filter((e) => e.def === HEAVY_IRON_BALL)).toHaveLength(1);
    expect(here.filter((e) => e.def === IRON_CHAIN)).toHaveLength(0);
  });

  test("an angry god's case 6 punishes her", () => {
    let found = 0;
    for (let seed = 1; seed <= 60 && found === 0; seed++) {
      const s = setup(seed);
      setU(s.ctx, { ugangr: 5 }); // maxanger 15: rn2(15) == 6
      // (a god's lightning may kill her: the game would end)
      const ctx = { ...(s.ctx as object), endGame: () => undefined } as unknown as Ctx;
      angrygods(ctx, uState(s.state).alignType);
      if (!punished(s.state)) continue;
      found++;
      expect(at(uchain(s.state))).toEqual({ x: s.here.x, y: s.here.y });
      expect(at(uball(s.state))).toEqual({ x: s.here.x, y: s.here.y });
    }
    expect(found).toBe(1);
  });
});

describe('unpunish()', () => {
  test('praying with only TROUBLE_PUNISHED frees her: "Your chain disappears."', () => {
    let freed = 0;
    for (let seed = 1; seed <= 10 && freed === 0; seed++) {
      const s = setup(seed);
      setU(s.ctx, { alignRecord: 20, luck: 10 }); // pleased(): a minor trouble is fixed
      readScroll(s);
      expect(inTrouble(cx(s))).toBe(-1); // TROUBLE_PUNISHED
      const ball = uball(s.state)!;
      const chain = uchain(s.state)!;
      const ask = s.mod('nh:pray');
      const p = s.state.pendingPrompt?.prompt;
      const t = p
        ? [...s.text(ask), ...s.text(s.step({ type: 'answer', promptId: p.id, value: true }))]
        : s.text(ask);
      if (!t.includes('Your chain disappears.')) continue;
      freed++;
      expect(punished(s.state)).toBe(false);
      expect(ent(s, chain.id)).toBeUndefined();
      // the no longer attached ball persists
      expect(at(ent(s, ball.id))).toEqual({ x: s.here.x, y: s.here.y });
      expect(name(s.state, ent(s, ball.id)!)).not.toMatch(/chained/);
    }
    expect(freed).toBe(1);
  });

  test('remove curse frees her unless confused', () => {
    const s = setup();
    readScroll(s);
    const rc = s.carry('nh:scroll_of_remove_curse');
    setItimeout(s.state, getPlayer(s.state), P.CONFUSION, 20);
    s.mod('nh:read', { item: rc });
    expect(punished(s.state)).toBe(true);
    const s2 = setup();
    readScroll(s2);
    const chain = uchain(s2.state)!;
    s2.mod('nh:read', { item: s2.carry('nh:scroll_of_remove_curse') });
    expect(punished(s2.state)).toBe(false);
    expect(ent(s2, chain.id)).toBeUndefined();
  });
});

describe('the chain', () => {
  test('cannot be picked up; the ball can', () => {
    const s = setup();
    readScroll(s);
    const ball = uball(s.state)!;
    s.mod('nh:pickup');
    expect(ball.c.item?.carriedBy).toBe(s.state.playerId);
    expect(name(s.state, ball)).toMatch(/\(chained to you\)$/);
    // only the chain is left: nothing to pick up is offered
    const offers = engine
      .query(s.state)
      .actionsFor({ kind: 'self' })
      .map((a) => (a.action.type === 'mod' ? a.action.action : a.action.type));
    expect(offers).not.toContain('nh:pickup');
    expect(uchain(s.state)?.c.item?.carriedBy).toBeNull();
  });

  test('monsters would not take the ball or the chain', () => {
    const s = setup();
    readScroll(s);
    const m = addMon(s.state, 'nh:hill_orc', s.here.x + 2, s.here.y);
    const loose = mksobj(cx(s), defs.object(HEAVY_IRON_BALL), {
      init: false,
      at: { level: 'dlvl1', x: s.here.x + 2, y: s.here.y },
    });
    for (const e of [uball(s.state)!, uchain(s.state)!])
      expect(monWouldTakeItem(cx(s), m, e)).toBe(false);
    void loose;
  });
});

describe('between levels', () => {
  function atStairs(seed: number) {
    const { state } = engine.newGame({ seed });
    for (const k of Object.keys(state.entities))
      if (state.entities[k]?.c.monster && Number(k) !== state.playerId) delete state.entities[k];
    const level = getLevel(state);
    const down = level.down!;
    const hero = getPlayer(state);
    hero.c.pos = { level: level.id, x: down.x, y: down.y };
    const ctx = ctxFor(state);
    punish(cx({ ctx }), null);
    return { state, ctx, down };
  }

  test('the ball and chain come down at her feet; a welded ball stays carried', () => {
    for (const carry of [false, true]) {
      const { state, down } = atStairs(3);
      const hero = getPlayer(state);
      if (hero.c.hp) hero.c.hp = { cur: 500, max: 500 }; // the ball drags her down the stairs
      const ball = uball(state)!;
      const chain = uchain(state)!;
      expect(at(chain)).toEqual({ x: down.x, y: down.y });
      if (carry) {
        engine.step(state, { type: 'mod', action: 'nh:pickup' as DefId });
        // wielded and cursed: welded, she cannot let go of it (ballrelease())
        const bit = ball.c.item!;
        for (const e of inventoryOf(state, state.playerId))
          if (e.c.item?.equipped === 'weapon') e.c.item.equipped = null;
        bit.equipped = 'weapon';
        bit.buc = 'cursed';
      }
      expect(ball.c.item?.carriedBy === state.playerId).toBe(carry);
      engine.step(state, { type: 'mod', action: 'nh:down' as DefId });
      expect(state.currentLevel).toBe('dlvl2');
      const h = getPlayer(state).c.pos!;
      expect(state.entities[String(chain.id)]?.c.pos).toEqual({ level: 'dlvl2', x: h.x, y: h.y });
      if (carry) {
        expect(inventoryOf(state, state.playerId).map((e) => e.id)).toContain(ball.id);
      } else {
        expect(state.entities[String(ball.id)]?.c.pos).toEqual({ level: 'dlvl2', x: h.x, y: h.y });
        expect(bcOrder(state)).toBe('chain');
      }
    }
  });

  test('unplacebc() takes them off the map; placebc() puts them back at her feet', () => {
    const s = setup();
    readScroll(s);
    unplacebc(cx(s));
    expect(bcUnplaced(s.state)).toBe(true);
    expect(uball(s.state)?.c.pos).toBeUndefined();
    expect(itemsAt(defs, s.state, s.here.level, s.here.x, s.here.y)).toHaveLength(0);
    placebc(cx(s));
    expect(bcUnplaced(s.state)).toBe(false);
    expect(bcOrder(s.state)).toBe('chain');
  });
});

describe('looking at her', () => {
  test('enlightenment and far look: chained to a heavy iron ball', () => {
    const s = setup();
    readScroll(s);
    const lines = statusEnlightenment(cx(s), false).map((m) => render(m));
    expect(lines).toContain('You are chained to a heavy iron ball.');
    expect(render(selfLookat(s.state, defs))).toMatch(/, chained to a heavy iron ball$/);
  });
});

describe('bones', () => {
  test("a punished hero's bones keep no record and no chain; the ball stays", () => {
    const s = setup();
    readScroll(s);
    const ball = uball(s.state)!;
    const chain = uchain(s.state)!;
    savebones(cx(s), 'died', 'a newt');
    expect(punished(s.state)).toBe(false);
    expect(ent(s, chain.id)).toBeUndefined();
    expect(ent(s, ball.id)).toBeDefined();
  });
});
