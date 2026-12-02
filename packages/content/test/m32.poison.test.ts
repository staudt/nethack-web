// m32 step 4: poisoned weapons. The flag (C's obj->opoisoned) lives in `modData.nh.opoisoned`
// (poisonstate.ts): 1 in 100 random arrows, darts, shuriken and bolts, every orcish arrow an
// Uruk-hai starts with, a dart trap's dart 1 time in 6, a dip into sickness, a "poisoned" wish;
// it shows in the names, a split stack keeps it and only stacks that agree merge. Her poisoned
// missiles do rnd(6) more or kill outright (a Samurai is dishonored, a lawful hero a coward, the
// poison wears off); a monster's poisoned missile poisons her. Outcome tests: every random
// outcome is reached over a seed search, never a lucky seed.
// ref: include/obj.h is_poisonable(); src/mkobj.c mksobj_init(); src/makemon.c m_initthrow();
// src/trap.c trapeffect_dart_trap(); src/uhitm.c hmon_hitmon_poison(); src/mthrowu.c m_throw(),
// ohitmon(); src/potion.c potion_dip(); src/objnam.c xname(), doname(), readobjnam();
// src/dog.c dogfood(); src/artifact.c permapoisoned()
import {
  getPlayer,
  inventoryOf,
  itemsAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { POISON, dogfood } from '../src/dog';
import { makemon } from '../src/generation';
import { hmonPoison } from '../src/hmon';
import { mergable, mksobj, splitStack } from '../src/items';
import { setU, uState } from '../src/luck';
import { mongets } from '../src/mongear';
import { thrwmu } from '../src/mthrowu';
import { doname, xnameOf } from '../src/objnam';
import { readobjnam, wishNames } from '../src/objnam_read';
import { isPoisonable, isPoisoned, poisonFlag, setPoisoned } from '../src/poisonstate';
import { P, setIntrinsic } from '../src/props';
import { TRAP } from '../src/trap';
import { mkWished } from '../src/wish';
import { messagesEn } from '../src/messages.en';
import { addMon, playAs, setup } from './helpers';
import { ctxFor, defs, engine, levelSetup, plainKit, render, skipCall } from './itemHelpers';

const obj = (id: string) => defs.object(id as DefId);
const ent = (s: GameState, id: EntityId): Entity => {
  const e = s.entities[String(id)];
  if (!e) throw new Error(`no entity ${id}`);
  return e;
};
const text = (ev: GameEvent[]): string[] =>
  ev.flatMap((e) =>
    e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
  );
/** A Ctx for the monster functions (events collected in `events`). */
const mctx = (state: GameState): Ctx & { events: GameEvent[] } =>
  Object.assign(ctxFor(state), {
    interrupt: () => {},
    endGame: () => {
      state.gameOver = { kind: 'died', killer: 'test', turn: 0, depth: 1, level: 1 };
    },
  }) as unknown as Ctx & { events: GameEvent[] };

describe('which weapons can be poisoned (is_poisonable())', () => {
  test('arrows, darts, shuriken and bolts; not daggers, spears or sling stones', () => {
    for (const id of [
      'nh:arrow',
      'nh:orcish_arrow',
      'nh:ya',
      'nh:dart',
      'nh:shuriken',
      'nh:crossbow_bolt',
    ])
      expect(isPoisonable(obj(id))).toBe(true);
    for (const id of [
      'nh:dagger',
      'nh:orcish_dagger',
      'nh:spear',
      'nh:rock',
      'nh:bow',
      'nh:long_sword',
    ])
      expect(isPoisonable(obj(id))).toBe(false);
  });
});

describe('where poisoned weapons come from', () => {
  test('1 random dart in about 100 is poisoned; random daggers never are', () => {
    const s = levelSetup();
    let poisoned = 0;
    for (let i = 0; i < 1000; i++) {
      const d = mksobj(s.ctx, obj('nh:dart'));
      if (isPoisoned(s.state, ent(s.state, d))) poisoned++;
      const k = mksobj(s.ctx, obj('nh:dagger'));
      expect(isPoisoned(s.state, ent(s.state, k))).toBe(false);
    }
    expect(poisoned).toBeGreaterThan(3);
    expect(poisoned).toBeLessThan(30);
  });

  test('every orcish arrow an Uruk-hai starts with is poisoned and named so', () => {
    let stacks = 0;
    for (let seed = 1; seed <= 30 && stacks < 3; seed++) {
      const t = setup(['.....', '..@..', '.....'], seed);
      const ctx = mctx(t.state);
      const id = makemon(
        ctx,
        defs.monster('nh:uruk_hai' as DefId),
        { x: 4, y: 0 },
        { nogroup: true },
      );
      if (id === null) continue;
      for (const e of inventoryOf(t.state, id)) {
        if (e.def !== 'nh:orcish_arrow') continue;
        stacks++;
        expect(isPoisoned(t.state, e)).toBe(true);
        expect(render(doname(t.state, defs, e))).toMatch(/poisoned (\+0 )?orcish arrows$/);
      }
    }
    expect(stacks).toBeGreaterThan(0);
  });

  test("a dart trap's dart is poisoned 1 time in 6: it poisons her on a hit, or lands poisoned", () => {
    let poisonedHit = 0;
    let poisonedLanded = 0;
    let plainLanded = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const s = levelSetup(['.......', '.@.....', '.......'], seed);
      s.state.levels['dlvl1']!.traps.push({ def: TRAP.dart, x: 2, y: 1, seen: false });
      const ev = s.step({ type: 'move', dir: 'e' }).events;
      const msgs = text(ev);
      expect(msgs).toContain('A little dart shoots out at you!');
      const darts = itemsAt(defs, s.state, 'dlvl1', 2, 1).filter((e) => e.def === 'nh:dart');
      if (msgs.includes('The dart was poisoned!')) poisonedHit++;
      for (const d of darts) {
        if (isPoisoned(s.state, d)) poisonedLanded++;
        else plainLanded++;
      }
    }
    expect(poisonedHit).toBeGreaterThan(0);
    expect(poisonedLanded).toBeGreaterThan(0);
    expect(plainLanded).toBeGreaterThan(poisonedLanded);
  });
});

