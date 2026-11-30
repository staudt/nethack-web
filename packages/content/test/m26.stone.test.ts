// m26 step 4: gems and the touchstone. randomize_gem_colors() at new game (turquoise and
// aquamarine blue half the time, fluorite violet, blue, white or green), a changed gem named and
// drawn in its new colour; rubbing on a gray stone (#rub and apply): the touchstone's
// identification for a blessed stone or an Archeologist's or gnome's uncursed one, glass's
// scratches, the streaks of gems and materials, blindness, hallucination, the cursed touchstone's
// crack; unpaid gems repriced on the shop bill when their type is learned. Outcomes are asserted;
// random rolls are found over seeds.
import {
  createEngine,
  createRng,
  getPlayer,
  type Ctx,
  type DefId,
  type EntityId,
  type GameState,
  type Mod,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { checkSpecialRoom, eshkOf, mksobj, stockShops, vanillaMod, wishNames } from '../src/index';
import { messagesEn } from '../src/messages.en';
import { GEM_LOOK, discover, isKnown, objDescKey, randomizeGemColors } from '../src/o_init';
import { getCost } from '../src/price';
import { P, setItimeout } from '../src/props';
import { addtobill } from '../src/shk';
import { objColorWord } from '../src/stone';
import { raceDefId, roleDefId } from '../src/urole';
import { setup } from './helpers';
import {
  ctxFor,
  defs,
  engine,
  freshState,
  itemOf,
  levelSetup,
  obj,
  plainKit,
  render,
} from './itemHelpers';

const TURQUOISE = 'nh:turquoise' as DefId;
const AQUAMARINE = 'nh:aquamarine' as DefId;
const FLUORITE = 'nh:fluorite' as DefId;
const TOUCHSTONE = 'nh:touchstone';
const RUBY = 'nh:ruby';
const RED_GLASS = 'nh:worthless_piece_of_red_glass';

type S = ReturnType<typeof levelSetup>;

function make(seed = 1): S {
  const s = levelSetup(['.....', '..@..', '.....'], seed);
  plainKit(s.state);
  return s;
}
const ent = (s: S, id: EntityId) => s.state.entities[String(id)]!;
const buc = (s: S, id: EntityId, b: 'blessed' | 'uncursed' | 'cursed'): EntityId => {
  itemOf(s.state, id).buc = b;
  return id;
};
/** Rubs `what` on the stone through the action (`via` #rub or apply) and its menu. */
function rub(s: S, stone: EntityId, what: EntityId, via = 'nh:rub'): StepResult {
  const r = s.mod(via, { item: stone });
  expect(s.state.pendingPrompt?.prompt.id).toBe('rub-stone');
  expect(r.prompt?.options?.map((o) => o.value)).toContain(what);
  return s.step({ type: 'answer', promptId: 'rub-stone', value: what });
}
const offers = (s: S, id: EntityId): string[] =>
  engine
    .query(s.state)
    .actionsFor({ kind: 'item', id })
    .flatMap((o) => (o.action.type === 'mod' ? [o.action.action] : []));

describe('randomize_gem_colors()', () => {
  test('its three draws in C order: turquoise, aquamarine, then fluorite', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = freshState(seed);
      s.appearances = {};
      const peek = createRng(structuredClone(s.rng.core));
      const t = peek.rn2(2);
      const a = peek.rn2(2);
      const f = peek.rn2(4);
      randomizeGemColors(ctxFor(s));
      expect(s.appearances[TURQUOISE]).toBe(t ? GEM_LOOK.blue : undefined);
      expect(s.appearances[AQUAMARINE]).toBe(a ? GEM_LOOK.blue : undefined);
      expect(s.appearances[FLUORITE]).toBe(
        [undefined, GEM_LOOK.blue, GEM_LOOK.white, GEM_LOOK.green][f],
      );
    }
  });

  test('new games: every outcome happens, and no other gem changes', () => {
    const seen: Record<string, Set<string>> = { t: new Set(), a: new Set(), f: new Set() };
    for (let seed = 1; seed <= 40; seed++) {
      const s = freshState(seed);
      seen.t!.add(s.appearances[TURQUOISE] ?? 'green');
      seen.a!.add(s.appearances[AQUAMARINE] ?? 'green');
      seen.f!.add(s.appearances[FLUORITE] ?? 'violet');
      for (const d of defs.objects)
        if (d.class === 'gem' && ![TURQUOISE, AQUAMARINE, FLUORITE].includes(d.id))
          expect(s.appearances[d.id], d.id).toBeUndefined();
    }
    expect([...seen.t!].sort()).toEqual(['green', 'nh:blue_gem']);
    expect([...seen.a!].sort()).toEqual(['green', 'nh:blue_gem']);
    expect([...seen.f!].sort()).toEqual(['nh:blue_gem', 'nh:green_gem', 'nh:white_gem', 'violet']);
  });

  test('a changed gem is named and drawn in its new colour, wished for by it, still unknown', () => {
    const s = make();
    s.state.appearances[TURQUOISE] = GEM_LOOK.blue;
    s.state.appearances[FLUORITE] = GEM_LOOK.white;
    delete s.state.appearances[AQUAMARINE];
    const t = s.carry(TURQUOISE);
    const f = s.carry(FLUORITE, { quantity: 2 });
    const a = s.carry(AQUAMARINE);
    expect(render(defs.itemName(s.state, ent(s, t)))).toBe('blue gem');
    expect(render(defs.itemName(s.state, ent(s, f)))).toBe('2 white gems');
    expect(render(defs.itemName(s.state, ent(s, a)))).toBe('green gem');
    // the glyph: sapphire's, diamond's and emerald's colours
    expect(defs.appearance(GEM_LOOK.blue).glyph.fg).toBe(obj('nh:sapphire').glyph.fg);
    expect(defs.appearance(GEM_LOOK.white).glyph.fg).toBe(obj('nh:diamond').glyph.fg);
    expect(defs.appearance(GEM_LOOK.green).glyph.fg).toBe(obj('nh:emerald').glyph.fg);
    expect(render(objColorWord(s.state, defs, TURQUOISE))).toBe('blue');
    expect(render(objColorWord(s.state, defs, AQUAMARINE))).toBe('green');
    expect(isKnown(s.state, defs, TURQUOISE)).toBe(false);
    // OBJ_DESCR() follows it: wishes and the description readers
    expect(objDescKey(s.state, defs, obj(TURQUOISE))).toBe('nh:blue_gem');
    const names = wishNames(s.state, defs, messagesEn);
    expect(names.objects.find((o) => o.id === TURQUOISE)?.descr).toBe('blue');
    expect(names.objects.find((o) => o.id === FLUORITE)?.descr).toBe('white');
    discover(s.ctx, TURQUOISE);
    expect(render(defs.itemName(s.state, ent(s, t)))).toBe('turquoise stone'); // GemStone()
  });
});

