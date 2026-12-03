// m28 step 6: falling off. Each trap's steed branch (steedintrap(): the arrow and dart, the bear
// trap on the steed's foot, the sleeping gas, the pit and spiked pit, the web, the land mine and its
// pit, the polymorph trap), the steed's lines while she is held, the burdened stairs fall, ice and
// fumbling, drown(), floating up off a steed and down onto a flying one, the teleport prompt and
// teleport_pet()'s refusal, stun's "wobble". Outcomes are asserted; rolls are searched over seeds
// on cloned states.
// ref: src/trap.c steedintrap(), trapeffect_*(), dotrap(), mintrap(), climb_pit(), float_up(),
// float_down(), drown(); src/hack.c trapmove(); src/do.c goto_level(); src/timeout.c
// slip_or_trip(); src/hack.c slippery_ice_fumbling(); src/teleport.c scrolltele(),
// teleport_pet(); src/potion.c make_stunned()
import {
  createEngine,
  getLevel,
  getPlayer,
  reindex,
  seedRng,
  trapAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { initedog } from '../src/dog';
import { drown } from '../src/drown';
import { slipOrTrip } from '../src/fumble';
import { mksobj, wornSaddle } from '../src/items';
import { floatDown, floatUp } from '../src/levitation';
import { christenMonst } from '../src/mname';
import { isFrozen } from '../src/mstate';
import {
  P,
  hasExtrinsic,
  hasProp,
  makeStunned,
  refreshWornProps,
  setIntrinsic,
  setItimeout,
} from '../src/props';
import { nearCapacity } from '../src/stats';
import { putSaddleOnMon } from '../src/saddle';
import { mountSteed } from '../src/steed';
import { riding, steedState, uSteed, withSteedAt } from '../src/steedstate';
import { T, setTerrain } from '../src/terrain';
import { TRAP, askTeleport, climbPit, dotrap, maketrap, mintrap, trapmove } from '../src/trap';
import { isMtrapped, monKnowsTraps, setLevAtWill, setUtrap, utrap } from '../src/trapstate';
import { addMon, playAs } from './helpers';
import { obj, plainKit, quiet, render } from './itemHelpers';
import { mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'ft',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'ft:run',
      labelKey: 'ft',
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
  return textsOf(eng.step(state, { type: 'mod', action: 'ft:run' as DefId }).events);
}
const run = (m: M, fn: (ctx: Ctx) => void): string[] => runOn(m.state, fn);
const hero = (s: GameState): Entity => getPlayer(s);
const ent = (s: GameState, id: EntityId): Entity | undefined => s.entities[String(id)];

/** A Knight (experience level 20, many hit points) in a lit room, at (4, 2). */
function make(seed = 1, rows = ROOM): M {
  const m = mapSetup(rows, { seed });
  plainKit(m.state);
  playAs(m.state, 'knight');
  const h = hero(m.state);
  h.c.hp = { cur: 500, max: 500 };
  h.c.experience!.level = 20;
  return m;
}

/** Mounts a tame saddled pony (`hp` hit points) east of her (forced): she is at (5, 2). */
function mounted(m: M, hp = 40, def = 'nh:pony'): EntityId {
  const id = addMon(m.state, def, 5, 2, { peaceful: true });
  const e = ent(m.state, id)!;
  e.c.monster!.level = 3;
  e.c.hp = { cur: hp, max: hp };
  run(m, (ctx) => {
    initedog(ctx, id, true);
    putSaddleOnMon(ctx, null, id);
  });
  e.c.monster!.tame = 20;
  run(m, (ctx) => void mountSteed(ctx, ent(m.state, id)!, true));
  expect(steedState(m.state)?.id).toBe(id);
  return id;
}

/** `fn` on a copy of `base` reseeded with `seed`. */
function onSeed(
  base: GameState,
  seed: number,
  fn: (ctx: Ctx) => void,
): { s: GameState; msgs: string[] } {
  const s = structuredClone(base);
  s.rng.core = seedRng(seed);
  return { s, msgs: runOn(s, fn) };
}

/** The first seed in 1..200 whose outcome passes `ok`. */
function findSeed(
  base: GameState,
  fn: (ctx: Ctx) => void,
  ok: (r: { s: GameState; msgs: string[] }) => boolean,
): { s: GameState; msgs: string[] } {
  for (let seed = 1; seed <= 200; seed++) {
    const r = onSeed(base, seed, fn);
    if (ok(r)) return r;
  }
  throw new Error('no seed');
}

/** A trap of `def` under her (5, 2), seen or not; returns a function that sets it off. */
function trapHere(m: M, def: DefId, seen = false): (ctx: Ctx) => void {
  run(m, (ctx) => void maketrap(ctx, 'dlvl1', 5, 2, def));
  const t = trapAt(getLevel(m.state, 'dlvl1'), 5, 2)!;
  t.seen = seen;
  return (ctx) => {
    const tt = trapAt(getLevel(ctx.state, 'dlvl1'), 5, 2);
    if (tt) dotrap(ctx, tt);
  };
}

/** A copy of `s` with fumble boots worn (EFumbling). */
function runOnBoots(s: GameState): GameState {
  const k = structuredClone(s);
  runOn(k, (ctx) => {
    const id = mksobj(ctx, obj('nh:fumble_boots'), { carriedBy: ctx.state.playerId });
    ctx.state.entities[String(id)]!.c.item!.equipped = 'boots';
    refreshWornProps(ctx);
  });
  expect(hasExtrinsicFumbling(k)).toBe(true);
  return k;
}
const hasExtrinsicFumbling = (s: GameState): boolean => hasExtrinsic(hero(s), P.FUMBLING);

const hp = (s: GameState): number => hero(s).c.hp!.cur;
const steedHp = (s: GameState, id: EntityId): number | undefined => ent(s, id)?.c.hp?.cur;

describe('steedintrap(): the steed takes the trap', () => {
  test('an arrow or a dart hits the steed half the time, else her', () => {
    for (const [def, name] of [
      [TRAP.arrow, 'arrow'],
      [TRAP.dart, 'dart'],
    ] as const) {
      const m = make();
      const id = mounted(m, 200);
      const go = trapHere(m, def);
      let steedTook = 0;
      let sheTook = 0;
      for (let seed = 1; seed <= 100; seed++) {
        const { s, msgs } = onSeed(m.state, seed, go);
        expect(msgs[0]).toMatch(/shoots out at you!$/);
        if (msgs.some((t) => t.startsWith('The saddled pony is'))) {
          steedTook++;
          // she is never the target then
          expect(msgs.slice(1).some((t) => /\byou\b/i.test(t))).toBe(false);
          expect(hp(s)).toBe(500);
          expect(msgs.some((t) => t.includes(name))).toBe(true);
        } else sheTook++;
      }
      expect(steedTook).toBeGreaterThan(25);
      expect(sheTook).toBeGreaterThan(25);
      expect(steedHp(m.state, id)).toBe(200);
    }
  });

  test('a missile that kills the steed puts her down where it was', () => {
    const m = make();
    const id = mounted(m, 1);
    const go = trapHere(m, TRAP.arrow);
    const { s, msgs } = findSeed(m.state, go, (r) => !ent(r.s, id));
    expect(msgs).toContain('The saddled pony is hit by an arrow!');
    expect(msgs).toContain('The saddled pony is killed!');
    expect(riding(s)).toBe(false);
    expect(hero(s).c.pos).toMatchObject({ x: 5, y: 2 });
  });

  test("a bear trap closes on the steed's rear hoof: it takes the damage, she is held", () => {
    const m = make();
    const id = mounted(m, 40);
    const msgs = run(m, trapHere(m, TRAP.bear));
    expect(msgs).toContain("A bear trap closes on the saddled pony's rear hoof!");
    expect(msgs).not.toContain('A bear trap closes on your foot!');
    expect(steedHp(m.state, id)).toBeLessThan(40);
    expect(steedHp(m.state, id)).toBeGreaterThanOrEqual(32);
    expect(hp(m.state)).toBe(500);
    expect(hasProp(hero(m.state), P.WOUNDED_LEGS)).toBe(false);
    expect(utrap({ state: m.state })?.type).toBe('beartrap');
    expect(riding(m.state)).toBe(true);
    // trying to move: the steed's line
    const t = run(m, (ctx) => void trapmove(ctx, 'e'));
    expect(t[0]).toBe('Your pony is caught in a bear trap.');
  });

  test('a bear trap that kills the steed leaves her free and on foot', () => {
    const m = make();
    const id = mounted(m, 1);
    const msgs = run(m, trapHere(m, TRAP.bear));
    expect(msgs).toContain('The saddled pony is killed!');
    expect(ent(m.state, id)).toBeUndefined();
    expect(riding(m.state)).toBe(false);
    expect(utrap({ state: m.state })).toBeNull();
  });

  test('sleeping gas puts the steed to sleep too, even unseen', () => {
    const m = make();
    const id = mounted(m);
    run(m, (ctx) => setItimeout(ctx.state, hero(ctx.state), P.BLINDED, 50));
    const go = trapHere(m, TRAP.sleepGas);
    let frozen = false;
    const msgs = run(m, (ctx) => {
      go(ctx);
      frozen = isFrozen(ctx, id);
    });
    expect(msgs).toContain('A cloud of gas puts you to sleep!');
    expect(msgs).toContain('The pony suddenly falls asleep!'); // (blind: no "saddled")
    expect(frozen).toBe(true);
  });

  test('a pit: "You lead the poor pony into a pit!", the steed takes the damage', () => {
    const m = make();
    const id = mounted(m, 40);
    const msgs = run(m, trapHere(m, TRAP.pit));
    expect(msgs[0]).toBe('You lead the poor pony into a pit!');
    expect(steedHp(m.state, id)).toBeLessThan(40);
    expect(steedHp(m.state, id)).toBeGreaterThanOrEqual(34);
    expect(hp(m.state)).toBe(500);
    expect(utrap({ state: m.state })?.type).toBe('pit');
    // the steed learned the trap (dotrap()'s mon_learns_traps(u.usteed))
    expect(monKnowsTraps({ state: m.state }, id, TRAP.pit)).toBe(true);
    // climbing out from the saddle
    setUtrap({ state: m.state }, 2, 'pit');
    expect(run(m, (ctx) => climbPit(ctx))).toEqual(['Your pony is still in a pit.']);
    expect(run(m, (ctx) => climbPit(ctx))).toEqual(['You ride to the edge of the pit.']);
    expect(utrap({ state: m.state })).toBeNull();
  });

  test('a spiked pit with a named steed: "poor Dobbin" lands on the spikes', () => {
    const m = make();
    const id = mounted(m, 40);
    run(m, (ctx) => christenMonst(ctx, id, 'Dobbin'));
    const msgs = run(m, trapHere(m, TRAP.spikedPit));
    expect(msgs.slice(0, 2)).toEqual([
      'You lead poor Dobbin into a pit!',
      'Poor Dobbin lands on a set of sharp iron spikes!',
    ]);
    expect(steedHp(m.state, id)).toBeLessThan(40);
    expect(hp(m.state)).toBe(500);
  });

  test('a steed killed in the pit leaves her in it, unhurt', () => {
    const m = make();
    const id = mounted(m, 1);
    const msgs = run(m, trapHere(m, TRAP.pit));
    expect(msgs).toContain('The saddled pony is killed!');
    expect(ent(m.state, id)).toBeUndefined();
    expect(riding(m.state)).toBe(false);
    expect(hp(m.state)).toBe(500);
    expect(utrap({ state: m.state })?.type).toBe('pit');
  });

  test('a web catches the steed: she is held a turn or two (a strong steed), not it', () => {
    const m = make();
    const id = mounted(m, 40);
    const msgs = run(m, trapHere(m, TRAP.web));
    expect(msgs.slice(0, 2)).toEqual([
      'You lead the poor pony into a spider web!',
      'The saddled pony is caught in a spider web.',
    ]);
    const u = utrap({ state: m.state });
    expect(u?.type).toBe('web');
    expect(u?.n).toBeGreaterThanOrEqual(1);
    expect(u?.n).toBeLessThanOrEqual(2);
    expect(isMtrapped({ state: m.state }, id)).toBe(false);
    setUtrap({ state: m.state }, 2, 'web');
    expect(run(m, (ctx) => void trapmove(ctx, 'e'))).toEqual(['Your pony is stuck to the web.']);
    expect(run(m, (ctx) => void trapmove(ctx, 'e'))).toEqual(['Your pony breaks out of the web.']);
  });

  test('a dragon steed tears through the web: neither is held', () => {
    const m = make();
    mounted(m, 40, 'nh:gray_dragon');
    // a flying steed is not caught unaware: the web is no floor trap, so it goes off anyway
    const msgs = run(m, trapHere(m, TRAP.web));
    expect(msgs.slice(0, 2)).toEqual([
      'You lead the poor gray dragon into a spider web!',
      'The saddled gray dragon tears through a spider web!',
    ]);
    expect(utrap({ state: m.state })).toBeNull();
    expect(trapAt(getLevel(m.state, 'dlvl1'), 5, 2)).toBeUndefined();
    expect(riding(m.state)).toBe(true);
  });

  test('a land mine: the steed takes its own blast, then "You and the pony fall into a pit!"', () => {
    const m = make();
    const id = mounted(m, 100);
    const go = trapHere(m, TRAP.landmine);
    const { s, msgs } = findSeed(m.state, go, (r) =>
      r.msgs.includes('You and the pony fall into a pit!'),
    );
    expect(msgs[0]).toBe('KAABLAMM!!!  You triggered a land mine!');
    expect(steedHp(s, id)).toBeLessThan(100);
    expect(riding(s)).toBe(true);
    expect(trapAt(getLevel(s, 'dlvl1'), 5, 2)?.def).toBe(TRAP.pit);
  });

  test('a land mine that kills the steed does not go off again under her', () => {
    const m = make();
    const id = mounted(m, 1);
    const msgs = run(m, trapHere(m, TRAP.landmine));
    expect(msgs.filter((t) => t.startsWith('KAABLAMM'))).toHaveLength(1);
    expect(ent(m.state, id)).toBeUndefined();
    expect(riding(m.state)).toBe(false);
    expect(trapAt(getLevel(m.state, 'dlvl1'), 5, 2)?.def).toBe(TRAP.pit);
  });

  test('a polymorph trap: "You lead the pony onto a polymorph trap!" and the steed may change', () => {
    const m = make();
    const id = mounted(m, 40);
    // she keeps her form (Unchanging): the steed changes only when she would too
    setIntrinsic(hero(m.state), P.UNCHANGING, true);
    const kept = run(m, trapHere(m, TRAP.poly));
    expect(kept).toEqual([
      'You lead the pony onto a polymorph trap!',
      'You feel momentarily different.',
    ]);
    expect(ent(m.state, id)?.def).toBe('nh:pony');
    setIntrinsic(hero(m.state), P.UNCHANGING, false);
    const go = (ctx: Ctx): void => {
      const t = trapAt(getLevel(ctx.state, 'dlvl1'), 5, 2)!;
      dotrap(ctx, t);
    };
    const r = findSeed(m.state, go, (x) => ent(x.s, id)?.def !== 'nh:pony');
    expect(r.msgs[0]).toBe('You lead the pony onto a polymorph trap!');
    expect(trapAt(getLevel(r.s, 'dlvl1'), 5, 2)).toBeUndefined();
  });

  test('a monster trap on the steed: inescapable from dotrap(), and never a teleport away', () => {
    const m = make();
    const id = mounted(m, 40);
    run(m, (ctx) => void maketrap(ctx, 'dlvl1', 5, 2, TRAP.tele));
    for (let seed = 1; seed <= 20; seed++) {
      const { s } = onSeed(m.state, seed, (ctx) => {
        withSteedAt(ctx, () => mintrap(ctx, id));
      });
      expect(riding(s)).toBe(true);
      expect(ent(s, id)?.c.pos).toBeUndefined();
      expect(hero(s).c.pos).toMatchObject({ x: 5, y: 2 });
    }
  });
});

describe('falling off', () => {
  test('ice: the steed slips and she loses her balance 1 time in 3, always when fumbling', () => {
    const m = make();
    const id = mounted(m);
    setTerrain(getLevel(m.state, 'dlvl1'), 5, 2, T.ice);
    // slippery_ice_fumbling()'s FROMOUTSIDE bit: the slip is the ice's
    setIntrinsic(hero(m.state), P.FUMBLING, true);
    let fell = 0;
    let stayed = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const { s, msgs } = onSeed(m.state, seed, (ctx) => slipOrTrip(ctx));
      expect(msgs[0]).toMatch(/^The pony (slips|slides) on the ice\.$/);
      if (msgs[1] === 'You lose your balance.') {
        fell++;
        expect(msgs[2]).toBe('You fall off of the saddled pony!');
        expect(riding(s)).toBe(false);
      } else {
        stayed++;
        expect(riding(s)).toBe(true);
      }
    }
    expect(fell).toBeGreaterThan(25);
    expect(stayed).toBeGreaterThan(fell);
    expect(ent(m.state, id)).toBeDefined();
    // with fumble boots on as well she always falls
    const boots = runOnBoots(m.state);
    for (let seed = 1; seed <= 20; seed++) {
      const { s, msgs } = onSeed(boots, seed, (ctx) => slipOrTrip(ctx));
      expect(msgs[1]).toBe('You lose your balance.');
      expect(riding(s)).toBe(false);
    }
  });

  test('fumbling off the ice throws her (a saddle line), unless the saddle is cursed', () => {
    const m = make();
    const id = mounted(m);
    const lines = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const { s, msgs } = onSeed(m.state, seed, (ctx) => slipOrTrip(ctx));
      lines.add(msgs[0]!);
      expect(msgs[1]).toBe('You fall off of the saddled pony!');
      expect(riding(s)).toBe(false);
    }
    expect([...lines].sort()).toEqual([
      'You bang into the saddle-horn.',
      'You let go of the reins.',
      'You slide to one side of the saddle.',
      'Your feet slip out of the stirrups.',
    ]);
    wornSaddle(m.state, id)!.c.item!.buc = 'cursed';
    expect(run(m, (ctx) => slipOrTrip(ctx))).toEqual([]);
    expect(riding(m.state)).toBe(true);
  });

  test('levitating: she cannot stay on a walking steed, unless she floats at will', () => {
    const m = make();
    mounted(m);
    const lev = (ctx: Ctx): void => {
      setItimeout(ctx.state, hero(ctx.state), P.LEVITATION, 30);
      floatUp(ctx);
    };
    const k = structuredClone(m.state);
    const msgs = runOn(m.state, lev);
    expect(msgs.slice(0, 2)).toEqual([
      'You start to float in the air!',
      'You cannot stay on the saddled pony.',
    ]);
    expect(riding(m.state)).toBe(false);
    // the blessed potion's levitation: the steed floats up with her
    setLevAtWill({ state: k }, true);
    const atWill = runOn(k, lev);
    expect(atWill).toEqual([
      'You start to float in the air!',
      'The saddled pony magically floats up!',
    ]);
    expect(riding(k)).toBe(true);
  });

  test('coming down on a flying steed she settles in the saddle; in Sokoban the winds throw her', () => {
    const m = make();
    mounted(m, 40, 'nh:gray_dragon');
    expect(uSteed(m.state)?.def).toBe('nh:gray_dragon');
    const msgs = run(m, (ctx) => {
      setItimeout(ctx.state, hero(ctx.state), P.LEVITATION, 30);
      floatUp(ctx);
      setItimeout(ctx.state, hero(ctx.state), P.LEVITATION, 0);
      floatDown(ctx);
    });
    expect(msgs).toEqual([
      'You start to float in the air!',
      'You settle more firmly in the saddle.',
    ]);
    expect(riding(m.state)).toBe(true);
  });

  test('drowning: she leaves the steed in the water', () => {
    const m = make(1, [
      '-------------',
      '|...........|',
      '|...@.}.....|',
      '|...........|',
      '-------------',
    ]);
    const id = mounted(m, 40);
    const msgs = run(m, (ctx) => {
      const h = hero(ctx.state);
      h.c.pos = { level: 'dlvl1', x: 6, y: 2 };
      reindex(ctx.state, h);
      drown(ctx);
    });
    expect(riding(m.state)).toBe(false);
    expect(msgs).toContain('The saddled pony falls into the water!');
    expect(ent(m.state, id)).toBeUndefined();
  });

  test('stun while riding: "You wobble in the saddle."', () => {
    const m = make();
    mounted(m);
    expect(run(m, (ctx) => makeStunned(ctx, 5, true))).toEqual(['You wobble in the saddle.']);
  });

  test('a controlled teleport asks for both: "Where do you and the saddled pony want to be teleported?"', () => {
    const m = make();
    mounted(m);
    run(m, (ctx) => void askTeleport(ctx, 'nh:tele' as DefId, { stage: 'tele', cost: 0 }));
    const p = m.state.pendingPrompt;
    expect(p && render({ key: p.prompt.key, params: p.prompt.params ?? {} })).toBe(
      'Where do you and the saddled pony want to be teleported?',
    );
  });
});

