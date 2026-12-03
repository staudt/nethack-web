// m35 step 6: the boomerang, the grappling hook and handedness. A thrown boomerang curves around
// a ten-square loop (counterclockwise for a right-handed hero, mirrored for a left-handed one)
// and is caught or hits her; it hits monsters on its curve and stops at the third; "Klonk!" on a
// sink; thrown while levitating, she floats back a square first. The grappling hook is wielded
// ("cast") then aimed: it snags an object, yanks her toward the floor, hooks her (Unskilled),
// pulls in a newt; Skilled, she aims from a menu; a shop object snagged from outside is a
// robbery. Handedness is drawn at game start (1 in 10 left-handed) and named in the inventory,
// enlightenment and the welded-ring rule. Rolls are searched over seeds; outcomes are asserted.
// ref: src/zap.c boomhit(); src/dothrow.c throwit(), return_throw_to_inv(); src/apply.c
// use_grapple(); src/shk.c remote_burglary(); src/u_init.c u_init_misc()
import {
  getPlayer,
  inventoryOf,
  itemsAt,
  sortedIds,
  type Ctx,
  type DefId,
  type EntityId,
  type GameEvent,
  type Json,
  type Pos,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import {
  APPLY_ID,
  P_BASIC,
  P_SKILLED,
  checkSpecialRoom,
  eshkOf,
  nhData,
  stockShops,
} from '../src/index';
import { attributesLines } from '../src/attributes';
import { handedness, setHandedness } from '../src/handed';
import { doname } from '../src/objnam';
import { P, setItimeout } from '../src/props';
import { T, setTerrain } from '../src/terrain';
import { mksobj } from '../src/items';
import { setGenocided } from '../src/vanquished';
import { addMon, setup } from './helpers';
import { ctxFor, defs, engine, levelSetup, obj, plainKit, render } from './itemHelpers';

/** A lit 11x9 room, the hero in the middle at (5,4). */
const ROOM = [
  '             ',
  ' ........... ',
  ' ........... ',
  ' ........... ',
  ' .....@..... ',
  ' ........... ',
  ' ........... ',
  ' ........... ',
  '             ',
];
type S = ReturnType<typeof levelSetup>;

function room(seed = 1, dex = 25): S {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  const a = getPlayer(s.state).c.attributes;
  if (a) a.dex = dex;
  setHandedness(s.ctx, 'right');
  return s;
}
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
const answer = (s: S, value: unknown): StepResult => {
  const p = s.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return engine.step(s.state, { type: 'answer', promptId: p.id, value: value as Json });
};
/** Throws the item east (or `dir`); the step's events. */
function throwIt(s: S, id: EntityId, dir = 'e'): StepResult {
  s.mod('nh:throw', { item: id });
  return answer(s, dir);
}
/** The projectile cells of a step, relative to the hero's square `from`. */
const flight = (r: StepResult, from: Pos): string[] =>
  r.events.flatMap((e) =>
    e.type === 'projectile' ? e.path.map((p) => `${p.x - from.x},${p.y - from.y}`) : [],
  );
const heroAt = (s: S): Pos => {
  const p = getPlayer(s.state).c.pos!;
  return { x: p.x, y: p.y };
};
const carried = (s: S, id: EntityId): boolean =>
  s.state.entities[String(id)]?.c.item?.carriedBy === s.state.playerId;
const floorAt = (s: S, x: number, y: number): DefId[] =>
  itemsAt(defs, s.state, 'dlvl1', x, y).map((e) => e.def);
/** An awake monster that never moves, with plenty of hit points. */
function foe(s: S, def: string, x: number, y: number, hp = 300): EntityId {
  const id = addMon(s.state, def, x, y, { asleep: false });
  const e = s.state.entities[String(id)]!;
  e.c.hp = { cur: hp, max: hp };
  e.c.actor!.speed = 0;
  return id;
}

// the counterclockwise loop from the comment in zap.c boomhit(), thrown east
const RIGHT_LOOP = ['1,0', '2,0', '3,-1', '3,-2', '2,-3', '1,-3', '0,-3', '-1,-2', '-1,-1'];
const LEFT_LOOP = RIGHT_LOOP.map((c) => {
  const [x, y] = c.split(',').map(Number);
  return `${x},${-(y ?? 0)}`;
});

describe('the boomerang (boomhit())', () => {
  test('a right-handed hero: it curves counterclockwise and comes back to be caught', () => {
    const s = room();
    const b = s.carry('nh:boomerang');
    const u = heroAt(s);
    const r = throwIt(s, b);
    expect(flight(r, u)).toEqual(RIGHT_LOOP);
    expect(textsOf(r.events)).toContain('You skillfully catch the boomerang.');
    expect(carried(s, b)).toBe(true);
  });

  test('a left-handed hero: the mirrored, clockwise loop', () => {
    const s = room();
    setHandedness(s.ctx, 'left');
    const b = s.carry('nh:boomerang');
    const u = heroAt(s);
    const r = throwIt(s, b);
    expect(flight(r, u)).toEqual(LEFT_LOOP);
    expect(carried(s, b)).toBe(true);
  });

  test('a quivered or wielded boomerang is quivered or wielded again when caught', () => {
    const s = room();
    const b = s.carry('nh:boomerang');
    for (const e of inventoryOf(s.state, s.state.playerId))
      if (e.c.item?.equipped === 'weapon') e.c.item.equipped = null;
    s.state.entities[String(b)]!.c.item!.equipped = 'weapon';
    throwIt(s, b);
    expect(s.state.entities[String(b)]?.c.item?.equipped).toBe('weapon');
  });

  test('a clumsy hero (Dex 3) fails to catch it 17 times in 20: it lands at her feet', () => {
    let done = false;
    for (let seed = 1; seed <= 20 && !done; seed++) {
      const s = room(seed, 3);
      const b = s.carry('nh:boomerang');
      const u = heroAt(s);
      const t = textsOf(throwIt(s, b).events);
      if (t.includes('You skillfully catch the boomerang.')) continue;
      done = true;
      expect(carried(s, b)).toBe(false);
      expect(floorAt(s, u.x, u.y)).toContain('nh:boomerang');
      expect(
        t.some((l) =>
          /(hit by a boomerang|boomerang misses you|almost hit by a boomerang)/.test(l),
        ),
      ).toBe(true);
    }
    expect(done).toBe(true);
  });

  test('it hits the monsters on its curve and stops at the third (spe 0)', () => {
    const s = room();
    const b = s.carry('nh:boomerang');
    const u = heroAt(s);
    const ids = [
      foe(s, 'nh:jackal', u.x + 2, u.y),
      foe(s, 'nh:jackal', u.x + 3, u.y - 2),
      foe(s, 'nh:jackal', u.x + 1, u.y - 3),
    ];
    const r = throwIt(s, b);
    const t = textsOf(r.events);
    // each of the first two is hit or missed, then the third stops it and it lands there
    expect(t.filter((l) => /boomerang (hits|misses) the jackal/.test(l)).length).toBe(3);
    expect(floorAt(s, u.x + 1, u.y - 3)).toContain('nh:boomerang');
    expect(ids.every((id) => s.state.entities[String(id)])).toBe(true);
    expect(carried(s, b)).toBe(false);
  });

  test('"Klonk!" on a sink: it falls there', () => {
    const s = room();
    const u = heroAt(s);
    setTerrain(s.state.levels['dlvl1']!, u.x + 3, u.y - 1, T.sink);
    const b = s.carry('nh:boomerang');
    const t = textsOf(throwIt(s, b).events);
    expect(t).toContain('Klonk!');
    expect(floorAt(s, u.x + 3, u.y - 1)).toContain('nh:boomerang');
  });

  test('thrown while levitating, she floats back a square first and catches it there', () => {
    const s = room();
    setItimeout(s.state, getPlayer(s.state), P.LEVITATION, 50);
    const b = s.carry('nh:boomerang');
    const u = heroAt(s);
    const t = textsOf(throwIt(s, b).events);
    expect(t).toContain('You float in the opposite direction.');
    expect(heroAt(s)).toEqual({ x: u.x - 1, y: u.y });
    expect(carried(s, b)).toBe(true);
  });
});

/** The room with a grappling hook in the pack and her flail skill at `skill`. */
function hookRoom(seed: number, skill = P_BASIC): { s: S; hook: EntityId } {
  const s = room(seed);
  const hook = s.carry('nh:grappling_hook');
  for (const e of inventoryOf(s.state, s.state.playerId))
    if (e.c.item?.equipped === 'weapon' || e.c.item?.equipped === 'shield')
      e.c.item.equipped = null;
  s.state.entities[String(hook)]!.c.item!.equipped = 'weapon';
  nhData(s.ctx).skills!['flail'] = skill;
  return { s, hook };
}
/** Applies the wielded hook at (dx, dy) from her. */
function cast(s: S, hook: EntityId, dx: number, dy: number): string[] {
  s.mod(APPLY_ID, { item: hook });
  const u = heroAt(s);
  return textsOf(answer(s, { x: u.x + dx, y: u.y + dy }).events);
}

describe('the grappling hook (use_grapple())', () => {
  test('offered by Apply; an unwielded hook is cast ("wielded") first, then aimed', () => {
    const s = room();
    const hook = s.carry('nh:grappling_hook');
    const offers = engine.query(s.state).actionsFor({ kind: 'item', id: hook });
    expect(offers.some((o) => o.action.type === 'mod' && o.action.action === APPLY_ID)).toBe(true);
    for (const e of inventoryOf(s.state, s.state.playerId))
      if (e.c.item?.equipped === 'shield') e.c.item.equipped = null;
    s.mod(APPLY_ID, { item: hook });
    expect(s.state.entities[String(hook)]?.c.item?.equipped).toBe('weapon');
    expect(s.state.pendingPrompt?.prompt).toMatchObject({ id: 'grapple-spot', kind: 'position' });
  });

  test('"Too far!" beyond its reach (Basic: squared distance 4)', () => {
    const { s, hook } = hookRoom(1);
    const turn = s.state.turn;
    expect(cast(s, hook, 3, 0)).toContain('Too far!');
    expect(s.state.turn).toBe(turn);
  });

  test('snag, yank, hook herself, nothing: each with its effect', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60 && seen.size < 4; seed++) {
      const { s, hook } = hookRoom(seed);
      const u = heroAt(s);
      const rock = s.give('nh:blindfold', { at: { level: 'dlvl1', x: u.x + 2, y: u.y } });
      const hp = getPlayer(s.state).c.hp!.cur;
      const t = cast(s, hook, 2, 0);
      if (t.includes('You snag an object from the floor!')) {
        seen.add('snag');
        expect(carried(s, rock)).toBe(true);
        expect(floorAt(s, u.x + 2, u.y)).toEqual([]);
      } else if (t.includes('You are yanked toward the floor!')) {
        seen.add('yank');
        expect(heroAt(s)).toEqual({ x: u.x + 1, y: u.y });
      } else if (t.includes('You hook yourself!')) {
        seen.add('self');
        expect(getPlayer(s.state).c.hp!.cur).toBeLessThanOrEqual(hp - 5); // rn1(10, 10), halved at most
      } else {
        expect(t).toContain('Nothing happens.');
        seen.add('nothing');
        expect(carried(s, rock)).toBe(false);
        expect(heroAt(s)).toEqual(u);
      }
    }
    expect([...seen].sort()).toEqual(['nothing', 'self', 'snag', 'yank']);
  });

  test('a newt is pulled in next to her (1 time in 4 when aimed at)', () => {
    let done = false;
    for (let seed = 1; seed <= 120 && !done; seed++) {
      const { s, hook } = hookRoom(seed);
      const u = heroAt(s);
      const newt = foe(s, 'nh:newt', u.x + 2, u.y, 30);
      const t = cast(s, hook, 2, 0);
      if (!t.includes('You pull in the newt!')) continue;
      done = true;
      const p = s.state.entities[String(newt)]!.c.pos!;
      expect(Math.max(Math.abs(p.x - u.x), Math.abs(p.y - u.y))).toBe(1);
    }
    expect(done).toBe(true);
  });

  test('Skilled: "Aim for what?" and the chosen surface yanks her (1 in 2 the pick holds)', () => {
    let done = false;
    for (let seed = 1; seed <= 30 && !done; seed++) {
      const { s, hook } = hookRoom(seed, P_SKILLED);
      const u = heroAt(s);
      s.mod(APPLY_ID, { item: hook });
      answer(s, { x: u.x + 2, y: u.y });
      const p = s.state.pendingPrompt?.prompt;
      expect(p).toMatchObject({ id: 'grapple-aim', kind: 'menu', key: 'grapple.aim' });
      expect(p?.options?.map((o) => render({ key: o.key, params: o.params ?? {} }))).toEqual([
        'an object on the floor',
        'a monster',
        'the floor',
      ]);
      const t = textsOf(answer(s, 3).events);
      if (!t.includes('You are yanked toward the floor!')) continue;
      done = true;
      expect(heroAt(s)).toEqual({ x: u.x + 1, y: u.y });
    }
    expect(done).toBe(true);
  });
});