describe('rubbing on a gray stone (use_stone())', () => {
  test('#rub and apply are offered on gray stones; apply not on one known to be no touchstone', () => {
    const s = make();
    const ts = s.carry(TOUCHSTONE);
    const luck = s.carry('nh:luckstone');
    expect(offers(s, ts)).toEqual(expect.arrayContaining(['nh:rub', 'nh:apply']));
    expect(offers(s, luck)).toEqual(expect.arrayContaining(['nh:rub', 'nh:apply']));
    discover(s.ctx, TOUCHSTONE);
    expect(offers(s, luck)).toContain('nh:rub');
    expect(offers(s, luck)).not.toContain('nh:apply');
    expect(offers(s, ts)).toContain('nh:apply');
  });

  test('the menu lists her whole inventory; a cancel or a lone stone on itself takes no time', () => {
    const s = make();
    const ts = s.carry(TOUCHSTONE);
    const r = s.mod('nh:rub', { item: ts });
    expect(render({ key: r.prompt!.key })).toBe('What do you want to rub on the stone?');
    expect(r.prompt!.options).toHaveLength(5); // the kit's four and the stone
    const turn = s.state.turn;
    s.step({ type: 'answer', promptId: 'rub-stone', value: null });
    expect(s.state.turn).toBe(turn);
    expect(s.text(rub(s, ts, ts))).toEqual(["You can't rub the gray stone on itself."]);
    expect(s.state.turn).toBe(turn);
    // two stones: one is rubbed on the other ("stones")
    const two = s.carry('nh:flint_stone', { quantity: 2 });
    const r2 = s.mod('nh:apply', { item: two });
    expect(render({ key: r2.prompt!.key })).toBe('What do you want to rub on the stones?');
    expect(s.text(s.step({ type: 'answer', promptId: 'rub-stone', value: two }))).toEqual([
      'You make gray scratch marks on the stones.',
    ]);
    expect(s.state.turn).toBeGreaterThan(turn);
  });

  test('a blessed touchstone identifies a gem and itself', () => {
    const s = make();
    const ts = buc(s, s.carry(TOUCHSTONE), 'blessed');
    const ruby = s.carry(RUBY);
    const glass = s.carry(RED_GLASS);
    const t = s.text(rub(s, ts, ruby, 'nh:apply'));
    expect(t).toEqual([`${itemOf(s.state, ruby).letter} - a ruby.`]);
    expect(isKnown(s.state, defs, TOUCHSTONE)).toBe(true);
    expect(isKnown(s.state, defs, RUBY)).toBe(true);
    expect(s.text(rub(s, ts, glass))).toEqual([
      `${itemOf(s.state, glass).letter} - a worthless piece of red glass.`,
    ]);
  });

  test('an uncursed touchstone identifies for an Archeologist or a gnome, else streaks', () => {
    for (const who of ['valkyrie', 'archeologist', 'gnome'] as const) {
      const s = make();
      const p = getPlayer(s.state).c.player!;
      if (who === 'archeologist') p.role = roleDefId('archeologist');
      if (who === 'gnome') p.race = raceDefId('gnome');
      const ts = s.carry(TOUCHSTONE);
      const ruby = s.carry(RUBY);
      const t = s.text(rub(s, ts, ruby));
      if (who === 'valkyrie') {
        expect(t).toEqual(['You see red streaks on the stone.']);
        expect(isKnown(s.state, defs, RUBY)).toBe(false);
      } else {
        expect(t).toEqual([`${itemOf(s.state, ruby).letter} - a ruby.`]);
        expect(isKnown(s.state, defs, RUBY)).toBe(true);
      }
      // a cursed one never identifies (and may crack the gem)
      buc(s, ts, 'cursed');
      const blue = s.carry('nh:sapphire');
      const t2 = s.text(rub(s, ts, blue));
      expect(t2.length).toBe(1);
      expect([
        'You see blue streaks on the stone.',
        'A sharp crack shatters the blue gem.',
      ]).toContain(t2[0]);
      expect(isKnown(s.state, defs, 'nh:sapphire')).toBe(false);
    }
  });

  test('glass scratches a touchstone; gems streak in their shown colour, and scratch other stones', () => {
    const s = make();
    s.state.appearances[TURQUOISE] = GEM_LOOK.blue;
    const ts = s.carry(TOUCHSTONE);
    const luck = s.carry('nh:luckstone');
    const glass = s.carry(RED_GLASS);
    const tq = s.carry(TURQUOISE);
    const amber = s.carry('nh:amber');
    expect(s.text(rub(s, ts, glass))).toEqual(['You make scratch marks on the stone.']);
    expect(s.text(rub(s, ts, tq))).toEqual(['You see blue streaks on the stone.']);
    expect(s.text(rub(s, ts, amber))).toEqual(['You see brown streaks on the stone.']);
    expect(s.text(rub(s, luck, tq))).toEqual(['You make blue scratch marks on the stone.']);
    expect(s.text(rub(s, luck, glass))).toEqual(['You make red scratch marks on the stone.']);
  });

  test('materials: cloth polishes, wax and wood streak, gold and silver scratch, flimsy streak', () => {
    const s = make();
    const ts = s.carry(TOUCHSTONE);
    const flint = s.carry('nh:flint_stone');
    const cases: [string, string, string][] = [
      ['nh:fedora', 'The gray stone looks a little more polished now.', 'touch'],
      ['nh:wax_candle', 'You see waxy streaks on the stone.', 'touch'],
      ['nh:club', 'You see wooden streaks on the stone.', 'touch'],
      ['nh:gold_piece', 'You make golden scratch marks on the stone.', 'touch'],
      ['nh:silver_dagger', 'You make silvery scratch marks on the stone.', 'touch'],
      ['nh:leather_armor', 'You see brown streaks on the stone.', 'touch'],
      ['nh:dagger', '"scritch, scritch"', 'touch'],
      ['nh:dagger', 'You make scratch marks on the stone.', 'flint'],
      ['nh:leather_armor', 'You see brown streaks on the stone.', 'flint'],
    ];
    for (const [def, line, on] of cases) {
      const o = s.carry(def, def === 'nh:gold_piece' ? { quantity: 10 } : {});
      expect(s.text(rub(s, on === 'touch' ? ts : flint, o)), def).toEqual([line]);
    }
  });

  test('blind: "scritch, scritch"; hallucinating: fractals; nothing is learned', () => {
    const s = make();
    const ts = buc(s, s.carry(TOUCHSTONE), 'blessed');
    const ruby = s.carry(RUBY);
    setItimeout(s.state, getPlayer(s.state), P.BLINDED, 50);
    expect(s.text(rub(s, ts, ruby))).toEqual(['"scritch, scritch"']);
    setItimeout(s.state, getPlayer(s.state), P.BLINDED, 0);
    setItimeout(s.state, getPlayer(s.state), P.HALLUC, 50);
    expect(s.text(rub(s, ts, ruby))).toEqual(['Oh wow, man: Fractals!']);
    expect(isKnown(s.state, defs, RUBY)).toBe(false);
    expect(isKnown(s.state, defs, TOUCHSTONE)).toBe(false);
  });

  test('a cursed touchstone shatters a gem unless it resists (4 in 5; "one of" a stack); never a gray stone', () => {
    let shattered = 0;
    let streaked = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = make(seed);
      const ts = buc(s, s.carry(TOUCHSTONE), 'cursed');
      const gems = s.carry(RED_GLASS, { quantity: 3 });
      const t = s.text(rub(s, ts, gems));
      if (t[0] === 'A sharp crack shatters one of the red gems.') {
        shattered++;
        expect(itemOf(s.state, gems).quantity).toBe(2);
      } else {
        expect(t).toEqual(['You make scratch marks on the stone.']);
        expect(itemOf(s.state, gems).quantity).toBe(3);
        streaked++;
      }
      // blind or hallucinating, she does not see it
      setItimeout(s.state, getPlayer(s.state), P.BLINDED, 50);
      const one = s.carry('nh:jade');
      const t2 = s.text(rub(s, ts, one));
      expect(['You feel something shatter.', '"scritch, scritch"']).toContain(t2[0]);
      if (t2[0] === 'You feel something shatter.')
        expect(s.state.entities[String(one)]).toBeUndefined();
      const luck = s.carry('nh:luckstone');
      setItimeout(s.state, getPlayer(s.state), P.BLINDED, 0);
      expect(s.text(rub(s, ts, luck))).toEqual(['You see gray streaks on the stone.']);
    }
    expect(shattered).toBeGreaterThan(0);
    expect(streaked).toBeGreaterThan(shattered);
  });
});

