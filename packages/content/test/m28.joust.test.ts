// m28 step 4: jousting with a lance from a steed, riding's to-hit penalty and damage bonus, a
// polearm or lance used next to her from a steed, and kicking the steed (galloping or being
// thrown). Outcomes are asserted; rolls are searched over seeds on cloned states.
// ref: src/uhitm.c joust(), hmon_hitmon_jousting(), mhurtle_to_doom(), hmon_hitmon_weapon();
// src/weapon.c weapon_hit_bonus(), weapon_dam_bonus(); src/dokick.c dokick(); src/steed.c
// kick_steed(); src/timeout.c nh_timeout() (u.ugallop)
import {
  createEngine,
  getPlayer,
  seedRng,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
  type PlayerAction,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { findRollToHit, heroWeapon, joust, knownHitum } from '../src/combat';
import { initedog } from '../src/dog';
import { mksobj, nhData } from '../src/items';
import { paralyzeMonst } from '../src/mstate';
import { P, setItimeout } from '../src/props';
import { putSaddleOnMon } from '../src/saddle';
import {
  P_BASIC,
  P_EXPERT,
  P_RESTRICTED,
  P_SKILLED,
  P_UNSKILLED,
  ridingDamBonus,
  ridingHitBonus,
} from '../src/skills';
import { heroMovement } from '../src/stats';
import { mountSteed } from '../src/steed';
import { riding, setUmoved, steedState } from '../src/steedstate';
import { setSwapWep, setTwoweap } from '../src/wield';
import { addMon, playAs } from './helpers';
import { plainKit, render } from './itemHelpers';
import { mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'jt',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'jt:run',
      labelKey: 'jt',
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
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
const texts = (r: StepResult): string[] => textsOf(r.events);

type M = ReturnType<typeof mapSetup>;
const ROOM = ['-------------', '|...........|', '|...@.......|', '|...........|', '-------------'];

function runOn(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(eng.step(state, { type: 'mod', action: 'jt:run' as DefId }));
}
const run = (m: M, fn: (ctx: Ctx) => void): string[] => runOn(m.state, fn);
const step = (m: M, a: PlayerAction): StepResult => eng.stepAll(m.state, a);
const act = (m: M, action: string, args?: Record<string, unknown>): StepResult =>
  step(m, { type: 'mod', action: action as DefId, ...(args ? { args: args as never } : {}) });
const answer = (m: M, value: unknown): StepResult => {
  const p = m.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return eng.stepAll(m.state, { type: 'answer', promptId: p.id, value: value as never });
};
const hero = (s: GameState): Entity => getPlayer(s);
const ent = (s: GameState, id: EntityId): Entity | undefined => s.entities[String(id)];
const skills = (s: GameState): Record<string, number> => {
  const d = nhData({ state: s });
  d.skills ??= {};
  return d.skills;
};

/** A Knight (experience level 20, Str 10: no Str damage bonus) in a lit room, at (4, 2). */
function make(seed = 1): M {
  const m = mapSetup(ROOM, { seed });
  plainKit(m.state);
  playAs(m.state, 'knight');
  const h = hero(m.state);
  h.c.hp = { cur: 500, max: 500 };
  h.c.experience!.level = 20;
  Object.assign(h.c.attributes!, { str: 10, dex: 10 });
  for (const e of Object.values(m.state.entities))
    if (e?.c.item?.carriedBy === m.state.playerId && e.c.item.equipped === 'weapon')
      e.c.item.equipped = null;
  return m;
}

/** Mounts a tame saddled pony east of her (forced): she is at (5, 2). */
function mounted(m: M): EntityId {
  const id = addMon(m.state, 'nh:pony', 5, 2, { peaceful: true });
  const e = ent(m.state, id)!;
  e.c.monster!.level = 3;
  e.c.hp = { cur: 40, max: 40 };
  run(m, (ctx) => {
    initedog(ctx, id, true);
    putSaddleOnMon(ctx, null, id);
  });
  e.c.monster!.tame = 20;
  run(m, (ctx) => void mountSteed(ctx, ent(m.state, id)!, true));
  expect(steedState(m.state)?.id).toBe(id);
  return id;
}

/** A weapon of kind `def` wielded. */
function wield(m: M, def: string): EntityId {
  let id = 0;
  run(m, (ctx) => {
    id = mksobj(ctx, ctx.defs.object(def as DefId), { init: false, carriedBy: ctx.state.playerId });
    const it = ent(ctx.state, id)!.c.item!;
    it.buc = 'uncursed';
    it.spe = 0;
    it.equipped = 'weapon';
  });
  return id;
}

/** A pinned monster at (x, y) with many hit points. */
function target(m: M, def = 'nh:jackal', x = 6, y = 2, hp = 200): EntityId {
  const id = addMon(m.state, def, x, y);
  const e = ent(m.state, id)!;
  e.c.hp = { cur: hp, max: hp };
  e.c.actor!.speed = 0;
  return id;
}

/** The hit `knownHitum()` lands on `mon` with her wielded weapon, on a copy reseeded with `seed`. */
function blow(base: GameState, mon: EntityId, seed: number) {
  const s = structuredClone(base);
  s.rng.core = seedRng(seed);
  const hp0 = ent(s, mon)!.c.hp!.cur;
  const msgs = runOn(s, (ctx) => {
    const w = Object.values(ctx.state.entities).find(
      (e) => e?.c.item?.carriedBy === ctx.state.playerId && e.c.item.equipped === 'weapon',
    );
    knownHitum(ctx, mon, heroWeapon(ctx, w ?? null), true, null);
  });
  const m2 = ent(s, mon);
  return { s, msgs, lost: m2?.c.hp ? hp0 - m2.c.hp.cur : null, pos: m2?.c.pos };
}

/** joust() on a copy reseeded with `seed`. */
function joustOn(base: GameState, mon: EntityId, lance: EntityId, seed: number): number {
  const s = structuredClone(base);
  s.rng.core = seedRng(seed);
  let r = 0;
  runOn(s, (ctx) => {
    r = joust(ctx, ent(ctx.state, mon)!, ent(ctx.state, lance)!);
  });
  return r;
}

describe('the riding bonuses', () => {
  test("weapon_hit_bonus()'s and weapon_dam_bonus()'s riding terms", () => {
    const lv = [P_RESTRICTED, P_UNSKILLED, P_BASIC, P_SKILLED, P_EXPERT];
    expect(lv.map((skill) => ridingHitBonus({ skill, twoweap: false }))).toEqual([
      -2, -2, -1, 0, 0,
    ]);
    expect(lv.map((skill) => ridingHitBonus({ skill, twoweap: true }))).toEqual([
      -4, -4, -3, -2, -2,
    ]);
    expect(ridingHitBonus(null)).toBe(0);
    expect(lv.map((skill) => ridingDamBonus({ skill, twoweap: false }))).toEqual([0, 0, 0, 1, 2]);
    // not for a blow of two-weapon combat
    expect(ridingDamBonus({ skill: P_EXPERT, twoweap: true }, true)).toBe(0);
    expect(ridingDamBonus(null)).toBe(0);
  });

  test('to-hit: -2 unskilled, -1 basic, 0 skilled while mounted', () => {
    const m = make();
    wield(m, 'nh:long_sword');
    const jackal = target(m);
    const toHit = (): number => {
      let t = 0;
      run(m, (ctx) => {
        const w = Object.values(ctx.state.entities).find(
          (e) => e?.c.item?.carriedBy === ctx.state.playerId && e.c.item.equipped === 'weapon',
        );
        t = findRollToHit(ctx, jackal, 'weapon', heroWeapon(ctx, w ?? null));
      });
      return t;
    };
    const foot = toHit();
    mounted(m);
    const got = [P_UNSKILLED, P_BASIC, P_SKILLED, P_EXPERT].map((lv) => {
      skills(m.state)['riding'] = lv;
      return toHit() - foot;
    });
    expect(got).toEqual([-2, -1, 0, 0]);
  });

  test('damage: +1 skilled, +2 expert while mounted (same rolls)', () => {
    const m = make();
    wield(m, 'nh:long_sword');
    skills(m.state)['long_sword'] = P_BASIC;
    const jackal = target(m);
    const footLost = blow(m.state, jackal, 7).lost!;
    mounted(m);
    const got = [P_UNSKILLED, P_BASIC, P_SKILLED, P_EXPERT].map((lv) => {
      skills(m.state)['riding'] = lv;
      return blow(m.state, jackal, 7).lost! - footLost;
    });
    expect(got).toEqual([0, 0, 1, 2]);
  });
});

describe('jousting', () => {
  test('the odds follow her lance skill; never fumbling, stunned, trapped or not wielded', () => {
    const m = make();
    mounted(m);
    const lance = wield(m, 'nh:lance');
    const jackal = target(m);
    const rate = (lv: number): number => {
      skills(m.state)['lance'] = lv;
      let n = 0;
      for (let seed = 1; seed <= 400; seed++) if (joustOn(m.state, jackal, lance, seed)) n++;
      return n / 400;
    };
    // expert 80%, skilled 60%, basic 40%, unskilled (and restricted) 20%
    expect(rate(P_EXPERT)).toBeGreaterThan(0.72);
    expect(rate(P_SKILLED)).toBeGreaterThan(0.52);
    expect(rate(P_SKILLED)).toBeLessThan(0.68);
    expect(rate(P_BASIC)).toBeGreaterThan(0.32);
    expect(rate(P_BASIC)).toBeLessThan(0.48);
    expect(rate(P_RESTRICTED)).toBeLessThan(0.27);
    expect(rate(P_RESTRICTED)).toBeGreaterThan(0.13);
    skills(m.state)['lance'] = P_EXPERT;
    const never = (): boolean => {
      for (let seed = 1; seed <= 30; seed++)
        if (joustOn(m.state, jackal, lance, seed) !== 0) return false;
      return true;
    };
    expect(never()).toBe(false);
    setItimeout(m.state, hero(m.state), P.FUMBLING, 50);
    expect(never()).toBe(true);
    setItimeout(m.state, hero(m.state), P.FUMBLING, 0);
    setItimeout(m.state, hero(m.state), P.STUNNED, 50);
    expect(never()).toBe(true);
    setItimeout(m.state, hero(m.state), P.STUNNED, 0);
    expect(never()).toBe(false);
    ent(m.state, lance)!.c.item!.equipped = null;
    expect(never()).toBe(true);
  });

  test('"You joust the jackal!": d(2, 10) more, a skill point, and the jackal knocked back', () => {
    const m = make();
    mounted(m);
    wield(m, 'nh:lance');
    skills(m.state)['lance'] = P_EXPERT;
    const jackal = target(m);
    let found = 0;
    for (let seed = 1; seed <= 60 && !found; seed++) {
      const r = blow(m.state, jackal, seed);
      if (r.msgs.includes('You joust the jackal!')) {
        found = seed;
        // dmgval d6 (a lance does d6 to small monsters) + d(2, 10): at least 3
        expect(r.lost).toBeGreaterThanOrEqual(3);
        expect(r.msgs).not.toContain('You hit the jackal!');
        // hurtled one square away from her (she is at (5, 2))
        expect(r.pos).toMatchObject({ x: 7, y: 2 });
        // even a minimal hit trains the lance
        expect(nhData({ state: r.s }).skillAdvance?.['lance'] ?? 0).toBeGreaterThan(
          nhData({ state: m.state }).skillAdvance?.['lance'] ?? 0,
        );
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  test('a killing joust does not hurtle; an ordinary hit does not either', () => {
    const m = make();
    mounted(m);
    wield(m, 'nh:lance');
    skills(m.state)['lance'] = P_BASIC;
    const jackal = target(m, 'nh:jackal', 6, 2, 3);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const r = blow(m.state, jackal, seed);
      if (r.msgs.includes('You joust the jackal!')) {
        expect(r.msgs).toContain('You kill the jackal!');
        seen.add('joust');
      } else if (r.msgs.some((t) => t.startsWith('You hit the jackal'))) {
        expect(r.pos).toMatchObject({ x: 6, y: 2 });
        seen.add('hit');
      }
    }
    expect(seen).toEqual(new Set(['joust', 'hit']));
  });

  test('"Your lance shatters on impact!": the lance is gone', () => {
    const m = make();
    mounted(m);
    const lance = wield(m, 'nh:lance');
    skills(m.state)['lance'] = P_EXPERT;
    const jackal = target(m);
    let found = 0;
    for (let seed = 1; seed <= 3000 && !found; seed++) {
      const r = blow(m.state, jackal, seed);
      if (r.msgs.includes('Your lance shatters on impact!')) {
        found = seed;
        expect(r.msgs[0]).toMatch(/^You joust the jackal[.!]$/);
        expect(ent(r.s, lance)).toBeUndefined();
      }
    }
    expect(found).toBeGreaterThan(0);
  });

  test('two-weapon combat: the second lance jousts for d(2, 2), the worse skill rules', () => {
    const m = make();
    mounted(m);
    const sword = wield(m, 'nh:long_sword');
    let lance = 0;
    run(m, (ctx) => {
      lance = mksobj(ctx, ctx.defs.object('nh:lance'), {
        init: false,
        carriedBy: ctx.state.playerId,
      });
      setSwapWep(ctx, lance);
      setTwoweap(ctx, sword);
    });
    skills(m.state)['lance'] = P_EXPERT;
    skills(m.state)['two_weapon'] = P_EXPERT;
    const jackal = target(m);
    let n = 0;
    for (let seed = 1; seed <= 100; seed++) if (joustOn(m.state, jackal, lance, seed)) n++;
    expect(n).toBeGreaterThan(60);
    skills(m.state)['two_weapon'] = P_UNSKILLED;
    n = 0;
    for (let seed = 1; seed <= 100; seed++) if (joustOn(m.state, jackal, lance, seed)) n++;
    expect(n).toBeLessThan(35);
  });
});

describe('a polearm or lance next to her', () => {
  test('on foot it does 1-2; from a steed it is a melee blow (and a lance on foot never jousts)', () => {
    const m = make();
    wield(m, 'nh:halberd');
    skills(m.state)['polearms'] = P_BASIC;
    const jackal = target(m);
    const foot: number[] = [];
    for (let seed = 1; seed <= 30; seed++) foot.push(blow(m.state, jackal, seed).lost!);
    expect(Math.max(...foot)).toBeLessThanOrEqual(2);
    mounted(m);
    skills(m.state)['riding'] = P_BASIC;
    const rode: number[] = [];
    for (let seed = 1; seed <= 30; seed++) rode.push(blow(m.state, jackal, seed).lost!);
    // a halberd does d10 to a small monster
    expect(Math.max(...rode)).toBeGreaterThan(2);
    // and the blow trains polearms
    const adv = (s: GameState): number => nhData({ state: s }).skillAdvance?.['polearms'] ?? 0;
    let trained = false;
    for (let seed = 1; seed <= 30 && !trained; seed++)
      trained = adv(blow(m.state, jackal, seed).s) > adv(m.state);
    expect(trained).toBe(true);

    const f = make();
    wield(f, 'nh:lance');
    skills(f.state)['lance'] = P_EXPERT;
    const j2 = target(f);
    for (let seed = 1; seed <= 30; seed++) {
      const r = blow(f.state, j2, seed);
      expect(r.msgs.join(' ')).not.toContain('joust');
      expect(r.lost).toBeLessThanOrEqual(2);
    }
  });
});

describe('kicking the steed', () => {
  test('riding, #kick offers only "Kick your steed" on herself', () => {
    const m = make();
    const labels = (kind: 'self' | 'cell', x = 0, y = 0): string[] =>
      eng
        .query(m.state)
        .actionsFor(kind === 'self' ? { kind: 'self' } : { kind: 'cell', pos: { x, y } })
        .map((o) => o.labelKey);
    expect(labels('self')).toContain('action.nh:kick');
    mounted(m);
    expect(labels('self')).toContain('action.nh:kick_steed');
    expect(labels('self')).not.toContain('action.nh:kick');
    // no other kick offer next to her
    for (const [x, y] of [
      [6, 2],
      [4, 2],
      [5, 1],
    ] as const)
      expect(labels('cell', x, y).filter((l) => l.startsWith('action.nh:kick'))).toEqual([]);
  });

  test('"Kick your steed?": no costs nothing; yes kicks it', () => {
    const m = make();
    mounted(m);
    const t0 = m.state.turn;
    act(m, 'nh:kick');
    expect(m.state.pendingPrompt?.prompt.key).toBe('kick.steed_confirm');
    texts(answer(m, false));
    expect(m.state.turn).toBe(t0);
    act(m, 'nh:kick');
    const t = texts(answer(m, true));
    expect(t[0]).toBe('You kick the saddled pony.');
    expect(m.state.turn).toBe(t0 + 1);
  });

  test('it gallops or throws her, and loses a point of tameness', () => {
    const outcomes = new Set<string>();
    for (let seed = 1; seed <= 40 && outcomes.size < 2; seed++) {
      const m = make(seed);
      const id = mounted(m);
      // a low-level rider: u.ulevel + mtame < rnd(20) can throw her
      hero(m.state).c.experience!.level = 1;
      ent(m.state, id)!.c.monster!.tame = 10;
      const t = texts(act(m, 'nh:kick', { steed: true }));
      expect(t[0]).toBe('You kick the saddled pony.');
      expect(ent(m.state, id)!.c.monster!.tame).toBe(9);
      if (t.includes('The saddled pony gallops!')) {
        outcomes.add('gallop');
        const g = steedState(m.state)!.gallop!;
        // rn1(20, 30), one turn already counted down
        expect(g).toBeGreaterThanOrEqual(29);
        expect(g).toBeLessThanOrEqual(48);
      } else {
        expect(t).toContain('You are thrown off of the saddled pony!');
        expect(riding(m.state)).toBe(false);
        outcomes.add('thrown');
      }
    }
    expect(outcomes).toEqual(new Set(['gallop', 'thrown']));
  });

  test('the last point of tameness throws her and the leash comes off', () => {
    const m = make();
    const id = mounted(m);
    ent(m.state, id)!.c.monster!.tame = 1;
    const t = texts(act(m, 'nh:kick', { steed: true }));
    expect(t).toContain('You are thrown off of the saddled pony!');
    expect(riding(m.state)).toBe(false);
    expect(ent(m.state, id)!.c.monster!.tame).toBeUndefined();
  });

  test('a sleeping steed rouses or does not respond; a paralyzed one stirs', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30 && seen.size < 2; seed++) {
      const m = make(seed);
      const id = mounted(m);
      ent(m.state, id)!.c.monster!.asleep = true;
      const t = texts(act(m, 'nh:kick', { steed: true }));
      if (
        t.includes('It rouses itself!') ||
        t.includes('He rouses himself!') ||
        t.includes('She rouses herself!')
      ) {
        expect(ent(m.state, id)!.c.monster!.asleep).toBe(false);
        seen.add('rouses');
      } else {
        expect(t.some((x) => /^(He|She|It) does not respond\.$/.test(x))).toBe(true);
        seen.add('none');
      }
      expect(ent(m.state, id)!.c.monster!.tame).toBe(20); // no tameness lost
    }
    expect(seen).toEqual(new Set(['rouses', 'none']));
    let stirred = false;
    for (let seed = 1; seed <= 30 && !stirred; seed++) {
      const m = make(seed);
      const id = mounted(m);
      run(m, (ctx) => paralyzeMonst(ctx, id, 10));
      const t = texts(act(m, 'nh:kick', { steed: true }));
      if (t.some((x) => /^(He|She|It) stirs\.$/.test(x))) stirred = true;
    }
    expect(stirred).toBe(true);
  });

  test('galloping: faster while she runs; "The saddled pony stops galloping."', () => {
    const m = make();
    mounted(m);
    const avg = (gallop: boolean): number => {
      let sum = 0;
      run(m, (ctx) => {
        const st = steedState(ctx.state) as { gallop?: number };
        if (gallop) st.gallop = 40;
        else delete st.gallop;
        ctx.state.occupation = { action: { type: 'mod', action: 'nh:run' as DefId }, data: null };
        for (let i = 0; i < 300; i++) {
          setUmoved(ctx);
          sum += heroMovement(ctx, ctx.state.playerId);
        }
        ctx.state.occupation = null;
      });
      return sum / 300;
    };
    expect(avg(false)).toBe(12);
    // 4/3 or 5/3 of 12: 16 or 20, randomly rounded to multiples of 12
    expect(avg(true)).toBeGreaterThan(15);
    (steedState(m.state) as { gallop?: number }).gallop = 2;
    expect(texts(step(m, { type: 'wait' }))).not.toContain('The saddled pony stops galloping.');
    expect(texts(step(m, { type: 'wait' }))).toContain('The saddled pony stops galloping.');
    expect(steedState(m.state)?.gallop).toBeUndefined();
  });
});
