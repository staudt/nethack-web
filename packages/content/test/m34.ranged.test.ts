// m34 step 7: pets' ranged attacks. best_target() picks the best monster lined up within 7
// squares (score_targ(): never her, another pet, a monster next to it or one with a friend behind
// it; hostiles before peacefuls), pet_ranged_attk() makes mattackm()'s ranged attacks at it (a
// hungry pet seldom), and a target that can see answers in kind; mattackm() gains breath, spit and
// thrown or shot missiles (thrwmm()) at a distance. Monsters are pinned (paralysed) in an open
// room with the hero off every line (pets are called directly); outcomes are asserted over repeated tries, not lucky seeds.
// ref: src/dogmove.c find_targ(), find_friends(), score_targ(), best_target(), pet_ranged_attk();
// src/mhitm.c mattackm(); src/mthrowu.c thrwmm(), breamm(), spitmm()
import { inventoryOf, type Ctx, type DefId, type Entity, type EntityId } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { mcansee, mspecUsed, paralyzeMonst, setMblinded, setMspecUsed } from '../src/mstate';
import { edogOf, initedog } from '../src/dog';
import { bestTarget, petRangedAttk, scoreTarg } from '../src/dogranged';
import { M_ATTK, mattackm } from '../src/mhitm';
import { mksobj } from '../src/items';
import { monWield } from '../src/mongear';
import { addMon } from './helpers';
import { levelSetup } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;
/** An open lit room; the hero in the far corner (13, 6), on no row, column or diagonal used. */
const ROOM = [
  '...............',
  '...............',
  '...............',
  '...............',
  '...............',
  '...............',
  '.............@.',
];
const make = (seed = 1): S => levelSetup(ROOM, seed);
const ent = (s: S, id: EntityId): Entity => s.state.entities[String(id)]!;
/** The test's context with the engine's interrupt() (nomul(0)) stubbed. */
const ctxOf = (s: S): Ctx => Object.assign(s.ctx, { interrupt: () => undefined }) as unknown as Ctx;

/** A monster (pinned unless tame) with its kind's level, `hp` hit points, at (x, y). */
function mon(
  s: S,
  def: string,
  x: number,
  y: number,
  o: { hp?: number; tame?: boolean; peaceful?: boolean; free?: boolean } = {},
): EntityId {
  const id = addMon(s.state, def, x, y, { peaceful: o.peaceful ?? false });
  const d = s.ctx.defs.monster(def as DefId);
  const e = ent(s, id);
  e.c.monster!.level = d.level;
  const hp = o.hp ?? 500;
  e.c.hp = { cur: hp, max: hp };
  // (a helpless monster makes no attack: pets and answering targets are left free)
  if (!o.tame && !o.free) paralyzeMonst(ctxOf(s), id, 1000);
  if (o.tame) {
    e.c.monster!.tame = 10;
    initedog(ctxOf(s), id, true);
    edogOf(ctxOf(s), id)!.hungrytime = 1000; // well fed
  }
  return id;
}
const hpOf = (s: S, id: EntityId): number => ent(s, id).c.hp?.cur ?? 0;
const targDef = (t: ReturnType<typeof bestTarget>): string | null =>
  t === null ? null : t === 'you' ? 'you' : t.def;