describe('remote_burglary()', () => {
  // a shop (interior 1..5 x 1..3), its doorway at 6,2, a corridor square at 7,2
  const MAP = ['------- -----', '|.....| |...|', '|.....o.o...|', '|.....| |...|', '------- -----'];

  test('a shop object snagged from outside the shop is a robbery', () => {
    let done = false;
    for (let seed = 1; seed <= 60 && !done; seed++) {
      const s = setup(MAP, seed);
      const ctx = ctxFor(s.state) as unknown as Ctx;
      s.level.rooms = [{ lx: 1, ly: 1, hx: 5, hy: 3, lit: true, type: 'nh:shop' as DefId }];
      stockShops(ctx, s.level);
      for (const id of sortedIds(s.state)) {
        const o = s.state.entities[String(id)];
        if ((o?.c.item && o.c.pos) || o?.def.endsWith('_mimic'))
          delete s.state.entities[String(id)];
      }
      for (const k of ['nh:keystone_kop', 'nh:kop_sergeant', 'nh:kop_lieutenant', 'nh:kop_kaptain'])
        setGenocided(ctx, k as DefId);
      const shk = sortedIds(s.state).find((id) => eshkOf(ctx, id) !== null)!;
      const e = eshkOf(ctx, shk)!;
      // he stands aside (pinned) and his usual spot is elsewhere, so 5,2 is a costly square
      Object.assign(s.state.entities[String(shk)]!.c.pos!, { x: 1, y: 3 });
      s.state.entities[String(shk)]!.c.actor!.speed = 0;
      e.shk = { x: 1, y: 3 };
      const hero = getPlayer(s.state);
      Object.assign(hero.c.pos!, { x: 7, y: 2 });
      checkSpecialRoom(ctx, false);
      const fold = mksobj(ctx, obj('nh:blindfold'), {
        init: false,
        at: { level: 'dlvl1', x: 5, y: 2 },
      });
      const hook = mksobj(ctx, obj('nh:grappling_hook'), {
        init: false,
        carriedBy: s.state.playerId,
      });
      for (const o of inventoryOf(s.state, s.state.playerId))
        if (o.c.item?.equipped === 'weapon' || o.c.item?.equipped === 'shield')
          o.c.item.equipped = null;
      s.state.entities[String(hook)]!.c.item!.equipped = 'weapon';
      nhData(ctx).skills!['flail'] = P_BASIC;
      s.engine.step(s.state, { type: 'mod', action: APPLY_ID, args: { item: hook } });
      const p = s.state.pendingPrompt?.prompt;
      if (!p) throw new Error('no prompt');
      const r = s.engine.step(s.state, {
        type: 'answer',
        promptId: p.id,
        value: { x: 5, y: 2 },
      });
      const t = textsOf(r.events);
      if (!t.includes('You snag an object from the floor!')) continue;
      done = true;
      expect(s.state.entities[String(fold)]?.c.item?.carriedBy).toBe(s.state.playerId);
      expect(t).toContain('You escaped the shop without paying!');
      expect(t.some((l) => /^You stole \d+ zorkmids? worth of merchandise\.$/.test(l))).toBe(true);
      expect(e.robbed).toBeGreaterThan(0);
      expect(s.state.entities[String(shk)]?.c.monster?.peaceful).toBe(false);
    }
    expect(done).toBe(true);
  });
});

