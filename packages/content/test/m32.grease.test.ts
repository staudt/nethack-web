// m32 step 8: the can of grease and greased objects. Applying the can greases one of her objects
// or her fingers (Glib); a greased cloak makes an eel's wrap slip off until the grease wears off;
// grease turns rust and corrosion aside and washes off in water; "greased" in names and wishes;
// greased and plain stacks do not merge. Outcome tests over seed searches.
// ref: src/apply.c use_grease(); src/mhitu.c u_slip_free(); src/trap.c erode_obj(),
// grease_protect(), water_damage(); src/objnam.c doname_base(), readobjnam(); src/invent.c
// mergable(); src/mkobj.c mksobj_init(), mkobj_erosions(); src/read.c recharge()
import {
  getPlayer,
  itemsAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { uSlipFree } from '../src/adtyping';
import { erodeObj } from '../src/erode';
import { glibTimeout, isGlib } from '../src/glib';
import { CAN_OF_GREASE, isGreased, setGreased } from '../src/greasestate';
import { mergable, mksobj, splitStack } from '../src/items';
import { doname } from '../src/objnam';
import { readobjnam, wishNames } from '../src/objnam_read';
import { P, setIntrinsic } from '../src/props';
import { recharge } from '../src/seffect';
import { waterDamage } from '../src/water';
import { mkWished } from '../src/wish';
import { messagesEn } from '../src/messages.en';
import { addMon } from './helpers';
import { ctxFor, defs, engine, levelSetup, obj, plainKit, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

const ent = (s: GameState, id: EntityId): Entity => {
  const e = s.entities[String(id)];
  if (!e) throw new Error(`no entity ${id}`);
  return e;
};
const text = (ev: readonly GameEvent[]): string[] =>
  ev.flatMap((e) =>
    e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
  );
/** A Ctx for the direct calls (events collected in `events`). */
const tctx = (state: GameState): Ctx & { events: GameEvent[] } =>
  Object.assign(ctxFor(state), {
    interrupt: () => {},
    endGame: () => {},
  }) as unknown as Ctx & { events: GameEvent[] };
const answer = (s: S, value: unknown): StepResult => {
  const p = s.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return engine.step(s.state, { type: 'answer', promptId: p.id, value: value as never });
};
/** A plain kit and an uncursed can of grease with 10 charges. */
function withCan(seed = 1): { s: S; can: EntityId } {
  const s = levelSetup(undefined, seed);
  plainKit(s.state);
  const can = s.carry(CAN_OF_GREASE);
  const it = ent(s.state, can).c.item!;
  it.buc = 'uncursed';
  it.spe = 10;
  return { s, can };
}
/** An uncursed leather cloak she wears. */
function wornCloak(s: S): EntityId {
  const c = s.carry('nh:leather_cloak');
  const it = ent(s.state, c).c.item!;
  it.buc = 'uncursed';
  it.equipped = 'cloak';
  return c;
}

describe('applying a can of grease', () => {
  test('offered as "Use the can to grease an item"; greasing a crysknife uses a charge', () => {
    const { s, can } = withCan();
    const offers = engine.query(s.state).actionsFor({ kind: 'item', id: can });
    expect(offers.find((o) => o.labelKey === 'action.nh:apply.grease')).toBeDefined();
    const d = s.carry('nh:crysknife');
    const it = ent(s.state, d).c.item!;
    it.buc = 'uncursed';
    it.known = { buc: true, spe: true };
    s.mod('nh:apply', { item: can });
    const p = s.state.pendingPrompt?.prompt;
    expect(p?.kind === 'menu' && render({ key: p.key })).toBe('What do you want to grease?');
    // her fingers first, then her objects (not coins)
    const values = p?.kind === 'menu' ? (p.options ?? []).map((o) => o.value) : [];
    expect(values[0]).toBe('fingers');
    expect(values).toContain(d);
    const t0 = s.state.turn;
    const a = answer(s, d);
    expect(text(a.events)).toContain('You cover your crysknife with a thick layer of grease.');
    expect(isGreased(s.state, d)).toBe(true);
    expect(ent(s.state, can).c.item!.spe).toBe(9);
    expect(s.state.turn).toBeGreaterThan(t0);
    expect(render(doname(s.state, defs, ent(s.state, d)))).toBe('uncursed greased +0 crysknife');
    expect(isGlib(s.state)).toBe(false);
  });

  test('her fingers: "You coat your fingers with grease." and 5..15 turns of Glib', () => {
    const { s, can } = withCan();
    s.mod('nh:apply', { item: can });
    const a = answer(s, 'fingers');
    expect(text(a.events)).toContain('You coat your fingers with grease.');
    expect(isGlib(s.state)).toBe(true);
    expect(glibTimeout(s.state)).toBeGreaterThanOrEqual(4); // a turn has passed
    expect(glibTimeout(s.state)).toBeLessThanOrEqual(15);
    // with slippery fingers the can slips from them and is dropped
    const r = s.mod('nh:apply', { item: can });
    expect(text(r.events)).toContain('The can of grease slips from your fingers.');
    const h = getPlayer(s.state).c.pos!;
    expect(itemsAt(defs, s.state, h.level, h.x, h.y).map((e) => e.id)).toContain(can);
  });

  test('a cursed can gets grease on her fingers too, or slips from them', () => {
    let covered = false;
    let slipped = false;
    for (let seed = 1; seed <= 30 && !(covered && slipped); seed++) {
      const { s, can } = withCan(seed);
      ent(s.state, can).c.item!.buc = 'cursed';
      const d = s.carry('nh:crysknife');
      const r = s.mod('nh:apply', { item: can });
      if (s.state.pendingPrompt) {
        const a = answer(s, d);
        expect(text(a.events)).toContain('Some of the grease gets all over your fingers.');
        expect(isGlib(s.state)).toBe(true);
        expect(glibTimeout(s.state)).toBeGreaterThanOrEqual(9);
        covered = true;
      } else {
        expect(text(r.events)).toContain('The can of grease slips from your fingers.');
        expect(ent(s.state, can).c.item!.spe).toBe(9); // a charge is lost
        slipped = true;
      }
    }
    expect(covered && slipped).toBe(true);
  });

  test('empty: "The can of grease seems to be empty." (known charges: "is empty.")', () => {
    const { s, can } = withCan();
    const it = ent(s.state, can).c.item!;
    it.spe = 0;
    expect(text(s.mod('nh:apply', { item: can }).events)).toContain(
      'The can of grease seems to be empty.',
    );
    it.known = { ...it.known, spe: true };
    expect(text(s.mod('nh:apply', { item: can }).events)).toContain('The can of grease is empty.');
  });

  test('a suit under a cloak is not listed, and cannot be greased', () => {
    const { s, can } = withCan();
    const suit = s.carry('nh:leather_armor');
    ent(s.state, suit).c.item!.equipped = 'body';
    wornCloak(s);
    s.mod('nh:apply', { item: can });
    const p = s.state.pendingPrompt?.prompt;
    expect(p?.kind === 'menu' && (p.options ?? []).map((o) => o.value)).not.toContain(suit);
    const a = answer(s, suit);
    expect(text(a.events).join(' ')).toMatch(/You need to take off your .*cloak to grease your/);
    expect(isGreased(s.state, suit)).toBe(false);
    expect(ent(s.state, can).c.item!.spe).toBe(10);
  });

  test('a new can holds 5..25 charges; recharging adds to them', () => {
    const s = levelSetup();
    const ctx = tctx(s.state);
    const seen = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const id = mksobj(ctx, obj(CAN_OF_GREASE), { carriedBy: s.state.playerId });
      const spe = ent(s.state, id).c.item!.spe;
      expect(spe).toBeGreaterThanOrEqual(5);
      expect(spe).toBeLessThanOrEqual(25);
      seen.add(spe);
    }
    expect(seen.size).toBeGreaterThan(5);
    const { s: s2, can } = withCan();
    recharge(tctx(s2.state), ent(s2.state, can), 0);
    const spe = ent(s2.state, can).c.item!.spe;
    expect(spe).toBeGreaterThanOrEqual(12); // rn1(5, 2) more
    expect(spe).toBeLessThanOrEqual(16);
  });
});

describe('a greased cloak', () => {
  test('a giant eel slips off of it until the grease wears off', () => {
    const { s } = withCan();
    const cloak = wornCloak(s);
    setGreased(s.ctx, cloak, true);
    const eel = ent(s.state, addMon(s.state, 'nh:giant_eel', 3, 1, { asleep: false }));
    const wrap = defs.monster('nh:giant_eel' as DefId).attacks.find((a) => a.ad === 'wrap')!;
    const ctx = tctx(s.state);
    let slips = 0;
    while (isGreased(s.state, cloak) && slips < 50) {
      ctx.events.length = 0;
      expect(uSlipFree(ctx, eel, wrap)).toBe(true);
      expect(text(ctx.events)).toContain('The giant eel slips off of your greased leather cloak!');
      slips++;
    }
    expect(text(ctx.events)).toContain('The grease wears off.');
    // a plain cloak holds no more
    expect(uSlipFree(ctx, eel, wrap)).toBe(false);
  });
});

describe('greased objects and erosion and water', () => {
  test('grease turns rust aside ("protected by the layer of grease!") until it dissolves', () => {
    const { s } = withCan();
    const sword = s.carry('nh:long_sword');
    setGreased(s.ctx, sword, true);
    const ctx = tctx(s.state);
    let n = 0;
    while (isGreased(s.state, sword) && n < 50) {
      ctx.events.length = 0;
      expect(erodeObj(ctx, ent(s.state, sword), null, 'rust', { grease: true })).toBe('greased');
      expect(text(ctx.events)).toContain('Your long sword is protected by the layer of grease!');
      expect(ent(s.state, sword).c.item!.erosion?.e1 ?? 0).toBe(0);
      n++;
    }
    expect(text(ctx.events)).toContain('The grease dissolves.');
    // then it rusts; and burning is never stopped by grease
    expect(erodeObj(ctx, ent(s.state, sword), null, 'rust', { grease: true })).toBe('damaged');
    const scroll = s.carry('nh:leather_cloak');
    setGreased(s.ctx, scroll, true);
    expect(erodeObj(ctx, ent(s.state, scroll), null, 'burn', { grease: true })).not.toBe('greased');
  });

  test('water: the grease washes off half the time; the object stays dry', () => {
    let washed = false;
    let kept = false;
    for (let seed = 1; seed <= 30 && !(washed && kept); seed++) {
      const { s } = withCan(seed);
      const sword = s.carry('nh:long_sword');
      setGreased(s.ctx, sword, true);
      const ctx = tctx(s.state);
      expect(waterDamage(ctx, ent(s.state, sword), null, true)).toBe('greased');
      expect(ent(s.state, sword).c.item!.erosion?.e1 ?? 0).toBe(0);
      if (isGreased(s.state, sword)) kept = true;
      else {
        expect(text(ctx.events)).toContain('The grease on your long sword washes off.');
        washed = true;
      }
    }
    expect(washed && kept).toBe(true);
  });

  test('a can of grease with grease left is spared by water', () => {
    const { s, can } = withCan();
    expect(waterDamage(tctx(s.state), ent(s.state, can), null, true)).toBe('nothing');
  });
});

describe('names, wishes, splitting and merging', () => {
  test('"greased" goes after the lock word and before "partly eaten"', () => {
    const s = levelSetup();
    const box = s.carry('nh:large_box');
    const bit = ent(s.state, box).c.item!;
    bit.buc = 'uncursed';
    bit.known = { buc: true, spe: true };
    setGreased(s.ctx, box, true);
    expect(render(doname(s.state, defs, ent(s.state, box)))).toMatch(/^uncursed greased large box/);
    const f = s.carry('nh:lembas_wafer');
    const fit = ent(s.state, f).c.item!;
    fit.buc = 'uncursed';
    fit.known = { buc: true, spe: true };
    fit.eaten = 100;
    setGreased(s.ctx, f, true);
    expect(render(doname(s.state, defs, ent(s.state, f)))).toBe(
      'uncursed greased partly eaten lembas wafer',
    );
  });

  test('wishing for a "greased" object greases it', () => {
    const s = levelSetup();
    const names = wishNames(s.state, defs, messagesEn);
    const spec = readobjnam('greased leather cloak', names);
    if (spec === null || spec === 'nothing') throw new Error('no spec');
    expect(spec.greased).toBe(true);
    const id = mkWished(tctx(s.state), spec, { wizard: false });
    expect(id).not.toBeNull();
    expect(isGreased(s.state, id!)).toBe(true);
  });

  test('a split stack keeps the grease; greased and plain stacks do not merge', () => {
    const s = levelSetup();
    const a = s.floor('nh:dart', { quantity: 6 });
    setGreased(s.ctx, a, true);
    const b = splitStack(s.ctx, a, 2);
    expect(isGreased(s.state, b)).toBe(true);
    expect(mergable(defs, ent(s.state, a), ent(s.state, b), s.state)).toBe(true);
    const c = s.floor('nh:dart', { quantity: 2 });
    expect(mergable(defs, ent(s.state, a), ent(s.state, c), s.state)).toBe(false);
    setGreased(s.ctx, b, false);
    expect(mergable(defs, ent(s.state, b), ent(s.state, c), s.state)).toBe(true);
    // the table is gone once nothing is greased
    setGreased(s.ctx, a, false);
    expect((s.state.modData['nh'] as Record<string, unknown>)['greased']).toBeUndefined();
  });

  test('an extremely small fraction of new erodable objects come greased', () => {
    const s = levelSetup();
    const ctx = tctx(s.state);
    let greased = 0;
    for (let i = 0; i < 6000 && greased === 0; i++) {
      const id = mksobj(ctx, obj('nh:long_sword'), {});
      if (isGreased(s.state, id)) greased++;
      delete s.state.entities[String(id)];
    }
    expect(greased).toBe(1);
  });
});

describe('fumbling', () => {
  test('fumbling, half the time a charge is lost as the can slips', () => {
    let slipped = false;
    for (let seed = 1; seed <= 20 && !slipped; seed++) {
      const { s, can } = withCan(seed);
      setIntrinsic(getPlayer(s.state), P.FUMBLING, true);
      const r = s.mod('nh:apply', { item: can });
      if (!s.state.pendingPrompt) {
        expect(text(r.events)).toContain('The can of grease slips from your fingers.');
        slipped = true;
      }
    }
    expect(slipped).toBe(true);
  });
});
