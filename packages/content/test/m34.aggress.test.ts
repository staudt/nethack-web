// m34 step 5: monsters fighting and displacing each other. mm_aggression(): purple worms go for
// shriekers (the bite leaves one at 1 HP for the engulf), zombie makers and the living fight
// unless both were made with the level (or either is unique, or on the Castle), pets never fight
// pets; a confused monster attacks what is in its way (ALLOW_ALL); mm_displacement() and
// mdisplacem(): a Rider moves a monster out of its way, never a trapped one. Monsters stand in a
// one-square-wide corridor so the square they step to is the only one they have; outcomes are
// asserted. ref: src/mon.c mfndpos(), mm_aggression(), mm_displacement(); src/monmove.c m_move(),
// m_move_aggress(), should_displace(); src/mhitm.c mdisplacem(); src/makemon.c makemon()
import { type Ctx, type DefId, type Entity, type EntityId } from '@nh/core';
import { describe, expect, test } from 'vitest';
import {
  isMgenmklev,
  paralyzeMonst,
  setCancelled,
  setMConfused,
  setMgenmklev,
} from '../src/mstate';
import { ALLOW_M, ALLOW_MDISP, ALLOW_TM, mmAggression, mmDisplacement } from '../src/monmove';
import { setMtrapped } from '../src/trapstate';
import { initedog } from '../src/dog';
import { makemon } from '../src/generation';
import { addMon } from './helpers';
import { levelSetup } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;
/** A one-square-wide corridor, the hero at its east end (12, 1). */
const CORRIDOR = ['             ', ' ...........@', '             '];
const make = (seed = 1): S => levelSetup(CORRIDOR, seed);
const ent = (s: S, id: EntityId): Entity => s.state.entities[String(id)]!;
const ctxOf = (s: S): Ctx => s.ctx as unknown as Ctx;

/** A monster with its kind's level and speed, `hp` hit points, at (x, y). */
function mon(
  s: S,
  def: string,
  x: number,
  y: number,
  o: { hp?: number; pinned?: boolean; tame?: boolean; peaceful?: boolean } = {},
): EntityId {
  const id = addMon(s.state, def, x, y, { peaceful: o.peaceful ?? false });
  const d = s.ctx.defs.monster(def as DefId);
  const e = ent(s, id);
  e.c.monster!.level = d.level;
  e.c.actor!.speed = d.speed;
  const hp = o.hp ?? 100;
  e.c.hp = { cur: hp, max: hp };
  if (o.pinned) paralyzeMonst(ctxOf(s), id, 1000);
  if (o.tame) {
    e.c.monster!.tame = 10;
    initedog(ctxOf(s), id, true);
  }
  return id;
}
const wait = (s: S): string[] => s.text(s.mod('nh:waitanyway'));
const alive = (s: S, id: EntityId): boolean =>
  s.state.entities[String(id)]?.c.monster !== undefined;
const hpOf = (s: S, id: EntityId): number => ent(s, id).c.hp?.cur ?? 0;
const posOf = (s: S, id: EntityId): string => {
  const p = ent(s, id).c.pos!;
  return `${p.x},${p.y}`;
};

describe('mm_aggression()', () => {
  test('purple worms go for shriekers; zombies and the living fight both ways', () => {
    const s = make();
    const c = ctxOf(s);
    const worm = ent(s, mon(s, 'nh:purple_worm', 3, 1));
    const baby = ent(s, mon(s, 'nh:baby_purple_worm', 5, 1));
    const shrieker = ent(s, mon(s, 'nh:shrieker', 4, 1));
    expect(mmAggression(c, worm, shrieker)).toBe(ALLOW_M | ALLOW_TM);
    expect(mmAggression(c, baby, shrieker)).toBe(ALLOW_M | ALLOW_TM);
    expect(mmAggression(c, shrieker, worm)).toBe(0);
    const zombie = ent(s, mon(s, 'nh:kobold_zombie', 7, 1));
    const gnome = ent(s, mon(s, 'nh:gnome', 8, 1));
    const jackal = ent(s, mon(s, 'nh:jackal', 9, 1));
    expect(mmAggression(c, zombie, gnome)).toBe(ALLOW_M | ALLOW_TM);
    expect(mmAggression(c, gnome, zombie)).toBe(ALLOW_M | ALLOW_TM);
    // a jackal has no zombie form; a zombie has none either (Z stays as it is)
    expect(mmAggression(c, zombie, jackal)).toBe(0);
    expect(mmAggression(c, zombie, ent(s, mon(s, 'nh:gnome_zombie', 10, 1)))).toBe(0);
    // one made with the level is enough; two are not
    setMgenmklev(c, zombie.id);
    expect(mmAggression(c, zombie, gnome)).toBe(ALLOW_M | ALLOW_TM);
    setMgenmklev(c, gnome.id);
    expect(mmAggression(c, zombie, gnome)).toBe(0);
    expect(mmAggression(c, gnome, zombie)).toBe(0);
    // a cancelled zombie makes no zombies
    const z2 = ent(s, mon(s, 'nh:kobold_zombie', 2, 1));
    const g2 = ent(s, mon(s, 'nh:gnome', 1, 1));
    expect(mmAggression(c, z2, g2)).toBe(ALLOW_M | ALLOW_TM);
    setCancelled(c, z2.id);
    expect(mmAggression(c, z2, g2)).toBe(0);
  });

  test('never against a unique monster, never pet against pet', () => {
    const s = make();
    const c = ctxOf(s);
    const zombie = ent(s, mon(s, 'nh:human_zombie', 3, 1));
    const oracle = ent(s, mon(s, 'nh:oracle', 4, 1, { peaceful: true }));
    expect(mmAggression(c, zombie, oracle)).toBe(0);
    expect(mmAggression(c, oracle, zombie)).toBe(0);
    const worm = ent(s, mon(s, 'nh:purple_worm', 6, 1, { tame: true }));
    const shrieker = ent(s, mon(s, 'nh:shrieker', 7, 1, { tame: true }));
    expect(mmAggression(c, worm, shrieker)).toBe(0);
  });

  test('makemon() marks the monsters made with the level', () => {
    const s = make();
    const c = ctxOf(s);
    const gnome = s.ctx.defs.monster('nh:gnome' as DefId);
    const a = makemon(c, gnome, { x: 3, y: 1 }, { inMklev: true });
    const b = makemon(c, gnome, { x: 4, y: 1 });
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(isMgenmklev(c, a!)).toBe(true);
    expect(isMgenmklev(c, b!)).toBe(false);
  });
});

