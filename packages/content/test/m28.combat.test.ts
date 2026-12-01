// m28 step 5: the steed in combat. Monsters go for the steed instead of her and it hits back,
// engulfers pluck her off, rays, downward zaps and explosions hit it, her polymorph into a form
// that cannot ride throws her off, a leprechaun snatches gold from between its hooves, and a
// teleported steed takes her along. Outcomes are asserted; rolls are searched over seeds on
// cloned states.
// ref: src/mhitu.c mattacku(), gulpmu(); src/mhitm.c mattackm(); src/zap.c dobuzz(),
// weffects(), zap_steed(); src/explode.c explode(); src/polyself.c polymon(), rehumanize();
// src/steal.c stealgold(); src/teleport.c rloc()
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
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { initedog } from '../src/dog';
import { isSwallowed } from '../src/engulfstate';
import { explode } from '../src/explode';
import { mksobj } from '../src/items';
import { M_ATTK, mattackSteed, mattackm } from '../src/mhitm';
import { gulpmu } from '../src/mhitu';
import { polymon, rehumanize } from '../src/polyself';
import { P, setIntrinsic } from '../src/props';
import { putSaddleOnMon } from '../src/saddle';
import { stealgold } from '../src/steal';
import { mountSteed } from '../src/steed';
import { riding, steedState, withSteedAt } from '../src/steedstate';
import { rlocMon } from '../src/trap';
import { weffectsFrom } from '../src/zap';
import { addMon, playAs } from './helpers';
import { plainKit, render } from './itemHelpers';
import { mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'ct',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'ct:run',
      labelKey: 'ct',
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
  return textsOf(eng.step(state, { type: 'mod', action: 'ct:run' as DefId }).events);
}
const run = (m: M, fn: (ctx: Ctx) => void): string[] => runOn(m.state, fn);
const hero = (s: GameState): Entity => getPlayer(s);
const ent = (s: GameState, id: EntityId): Entity | undefined => s.entities[String(id)];

/** A Knight (experience level 20, many hit points) in a lit room, at (4, 2). */
function make(seed = 1): M {
  const m = mapSetup(ROOM, { seed });
  plainKit(m.state);
  playAs(m.state, 'knight');
  const h = hero(m.state);
  h.c.hp = { cur: 500, max: 500 };
  h.c.experience!.level = 20;
  return m;
}