// ---------------------------------------------------------------------------------------------
// gem_learned(): a shop (interior 1..5 x 1..3) and its keeper, the hero inside with an unpaid gem

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'gl',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'gl:run',
      labelKey: 'gl',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const shopEngine = createEngine([vanillaMod, probeMod]);
function run(state: GameState, fn: (ctx: Ctx) => void): void {
  probe.fn = fn;
  shopEngine.step(state, { type: 'mod', action: 'gl:run' });
}

describe('gem_learned()', () => {
  test('identifying a gem type reprices its unpaid stacks on the bill', () => {
    const s = setup(['-------   ', '|.....|   ', '|.....+...', '|.....|   ', '-------   '], 1);
    s.level.rooms = [{ lx: 1, ly: 1, hx: 5, hy: 3, lit: true, type: 'nh:shop' as DefId }];
    run(s.state, (ctx) => stockShops(ctx, s.level));
    const shk = Object.keys(s.state.entities)
      .map(Number)
      .find((id) => eshkOf({ state: s.state }, id) !== null)!;
    for (const o of Object.values(s.state.entities))
      if (o.c.item && o.c.item.carriedBy === null) delete s.state.entities[String(o.id)];
    Object.assign(getPlayer(s.state).c.pos!, { x: 3, y: 2 });
    run(s.state, (ctx) => checkSpecialRoom(ctx, false));
    let glass = 0;
    let ruby = 0;
    run(s.state, (ctx) => {
      glass = mksobj(ctx, obj(RED_GLASS), { init: false, carriedBy: ctx.state.playerId });
      ruby = mksobj(ctx, obj(RUBY), { init: false, carriedBy: ctx.state.playerId });
      addtobill(ctx, ctx.state.entities[String(glass)]!, true, false, true);
      addtobill(ctx, ctx.state.entities[String(ruby)]!, true, false, true);
    });
    const bill = () => eshkOf({ state: s.state }, shk)!.bill;
    const priceOf = (id: number) => bill().find((b) => b.oid === id)!.price;
    const glassBefore = priceOf(glass);
    const rubyBefore = priceOf(ruby);
    // unidentified red glass is charged as a ruby or a jasper
    expect(glassBefore).toBeGreaterThan(400);
    run(s.state, (ctx) => discover(ctx, RED_GLASS));
    const e = eshkOf({ state: s.state }, shk)!;
    expect(priceOf(glass)).toBe(getCost(s.state, defs, s.state.entities[String(glass)]!, e));
    expect(priceOf(glass)).toBeLessThan(20);
    expect(priceOf(ruby)).toBe(rubyBefore); // another type: unchanged
  });
});