describe('monsters fight where mm_aggression() lets them', () => {
  test('a purple worm attacks a shrieker in its way; its bite never kills it', () => {
    const s = make();
    const worm = mon(s, 'nh:purple_worm', 1, 1);
    const shrieker = mon(s, 'nh:shrieker', 2, 1, { pinned: true, hp: 3 });
    const seen: string[] = [];
    for (let i = 0; i < 40 && alive(s, shrieker); i++) {
      seen.push(...wait(s));
      // the bite leaves it at 1 HP at least: only the engulf kills it
      if (alive(s, shrieker)) expect(hpOf(s, shrieker)).toBeGreaterThanOrEqual(1);
    }
    expect(alive(s, shrieker)).toBe(false);
    expect(alive(s, worm)).toBe(true);
    expect(seen.join(' ')).toMatch(/purple worm (swallows|engulfs)/);
    expect(seen.join(' ')).not.toMatch(/purple worm (kills|destroys) the shrieker/);
  });

  test('a kobold zombie attacks a gnome in its way unless both were made with the level', () => {
    for (const both of [false, true]) {
      const s = make();
      const z = mon(s, 'nh:kobold_zombie', 1, 1);
      const g = mon(s, 'nh:gnome', 2, 1, { pinned: true });
      if (both) {
        setMgenmklev(ctxOf(s), z);
        setMgenmklev(ctxOf(s), g);
      }
      for (let i = 0; i < 30; i++) wait(s);
      if (both) {
        expect(hpOf(s, g)).toBe(100);
        expect(posOf(s, z)).toBe('1,1');
      } else expect(hpOf(s, g)).toBeLessThan(100);
    }
  });

  test('a confused jackal attacks a newt in its way; a calm one does not', () => {
    for (const conf of [false, true]) {
      const s = make();
      const j = mon(s, 'nh:jackal', 1, 1);
      const n = mon(s, 'nh:newt', 2, 1, { pinned: true });
      for (let i = 0; i < 20; i++) {
        if (conf) setMConfused(ctxOf(s), j, true);
        wait(s);
      }
      if (conf) expect(alive(s, n) ? hpOf(s, n) : 0).toBeLessThan(100);
      else expect(hpOf(s, n)).toBe(100);
    }
  });

  test('two pets side by side never fight', () => {
    const s = make();
    const a = mon(s, 'nh:jackal', 1, 1, { tame: true });
    const b = mon(s, 'nh:jackal', 2, 1, { tame: true, pinned: true });
    for (let i = 0; i < 30; i++) wait(s);
    expect(hpOf(s, a)).toBe(100);
    expect(hpOf(s, b)).toBe(100);
  });
});

describe('Riders displace monsters', () => {
  test('mm_displacement(): smaller or not, not trapped, not another Rider of its level', () => {
    const s = make();
    const c = ctxOf(s);
    const death = ent(s, mon(s, 'nh:death', 3, 1));
    const famine = ent(s, mon(s, 'nh:famine', 4, 1));
    const titan = ent(s, mon(s, 'nh:titan', 2, 1));
    const jackal = ent(s, mon(s, 'nh:jackal', 3, 2));
    expect(mmDisplacement(c, death, jackal)).toBe(ALLOW_MDISP);
    expect(mmDisplacement(c, death, titan)).toBe(ALLOW_MDISP); // riders can move anything
    expect(mmDisplacement(c, jackal, death)).toBe(0); // not a displacer
    expect(mmDisplacement(c, death, famine)).toBe(0); // a displacer of the same level
    famine.c.monster!.level = death.c.monster!.level - 1;
    expect(mmDisplacement(c, death, famine)).toBe(ALLOW_MDISP);
    setMtrapped(c, jackal.id, true);
    expect(mmDisplacement(c, death, jackal)).toBe(0);
    // no displacing a grid bug diagonally
    const bug = ent(s, mon(s, 'nh:grid_bug', 4, 2));
    expect(mmDisplacement(c, death, bug)).toBe(0);
    const bug2 = ent(s, mon(s, 'nh:grid_bug', 4, 1));
    delete s.state.entities[String(famine.id)];
    expect(mmDisplacement(c, death, bug2)).toBe(ALLOW_MDISP);
  });

  test('Death moves a jackal in its path out of its way, never a trapped one', () => {
    for (const trapped of [false, true]) {
      const s = make();
      const d = mon(s, 'nh:death', 1, 1);
      const j = mon(s, 'nh:jackal', 2, 1, { pinned: true });
      if (trapped) setMtrapped(ctxOf(s), j, true);
      const seen: string[] = [];
      for (let i = 0; i < 10 && posOf(s, d) === '1,1'; i++) seen.push(...wait(s));
      if (trapped) {
        expect(posOf(s, d)).toBe('1,1');
        expect(posOf(s, j)).toBe('2,1');
      } else {
        expect(posOf(s, j)).toBe('1,1');
        expect(seen).toContain('Death moves the jackal out of the way!');
      }
    }
  });
});
