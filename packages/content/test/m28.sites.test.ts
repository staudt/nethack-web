// m28 step 7: the other steed sites. A shopkeeper turning a rider away at the door and keeping
// his spot; the steed pushing boulders (into water too) and a rider never squeezing past one;
// jumping from a steed (stuck, trapped, in place); #chat and the stethoscope down at the steed;
// leashing the steed; naming it from her square; detection finding its things; the fumbled
// pick bouncing onto it; an unskilled rider unable to reach a trap; taming it. Outcomes are
// asserted; rolls are searched over seeds on cloned states.
// ref: src/shk.c u_entered_shop(), shk_move(); src/hack.c moverock(), dopush(),
// cannot_push_msg(), could_move_onto_boulder(); src/do.c boulder_hits_pool(); src/apply.c jump(),
// use_stethoscope(), use_leash(); src/sounds.c dotalk(); src/do_name.c do_mgivenname();
// src/detect.c gold_detect(), food_detect(), object_detect(), monster_detect(); src/dig.c dig();
// src/trap.c try_disarm(), untrap(); src/read.c seffect_taming()
import {
  createEngine,
  getPlayer,
  inventoryOf,
  itemsAt,
  reindex,
  seedRng,
  sortedIds,
  trapAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Json,
  type Mod,
  type PlayerAction,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { initedog } from '../src/dog';
import { addToInventory, mksobj } from '../src/items';
import { eshkOf } from '../src/eshk';
import { stockShops } from '../src/shknam';
import { P, setIntrinsic } from '../src/props';
import { putSaddleOnMon } from '../src/saddle';
import { mountSteed } from '../src/steed';
import { steedState } from '../src/steedstate';
import { T, setTerrain } from '../src/terrain';
import { TRAP, maketrap } from '../src/trap';
import { setUtrap } from '../src/trapstate';
import { jump, JUMP_ID } from '../src/jump';
import { answerStethoscope } from '../src/stethoscope';
import { answerLeash } from '../src/leash';
import { leashMon } from '../src/leashstate';
import { mgivenname } from '../src/mname';
import { foodDetect, goldDetect, objectDetect } from '../src/detectobj';
import { monsterDetect } from '../src/detect';
import { setDigging } from '../src/digstate';
import { dig } from '../src/dig';
import { untrap } from '../src/untrap';
import { seffectTaming } from '../src/seffect';
import { addMon, playAs } from './helpers';
import { obj, plainKit, render } from './itemHelpers';
import { mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'st',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'st:run',
      labelKey: 'st',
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

type M = ReturnType<typeof mapSetup>;
const ROOM = ['-------------', '|...........|', '|...@.......|', '|...........|', '-------------'];

function runOn(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return textsOf(eng.step(state, { type: 'mod', action: 'st:run' as DefId }).events);
}
const run = (m: M, fn: (ctx: Ctx) => void): string[] => runOn(m.state, fn);
const step = (m: M, a: PlayerAction): string[] => textsOf(eng.step(m.state, a).events);
const answer = (m: M, value: unknown): string[] => {
  const p = m.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return step(m, { type: 'answer', promptId: p.id, value: value as Json });
};
const hero = (s: GameState): Entity => getPlayer(s);
const ent = (s: GameState, id: EntityId): Entity | undefined => s.entities[String(id)];
const carry = (m: M, def: string, who: EntityId = m.state.playerId): Entity => {
  let e!: Entity;
  run(m, (ctx) => {
    const id = mksobj(ctx, obj(def), { init: false });
    addToInventory(ctx, who, id);
    e = ent(m.state, id)!;
  });
  return e;
};
const setHero = (m: M, x: number, y: number): void => {
  const h = hero(m.state);
  Object.assign(h.c.pos!, { x, y });
  reindex(m.state, h);
};

/** A Knight (experience level 20, many hit points, Basic riding) in a lit room, at (4, 2). */
function make(seed = 1, rows = ROOM): M {
  const m = mapSetup(rows, { seed });
  plainKit(m.state);
  playAs(m.state, 'knight');
  const h = hero(m.state);
  h.c.hp = { cur: 500, max: 500 };
  h.c.experience!.level = 20;
  return m;
}

/** Mounts a tame saddled pony from (x, y) (forced): she is then on that square. */
function mounted(m: M, x = 5, y = 2): EntityId {
  const id = addMon(m.state, 'nh:pony', x, y, { peaceful: true });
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

/** The first seed in 1..200 whose outcome on a copy of `base` passes `ok`. */
function findSeed(
  base: GameState,
  fn: (ctx: Ctx) => void,
  ok: (r: { s: GameState; msgs: string[] }) => boolean,
): { s: GameState; msgs: string[] } {
  for (let seed = 1; seed <= 200; seed++) {
    const s = structuredClone(base);
    s.rng.core = seedRng(seed);
    const r = { s, msgs: runOn(s, fn) };
    if (ok(r)) return r;
  }
  throw new Error('no seed');
}

const boulder = (m: M, x: number, y: number): void =>
  void run(
    m,
    (ctx) => void mksobj(ctx, obj('nh:boulder'), { init: false, at: { level: 'dlvl1', x, y } }),
  );
const bouldersAt = (m: M, x: number, y: number): number =>
  itemsAt(eng.registry, m.state, 'dlvl1', x, y).filter((e) => e.def === 'nh:boulder').length;

describe('shopkeepers and riders', () => {
  // a shop (interior 1..5 x 1..3) with a doorway at (6, 2); a room east of it (9..11 x 1..3)
  const MAP = ['------- -----', '|.....| |...|', '|.....o.o..@|', '|.....| |...|', '------- -----'];
  const SHK_SPOT = { x: 5, y: 2 };

  function shopRide(seed = 1) {
    const m = make(seed, MAP);
    const level = m.state.levels['dlvl1']!;
    level.rooms = [
      { lx: 1, ly: 1, hx: 5, hy: 3, lit: true, type: 'nh:candle_shop' as DefId },
      { lx: 9, ly: 1, hx: 11, hy: 3, lit: true },
    ];
    run(m, (ctx) => stockShops(ctx, level));
    const shkId = sortedIds(m.state).find((id) => eshkOf({ state: m.state }, id) !== null)!;
    const shk = ent(m.state, shkId)!;
    for (const o of inventoryOf(m.state, shkId))
      if (eng.registry.object(o.def).class === 'potion') delete m.state.entities[String(o.id)];
    for (const k of Object.keys(m.state.entities)) {
      const o = m.state.entities[k];
      if (o?.c.monster && o.id !== m.state.playerId && o.id !== shkId) delete m.state.entities[k];
    }
    shk.c.actor!.speed = 0;
    shk.c.actor!.energy = 0;
    mounted(m, 10, 2);
    setHero(m, 7, 2);
    return { m, shk };
  }

  test('"Will you please leave your pony outside?" and he gets an extra move', () => {
    const { m, shk } = shopRide();
    Object.assign(shk.c.pos!, { x: 4, y: 1 });
    reindex(m.state, shk);
    const msgs = step(m, { type: 'move', dir: 'w' });
    expect(msgs).toContain('"Will you please leave your pony outside?"');
    // his extra move takes him back to his spot by the door, in her way
    expect(shk.c.pos).toMatchObject(SHK_SPOT);
    // an upset keeper: "Leave your pony outside."
    const t = shopRide();
    eshkOf({ state: t.m.state }, t.shk.id)!.customer = true;
    eshkOf({ state: t.m.state }, t.shk.id)!.surcharge = true;
    expect(step(t.m, { type: 'move', dir: 'w' })).toContain('"Leave your pony outside."');
  });

  test('while she rides on his door he keeps to his spot (he steps aside on foot)', () => {
    const { m, shk } = shopRide();
    step(m, { type: 'move', dir: 'w' });
    expect(shk.c.pos).toMatchObject(SHK_SPOT);
    shk.c.actor!.speed = 16;
    for (let t = 0; t < 40; t++) {
      step(m, { type: 'wait' });
      expect(shk.c.pos).toMatchObject(SHK_SPOT);
    }
  });
});

describe('boulders and the steed', () => {
  test('"Your pony moves the boulder."; she follows', () => {
    const m = make();
    mounted(m);
    boulder(m, 6, 2);
    const msgs = step(m, { type: 'move', dir: 'e' });
    expect(msgs).toContain('Your pony moves the boulder.');
    expect(msgs).not.toContain('With great effort you move the boulder.');
    expect(bouldersAt(m, 7, 2)).toBe(1);
    expect(hero(m.state).c.pos).toMatchObject({ x: 6, y: 2 });
  });

  test('against a wall: "Your pony tries ..., but cannot." and no squeezing even with nothing carried', () => {
    const m = make();
    setHero(m, 9, 2);
    mounted(m, 10, 2);
    for (const o of inventoryOf(m.state, m.state.playerId)) delete m.state.entities[String(o.id)];
    boulder(m, 11, 2);
    const msgs = step(m, { type: 'move', dir: 'e' });
    expect(msgs).toContain('Your pony tries to move the boulder, but cannot.');
    expect(msgs).not.toContain('However, you can squeeze yourself into a small opening.');
    expect(hero(m.state).c.pos).toMatchObject({ x: 10, y: 2 });
  });

  test('a monster behind it: "Perhaps that\'s why your pony cannot move it."', () => {
    const m = make();
    mounted(m);
    boulder(m, 6, 2);
    addMon(m.state, 'nh:newt', 7, 2, { asleep: true });
    const msgs = step(m, { type: 'move', dir: 'e' });
    expect(msgs).toContain("Perhaps that's why your pony cannot move it.");
    expect(bouldersAt(m, 6, 2)).toBe(1);
  });

  test('into water: "Your pony pushes the boulder into the pool of water."', () => {
    const m = make();
    mounted(m);
    boulder(m, 6, 2);
    setTerrain(m.state.levels['dlvl1']!, 7, 2, T.pool);
    let found = false;
    for (let seed = 1; seed <= 20 && !found; seed++) {
      const s = structuredClone(m.state);
      s.rng.core = seedRng(seed);
      const msgs = textsOf(eng.step(s, { type: 'move', dir: 'e' }).events);
      expect(msgs).not.toContain('You push the boulder into the pool of water.');
      found = msgs.includes('Your pony pushes the boulder into the pool of water.');
    }
    expect(found).toBe(true);
  });
});

describe('jumping from the saddle', () => {
  const jumper = (): M => {
    const m = make();
    mounted(m);
    setIntrinsic(hero(m.state), P.JUMPING, true);
    return m;
  };

  test("a helpless steed won't move: no jump, no time", () => {
    const m = jumper();
    const steed = ent(m.state, steedState(m.state)!.id)!;
    steed.c.monster!.asleep = true;
    let r: number | null = -1;
    expect(run(m, (ctx) => void (r = jump(ctx, 0)))).toEqual(["Your pony won't move!"]);
    expect(r).toBe(0);
    expect(m.state.pendingPrompt).toBeFalsy();
  });

  test('"The saddled pony is stuck in a trap."', () => {
    const m = jumper();
    run(m, (ctx) => setUtrap(ctx, 4, 'beartrap'));
    expect(run(m, (ctx) => void jump(ctx, 0))).toEqual(['The saddled pony is stuck in a trap.']);
    expect(m.state.pendingPrompt).toBeFalsy();
  });

  test('"Your pony isn\'t capable of jumping in place." (no time); a knight\'s move jumps', () => {
    const m = jumper();
    // (the spell's jump: a Knight's own Jumping only allows a knight's move)
    run(m, (ctx) => void jump(ctx, 1));
    expect(m.state.pendingPrompt?.prompt.id).toBe('jump-where');
    const t0 = m.state.turn;
    expect(answer(m, { x: 5, y: 2 })).toContain("Your pony isn't capable of jumping in place.");
    expect(m.state.turn).toBe(t0);
    run(m, (ctx) => void jump(ctx, 0));
    answer(m, { x: 7, y: 1 });
    expect(hero(m.state).c.pos).toMatchObject({ x: 7, y: 1 });
    expect(steedState(m.state)).not.toBeNull();
    void JUMP_ID;
  });
});

describe('#chat, the stethoscope and the leash aimed down', () => {
  const chat = (m: M, dir: string): string[] =>
    step(m, { type: 'mod', action: 'nh:chat' as DefId, args: { dir } });

  test('chatting down to the steed; a sleeping one "seems not to notice you." (a move)', () => {
    const m = make();
    const id = mounted(m);
    const t0 = m.state.turn;
    const out = chat(m, 'down');
    expect(out.join(' ')).toMatch(/pony/);
    expect(out).not.toContain("They won't hear you down there.");
    ent(m.state, id)!.c.monster!.asleep = true;
    const t1 = m.state.turn;
    expect(chat(m, 'down')).toContain('The saddled pony seems not to notice you.');
    expect(m.state.turn).toBeGreaterThan(t1);
    expect(t1).toBeGreaterThanOrEqual(t0);
  });

  test('up, or down on foot: "They won\'t hear you up there." (no time)', () => {
    const m = make();
    const t0 = m.state.turn;
    expect(chat(m, 'down')).toEqual(["They won't hear you down there."]);
    mounted(m);
    const t1 = m.state.turn;
    expect(chat(m, 'up')).toEqual(["They won't hear you up there."]);
    expect(m.state.turn).toBe(t1);
    expect(t1).toBeGreaterThanOrEqual(t0);
  });

  test("the stethoscope down: the steed's status", () => {
    const m = make();
    mounted(m);
    const st = carry(m, 'nh:stethoscope');
    const out = run(m, (ctx) => void answerStethoscope(ctx, 'down', { steth: st.id }));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/^Status of the saddled pony/);
  });

  test('the leash down goes around the steed, and comes off again', () => {
    const m = make();
    const id = mounted(m);
    const l = carry(m, 'nh:leash');
    expect(run(m, (ctx) => void answerLeash(ctx, 'down', { leash: l.id }))).toEqual([
      'You slip the leash around your saddled pony.',
    ]);
    expect(leashMon({ state: m.state }, l.id)).toBe(id);
    expect(run(m, (ctx) => void answerLeash(ctx, 'down', { leash: l.id }))).toEqual([
      'You remove the leash from your saddled pony.',
    ]);
    expect(leashMon({ state: m.state }, l.id)).toBeNull();
    // up is still herself
    expect(run(m, (ctx) => void answerLeash(ctx, 'up', { leash: l.id }))).toEqual([
      'Leash yourself?  Very funny...',
    ]);
  });
});

describe('naming the steed', () => {
  const nameOffer = (m: M) =>
    eng
      .query(m.state)
      .actionsFor({ kind: 'self' })
      .find((o) => o.action.type === 'mod' && o.action.action === 'nh:mname');

  test('offered on herself only while riding; her square names the steed', () => {
    const m = make();
    expect(nameOffer(m)).toBeUndefined();
    const id = mounted(m);
    const o = nameOffer(m);
    expect(o).toBeDefined();
    step(m, o!.action);
    expect(m.state.pendingPrompt?.prompt.id).toBe('mname-text');
    expect(
      render({
        key: m.state.pendingPrompt!.prompt.key,
        params: m.state.pendingPrompt!.prompt.params ?? {},
      }),
    ).toBe('What do you want to call the saddled pony?');
    answer(m, 'Dobbin');
    expect(mgivenname(m.state, id)).toBe('Dobbin');
  });
});

describe('detection and the steed', () => {
  const det = { buc: 'uncursed' as const, cls: 'scroll' as const, item: null };
  const veteran = (m: M): void => {
    (m.state.modData['nh'] as Record<string, unknown>)['urexp'] = 5000;
  };

  test('gold only on the steed: "You feel interested in your pony\'s financial situation."', () => {
    const m = make();
    veteran(m);
    for (const o of inventoryOf(m.state, m.state.playerId))
      if (o.def === 'nh:gold_piece') delete m.state.entities[String(o.id)];
    const id = mounted(m);
    carry(m, 'nh:gold_piece', id);
    expect(run(m, (ctx) => void goldDetect(ctx, det))).toEqual([
      "You feel interested in your pony's financial situation.",
    ]);
  });

  test('food the steed carries is under her: "You smell food nearby."', () => {
    const m = make();
    const id = mounted(m);
    for (const o of inventoryOf(m.state, m.state.playerId))
      if (eng.registry.object(o.def).class === 'food') delete m.state.entities[String(o.id)];
    carry(m, 'nh:apple', id);
    expect(run(m, (ctx) => void foodDetect(ctx, det))).toEqual(['You smell food nearby.']);
  });

  test('objects: the saddle counts; monsters: the steed counts', () => {
    const m = make();
    mounted(m);
    expect(run(m, (ctx) => void objectDetect(ctx, det))).toEqual([
      'You detect the presence of objects.',
    ]);
    let none = true;
    expect(run(m, (ctx) => void (none = monsterDetect(ctx)))).toEqual([
      'You sense the presence of monsters.',
    ]);
    expect(none).toBe(false);
  });
});

describe('digging, untrapping and taming from the saddle', () => {
  test('a fumbled welded pick "bounces and hits the saddled pony!"', () => {
    const m = make();
    mounted(m);
    for (const o of inventoryOf(m.state, m.state.playerId))
      if (o.c.item?.equipped === 'weapon') o.c.item.equipped = null;
    const pick = carry(m, 'nh:pick_axe');
    pick.c.item!.equipped = 'weapon';
    pick.c.item!.buc = 'cursed';
    setIntrinsic(hero(m.state), P.FUMBLING, true);
    const r = findSeed(
      m.state,
      (ctx) => {
        setDigging(ctx, {
          level: 'dlvl1',
          x: 5,
          y: 2,
          down: true,
          effort: 0,
          warned: false,
          quiet: false,
          lastdigtime: 0,
          didmsg: false,
        });
        dig(ctx);
      },
      (x) => x.msgs.some((t) => t.includes('bounces')),
    );
    expect(r.msgs).toContain('Your pick-axe bounces and hits the saddled pony!');
  });

  test('an unskilled rider: "There is a bear trap there but you can\'t reach it while mounted."', () => {
    const m = make();
    mounted(m);
    run(m, (ctx) => {
      const t = maketrap(ctx, 'dlvl1', 6, 2, TRAP.bear);
      if (t) t.seen = true;
    });
    expect(trapAt(m.state.levels['dlvl1']!, 6, 2)).toBeTruthy();
    (m.state.modData['nh'] as { skills: Record<string, number> }).skills['riding'] = 1;
    expect(run(m, (ctx) => void untrap(ctx, 'e'))).toEqual([
      "There is a bear trap there but you can't reach it while mounted.",
    ]);
  });

  test('taming counts the steed on her square as a candidate', () => {
    const m = make();
    const taming = (): string[] =>
      run(m, (ctx) => void seffectTaming(ctx, { buc: 'uncursed' }, false));
    expect(taming()).toEqual(['Nothing interesting happens.']);
    mounted(m);
    // already tame: nothing changes, but someone was there
    expect(taming()).toEqual(['Nothing interesting seems to happen.']);
  });
});
