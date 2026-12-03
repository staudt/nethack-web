// m36 step 3: small item rules. hitval()'s blessed +2 against undead and demons, the trident
// against swimmers (+4 in a pool, +2 against eels and snakes out of one) and picks against xorns;
// an axe hitting her as a wood golem form adds rnd(4); Fire Brand burns an engraving without
// dulling; the Master Key of Thievery (non-cursed for a Rogue, blessed for others) is autokey()'s
// first skeleton key, finds a lock's trap and disarms it for sure; an exploding wand's damage is
// halved by Half_physical_damage. Outcomes asserted; draws forced with a rigged Rng.
// ref: src/weapon.c hitval(), dmgval(); src/engrave.c doengrave(); src/lock.c picklock(),
// pick_lock(), autokey(); src/read.c wand_explode()
import {
  createEngine,
  getPlayer,
  inventoryOf,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type Json,
  type Level,
  type Mod,
  type Rng,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import {
  isBoxTrapped,
  setBoxTrapped,
  boxTknown,
  doorTrapped,
  setDoorTrapped,
} from '../src/btrapstate';
import { hitval, hitvalVs, monsterAttack } from '../src/combat';
import { engrAt, wipeEngrAt } from '../src/engr';
import { oname, vanillaMod } from '../src/index';
import { autokey } from '../src/lock';
import { setU } from '../src/luck';
import { polymon } from '../src/polyself';
import { P, setIntrinsic } from '../src/props';
import { wandExplode } from '../src/seffect';
import { T, setTerrain } from '../src/terrain';
import { addMon, playAs } from './helpers';
import { defs, levelSetup, plainKit, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'pt',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'pt:run',
      labelKey: 'pt',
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

const ROOM = ['         ', ' ....... ', ' ...@... ', ' ....... ', '         '];
type S = ReturnType<typeof levelSetup>;
type Role = Parameters<typeof playAs>[1];

function room(seed = 1, role: Role = 'valkyrie'): S {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  playAs(s.state, role);
  for (const e of inventoryOf(s.state, s.state.playerId)) delete s.state.entities[String(e.id)];
  getPlayer(s.state).c.hp = { cur: 300, max: 300 };
  return s;
}
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
function run(s: S, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return textsOf(eng.step(s.state, { type: 'mod', action: 'pt:run' }).events);
}
const answer = (s: S, value: unknown): StepResult => {
  const p = s.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return eng.stepAll(s.state, { type: 'answer', promptId: p.id, value: value as Json });
};
const ent = (s: S, id: EntityId): Entity => {
  const e = s.state.entities[String(id)];
  if (!e) throw new Error(`no entity ${id}`);
  return e;
};
const lvl = (s: S): Level => s.state.levels['dlvl1'] as Level;
/** A carried `def` with this BUC, +0. */
function carry(s: S, def: string, buc: 'blessed' | 'uncursed' | 'cursed' = 'uncursed'): Entity {
  const e = ent(s, s.carry(def));
  e.c.item!.buc = buc;
  e.c.item!.spe = 0;
  return e;
}
/** A pinned monster next to her (east): awake, unmoving. */
function foe(s: S, def: string, dx = 1): Entity {
  const e = ent(s, addMon(s.state, def, s.here.x + dx, s.here.y, { asleep: false }));
  e.c.actor!.speed = 0;
  e.c.hp = { cur: 100, max: 100 };
  e.c.monster!.level = defs.monster(def as DefId).level;
  return e;
}
const toHit = (s: S, w: Entity, mon: Entity): number =>
  hitval(
    w,
    defs.object(w.def),
    defs.monster(mon.def),
    undefined,
    hitvalVs(s.ctx as unknown as Ctx, mon),
  );

/** Rolls: rnd() and d() and rn2() answer from these, else from the real generator. */
interface Rig {
  rnd?: (x: number) => number;
  d?: (n: number, s: number) => number;
  rn2?: (x: number) => number;
}
const rigged = (ctx: Ctx, r: Rig): Ctx => {
  const real = ctx.rng;
  const rng: Rng = {
    next: () => real.next(),
    rnd: (x) => (r.rnd ? r.rnd(x) : real.rnd(x)),
    d: (n, k) => (r.d ? r.d(n, k) : real.d(n, k)),
    rn2: (x) => (r.rn2 ? r.rn2(x) : real.rn2(x)),
  };
  return { ...ctx, rng };
};

describe("hitval()'s weapon-against-monster bonuses", () => {
  test('a blessed weapon gets +2 against undead and demons, not against a newt', () => {
    const s = room();
    const blessed = carry(s, 'nh:long_sword', 'blessed');
    const plain = carry(s, 'nh:long_sword');
    const zombie = foe(s, 'nh:human_zombie');
    const imp = foe(s, 'nh:vrock', -1);
    const newt = foe(s, 'nh:newt', 2);
    expect(toHit(s, blessed, zombie) - toHit(s, plain, zombie)).toBe(2);
    expect(toHit(s, blessed, imp) - toHit(s, plain, imp)).toBe(2);
    expect(toHit(s, blessed, newt) - toHit(s, plain, newt)).toBe(0);
    // a blessed gem is not a weapon (Is_weapon): no bonus
    const gem = carry(s, 'nh:flint_stone', 'blessed');
    const gem0 = carry(s, 'nh:flint_stone');
    expect(toHit(s, gem, zombie)).toBe(toHit(s, gem0, zombie));
  });

  test('a trident: +4 against a swimmer in a pool, +2 against an eel out of one', () => {
    const s = room();
    const trident = carry(s, 'nh:trident');
    const spear = carry(s, 'nh:long_sword');
    const eel = foe(s, 'nh:giant_eel');
    const base = (m: Entity): number => toHit(s, spear, m);
    expect(toHit(s, trident, eel) - base(eel)).toBe(2);
    setTerrain(lvl(s), eel.c.pos!.x, eel.c.pos!.y, T.pool);
    expect(toHit(s, trident, eel) - base(eel)).toBe(4);
    const newt = foe(s, 'nh:newt', -1);
    expect(toHit(s, trident, newt) - base(newt)).toBe(0);
  });

  test('a dwarvish mattock or a pick-axe: +2 against a xorn, not against a newt', () => {
    const s = room();
    const mattock = carry(s, 'nh:dwarvish_mattock');
    const pick = carry(s, 'nh:pick_axe');
    const sword = carry(s, 'nh:long_sword');
    const xorn = foe(s, 'nh:xorn');
    const newt = foe(s, 'nh:newt', -1);
    const own = (w: Entity): number => defs.object(w.def).weapon!.hitBonus;
    for (const w of [mattock, pick]) {
      expect(toHit(s, w, xorn) - own(w)).toBe(2);
      expect(toHit(s, w, newt) - own(w)).toBe(0);
    }
    expect(toHit(s, sword, xorn) - own(sword)).toBe(0);
  });
});

describe('an axe against her wood golem form', () => {
  /** The HP an axe-wielding hill orc's hit (rolls at their maximum, rnd(4) at 4) takes. */
  function hitBy(form: string): number {
    const s = room();
    run(s, (ctx) => polymon(ctx, form as DefId, false));
    const hero = getPlayer(s.state);
    hero.c.hp = { cur: 300, max: 300 };
    const orc = foe(s, 'nh:hill_orc');
    const axe = ent(s, s.give('nh:axe', { carriedBy: orc.id }));
    axe.c.item!.buc = 'uncursed';
    axe.c.item!.spe = 0;
    axe.c.item!.equipped = 'weapon';
    const before = hero.c.hp?.cur ?? 0;
    // to-hit rnd(20+i) is 1, every die at its maximum, rn2 never 0
    run(s, (ctx) =>
      monsterAttack(
        rigged(ctx, { rnd: (x) => (x >= 20 ? 1 : x), d: (n, k) => n * k, rn2: (x) => x - 1 }),
        orc.id,
      ),
    );
    return before - (hero.c.hp?.cur ?? 0);
  }

  test('a wood golem takes rnd(4) more than a flesh golem', () => {
    const wood = hitBy('nh:wood_golem');
    const flesh = hitBy('nh:flesh_golem');
    expect(flesh).toBeGreaterThan(0);
    expect(wood - flesh).toBe(4);
  });
});

describe('Fire Brand burns', () => {
  test('a burned engraving, the blade not dulled, and walking does not wipe it', () => {
    const s = room();
    const brand = carry(s, 'nh:long_sword');
    oname(s.ctx as never, brand, 'Fire Brand', 'wish', true);
    expect(brand.c.item!.artifact).toBe('nh:fire_brand');
    brand.c.item!.spe = 0;
    const first = s.text(s.mod('nh:engrave_with', { item: brand.id }));
    expect(first[0]).toMatch(/^You burn into the floor with .*Fire Brand\.$/);
    expect(s.state.pendingPrompt?.prompt.id).toBe('engrave');
    const turn = s.state.turn;
    answer(s, 'Elbereth');
    const e = engrAt(s.ctx, lvl(s), s.here.x, s.here.y);
    expect(e).toMatchObject({ text: 'Elbereth', type: 'burn' });
    expect(brand.c.item!.spe).toBe(0);
    expect(s.state.turn).toBe(turn + 1); // ten letters an action
    wipeEngrAt(s.ctx, lvl(s), s.here.x, s.here.y, 50, false);
    expect(engrAt(s.ctx, lvl(s), s.here.x, s.here.y)?.text).toBe('Elbereth');
  });
});

describe('the Master Key of Thievery picking locks', () => {
  function masterKey(s: S, buc: 'blessed' | 'uncursed' | 'cursed'): Entity {
    const key = carry(s, 'nh:skeleton_key');
    oname(s.ctx as never, key, 'The Master Key of Thievery', 'wish', true);
    expect(key.c.item!.artifact).toBeDefined();
    key.c.item!.buc = buc;
    return key;
  }
  /** Applies `key` to a trapped locked large box under her; the answers' texts until a stop. */
  function pickTrappedBox(s: S, key: Entity): { box: EntityId; out: string[] } {
    const box = s.floor('nh:large_box');
    ent(s, box).c.item!.locked = true;
    setBoxTrapped(s.ctx, box, true);
    getPlayer(s.state).c.attributes!.dex = 18;
    s.mod('nh:apply', { item: key.id });
    expect(s.state.pendingPrompt?.prompt.id).toBe('lock-direction');
    answer(s, 'self');
    expect(s.state.pendingPrompt?.prompt.id).toBe('lock-box');
    return { box, out: s.text(answer(s, true)) };
  }

  test('a Rogue with an uncursed Key finds the trap and disarms it; the box stays locked', () => {
    const s = room(1, 'rogue');
    const key = masterKey(s, 'uncursed');
    const { box, out } = pickTrappedBox(s, key);
    expect(out).toContain('You find a trap!');
    expect(s.state.pendingPrompt?.prompt.key).toBe('lock.disarm_q');
    expect(boxTknown(s.state, box)).toBe(true);
    const r = s.text(answer(s, true));
    expect(r).toContain('You succeed in disarming the trap.  The box is still locked.');
    expect(isBoxTrapped(s.state, box)).toBe(false);
    expect(ent(s, box).c.item!.locked).toBe(true);
    expect(s.state.occupation).toBeNull();
    // the next attempt unlocks it with no trap going off
    s.mod('nh:apply', { item: key.id });
    answer(s, 'self');
    const again = s.text(answer(s, true));
    expect(again.join(' ')).not.toContain('find a trap');
  });

  test('answering no stops: "You stop unlocking the box.", the trap stays', () => {
    const s = room(1, 'rogue');
    const key = masterKey(s, 'uncursed');
    const { box } = pickTrappedBox(s, key);
    expect(s.text(answer(s, false))).toContain('You stop unlocking the box.');
    expect(isBoxTrapped(s.state, box)).toBe(true);
    expect(ent(s, box).c.item!.locked).toBe(true);
  });

  test('not a Rogue: an uncursed Key finds nothing (the trap goes off); a blessed one finds it', () => {
    // a chaotic Valkyrie: the Key blasts her but she keeps hold of it
    const chaotic = (s: S): S => {
      setU({ state: s.state }, { alignType: -1 });
      getPlayer(s.state).c.player!.align = -1;
      return s;
    };
    const s = chaotic(room(1, 'valkyrie'));
    const key = masterKey(s, 'uncursed');
    const { box, out } = pickTrappedBox(s, key);
    expect(out).not.toContain('You find a trap!');
    expect(out).toContain('You succeed in unlocking the box.');
    expect(s.state.pendingPrompt).toBeNull();
    expect(isBoxTrapped(s.state, box)).toBe(false); // chest_trap() went off
    const b = chaotic(room(1, 'valkyrie'));
    const bkey = masterKey(b, 'blessed');
    expect(pickTrappedBox(b, bkey).out).toContain('You find a trap!');
  });

  test('found on a later turn of the occupation: the question ends it, the answer takes the move', () => {
    // a cursed box halves the chance (dex 3: 39%); search a seed where the first turn fails
    for (let seed = 1; seed < 200; seed++) {
      const s = room(seed, 'rogue');
      const key = masterKey(s, 'uncursed');
      const box = s.floor('nh:large_box');
      ent(s, box).c.item!.locked = true;
      ent(s, box).c.item!.buc = 'cursed';
      setBoxTrapped(s.ctx, box, true);
      getPlayer(s.state).c.attributes!.dex = 3;
      s.mod('nh:apply', { item: key.id });
      answer(s, 'self');
      const turn0 = s.state.turn;
      const out = s.text(answer(s, true));
      if (s.state.turn - turn0 < 2) continue;
      expect(out).toContain('You find a trap!');
      expect(s.state.pendingPrompt?.prompt.key).toBe('lock.disarm_q');
      expect(s.state.occupation).toBeNull();
      const before = s.state.turn;
      expect(s.text(answer(s, true))).toContain(
        'You succeed in disarming the trap.  The box is still locked.',
      );
      expect(s.state.turn).toBe(before + 1);
      expect(isBoxTrapped(s.state, box)).toBe(false);
      return;
    }
    throw new Error('no seed found');
  });

  test('a trapped locked door: disarmed for sure, "The door is still locked."', () => {
    const s = room(1, 'rogue');
    const key = masterKey(s, 'uncursed');
    getPlayer(s.state).c.attributes!.dex = 18;
    const x = s.here.x + 1;
    setTerrain(lvl(s), x, s.here.y, T.door_locked);
    setDoorTrapped(s.ctx, 'dlvl1', x, s.here.y, true);
    s.mod('nh:apply', { item: key.id });
    answer(s, 'e');
    expect(s.state.pendingPrompt?.prompt.key).toBe('lock.unlock_it');
    answer(s, true);
    expect(s.state.pendingPrompt?.prompt.key).toBe('lock.disarm_q');
    expect(s.text(answer(s, true))).toContain(
      'You succeed in disarming the trap.  The door is still locked.',
    );
    expect(doorTrapped(s.ctx, 'dlvl1', x, s.here.y)).toBe(false);
  });

  test('autokey() takes the Master Key before another skeleton key', () => {
    const s = room(1, 'rogue');
    carry(s, 'nh:skeleton_key');
    const key = masterKey(s, 'uncursed');
    expect(autokey(s.ctx as unknown as Ctx, true)?.id).toBe(key.id);
    // cursed, it is not a magic key: the first skeleton key is taken
    key.c.item!.buc = 'cursed';
    expect(autokey(s.ctx as unknown as Ctx, true)?.id).not.toBe(key.id);
  });
});

describe("wand_explode()'s half physical damage", () => {
  test('Half_physical_damage halves an exploding wand (rounded up)', () => {
    const loss = (half: boolean): number => {
      const s = room(7);
      const hero = getPlayer(s.state);
      if (half) setIntrinsic(hero, P.HALF_PHDAM, true);
      const wand = carry(s, 'nh:wand_of_striking');
      wand.c.item!.spe = 4;
      run(s, (ctx) => wandExplode(rigged(ctx, { d: () => 25 }), wand, 1));
      return 300 - (hero.c.hp?.cur ?? 0);
    };
    expect(loss(false)).toBe(25);
    expect(loss(true)).toBe(13);
  });
});