describe('names, splitting and merging', () => {
  test('"poisoned" leads the name, before the erosion and the enchantment', () => {
    const s = levelSetup();
    const a = s.carry('nh:arrow', { quantity: 3 });
    const it = ent(s.state, a).c.item!;
    it.buc = 'uncursed';
    it.known = { buc: true, spe: true };
    it.erosion = { e1: 1, e2: 0 };
    setPoisoned(s.ctx, a, true);
    expect(render(xnameOf(s.state, defs, ent(s.state, a)))).toBe('poisoned arrows');
    expect(render(doname(s.state, defs, ent(s.state, a)))).toBe(
      '3 uncursed poisoned rusty +0 arrows',
    );
    // docall_xname() and killer_xname() leave it out
    expect(render(xnameOf(s.state, defs, ent(s.state, a), { noPoison: true }))).toBe('arrows');
  });

  test('a split stack keeps the poison; poisoned and plain stacks do not merge', () => {
    const s = levelSetup();
    const a = s.floor('nh:dart', { quantity: 6 });
    setPoisoned(s.ctx, a, true);
    const b = splitStack(s.ctx, a, 2);
    expect(poisonFlag(s.state, b)).toBe(true);
    expect(mergable(defs, ent(s.state, a), ent(s.state, b), s.state)).toBe(true);
    const c = s.floor('nh:dart', { quantity: 2 });
    setPoisoned(s.ctx, c, false);
    expect(mergable(defs, ent(s.state, a), ent(s.state, c), s.state)).toBe(false);
    setPoisoned(s.ctx, b, false);
    expect(mergable(defs, ent(s.state, b), ent(s.state, c), s.state)).toBe(true);
    // the table is gone once nothing is poisoned
    setPoisoned(s.ctx, a, false);
    expect((s.state.modData['nh'] as Record<string, unknown>)['opoisoned']).toBeUndefined();
  });

  test('wishing for "poisoned darts" poisons them while Luck is not negative', () => {
    const s = levelSetup();
    const names = wishNames(s.state, defs, messagesEn);
    const spec = readobjnam('2 poisoned darts', names);
    if (spec === null || spec === 'nothing') throw new Error('no spec');
    expect(spec.poisoned).toBe(true);
    const ctx = mctx(s.state);
    const id = mkWished(ctx, spec, { wizard: false });
    expect(id).not.toBeNull();
    expect(isPoisoned(s.state, ent(s.state, id!))).toBe(true);
    setU(ctx, { luck: -3 });
    const id2 = mkWished(ctx, spec, { wizard: false });
    expect(isPoisoned(s.state, ent(s.state, id2!))).toBe(false);
  });

  test('Grimtooth is always poisoned (permapoisoned())', () => {
    const s = levelSetup();
    const g = s.carry('nh:orcish_dagger');
    ent(s.state, g).c.item!.artifact = 'nh:grimtooth' as DefId;
    expect(isPoisoned(s.state, ent(s.state, g))).toBe(true);
    expect(poisonFlag(s.state, g)).toBe(false);
  });
});