describe('score_targ() and best_target()', () => {
  test('a hostile lined up 3 squares away is a target; next to the pet, or a pet, it is not', () => {
    const s = make();
    const c = ctxOf(s);
    const cub = ent(s, mon(s, 'nh:winter_wolf_cub', 2, 3, { tame: true }));
    const jackal = ent(s, mon(s, 'nh:jackal', 5, 3));
    expect(scoreTarg(c, cub, jackal)).toBeGreaterThan(0);
    expect(targDef(bestTarget(c, cub, false))).toBe('nh:jackal');
    // next to it: no ranged attack at point blank
    const near = ent(s, mon(s, 'nh:jackal', 3, 2));
    expect(scoreTarg(c, cub, near)).toBe(-3000);
    // another pet is never targeted
    const kitten = ent(s, mon(s, 'nh:kitten', 2, 6, { tame: true }));
    expect(scoreTarg(c, cub, kitten)).toBe(-3000);
    // the jackal stays the best target
    expect(targDef(bestTarget(c, cub, false))).toBe('nh:jackal');
  });

  test('never her, nor a monster with her or a pet behind it; a blind pet sees none', () => {
    const s = make();
    const c = ctxOf(s);
    // the pet on her row: she is lined up 6 squares east of it
    const cub = ent(s, mon(s, 'nh:winter_wolf_cub', 7, 6, { tame: true }));
    expect(scoreTarg(c, cub, 'you')).toBe(-3000);
    expect(bestTarget(c, cub, false)).toBeNull();
    // forced (the steed's #monster): the best of the bad ones, her
    expect(targDef(bestTarget(c, cub, true))).toBe('you');
    // a jackal between the pet and her: she is behind it
    const jackal = ent(s, mon(s, 'nh:jackal', 10, 6));
    expect(scoreTarg(c, cub, jackal)).toBe(-3000);
    expect(bestTarget(c, cub, false)).toBeNull();
    // a jackal with another pet behind it
    const j2 = ent(s, mon(s, 'nh:jackal', 7, 3));
    const kitten = mon(s, 'nh:kitten', 7, 1, { tame: true });
    expect(scoreTarg(c, cub, j2)).toBe(-3000);
    expect(bestTarget(c, cub, false)).toBeNull();
    // with the kitten gone the jackal north of it is a target, unless the pet is blind
    s.ctx.remove(kitten);
    expect(targDef(bestTarget(c, cub, false))).toBe('nh:jackal');
    setMblinded(c, cub.id, 10);
    expect(mcansee(c, cub.id)).toBe(false);
    expect(bestTarget(c, cub, false)).toBeNull();
  });

  test('hostiles before peacefuls; quest friendlies never; passive monsters last', () => {
    const s = make();
    const c = ctxOf(s);
    const cub = ent(s, mon(s, 'nh:winter_wolf_cub', 2, 3, { tame: true }));
    const hostile = ent(s, mon(s, 'nh:jackal', 5, 3));
    const peaceful = ent(s, mon(s, 'nh:jackal', 2, 0, { peaceful: true }));
    const blob = ent(s, mon(s, 'nh:acid_blob', 5, 0));
    // rnd(5) is the only draw: the hostile's 10 points always win, the blob's -1000 always lose
    for (let i = 0; i < 20; i++) {
      const h = scoreTarg(c, cub, hostile);
      const p = scoreTarg(c, cub, peaceful);
      const b = scoreTarg(c, cub, blob);
      expect(h - p).toBeGreaterThanOrEqual(6);
      expect(b).toBeLessThan(0);
    }
    expect(targDef(bestTarget(c, cub, false))).toBe('nh:jackal');
    expect(bestTarget(c, cub, false)).not.toBe(peaceful);
  });
});

