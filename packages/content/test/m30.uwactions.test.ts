// m30 step 9: the Underwater actions. Under water only a swimmer can attack her (a jackal on the
// bank cannot); every monster guesses where she is within one square (water is not accessible()),
// so an eel may be "fooled by water reflections"; no monster "sees" her (m_canseeu()). She picks
// things up from the bottom but cannot loot there; a scroll of fire vaporizes the water around
// her; her speech is unintelligible, picks are torpedoed, whistles blow bubbles, music, the
// camera and the bell are muffled; walls and closed doors are obstacles; she may drink the water.
// ref: src/mhitu.c mattacku(), wildmiss(); src/monmove.c set_apparxy(); include/vision.h
// m_canseeu(); src/pickup.c able_to_loot(); src/read.c seffect_fire(), litroom(); src/sounds.c
// dochat(); src/dig.c use_pick_axe2(), zap_dig(); src/apply.c use_whistle(), use_camera(),
// use_bell(); src/music.c do_play_instrument(); src/potion.c dodrink(); src/hack.c test_move(),
// domove_fight_empty(); src/dungeon.c surface(), ceiling(); src/insight.c; src/do_wear.c
// Amulet_off(); src/dothrow.c throwit()
import {
  createEngine,
  getPlayer,
  type Ctx,
  type DefId,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
  type PlayerAction,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { monsterAttack, vanillaMod } from '../src/index';
import { mCanSeeU, setApparxy } from '../src/apparxy';
import { usePickAxe2 } from '../src/dig';
import { mksobj } from '../src/items';
import { P, setIntrinsic } from '../src/props';
import { statusEnlightenment } from '../src/enlightenment';
import { surfaceKey } from '../src/terrain';
import { ceilingKey } from '../src/read';
import { uinwater } from '../src/uwater';
import { obj, render } from './itemHelpers';
import { heroAt, mapSetup, newtAt } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'uw',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'uw:run',
      labelKey: 'uw',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const engine = createEngine([vanillaMod, probeMod]);

const texts = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
const step = (s: GameState, a: PlayerAction): string[] => texts(engine.stepAll(s, a).events);
/** Runs `fn` with a step's ctx (a probe costs no time); the rendered messages. */
function run(s: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return step(s, { type: 'mod', action: 'uw:run' });
}
const mod = (s: GameState, action: string, args?: Record<string, unknown>): string[] =>
  step(s, { type: 'mod', action, ...(args ? { args } : {}) } as PlayerAction);
/** Answers the pending prompt with `value`. */
function answer(s: GameState, value: unknown): string[] {
  const p = s.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return step(s, { type: 'answer', promptId: p.id, value } as PlayerAction);
}

// a lit room with water in its north-west corner, a closed door in the west wall
const ROOM = ['----------', '|}}......|', '+}@......|', '|........|', '----------'];

/** An amphibious hero (magical breathing) who has stepped west into the water at (1, 2). */
function underwater(seed = 1) {
  const m = mapSetup(ROOM, { seed });
  const s = m.state;
  const h = getPlayer(s);
  h.c.hp = { cur: 200, max: 200 };
  setIntrinsic(h, P.MAGICAL_BREATHING, true);
  const out = step(s, { type: 'move', dir: 'w' });
  if (s.pendingPrompt) out.push(...answer(s, true));
  expect(out).toContain('You touch bottom.');
  expect(heroAt(s)).toEqual({ x: 1, y: 2 });
  expect(uinwater({ state: s })).toBe(true);
  return m;
}

/** An awake hostile monster of kind `def` at x,y. */
function mon(s: GameState, def: string, x: number, y: number, speed = 12): EntityId {
  const id = newtAt(s, x, y);
  const e = s.entities[String(id)];
  if (!e?.c.actor || !e.c.monster) throw new Error('no monster');
  e.def = def as DefId;
  e.c.actor.speed = speed;
  e.c.monster.asleep = false;
  e.c.hp = { cur: 30, max: 30 };
  return id;
}

const carry = (s: GameState, id: string, buc: 'blessed' | 'uncursed' | 'cursed' = 'uncursed') => {
  let out = 0;
  run(s, (ctx) => {
    out = mksobj(ctx, obj(id), { init: false, carriedBy: s.playerId });
    const it = ctx.state.entities[String(out)]?.c.item;
    if (it) it.buc = buc;
  });
  return out;
};

describe('monsters and the hero under water', () => {
  test('a land monster cannot attack her; it does not see her', () => {
    const { state: s } = underwater();
    const jackal = mon(s, 'nh:jackal', 2, 3); // on the floor next to her
    const hp = getPlayer(s).c.hp?.cur;
    // mattacku() returns at once for a non-swimmer
    expect(run(s, (ctx) => monsterAttack(ctx, jackal))).toEqual([]);
    for (let i = 0; i < 6; i++) {
      const t = step(s, { type: 'wait' });
      expect(t.filter((l) => /jackal/i.test(l))).toEqual([]);
    }
    expect(getPlayer(s).c.hp?.cur).toBe(hp);
    run(s, (ctx) => {
      const e = ctx.state.entities[String(jackal)];
      if (e) expect(mCanSeeU(ctx, e)).toBe(false);
    });
  });

  test('a swimmer always finds her (she could see only water); a wrong guess is fooled', () => {
    const { state: s } = underwater();
    const eel = mon(s, 'nh:giant_eel', 1, 1, 0); // in the water next to her
    const guesses = new Set<string>();
    run(s, (ctx) => {
      const e = ctx.state.entities[String(eel)];
      if (!e) throw new Error('setup');
      // a stale guess elsewhere: the new one is within a square, on accessible ground she could
      // see -- under water that is her own square alone
      for (let i = 0; i < 50; i++) {
        const g = setApparxy(ctx, e, { x: 5, y: 3 });
        guesses.add(`${g.x},${g.y}`);
      }
    });
    expect([...guesses]).toEqual(['1,2']);
    // a guess off her square (as on the Plane of Water): the bite goes into the reflections
    const t = run(s, (ctx) => monsterAttack(ctx, eel, { x: 2, y: 3 }));
    expect(t).toEqual(['The giant eel is fooled by water reflections and misses!']);
  });
});

describe('her actions under water', () => {
  test('she picks things up from the bottom but cannot loot there', () => {
    const { state: s } = underwater();
    run(s, (ctx) => {
      mksobj(ctx, obj('nh:dagger'), { init: false, at: { level: 'dlvl1', x: 1, y: 2 } });
    });
    const out = mod(s, 'nh:pickup');
    if (s.pendingPrompt) out.push(...answer(s, [0]));
    const inv = Object.values(s.entities).filter((e) => e.c.item?.carriedBy === s.playerId);
    expect(inv.map((e) => e.def)).toContain('nh:dagger');
    // a box on the bottom
    run(s, (ctx) => {
      mksobj(ctx, obj('nh:large_box'), { init: false, at: { level: 'dlvl1', x: 1, y: 2 } });
    });
    const box = Object.values(s.entities).find((e) => e.def === 'nh:large_box');
    expect(mod(s, 'nh:loot', { box: box?.id })).toContain(
      'You cannot loot things that are deep in the water.',
    );
  });

  test('a scroll of fire vaporizes the water around her', () => {
    const { state: s } = underwater();
    const sc = carry(s, 'nh:scroll_of_fire', 'blessed');
    const t = mod(s, 'nh:read', { item: sc });
    expect(t).toContain('The water around you vaporizes violently!');
    // no position prompt for the blessed scroll, no tower of flame
    expect(s.pendingPrompt).toBeFalsy();
    expect(t).not.toContain('The scroll erupts in a tower of flame!');
    // (the explosion may boil the pool away, as zap_over_floor() does: then she is out of it)
    const { state: s2 } = underwater();
    setIntrinsic(getPlayer(s2), P.CONFUSION, true);
    const hp = getPlayer(s2).c.hp?.cur;
    const t2 = mod(s2, 'nh:read', { item: carry(s2, 'nh:scroll_of_fire') });
    expect(t2).toContain('A little water around you vaporizes.');
    expect(getPlayer(s2).c.hp?.cur).toBe(hp); // no burnt hands
  });

  test('a scroll of light only briefly lights the water', () => {
    const { state: s } = underwater();
    const t = mod(s, 'nh:read', { item: carry(s, 'nh:scroll_of_light') });
    expect(t).toContain('A lit field briefly surrounds you!');
  });

  test('her speech, picks, whistles, music, camera and bell', () => {
    const { state: s } = underwater();
    expect(mod(s, 'nh:chat', { dir: 'e' })).toEqual(['Your speech is unintelligible underwater.']);
    const pick = carry(s, 'nh:pick_axe');
    expect(
      run(s, (ctx) => {
        const p = ctx.state.entities[String(pick)];
        if (p) usePickAxe2(ctx, p, 'down');
      }),
    ).toEqual(['Turbulence torpedoes your digging attempts.']);
    expect(mod(s, 'nh:apply', { item: carry(s, 'nh:tin_whistle') })).toEqual([
      'You blow bubbles through your whistle.',
    ]);
    const magic = carry(s, 'nh:magic_whistle');
    expect(mod(s, 'nh:apply', { item: magic })[0]).toBe(
      'You produce a strange, high-pitched whistling sound.',
    );
    expect(mod(s, 'nh:apply', { item: carry(s, 'nh:wooden_flute') })).toEqual([
      "You can't play music underwater!",
    ]);
    expect(mod(s, 'nh:apply', { item: carry(s, 'nh:expensive_camera') })).toEqual([
      'Using your camera underwater would void the warranty.',
    ]);
    const bell = mod(s, 'nh:apply', { item: carry(s, 'nh:bell') });
    expect(bell.slice(0, 2)).toEqual(['You ring the bell.', 'But the sound is muffled.']);
  });

  test('walls and closed doors are obstacles; empty land is "nothing"', () => {
    // seed 1 until m32 step 6, whose new-game draws let turbulence turn all twelve fights
    // aside; 4 passed with and without that step's object rows until m35 step 1, whose new rows
    // let turbulence carry her east; of seeds 1..20, 2, 3, 6, 8, 10, 11, 15, 16 and 19 pass: 2;
    // 3 since m35 step 6 (its handedness draw turns all of seed 2's fights aside; 3 passes both
    // ways)
    const { state: s } = underwater(3);
    // west is the closed door (no autoopen from the water), north-west a wall; turbulence may
    // turn a step aside ("Water turbulence affects your movements."), so try a few times
    const said: string[][] = [];
    for (let i = 0; i < 12; i++) {
      said.push(step(s, { type: 'move', dir: i % 2 ? 'nw' : 'w' }));
      expect(heroAt(s).x).toBe(1); // never through the wall or the door
      expect(s.pendingPrompt).toBeFalsy(); // water to water asks nothing
    }
    expect(said).toContainEqual(['There is an obstacle there.']);
    expect(s.levels['dlvl1']?.palette[s.levels['dlvl1']?.cells[2 * 10 + 0] ?? 0]).toBe(
      'nh:door_closed',
    );
    // a forced fight at the floor: she can't reach out far enough to tell what it is
    const fights: string[][] = [];
    for (let i = 0; i < 12; i++) {
      const at = heroAt(s);
      fights.push(mod(s, 'nh:fight', { dir: at.y === 2 ? 'e' : 's' }));
    }
    expect(fights).toContainEqual(['You attack nothing.']);
  });

  test('she may drink the water around her', () => {
    const { state: s } = underwater();
    expect(mod(s, 'nh:quaff', { water: true })).toEqual(['Do you know what lives in this water?']);
  });

  test('the bottom, the surface and enlightenment', () => {
    const { state: s } = underwater();
    run(s, (ctx) => {
      const lv = ctx.state.levels['dlvl1'];
      if (!lv) throw new Error('setup');
      expect(surfaceKey(ctx, lv, 1, 2)).toBe('@surface.bottom');
      expect(ceilingKey(ctx, lv, 1, 2)).toBe('earth.ceiling.water_surface');
      const lines = statusEnlightenment(ctx, false).map((l) => render(l));
      expect(lines).toContain('You are underwater.');
    });
  });

  test('taking off the amulet of magical breathing under water: she inhales water', () => {
    const m = mapSetup(ROOM);
    const s = m.state;
    getPlayer(s).c.hp = { cur: 200, max: 200 };
    const am = carry(s, 'nh:amulet_of_magical_breathing');
    mod(s, 'nh:puton', { item: am });
    const out = step(s, { type: 'move', dir: 'w' });
    if (s.pendingPrompt) out.push(...answer(s, true));
    expect(uinwater({ state: s })).toBe(true);
    const t = mod(s, 'nh:remove', { item: am });
    expect(t).toContain('You suddenly inhale an unhealthy amount of water!');
    // drown(): she crawls out (or dies trying)
    expect(uinwater({ state: s })).toBe(false);
  });
});