describe('dipping (potion_dip())', () => {
  /** Dips `item` through the action and answers its potion menu. */
  const dip = (s: ReturnType<typeof levelSetup>, item: EntityId, potion: EntityId) => {
    s.mod('nh:dip', { item });
    expect(s.state.pendingPrompt?.prompt.id).toBe('dip-potion');
    return engine.step(s.state, { type: 'answer', promptId: 'dip-potion', value: potion });
  };
  test('sickness forms a coating; a healing potion takes it off', () => {
    const s = levelSetup();
    plainKit(s.state);
    const d = s.carry('nh:dart', { quantity: 4 });
    const sick = s.carry('nh:potion_of_sickness');
    let r = dip(s, d, sick);
    expect(text(r.events).some((m) => /^The .* forms a coating on the darts\.$/.test(m))).toBe(
      true,
    );
    expect(isPoisoned(s.state, ent(s.state, d))).toBe(true);
    expect(s.state.entities[String(sick)]).toBeUndefined();
    skipCall(s.state); // poof(): the unknown potion's type may be named
    const heal = s.carry('nh:potion_of_healing');
    r = dip(s, d, heal);
    expect(text(r.events)).toContain('A coating wears off the poisoned darts.');
    expect(isPoisoned(s.state, ent(s.state, d))).toBe(false);
  });
});

describe('her poisoned hits (hmon_hitmon_poison())', () => {
  test('rnd(6) more or, 1 time in 10, deadly; the poison wears off 1 time in 10 for a dart', () => {
    let extra = 0;
    let deadly = 0;
    let woreOff = 0;
    const seen = new Set<number>();
    for (let seed = 1; seed <= 200; seed++) {
      const s = levelSetup(['.....', '.@...', '.....'], seed);
      const jackal = addMon(s.state, 'nh:jackal', 2, 1);
      const dart = s.floor('nh:dart');
      setPoisoned(s.ctx, dart, true);
      const d = { n: 0 };
      const r = hmonPoison(s.ctx as unknown as Ctx, ent(s.state, jackal), ent(s.state, dart), d);
      expect(r.needMsg).toBe(false);
      if (r.killed) {
        deadly++;
        expect(d.n).toBe(0);
      } else {
        extra++;
        seen.add(d.n);
      }
      if (r.unpoisoned) {
        woreOff++;
        expect(poisonFlag(s.state, dart)).toBe(false);
        expect(render(r.unpoisoned)).toBe('Your dart is no longer poisoned.');
      } else expect(poisonFlag(s.state, dart)).toBe(true);
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(deadly).toBeGreaterThan(5);
    expect(deadly).toBeLessThan(45);
    expect(extra).toBeGreaterThan(deadly);
    expect(woreOff).toBeGreaterThan(5);
    expect(woreOff).toBeLessThan(45);
  });

  test("a poison-resistant monster: no extra damage; Grimtooth's poison never wears off", () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = levelSetup(['.....', '.@...', '.....'], seed);
      const bee = addMon(s.state, 'nh:killer_bee', 2, 1);
      const g = s.carry('nh:orcish_dagger');
      ent(s.state, g).c.item!.artifact = 'nh:grimtooth' as DefId;
      const d = { n: 3 };
      const r = hmonPoison(s.ctx as unknown as Ctx, ent(s.state, bee), ent(s.state, g), d);
      expect(r).toEqual({ needMsg: true, killed: false, unpoisoned: null });
      expect(d.n).toBe(3);
    }
  });

  test('a Samurai is dishonored, a lawful hero a coward, a neutral one neither', () => {
    const once = (role: 'samurai' | null, align: number): { msgs: string[]; record: number } => {
      const s = levelSetup(['.....', '.@...', '.....']);
      if (role) playAs(s.state, role);
      setU(s.ctx, { alignType: align, alignRecord: 10 });
      const jackal = addMon(s.state, 'nh:jackal', 2, 1);
      const dart = s.floor('nh:dart');
      setPoisoned(s.ctx, dart, true);
      s.ctx.events.length = 0;
      hmonPoison(s.ctx as unknown as Ctx, ent(s.state, jackal), ent(s.state, dart), { n: 0 });
      return { msgs: text(s.ctx.events), record: uState(s.state).alignRecord };
    };
    expect(once('samurai', 1)).toEqual({
      msgs: ['You dishonorably use a poisoned weapon!'],
      record: 9,
    });
    expect(once(null, 1)).toEqual({
      msgs: ['You feel like an evil coward for using a poisoned weapon.'],
      record: 9,
    });
    expect(once(null, 0)).toEqual({ msgs: [], record: 10 });
  });

  test('a thrown poisoned dart can kill a tough jackal outright: "The poison was deadly..."', () => {
    let killed = false;
    let resisted = false;
    for (let seed = 1; seed <= 200 && !(killed && resisted); seed++) {
      const s = levelSetup(['.......', '.@.....', '.......'], seed);
      plainKit(s.state);
      const bee = !resisted && killed;
      const m = addMon(s.state, bee ? 'nh:killer_bee' : 'nh:jackal', 3, 1, { asleep: true });
      ent(s.state, m).c.hp = { cur: 300, max: 300 };
      const dart = s.carry('nh:dart');
      setPoisoned(s.ctx, dart, true);
      s.mod('nh:throw', { item: dart });
      const r = engine.step(s.state, { type: 'answer', promptId: 'throw-direction', value: 'e' });
      const msgs = text(r.events);
      if (msgs.includes('The poison was deadly...')) {
        killed = true;
        expect(s.state.entities[String(m)]?.c.monster).toBeUndefined();
        expect(msgs.some((t) => t.startsWith('You kill'))).toBe(false);
      }
      if (msgs.includes("The poison doesn't seem to affect the killer bee.")) resisted = true;
    }
    expect(killed).toBe(true);
    expect(resisted).toBe(true);
  });
});

