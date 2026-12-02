// m32 step 5: the hero's trail and keeping distance. Once a turn her square joins a ring of the
// last 100 (`modData.nh.utrack`, none while she wears a ring of stealth, forgotten on a new
// level); a monster that can track and should not see her heads for the newest trail square next
// to it, and so does a pet out of her sight; 5.0's m_balks_at_approaching() keeps hostiles with a
// launcher and ammo, a polearm in reach or an unused ranged attack away from her. Outcome tests:
// the monsters are pinned (speed 0) until the scene is set, and each case is checked against its
// control (the same scene without the trail, or without the weapon).
// ref: src/track.c; src/allmain.c moveloop_core() settrack(); src/monmove.c m_move(),
// m_balks_at_approaching(); src/mondata.c can_track(); src/dogmove.c dog_goal(), wantdoor()
import {
  getPlayer,
  type Ctx,
  type DefId,
  type Dir,
  type EntityId,
  type GameState,
  type Pos,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { initedog } from '../src/dog';
import { mksobj } from '../src/items';
import { mBalksAtApproaching } from '../src/monmove';
import { setMspecUsed } from '../src/mstate';
import { UTSZ, gettrack, hastrack, initrack, settrack } from '../src/track';
import { addMon, posOf, setup } from './helpers';
import { ctxFor, defs } from './itemHelpers';

const obj = (id: string) => defs.object(id as DefId);
const ctxOf = (state: GameState): Ctx => ctxFor(state) as unknown as Ctx;
const dist2 = (a: Pos, b: Pos): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const heroAt = (state: GameState, x: number, y: number): void => {
  const p = getPlayer(state).c.pos;
  if (p) Object.assign(p, { x, y });
};
/** Gives the monster `def` its own speed and level (addMon() makes every monster speed 12). */
function mon(state: GameState, def: string, x: number, y: number, pinned = false): EntityId {
  const id = addMon(state, def, x, y);
  const e = state.entities[String(id)];
  if (!e?.c.actor || !e.c.monster) throw new Error('no monster');
  e.c.monster.level = defs.monster(def as DefId).level;
  e.c.actor.speed = pinned ? 0 : defs.monster(def as DefId).speed;
  e.c.actor.energy = pinned ? 0 : 12;
  return id;
}
const release = (state: GameState, id: EntityId, def: string): void => {
  const a = state.entities[String(id)]?.c.actor;
  if (a) Object.assign(a, { speed: defs.monster(def as DefId).speed, energy: 12 });
};
/** Gives the monster an item (wielded with `wield`). */
function gear(state: GameState, id: EntityId, def: string, wield = false, quantity = 1): void {
  const iid = mksobj(ctxFor(state), obj(def), { init: false, carriedBy: id, quantity });
  const it = state.entities[String(iid)]?.c.item;
  if (it && wield) it.equipped = 'weapon';
}

describe('the trail (track.c)', () => {
  test('settrack() keeps the last 100 squares; gettrack() finds the newest one next to a square', () => {
    const { state } = setup(['....................']);
    const ctx = ctxOf(state);
    initrack(ctx);
    expect(gettrack(state, 5, 0)).toBeNull();
    for (let x = 0; x < 6; x++) {
      heroAt(state, x, 0);
      settrack(ctx);
    }
    // next to 5,0 are 4,0 and 5,0 itself: the newest within one square is 5,0, on the spot: none
    expect(gettrack(state, 5, 0)).toBeNull();
    expect(gettrack(state, 6, 0)).toEqual({ x: 5, y: 0 });
    // the newest of 1,0 and 2,0 and 3,0 next to 2,0 is 3,0
    expect(gettrack(state, 2, 0)).toEqual({ x: 3, y: 0 });
    expect(hastrack(state, 0, 0)).toBe(true);
    expect(gettrack(state, 9, 0)).toBeNull();
    // the ring wraps: after 100 more turns on 19,0 the old squares are gone
    heroAt(state, 19, 0);
    for (let i = 0; i < UTSZ; i++) settrack(ctx);
    expect(hastrack(state, 0, 0)).toBe(false);
    expect(gettrack(state, 18, 0)).toEqual({ x: 19, y: 0 });
    initrack(ctx);
    expect(hastrack(state, 19, 0)).toBe(false);
  });

  test('every turn adds her square; a ring of stealth leaves none; a new level starts afresh', () => {
    const s = setup(['@.......']);
    s.engine.stepAll(s.state, { type: 'move', dir: 'e' });
    s.engine.stepAll(s.state, { type: 'move', dir: 'e' });
    expect(hastrack(s.state, 1, 0)).toBe(true);
    expect(hastrack(s.state, 2, 0)).toBe(true);
    const ring = mksobj(ctxFor(s.state), obj('nh:ring_of_stealth'), {
      init: false,
      carriedBy: s.state.playerId,
    });
    const it = s.state.entities[String(ring)]?.c.item;
    if (it) it.equipped = 'ringR';
    s.engine.stepAll(s.state, { type: 'move', dir: 'e' });
    expect(hastrack(s.state, 3, 0)).toBe(false);
  });
});

// The hero walked from 0,3 up, along the top and down to 6,3; 4,3 and 5,3 are rock, so the
// monster at 1,3 cannot see her and its straight way (east) is a dead end.
const LOOP = ['........', '.      .', '.      .', '@...  ..'];
const WALK: Dir[] = ['n', 'n', 'n', 'e', 'e', 'e', 'e', 'e', 'e', 'e', 's', 's', 's', 'w'];

function walkLoop(def: string, stealth: boolean, pet = false) {
  const s = setup(LOOP);
  const ctx = ctxOf(s.state);
  const id = mon(s.state, def, 1, 3, true);
  if (pet) initedog(ctx, id, true);
  if (stealth) {
    const ring = mksobj(ctxFor(s.state), obj('nh:ring_of_stealth'), {
      init: false,
      carriedBy: s.state.playerId,
    });
    const it = s.state.entities[String(ring)]?.c.item;
    if (it) it.equipped = 'ringL';
    initrack(ctx); // (setup()'s first turn left her start square)
  }
  for (const dir of WALK) s.engine.stepAll(s.state, { type: 'move', dir });
  expect(posOf(s.state, s.state.playerId)).toEqual({ x: 6, y: 3 });
  release(s.state, id, def);
  return { ...s, id };
}

describe('monsters follow her trail (m_move())', () => {
  test('a jackal that lost sight of her takes her trail, not the dead end toward her', () => {
    const s = walkLoop('nh:jackal', false);
    s.wait();
    expect(posOf(s.state, s.id)).toEqual({ x: 0, y: 2 });
    // and it follows the trail round to her
    for (let i = 0; i < 14 && dist2(posOf(s.state, s.id), { x: 6, y: 3 }) > 2; i++) s.wait();
    expect(dist2(posOf(s.state, s.id), { x: 6, y: 3 })).toBeLessThanOrEqual(2);
  });

  test('with a ring of stealth she leaves no trail: it heads straight for her, into the dead end', () => {
    const s = walkLoop('nh:jackal', true);
    s.wait();
    expect(posOf(s.state, s.id)).toEqual({ x: 2, y: 3 });
  });

  test('an eyeless monster cannot track (can_track()) unless she wields Excalibur', () => {
    // a lichen has no eyes: it goes the straight way
    const s = walkLoop('nh:lichen', false);
    s.wait();
    expect(posOf(s.state, s.id)).toEqual({ x: 2, y: 3 });
    const t = walkLoop('nh:lichen', false);
    const ex = mksobj(ctxFor(t.state), obj('nh:long_sword'), {
      init: false,
      carriedBy: t.state.playerId,
    });
    const it = t.state.entities[String(ex)]?.c.item;
    if (it) Object.assign(it, { equipped: 'weapon', artifact: 'nh:excalibur' });
    t.wait();
    expect(posOf(t.state, t.id)).toEqual({ x: 0, y: 2 });
  });

  test('a pet out of her sight follows the trail (dog_goal())', () => {
    const s = walkLoop('nh:kitten', false, true);
    s.wait();
    expect(posOf(s.state, s.id)).toEqual({ x: 0, y: 2 });
    const t = walkLoop('nh:kitten', true, true);
    t.wait();
    expect(posOf(t.state, t.id)).not.toEqual({ x: 0, y: 2 });
  });
});

describe('keeping distance (m_balks_at_approaching())', () => {
  const ROOM = ['..............', '..............', '..@...........', '..............'];

  test('a soldier with a bow and arrows backs away at distance 3 and closes in at distance 6', () => {
    for (const [x, away] of [
      [5, true],
      [8, false],
    ] as const) {
      const s = setup(ROOM);
      const id = mon(s.state, 'nh:soldier', x, 2);
      gear(s.state, id, 'nh:bow', true);
      gear(s.state, id, 'nh:arrow', false, 10);
      const before = dist2(posOf(s.state, id), { x: 2, y: 2 });
      s.wait();
      const after = dist2(posOf(s.state, id), { x: 2, y: 2 });
      if (away) expect(after).toBeGreaterThan(before);
      else expect(after).toBeLessThan(before);
    }
  });

  test('a soldier with a bow and no arrows closes in', () => {
    const s = setup(ROOM);
    const id = mon(s.state, 'nh:soldier', 5, 2);
    gear(s.state, id, 'nh:bow', true);
    s.wait();
    expect(dist2(posOf(s.state, id), { x: 2, y: 2 })).toBeLessThan(9);
  });

  test('the four cases, and the peaceful, the far and the blind are left as they were', () => {
    const s = setup(ROOM);
    const ctx = ctxOf(s.state);
    const hero = { x: 2, y: 2 };
    const at = (id: EntityId) => s.state.entities[String(id)]!;
    // launcher and ammo
    const archer = mon(s.state, 'nh:soldier', 4, 2, true);
    gear(s.state, archer, 'nh:crossbow', true);
    gear(s.state, archer, 'nh:crossbow_bolt', false, 5);
    expect(mBalksAtApproaching(ctx, 1, at(archer), hero)).toBe(-1);
    // a polearm with her in reach (dist2 <= 5), not beyond
    const pole = mon(s.state, 'nh:soldier', 4, 3, true);
    gear(s.state, pole, 'nh:halberd', true);
    expect(mBalksAtApproaching(ctx, 1, at(pole), hero)).toBe(-1);
    Object.assign(at(pole).c.pos!, { x: 5, y: 2 });
    expect(mBalksAtApproaching(ctx, 1, at(pole), hero)).toBe(1);
    // a ranged attack not used yet, or while weak; used and healthy it closes in
    const hound = mon(s.state, 'nh:hell_hound_pup', 5, 1, true);
    expect(mBalksAtApproaching(ctx, 1, at(hound), hero)).toBe(-1);
    setMspecUsed(ctx, hound, 10);
    expect(mBalksAtApproaching(ctx, 1, at(hound), hero)).toBe(1);
    at(hound).c.hp = { cur: 2, max: 20 };
    expect(mBalksAtApproaching(ctx, 1, at(hound), hero)).toBe(-1);
    // a throw-and-return weapon: not ported (monsters do not throw the aklys)
    const gnome = mon(s.state, 'nh:gnome_lord', 4, 1, true);
    gear(s.state, gnome, 'nh:aklys', true);
    expect(mBalksAtApproaching(ctx, 1, at(gnome), hero)).toBe(1);
    // peaceful, far (dist2 >= 25) or unable to see her: unchanged, whatever it carries
    at(archer).c.monster!.peaceful = true;
    expect(mBalksAtApproaching(ctx, 0, at(archer), hero)).toBe(0);
    at(archer).c.monster!.peaceful = false;
    Object.assign(at(archer).c.pos!, { x: 7, y: 2 });
    expect(mBalksAtApproaching(ctx, 1, at(archer), hero)).toBe(1);
    Object.assign(at(archer).c.pos!, { x: 6, y: 2 });
    expect(mBalksAtApproaching(ctx, 1, at(archer), hero)).toBe(-1);
    // rock between them: it cannot see her
    const hid = setup(['..@.  .....']);
    const h = mon(hid.state, 'nh:soldier', 6, 0, true);
    gear(hid.state, h, 'nh:bow', true);
    gear(hid.state, h, 'nh:arrow', false, 3);
    const he = hid.state.entities[String(h)]!;
    expect(mBalksAtApproaching(ctxOf(hid.state), 1, he, { x: 2, y: 0 })).toBe(1);
  });
});