/** Mounts a tame saddled pony (40 hit points) east of her (forced): she is at (5, 2). */
function mounted(m: M, hp = 40): EntityId {
  const id = addMon(m.state, 'nh:pony', 5, 2, { peaceful: true });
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

/** A pinned hostile monster at (x, y). */
function foe(m: M, def: string, x = 6, y = 2, hp = 30): EntityId {
  const id = addMon(m.state, def, x, y);
  const e = ent(m.state, id)!;
  e.c.hp = { cur: hp, max: hp };
  e.c.actor!.speed = 0;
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

const heroAt = (s: GameState): { x: number; y: number } => {
  const p = hero(s).c.pos!;
  return { x: p.x, y: p.y };
};

describe('monsters and the steed', () => {
  test('an adjacent monster goes for the steed 1 in 4 (an orc 1 in 2), never one further off', () => {
    const m = make();
    const steed = mounted(m);
    const jackal = foe(m, 'nh:jackal');
    const orc = foe(m, 'nh:hill_orc', 6, 3);
    const far = foe(m, 'nh:jackal', 8, 2);
    const count = (mon: EntityId): number => {
      let n = 0;
      for (let seed = 1; seed <= 400; seed++) {
        let r: boolean | null = null;
        onSeed(m.state, seed, (ctx) => {
          r = mattackSteed(ctx, mon);
        });
        if (r !== null) n++;
      }
      return n;
    };
    const j = count(jackal);
    const o = count(orc);
    expect(j).toBeGreaterThan(70);
    expect(j).toBeLessThan(130);
    expect(o).toBeGreaterThan(165);
    expect(o).toBeLessThan(235);
    expect(count(far)).toBe(0);
    // her own steed never attacks her
    run(m, (ctx) => expect(mattackSteed(ctx, steed)).toBe(false));
  });

  test('the attack goes to the steed and the steed hits back; she is not touched', () => {
    const m = make();
    const steed = mounted(m);
    const jackal = foe(m, 'nh:jackal');
    let seed = 1;
    for (; seed < 200; seed++) {
      let r: boolean | null = null;
      const { s, msgs } = onSeed(m.state, seed, (ctx) => {
        r = mattackSteed(ctx, jackal);
      });
      if (r === null) continue;
      expect(r).toBe(false);
      expect(msgs.some((t) => t.startsWith('The jackal ') && t.includes('the saddled pony'))).toBe(
        true,
      );
      expect(msgs.some((t) => t.startsWith('The saddled pony ') && t.includes('the jackal'))).toBe(
        true,
      );
      expect(hero(s).c.hp!.cur).toBe(500);
      // still her steed, still off the map
      expect(riding(s)).toBe(true);
      expect(ent(s, steed)!.c.pos).toBeUndefined();
      break;
    }
    expect(seed).toBeLessThan(200);
  });

  test('a steed killed under her: she stays put, unmounted', () => {
    const m = make();
    const steed = mounted(m, 1);
    const ant = foe(m, 'nh:soldier_ant');
    let found = false;
    for (let seed = 1; seed < 300 && !found; seed++) {
      let r: boolean | null = null;
      const { s } = onSeed(m.state, seed, (ctx) => {
        r = mattackSteed(ctx, ant);
      });
      if (r === null || ent(s, steed)?.c.monster) continue;
      found = true;
      expect(riding(s)).toBe(false);
      expect(heroAt(s)).toEqual({ x: 5, y: 2 });
    }
    expect(found).toBe(true);
  });

  test("an engulfer's AT_ENGL at the steed misses", () => {
    const m = make();
    const steed = mounted(m);
    const cloud = foe(m, 'nh:fog_cloud');
    for (let seed = 1; seed <= 20; seed++) {
      let r = -1;
      const { s } = onSeed(m.state, seed, (ctx) => {
        r = withSteedAt(ctx, () => mattackm(ctx, cloud, steed));
      });
      expect(r & (M_ATTK.HIT | M_ATTK.DEF_DIED)).toBe(0);
      expect(ent(s, cloud)!.c.pos).toMatchObject({ x: 6, y: 2 });
      expect(riding(s)).toBe(true);
    }
  });

  test.each([
    ['nh:purple_worm', 'The purple worm lunges forward and plucks you off the saddled pony!'],
    ['nh:fog_cloud', 'The fog cloud whirls forward and plucks you off the saddled pony!'],
    ['nh:ochre_jelly', 'The ochre jelly oozes forward and plucks you off the saddled pony!'],
  ])('%s plucks her off before the swallow', (def, line) => {
    const m = make();
    const steed = mounted(m);
    const mon = foe(m, def, 6, 2, 60);
    const msgs = run(m, (ctx) => {
      const e = ent(ctx.state, mon)!;
      gulpmu(
        ctx,
        e,
        ctx.defs.monster(e.def).attacks.find((a) => a.at === 'engulf')!,
      );
    });
    expect(msgs[0]).toBe(line);
    expect(msgs.join(' ')).not.toMatch(/swallows you whole|engulfs you!/);
    expect(riding(m.state)).toBe(false);
    run(m, (ctx) => expect(isSwallowed(ctx)).toBe(true));
    // the steed was put next to her, alive
    const p = ent(m.state, steed)!.c.pos!;
    expect(Math.max(Math.abs(p.x - 5), Math.abs(p.y - 2))).toBe(1);
    expect(ent(m.state, mon)!.c.pos).toMatchObject({ x: 5, y: 2 });
  });
});

/** A charged, uncursed wand of `def` in her pack. */
function wand(m: M, def: string): EntityId {
  let id = 0;
  run(m, (ctx) => {
    id = mksobj(ctx, ctx.defs.object(def as DefId), { init: false, carriedBy: ctx.state.playerId });
    const it = ent(ctx.state, id)!.c.item!;
    it.buc = 'uncursed';
    it.spe = 8;
  });
  return id;
}

const zapDown = (ctx: Ctx, w: EntityId): void =>
  weffectsFrom(ctx, { kind: 'wand', item: ent(ctx.state, w)! }, 'down');

describe('zaps and blasts', () => {
  test('a ray zapped down hits the steed 1 time in 3, else her', () => {
    const m = make();
    const steed = mounted(m, 300);
    const w = wand(m, 'nh:wand_of_fire');
    let steedHits = 0;
    let herHits = 0;
    for (let seed = 1; seed <= 90; seed++) {
      const { s, msgs } = onSeed(m.state, seed, (ctx) => zapDown(ctx, w));
      const sh = ent(s, steed)!.c.hp!.cur < 300;
      if (msgs.some((t) => t.startsWith('The bolt of fire hits the saddled pony'))) {
        steedHits++;
        expect(sh).toBe(true);
        expect(hero(s).c.hp!.cur).toBe(500);
        expect(ent(s, steed)!.c.pos).toBeUndefined();
      } else if (msgs.includes('The bolt of fire hits you!')) herHits++;
    }
    expect(steedHits).toBeGreaterThan(15);
    expect(steedHits).toBeLessThan(45);
    expect(herHits).toBeGreaterThan(0);
  });

  test('striking zapped down hits the steed, not her', () => {
    const m = make();
    const steed = mounted(m, 300);
    const w = wand(m, 'nh:wand_of_striking');
    let hit = false;
    for (let seed = 1; seed <= 30 && !hit; seed++) {
      const { s, msgs } = onSeed(m.state, seed, (ctx) => zapDown(ctx, w));
      expect(msgs.join(' ')).toMatch(/The wand (hits|misses) the saddled pony/);
      expect(hero(s).c.hp!.cur).toBe(500);
      if (msgs.some((t) => t.startsWith('The wand hits'))) {
        hit = true;
        expect(ent(s, steed)!.c.hp!.cur).toBeLessThan(300);
        expect(ent(s, steed)!.c.pos).toBeUndefined();
        expect(riding(s)).toBe(true);
      }
    }
    expect(hit).toBe(true);
  });

  test('probing zapped down probes the steed', () => {
    const m = make();
    mounted(m);
    const w = wand(m, 'nh:wand_of_probing');
    const msgs = run(m, (ctx) => zapDown(ctx, w));
    expect(msgs[0]).toMatch(/^Status of the saddled pony/);
    expect(msgs).toContain('The saddled pony is carrying:');
  });

  test('teleportation zapped down takes her and the steed elsewhere', () => {
    const m = make();
    const steed = mounted(m);
    const w = wand(m, 'nh:wand_of_teleportation');
    run(m, (ctx) => zapDown(ctx, w));
    expect(heroAt(m.state)).not.toEqual({ x: 5, y: 2 });
    expect(steedState(m.state)?.id).toBe(steed);
    expect(ent(m.state, steed)!.c.pos).toBeUndefined();
  });

  test('opening zapped down releases the saddle and she falls', () => {
    const m = make();
    mounted(m);
    const w = wand(m, 'nh:wand_of_opening');
    const msgs = run(m, (ctx) => zapDown(ctx, w));
    expect(msgs).toContain('You fall off of the pony!');
    expect(riding(m.state)).toBe(false);
  });

  test('an explosion on her square catches the steed too', () => {
    const m = make();
    const steed = mounted(m, 300);
    setIntrinsic(hero(m.state), P.FIRE_RES, true);
    const msgs = run(m, (ctx) =>
      explode(ctx, 5, 2, { wand: 'nh:wand_of_fire', by: 'hero' }, 20, 'fiery'),
    );
    expect(msgs).toContain('The saddled pony is caught in the fireball!');
    // she resists, her steed does not (or resists it by half)
    expect(hero(m.state).c.hp!.cur).toBe(500);
    expect(ent(m.state, steed)!.c.hp!.cur).toBeLessThanOrEqual(290);
    expect(ent(m.state, steed)!.c.pos).toBeUndefined();
    expect(riding(m.state)).toBe(true);
  });

  test('an explosion that kills the steed leaves her standing, unmounted', () => {
    const m = make();
    const steed = mounted(m, 1);
    setIntrinsic(hero(m.state), P.FIRE_RES, true);
    run(m, (ctx) => explode(ctx, 5, 2, { wand: 'nh:wand_of_fire', by: 'hero' }, 20, 'fiery'));
    expect(ent(m.state, steed)?.c.monster).toBeUndefined();
    expect(riding(m.state)).toBe(false);
    expect(heroAt(m.state)).toEqual({ x: 5, y: 2 });
  });
});

describe('her polymorph, the leprechaun and the teleport', () => {
  test('a form that cannot ride falls off; one that can stays mounted', () => {
    const m = make();
    mounted(m);
    const keep = structuredClone(m.state);
    const msgs = run(m, (ctx) => void polymon(ctx, 'nh:newt', false));
    expect(msgs).toContain('You can no longer ride the saddled pony.');
    expect(riding(m.state)).toBe(false);
    runOn(keep, (ctx) => void polymon(ctx, 'nh:dwarf', false));
    expect(riding(keep)).toBe(true);
  });

  test('no longer petrify-resistant, she touches a cockatrice steed', () => {
    const m = make();
    const steed = mounted(m);
    ent(m.state, steed)!.def = 'nh:cockatrice' as DefId;
    let died = false;
    let lived = false;
    for (let seed = 1; seed <= 40 && !(died && lived); seed++) {
      const { s, msgs } = onSeed(m.state, seed, (ctx) => void polymon(ctx, 'nh:dwarf', false));
      if (s.gameOver) {
        died = true;
        expect(msgs).toContain('No longer petrify-resistant, you touch the saddled cockatrice.');
        expect(s.gameOver.killer).toBe('@killer.ston.riding_poly.nh:cockatrice');
      } else {
        lived = true;
        expect(riding(s)).toBe(true);
      }
    }
    expect(died && lived).toBe(true);
  });

  test('a flying form ending over a steed that does not fly', () => {
    const m = make();
    mounted(m);
    run(m, (ctx) => void polymon(ctx, 'nh:mind_flayer', false));
    expect(riding(m.state)).toBe(true);
    const msgs = run(m, (ctx) => rehumanize(ctx));
    expect(msgs).toContain('You and the saddled pony return gently to the floor.');
  });

  test("a leprechaun snatches gold from between her pony's hooves", () => {
    const m = make();
    mounted(m);
    const lep = foe(m, 'nh:leprechaun');
    run(m, (ctx) => {
      for (const e of Object.values(ctx.state.entities))
        if (e?.def === 'nh:gold_piece' && e.c.item?.carriedBy === ctx.state.playerId)
          ctx.remove(e.id);
      mksobj(ctx, ctx.defs.object('nh:gold_piece'), {
        quantity: 50,
        at: { level: 'dlvl1', x: 5, y: 2 },
      });
    });
    const msgs = run(m, (ctx) => stealgold(ctx, ent(ctx.state, lep)!));
    expect(msgs[0]).toBe(
      "The leprechaun quickly snatches some gold from between your pony's hooves!",
    );
  });

  test('a teleported steed (rloc()) takes her along', () => {
    const m = make();
    const steed = mounted(m);
    run(m, (ctx) => {
      withSteedAt(ctx, () => rlocMon(ctx, ent(ctx.state, steed)!, false));
    });
    expect(heroAt(m.state)).not.toEqual({ x: 5, y: 2 });
    expect(steedState(m.state)?.id).toBe(steed);
    expect(ent(m.state, steed)!.c.pos).toBeUndefined();
  });
});
