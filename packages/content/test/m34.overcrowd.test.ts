// m34 step 6: overcrowding. A monster that has to leave its square with no room anywhere goes
// into limbo off the Planes (it migrates to her level and comes back near its old spot when she
// leaves and returns); on the Planes another monster is obliterated to make room (an elemental
// from another plane first, then one of this plane, then the weakest other monster), "You feel
// besieged." at most once in 200 turns, and with nothing to remove it moves on to the next plane.
// The caller here is minliquid(): a fire-resistant fire ant in lava burns slightly and must be
// teleported off it, on a one-square-wide corridor whose every other square is taken by pinned
// monsters. ref: src/mon.c deal_with_overcrowding(), m_into_limbo(), elemental_clog(),
// minliquid_core(); src/dog.c migrate_to_level(), mon_arrive() (MIGR_APPROX_XY)
import { getLevel, type Ctx, type DefId, type Entity, type EntityId } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { PLANES, PLANE_LEVELS } from '../src/levelflags';
import { isMigrating, takeMigrXY } from '../src/migrate';
import { paralyzeMonst } from '../src/mstate';
import { T, setTerrain } from '../src/terrain';
import { addMon } from './helpers';
import { levelSetup } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;
const ent = (s: S, id: EntityId): Entity | undefined => s.state.entities[String(id)];
const ctxOf = (s: S): Ctx => s.ctx as unknown as Ctx;

/** A one-row corridor `n` long, the hero at its west end (0, 0) and lava at (1, 0). */
function corridor(n: number, seed = 1): S {
  // (the rest is stone: a new level is made at least 10 x 10, as big as this one)
  const s = levelSetup(['@' + '.'.repeat(Math.max(n, 10) - 1), ...Array<string>(9).fill('')], seed);
  for (let x = n; x < 10; x++) setTerrain(getLevel(s.state), x, 0, T.stone);
  setTerrain(getLevel(s.state), 1, 0, T.lava);
  return s;
}

/** A pinned monster at (x, 0). */
function pinned(s: S, def: string, x: number): EntityId {
  const id = addMon(s.state, def, x, 0, { peaceful: false });
  const e = ent(s, id)!;
  e.c.monster!.level = s.ctx.defs.monster(def as DefId).level;
  e.c.hp = { cur: 100, max: 100 };
  paralyzeMonst(ctxOf(s), id, 1000);
  return id;
}

/** The fire ant on the lava at (1, 0): fire resistant, so it burns slightly and must get out. */
function ant(s: S): EntityId {
  const id = addMon(s.state, 'nh:fire_ant', 1, 0, { peaceful: false });
  ent(s, id)!.c.hp = { cur: 50, max: 50 };
  return id;
}

/** Waits until the ant has left the lava (it moves on its first turn with energy), its text. */
function wait(s: S, a: EntityId): string[] {
  const out: string[] = [];
  for (let i = 0; i < 4; i++) {
    out.push(...s.text(s.mod('nh:waitanyway')));
    const p = ent(s, a)?.c.pos;
    if (!p || p.x !== 1) break;
  }
  return out;
}

describe('limbo (m_into_limbo())', () => {
  test('with no room on the level it migrates to her level, back near its spot when she returns', () => {
    const s = corridor(12);
    const level = getLevel(s.state);
    level.down = { x: 0, y: 0 };
    setTerrain(level, 0, 0, T.stairs_down);
    const newts = Array.from({ length: 10 }, (_, i) => pinned(s, 'nh:newt', i + 2));
    const a = ant(s);
    wait(s, a);
    // it left the map and waits for her level, keeping its old spot
    expect(ent(s, a)?.c.monster).toBeDefined();
    expect(ent(s, a)?.c.pos).toBeUndefined();
    expect(isMigrating(s.ctx, a)).toBe(true);
    expect(takeMigrXY(s.ctx, a, true)).toEqual({ x: 1, y: 0 });
    // the level empties; a random arrival could land anywhere on it
    for (const id of newts) s.ctx.remove(id);
    s.mod('nh:down');
    expect(s.state.currentLevel).not.toBe(level.id);
    // still away while she is
    expect(ent(s, a)?.c.pos).toBeUndefined();
    const l2 = getLevel(s.state);
    const hero = s.hero;
    hero.c.pos = { level: l2.id, x: l2.up!.x, y: l2.up!.y };
    s.mod('nh:up');
    expect(s.state.currentLevel).toBe(level.id);
    // the lava is no good spot for it: the nearest free square to the old spot
    const p = ent(s, a)!.c.pos!;
    expect(p.level).toBe(level.id);
    expect(p.x).toBe(2);
    expect(isMigrating(s.ctx, a)).toBe(false);
  });

  test('with room it just teleports off the lava', () => {
    const s = corridor(12);
    const a = ant(s);
    wait(s, a);
    const p = ent(s, a)!.c.pos!;
    expect(p.x).toBeGreaterThan(1);
    expect(isMigrating(s.ctx, a)).toBe(false);
  });
});

describe('elemental_clog()', () => {
  /** The corridor made the Plane of Earth. */
  function onEarth(n: number, seed = 1): S {
    const s = corridor(n, seed);
    const level = getLevel(s.state);
    const planes = s.state.dungeons.find((d) => d.id === PLANES)!;
    const earth = planes.special.find((x) => x.id === PLANE_LEVELS.earth)!;
    level.dungeon = PLANES;
    level.dlevel = earth.dlevel;
    return s;
  }

  test('an elemental from another plane goes first, then a home elemental; besieged once', () => {
    const s = onEarth(5);
    const earthEl = pinned(s, 'nh:earth_elemental', 2);
    const airEl = pinned(s, 'nh:air_elemental', 3);
    const newt = pinned(s, 'nh:newt', 4);
    const a = ant(s);
    const t1 = wait(s, a);
    expect(t1).toContain('You feel besieged.');
    // the air elemental is obliterated and the ant takes its square
    expect(ent(s, airEl)?.c.monster).toBeUndefined();
    expect(ent(s, a)!.c.pos).toMatchObject({ x: 3, y: 0 });
    expect(ent(s, earthEl)?.c.monster).toBeDefined();
    // back onto the lava: the earth elemental goes next, with no second message so soon
    s.ctx.remove(a);
    pinned(s, 'nh:newt', 3);
    const a2 = ant(s);
    const t2 = wait(s, a2);
    expect(t2).not.toContain('You feel besieged.');
    expect(ent(s, earthEl)?.c.monster).toBeUndefined();
    expect(ent(s, a2)!.c.pos).toMatchObject({ x: 2, y: 0 });
    expect(ent(s, newt)?.c.monster).toBeDefined();
  });

  test('the least powerful other monster when no elemental is there', () => {
    const s = onEarth(5);
    const dwarf = pinned(s, 'nh:dwarf', 2); // level 2
    const gnome = pinned(s, 'nh:gnome', 3); // level 1
    const hobbit = pinned(s, 'nh:hobbit', 4); // level 1, not less: only "some other"
    const a = ant(s);
    wait(s, a);
    expect(ent(s, gnome)?.c.monster).toBeUndefined();
    expect(ent(s, dwarf)?.c.monster).toBeDefined();
    expect(ent(s, hobbit)?.c.monster).toBeDefined();
    expect(ent(s, a)!.c.pos).toMatchObject({ x: 3, y: 0 });
  });

  test('with nothing to obliterate it migrates to the next plane', () => {
    const s = onEarth(2);
    const a = ant(s);
    wait(s, a);
    expect(ent(s, a)?.c.pos).toBeUndefined();
    expect(isMigrating(s.ctx, a)).toBe(true);
  });
});