describe('pet_ranged_attk()', () => {
  /** Tries `n` times from a fresh breath; counts the tries the pet attacked from afar. */
  function tries(s: S, cub: EntityId, n: number): number {
    const c = ctxOf(s);
    let done = 0;
    for (let i = 0; i < n; i++) {
      setMspecUsed(c, cub, 0);
      if (petRangedAttk(c, cub, false) === 'done') done++;
    }
    return done;
  }

  test('a tame winter wolf cub breathes frost at a hostile 3 squares away, not next to it', () => {
    const s = make();
    const c = ctxOf(s);
    const cub = mon(s, 'nh:winter_wolf_cub', 2, 3, { tame: true });
    const jackal = mon(s, 'nh:jackal', 5, 3, { hp: 5000 });
    const before = edogOf(c, cub)!.hungrytime;
    const n = tries(s, cub, 30);
    expect(n).toBeGreaterThan(10); // 2 times in 3
    expect(hpOf(s, jackal)).toBeLessThan(5000);
    expect(mspecUsed(c, cub)).toBeGreaterThan(0); // the breath is used up for a while
    // every breath made it 10 turns hungrier
    expect(edogOf(c, cub)!.hungrytime).toBeLessThan(before);
    // next to it: nothing from afar, and mattackm() makes no breath at point blank
    const s2 = make();
    const c2 = ctxOf(s2);
    const cub2 = mon(s2, 'nh:winter_wolf_cub', 2, 3, { tame: true });
    const near = mon(s2, 'nh:jackal', 3, 3, { hp: 5000 });
    expect(tries(s2, cub2, 30)).toBe(0);
    for (let i = 0; i < 10; i++) {
      setMspecUsed(c2, cub2, 0);
      mattackm(c2, cub2, near);
      expect(mspecUsed(c2, cub2)).toBe(0); // never breathed
    }
  });

  test('a hungry pet seldom breathes', () => {
    const s = make();
    const c = ctxOf(s);
    const cub = mon(s, 'nh:winter_wolf_cub', 2, 3, { tame: true });
    mon(s, 'nh:jackal', 5, 3, { hp: 50000 });
    const fed = tries(s, cub, 150);
    // hungry: more than DOG_HUNGRY turns past its hungrytime
    s.state.turn = 2000;
    edogOf(c, cub)!.hungrytime = 1000;
    const hungry = tries(s, cub, 150);
    expect(fed).toBeGreaterThan(70); // about 2 in 3
    expect(hungry).toBeLessThan(fed / 2); // about 2 in 15
  });

  test('a target with eyes that sees answers with its own breath; a blind one does not', () => {
    const s = make(2); // searched: 1 answered only 5 times in 30 after m35 step 6
    const c = ctxOf(s);
    const cub = mon(s, 'nh:winter_wolf_cub', 2, 3, { tame: true });
    const wolf = mon(s, 'nh:winter_wolf_cub', 5, 3, { hp: 50000, free: true });
    let answered = 0;
    for (let i = 0; i < 30; i++) {
      setMspecUsed(c, cub, 0);
      setMspecUsed(c, wolf, 0);
      petRangedAttk(c, cub, false);
      if (mspecUsed(c, wolf) > 0) answered++;
    }
    expect(answered).toBeGreaterThan(5);
    // blind, it cannot see where the breath came from
    setMblinded(c, wolf, 1000);
    for (let i = 0; i < 30; i++) {
      setMspecUsed(c, cub, 0);
      setMspecUsed(c, wolf, 0);
      petRangedAttk(c, cub, false);
      expect(mspecUsed(c, wolf)).toBe(0);
    }
  });

  test('a tame soldier with a bow shoots arrows at a hostile (thrwmm())', () => {
    const s = make();
    const c = ctxOf(s);
    const soldier = mon(s, 'nh:soldier', 2, 3, { tame: true });
    const bow = mksobj(c, s.ctx.defs.object('nh:bow' as DefId), {
      init: false,
      carriedBy: soldier,
    });
    mksobj(c, s.ctx.defs.object('nh:arrow' as DefId), {
      init: false,
      carriedBy: soldier,
      quantity: 40,
    });
    monWield(c, soldier, ent(s, bow), false);
    const jackal = mon(s, 'nh:jackal', 6, 3, { hp: 5000 });
    const arrows = (): number =>
      inventoryOf(s.state, soldier)
        .filter((o) => o.def === 'nh:arrow')
        .reduce((n, o) => n + (o.c.item?.quantity ?? 0), 0);
    let done = 0;
    for (let i = 0; i < 10; i++) if (petRangedAttk(c, soldier, false) === 'done') done++;
    expect(done).toBe(10);
    expect(arrows()).toBeLessThan(40);
    expect(hpOf(s, jackal)).toBeLessThan(5000);
    // the same through mattackm() at a distance
    expect(mattackm(c, soldier, jackal) & M_ATTK.HIT).toBe(M_ATTK.HIT);
  });
});