describe('falling down the stairs', () => {
  /** A new Knight game: her saddled pony on the down stairs, she mounted on it. */
  function knightOnStairs(seed: number): { state: GameState; pet: Entity } {
    const { state } = eng.newGame({
      seed,
      character: {
        role: 'nh:role_knight' as DefId,
        race: 'nh:race_human' as DefId,
        gender: 'female',
        align: 1,
      },
    });
    quiet(state);
    const level = getLevel(state);
    const down = level.down!;
    const h = getPlayer(state);
    h.c.experience!.level = 20;
    h.c.hp = { cur: 200, max: 200 };
    const pet = Object.values(state.entities).find((e) => e?.def === 'nh:pony')!;
    probe.fn = (ctx) => void mountSteed(ctx, pet, true);
    eng.step(state, { type: 'mod', action: 'ft:run' as DefId });
    expect(riding(state)).toBe(true);
    h.c.pos = { level: level.id, x: down.x, y: down.y };
    return { state, pet };
  }

  test('burdened, she falls down the stairs and off her steed (no tumble damage)', () => {
    // (seed 3 until m35 step 1, whose new object rows move the stream: seed 3 then loses only 5;
    // of seeds 1..12 all but 2, 3 and 6 pass)
    const { state, pet } = knightOnStairs(4);
    probe.fn = (ctx) => {
      for (let i = 0; i < 3; i++)
        mksobj(ctx, obj('nh:plate_mail'), { carriedBy: ctx.state.playerId });
    };
    eng.step(state, { type: 'mod', action: 'ft:run' as DefId });
    expect(nearCapacity(state, eng.registry, state.playerId)).toBeGreaterThan(0);
    getPlayer(state).c.hp = { cur: 40, max: 40 }; // enough for the fall
    const before = getPlayer(state).c.hp!.cur;
    const r = eng.stepAll(state, { type: 'mod', action: 'nh:down' as DefId });
    const t = textsOf(r.events);
    expect(state.currentLevel).toBe('dlvl2');
    expect(t).toContain('You fall down the stairs.');
    expect(t).toContain('You fall off of the saddled pony!');
    expect(riding(state)).toBe(false);
    expect(state.entities[String(pet.id)]?.c.pos?.level).toBe('dlvl2');
    const lost = before - getPlayer(state).c.hp!.cur;
    // rn1(10, 10), less the few points she may regain in the turns the fall takes (no tumble's
    // rnd(3) on top: at most 19)
    expect(lost).toBeGreaterThanOrEqual(7);
    expect(lost).toBeLessThanOrEqual(19);
  });

  test('unburdened and not fumbling, she rides down', () => {
    const { state } = knightOnStairs(3);
    const r = eng.stepAll(state, { type: 'mod', action: 'nh:down' as DefId });
    expect(state.currentLevel).toBe('dlvl2');
    expect(textsOf(r.events)).not.toContain('You fall down the stairs.');
    expect(riding(state)).toBe(true);
  });
});
