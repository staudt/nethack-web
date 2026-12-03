// m36 step 2: throwing up and down. The throw and fire prompts offer up (`<`) and down (`>`);
// what goes up hits the ceiling (or almost does) and falls back on her head: a dagger hurts (a
// hard helmet cuts it to 1), a potion breaks on her, a cream pie blinds her, a scroll "doesn't
// hurt", a cockatrice egg petrifies her, glass shatters on the ceiling; a wielded Mjollnir comes
// back to her hand; with no ceiling (the Planes) it flies up into the sky; thrown down it hits
// the floor, or (riding, a potion, 5 in 6) breaks on her steed; quivered gold fired up falls back
// too. Where a draw decides (`rn2(5)` for the ceiling, `rn2(6)` for the steed) the test looks for
// a seed with the case it needs; outcomes are asserted.
// ref: src/dothrow.c throw_obj(), throwit(), toss_up(), harmless_missile()
import {
  getPlayer,
  inventoryOf,
  putIn,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type Json,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { harmlessMissile } from '../src/dothrow';
import { oname } from '../src/index';
import { PLANES } from '../src/levelflags';
import { P, hasProp } from '../src/props';
import { setuqwep } from '../src/quiver';
import { addToInventory, mksobj, setWornSaddle } from '../src/items';
import { steedState } from '../src/steedstate';
import { T } from '../src/terrain';
import { addMon, playAs } from './helpers';
import { engine, levelSetup, plainKit, render } from './itemHelpers';

const ROOM = ['.......', '.......', '...@...', '.......', '.......'];
type S = ReturnType<typeof levelSetup>;

/** A Valkyrie with an empty pack and plenty of hit points. */
function room(seed = 1): S {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  playAs(s.state, 'valkyrie');
  for (const e of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(e.id)];
  setuqwep(s.ctx, null);
  getPlayer(s.state).c.hp = { cur: 500, max: 500 };
  return s;
}
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
const answer = (s: S, value: unknown): StepResult => {
  const p = s.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return engine.step(s.state, { type: 'answer', promptId: p.id, value: value as Json });
};
/** Throws the item up or down; the step's message texts. */
function toss(s: S, id: EntityId, dir: 'up' | 'down' = 'up'): string[] {
  s.mod('nh:throw', { item: id });
  return textsOf(answer(s, dir).events);
}
/** Carries one uncursed `def`. */
function carry(s: S, def: string, o: { quantity?: number } = {}): EntityId {
  const id = s.carry(def, o);
  s.state.entities[String(id)]!.c.item!.buc = 'uncursed';
  return id;
}
const hp = (s: S): number => getPlayer(s.state).c.hp!.cur;
const floorAt = (s: S, def: string): Entity[] =>
  Object.values(s.state.entities).filter(
    (e) =>
      e.def === def &&
      e.c.item?.carriedBy == null &&
      e.c.pos?.x === s.here.x &&
      e.c.pos?.y === s.here.y,
  );
/** Wears a new `def` helmet. */
function wearHelm(s: S, def: string): void {
  const id = carry(s, def);
  s.state.entities[String(id)]!.c.item!.equipped = 'helm';
}
/** Runs `attempt` over seeds 1..max until it returns true; fails if it never does. */
function forSomeSeed(max: number, attempt: (seed: number) => boolean): void {
  let done = false;
  for (let seed = 1; seed <= max && !done; seed++) done = attempt(seed);
  expect(done).toBe(true);
}
const HITS = 'hits the ceiling, then falls back on top of your head.';

describe('harmless_missile()', () => {
  test('scrolls, cloth, a sling, light food, empty sacks; not daggers or full sacks', () => {
    const s = room();
    const is = (def: string, f?: (e: Entity) => void): boolean => {
      const e = s.state.entities[String(carry(s, def))]!;
      f?.(e);
      return harmlessMissile(s.ctx, e);
    };
    expect(is('nh:scroll_of_light')).toBe(true);
    expect(is('nh:cloak_of_protection')).toBe(true);
    expect(is('nh:sling')).toBe(true);
    expect(is('nh:fortune_cookie')).toBe(true);
    expect(is('nh:sack')).toBe(true);
    expect(is('nh:dagger')).toBe(false);
    expect(is('nh:rubber_hose', (e) => (e.c.item!.spe = 0))).toBe(true);
    expect(is('nh:bag_of_tricks', (e) => (e.c.item!.spe = 3))).toBe(false);
    const sack = s.state.entities[String(carry(s, 'nh:sack'))]!;
    const dagger = mksobj(s.ctx, s.ctx.defs.object('nh:dagger' as DefId), { init: false });
    putIn(s.ctx.defs, s.state, sack.id, dagger);
    expect(harmlessMissile(s.ctx, sack)).toBe(false);
  });
});

describe('the direction prompt', () => {
  test('throw and fire offer up and down, not herself', () => {
    const s = room();
    const d = carry(s, 'nh:dagger', { quantity: 2 });
    s.mod('nh:throw', { item: d });
    const values = (s.state.pendingPrompt?.prompt.options ?? []).map((o) => o.value);
    expect(values).toContain('up');
    expect(values).toContain('down');
    expect(values).not.toContain('self');
    answer(s, null);
    setuqwep(s.ctx, d);
    s.mod('nh:fire', { item: d });
    const fireValues = (s.state.pendingPrompt?.prompt.options ?? []).map((o) => o.value);
    expect(fireValues).toEqual(values);
  });
});

describe('thrown up', () => {
  test('a dagger hits the ceiling and falls on her head; a hard helmet cuts it to 1', () => {
    // without a helmet: 1..4 damage
    forSomeSeed(20, (seed) => {
      const s = room(seed);
      const t = toss(s, carry(s, 'nh:dagger'));
      if (!t.includes(`A dagger ${HITS}`)) return false;
      expect(500 - hp(s)).toBeGreaterThanOrEqual(1);
      expect(500 - hp(s)).toBeLessThanOrEqual(4);
      expect(floorAt(s, 'nh:dagger')).toHaveLength(1);
      return true;
    });
    // a hard helmet: always 1
    forSomeSeed(20, (seed) => {
      const s = room(seed);
      wearHelm(s, 'nh:dwarvish_iron_helm');
      const t = toss(s, carry(s, 'nh:dagger'));
      if (!t.includes(`A dagger ${HITS}`)) return false;
      expect(t).toContain('Fortunately, you are wearing a hard helmet.');
      expect(500 - hp(s)).toBe(1);
      return true;
    });
    // a soft hat does not protect
    forSomeSeed(20, (seed) => {
      const s = room(seed);
      wearHelm(s, 'nh:fedora');
      const t = toss(s, carry(s, 'nh:dagger'));
      if (!t.includes(`A dagger ${HITS}`)) return false;
      expect(t).toContain('Your hat does not protect you.');
      return true;
    });
  });

  test('1 time in 5 it only almost hits the ceiling', () => {
    forSomeSeed(40, (seed) => {
      const s = room(seed);
      const t = toss(s, carry(s, 'nh:dagger'));
      if (!t.includes('A dagger almost hits the ceiling, then falls back on top of your head.'))
        return false;
      expect(hp(s)).toBeLessThan(500);
      return true;
    });
  });

  test('a scroll does not hurt', () => {
    const s = room();
    const t = toss(s, carry(s, 'nh:scroll_of_light'));
    expect(t).toContain("It doesn't hurt.");
    expect(hp(s)).toBe(500);
    expect(floorAt(s, 'nh:scroll_of_light')).toHaveLength(1);
  });

  test('a potion that almost hits the ceiling breaks on her; one that hits breaks there', () => {
    forSomeSeed(40, (seed) => {
      const s = room(seed);
      const p = carry(s, 'nh:potion_of_sleeping');
      const t = toss(s, p);
      if (!t.some((x) => x.includes('almost hits the ceiling'))) return false;
      expect(t.some((x) => x.includes('crashes on your head and breaks into shards'))).toBe(true);
      expect(s.state.entities[String(p)]).toBeUndefined();
      return true;
    });
    forSomeSeed(20, (seed) => {
      const s = room(seed);
      const p = carry(s, 'nh:potion_of_sleeping');
      const t = toss(s, p);
      if (!t.some((x) => /^A .* potion hits the ceiling\.$/.test(x))) return false;
      expect(t.some((x) => x.includes('crashes on your head'))).toBe(false);
      expect(s.state.entities[String(p)]).toBeUndefined();
      return true;
    });
  });

  test('a cream pie that almost hits the ceiling blinds her', () => {
    forSomeSeed(40, (seed) => {
      const s = room(seed);
      const pie = carry(s, 'nh:cream_pie');
      const t = toss(s, pie);
      if (!t.some((x) => x.includes('almost hits the ceiling'))) return false;
      expect(t).toContain("You've got it all over your face!");
      expect(hasProp(getPlayer(s.state), P.BLINDED)).toBe(true);
      expect(s.state.entities[String(pie)]).toBeUndefined();
      return true;
    });
  });

  test('a cockatrice egg falling on her petrifies her, a helmet notwithstanding', () => {
    forSomeSeed(40, (seed) => {
      const s = room(seed);
      wearHelm(s, 'nh:dwarvish_iron_helm');
      const egg = carry(s, 'nh:egg');
      s.state.entities[String(egg)]!.c.item!.corpseOf = 'nh:cockatrice' as DefId;
      const t = toss(s, egg);
      if (!t.some((x) => x.includes('almost hits the ceiling'))) return false;
      expect(t).toContain('Your helm fails to protect you.');
      expect(t).toContain('You turn to stone.');
      expect(s.state.gameOver).toBeTruthy();
      return true;
    });
  });

  test('a mirror shatters on the ceiling', () => {
    forSomeSeed(20, (seed) => {
      const s = room(seed);
      const m = carry(s, 'nh:mirror');
      const t = toss(s, m);
      if (!t.includes('A looking glass hits the ceiling.')) return false;
      expect(t).toContain('The looking glass shatters into a thousand pieces!');
      expect(s.state.entities[String(m)]).toBeUndefined();
      expect(hp(s)).toBe(500);
      return true;
    });
  });

  test("Mjollnir hits the ceiling and returns to the Valkyrie's hand", () => {
    const s = room();
    getPlayer(s.state).c.attributes!.str = 125;
    const id = carry(s, 'nh:war_hammer');
    const m = s.state.entities[String(id)]!;
    oname(s.ctx as never, m, 'Mjollnir', 'wish', true);
    m.c.item!.equipped = 'weapon';
    const t = toss(s, id);
    expect(t).toEqual(['The war hammer named Mjollnir hits the ceiling and returns to your hand!']);
    const back = inventoryOf(s.state, s.state.playerId).find((e) => e.c.item?.artifact);
    expect(back?.c.item?.equipped).toBe('weapon');
    expect(hp(s)).toBe(500);
  });

  test('with no ceiling (the Planes) it flies up into the sky', () => {
    const s = room();
    const level = s.state.levels[s.state.currentLevel]!;
    Object.assign(level, { dungeon: PLANES, dlevel: 99 });
    let i = level.palette.indexOf(T.air);
    if (i === -1) i = level.palette.push(T.air) - 1;
    level.cells[s.here.y * level.width + s.here.x] = i;
    const t = toss(s, carry(s, 'nh:scroll_of_light'));
    expect(t[0]).toMatch(/^A scroll labeled .* flies up into the sky, then falls back on top/);
    expect(t[1]).toBe("It doesn't hurt.");
  });

  test('quivered gold fired up falls back on her', () => {
    forSomeSeed(20, (seed) => {
      const s = room(seed);
      const g = s.carry('nh:gold_piece', { quantity: 10 });
      setuqwep(s.ctx, g);
      s.mod('nh:fire', { item: g });
      const t = textsOf(answer(s, 'up').events);
      if (!t.some((x) => x.endsWith(HITS))) return false;
      expect(floorAt(s, 'nh:gold_piece')[0]?.c.item?.quantity).toBe(1);
      expect(s.state.entities[String(g)]?.c.item?.quantity).toBe(9);
      return true;
    });
  });
});

describe('thrown down', () => {
  test('a dagger hits the floor at her feet', () => {
    const s = room();
    const t = toss(s, carry(s, 'nh:dagger'), 'down');
    expect(t).toEqual(['The dagger hits the floor.']);
    expect(floorAt(s, 'nh:dagger')).toHaveLength(1);
    expect(hp(s)).toBe(500);
  });

  test('riding, holy water breaks on her steed (5 times in 6)', () => {
    forSomeSeed(20, (seed) => {
      const s = room(seed);
      getPlayer(s.state).c.experience!.level = 20;
      const pony = addMon(s.state, 'nh:pony', s.here.x + 1, s.here.y, { peaceful: true });
      const pe = s.state.entities[String(pony)]!;
      pe.c.monster!.tame = 10;
      pe.c.hp = { cur: 40, max: 40 };
      pe.c.actor!.speed = 0;
      const saddle = mksobj(s.ctx, s.ctx.defs.object('nh:saddle' as DefId), { init: true });
      setWornSaddle(s.ctx, addToInventory(s.ctx, pony, saddle), pony);
      s.mod('nh:ride', { dir: 'e' });
      if (steedState(s.state)?.id !== pony) return false;
      expect(steedState(s.state)?.id).toBe(pony);
      const water = carry(s, 'nh:potion_of_water');
      s.state.entities[String(water)]!.c.item!.buc = 'blessed';
      const t = toss(s, water, 'down');
      if (!t.some((x) => x.includes('crashes on') && x.includes('pony'))) return false;
      expect(s.state.entities[String(water)]).toBeUndefined();
      expect(steedState(s.state)?.id).toBe(pony);
      return true;
    });
  });
});