describe('handedness (u_init_misc())', () => {
  test('drawn at game start: 1 in 10 heroes are left-handed', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60 && seen.size < 2; seed++)
      seen.add(handedness(engine.newGame({ seed }).state));
    expect([...seen].sort()).toEqual(['left', 'right']);
  });

  test('a left-handed hero: "(weapon in left hand)" and "You are left-handed."', () => {
    const s = room();
    setHandedness(s.ctx, 'left');
    const d = s.carry('nh:trident');
    for (const e of inventoryOf(s.state, s.state.playerId))
      if (e.c.item?.equipped === 'weapon') e.c.item.equipped = null;
    s.state.entities[String(d)]!.c.item!.equipped = 'weapon';
    expect(render(doname(s.state, defs, s.state.entities[String(d)]!))).toContain(
      '(weapon in left hand)',
    );
    const lines = attributesLines(s.ctx as unknown as Ctx).map((l) => render(l));
    expect(lines.join('\n')).toContain('You are left-handed.');
  });

  test('a welded weapon keeps the ring off her weapon hand only: the left one when left-handed', () => {
    const s = room();
    setHandedness(s.ctx, 'left');
    const d = s.carry('nh:dagger', { buc: 'cursed' } as never);
    for (const e of inventoryOf(s.state, s.state.playerId)) {
      if (e.c.item?.equipped === 'weapon') e.c.item.equipped = null;
      if (e.c.item?.equipped === 'gloves') e.c.item.equipped = null;
    }
    const it = s.state.entities[String(d)]!.c.item!;
    it.equipped = 'weapon';
    it.buc = 'cursed';
    const ring = s.carry('nh:ring_of_adornment');
    s.mod('nh:puton', { item: ring });
    const left = textsOf(answer(s, 'l').events);
    expect(left.join(' ')).toContain('cannot free your weapon hand');
    expect(s.state.entities[String(ring)]?.c.item?.equipped).toBe(null);
    s.mod('nh:puton', { item: ring });
    answer(s, 'r');
    expect(s.state.entities[String(ring)]?.c.item?.equipped).toBe('ringR');
  });
});