describe("monsters' poisoned missiles on her (m_throw())", () => {
  const ROW = ['-'.repeat(12), `|@${'.'.repeat(9)}|`, '-'.repeat(12)];
  function shoot(seed: number, resistant: boolean) {
    const t = setup(ROW, seed);
    const ctx = mctx(t.state);
    const hero = getPlayer(t.state);
    if (resistant) setIntrinsic(hero, P.POISON_RES, true);
    const k = addMon(t.state, 'nh:kobold', 4, 1);
    ent(t.state, k).c.monster!.level = 1;
    const darts = mongets(ctx, k, 'nh:dart')!;
    const it = ent(t.state, darts).c.item!;
    Object.assign(it, { buc: 'uncursed', spe: 0, quantity: 1 });
    delete it.erosion;
    setPoisoned(ctx, darts, true);
    const hp0 = hero.c.hp!.cur;
    const str0 = hero.c.attributes!.str;
    thrwmu(ctx, k, () => true, null);
    const msgs = text(ctx.events);
    return {
      msgs,
      hit: msgs.some((m) => m.startsWith('You are hit by a poisoned dart')),
      hpLost: hp0 - hero.c.hp!.cur,
      strLost: str0 - hero.c.attributes!.str,
    };
  }

  test('a hit costs Strength or hit points (no "was poisoned" line: the name said it)', () => {
    let str = 0;
    let hp = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const r = shoot(seed, false);
      expect(r.msgs[0]).toBe('The kobold throws a poisoned dart!');
      if (!r.hit) continue;
      expect(r.msgs.some((m) => m.endsWith('was poisoned!'))).toBe(false);
      if (r.strLost > 0) str++;
      else if (r.hpLost > 3) hp++; // more than a dart's d3
    }
    expect(str).toBeGreaterThan(0);
    expect(hp).toBeGreaterThan(0);
  });

  test('with poison resistance: "The poison doesn\'t seem to affect you."', () => {
    let hits = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = shoot(seed, true);
      if (!r.hit) continue;
      hits++;
      expect(r.msgs).toContain("The poison doesn't seem to affect you.");
      expect(r.strLost).toBe(0);
      expect(r.hpLost).toBeLessThanOrEqual(3);
    }
    expect(hits).toBeGreaterThan(0);
  });
});

describe('pets and poisoned objects (dogfood())', () => {
  test('a poisoned dart is POISON to a kitten, not to a poison-resistant monster', () => {
    const s = levelSetup();
    const dart = s.floor('nh:dart');
    setPoisoned(s.ctx, dart, true);
    const kitten = addMon(s.state, 'nh:kitten', 2, 1);
    const bee = addMon(s.state, 'nh:killer_bee', 3, 1);
    expect(dogfood(s.ctx, ent(s.state, kitten), ent(s.state, dart))).toBe(POISON);
    expect(dogfood(s.ctx, ent(s.state, bee), ent(s.state, dart))).not.toBe(POISON);
  });
});
