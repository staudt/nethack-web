// m25 step 4: sinks. Quaffing from one (every rn2(20) outcome), dipping into one, rings dropped
// down the drain (every ring's line, the ring that comes back), levitating onto one, kicking one
// (the pipes, the black pudding once, the dish washer once, the ring that backs up once). Each
// outcome is reached by burning RNG draws before the act (the same as a seed search) and
// recognised by its effect, never by a lucky seed.
// ref: src/fountain.c drinksink(), dipsink(), sink_backs_up(); src/do.c dosinkring(),
// polymorph_sink(), teleport_sink(); src/hack.c dosinkfall(); src/dokick.c kick_nondoor()
import {
  cellIndex,
  createEngine,
  getPlayer,
  itemsAt,
  sortedIds,
  type Ctx,
  type DefId,
  type EntityId,
  type GameState,
  type Level,
  type Mod,
  type PlayerAction,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { FTN_LOOTED, fountainBits } from '../src/fountain';
import { monFemale } from '../src/gender';
import { P, hasProp, setIntrinsic, updateWornProps } from '../src/props';
import { levelClouds } from '../src/region';
import { SINK_LOOT, sinkBits } from '../src/sinkstate';
import { T, setTerrain } from '../src/terrain';
import { vanillaMod } from '../src/index';
import { defs, itemOf, levelSetup, plainKit, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'sink-probe',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'sink-probe:run',
      labelKey: 'sink-probe',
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

const texts = (r: StepResult): string[] =>
  r.events.flatMap((e) =>
    e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
  );

function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(engine.step(state, { type: 'mod', action: 'sink-probe:run' }));
}

/** Runs the action `a` inside the probe (so draws can be burnt first). */
function perform(ctx: Ctx, a: PlayerAction & { type: 'mod' }): void {
  const def = ctx.defs.actions.find((d) => d.id === a.action);
  if (!def) throw new Error(`no action ${a.action}`);
  def.perform(ctx, a);
}

// The hero at 3,2 of a lit room; the sink under her (or east of her with `east`).
const ROOM = ['.........', '.........', '...@.....', '.........', '.........'];
const H = { x: 3, y: 2 };
const E = { x: 4, y: 2 };

function sinkRoom(seed = 1, at: { x: number; y: number } = H) {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  setTerrain(s.state.levels['dlvl1']!, at.x, at.y, T.sink);
  return s;
}
const lvl = (st: GameState): Level => st.levels['dlvl1']!;
const terrainAt = (st: GameState, x: number, y: number) =>
  lvl(st).palette[lvl(st).cells[cellIndex(lvl(st), x, y)] ?? 0];
const monsOf = (st: GameState, def: string): EntityId[] =>
  sortedIds(st).filter((id) => st.entities[String(id)]?.def === def && id !== st.playerId);
const floorAt = (st: GameState, x: number, y: number) => itemsAt(defs, st, 'dlvl1', x, y);

/** The next rn2(n) of the stream, without taking it. */
function peek(ctx: Ctx, n: number): number {
  const save = structuredClone(ctx.state.rng.core);
  const v = ctx.rng.rn2(n);
  Object.assign(ctx.state.rng.core, save);
  return v;
}

interface Tried {
  state: GameState;
  text: string[];
  roll: number;
}

/** Runs `act` on a copy of `state` after `k` burnt draws; `roll` is the rn2(n) it starts with. */
function tryAt(state: GameState, k: number, n: number, act: (ctx: Ctx) => void): Tried {
  const st = structuredClone(state);
  let roll = 0;
  const text = run(st, (ctx) => {
    for (let i = 0; i < k; i++) ctx.rng.rn2(2);
    roll = peek(ctx, n);
    act(ctx);
  });
  return { state: st, text, roll };
}

const drink = (ctx: Ctx) =>
  perform(ctx, { type: 'mod', action: 'nh:quaff' as DefId, args: { sink: true } });

/** The first drink (over burnt offsets) whose rn2(20) is `fate`. */
function drinkFate(state: GameState, fate: number): Tried {
  for (let k = 0; k < 400; k++) {
    const t = tryAt(state, k, 20, drink);
    if (t.roll === fate) return t;
  }
  throw new Error(`no drink with fate ${fate}`);
}

describe('quaffing from a sink', () => {
  test('"Drink from the sink" is offered on a sink she can reach, not while floating', () => {
    const s = sinkRoom();
    const quaffs = () =>
      engine
        .query(s.state)
        .actionsFor({ kind: 'self' })
        .filter((o) => o.action.type === 'mod' && o.action.action === 'nh:quaff');
    expect(quaffs().map((o) => o.labelKey)).toEqual(['action.nh:quaff.sink']);
    setIntrinsic(getPlayer(s.state), P.LEVITATION, true);
    expect(quaffs()).toEqual([]);
  });

  test('every rn2(20) outcome', () => {
    const s = sinkRoom();
    const st = s.state;
    const hp0 = getPlayer(st).c.hp!.cur;
    expect(drinkFate(st, 0).text).toEqual(['You take a sip of very cold water.']);
    expect(drinkFate(st, 1).text).toEqual(['You take a sip of very warm water.']);
    const hot = drinkFate(st, 2);
    expect(hot.text).toEqual(['You take a sip of scalding hot water.']);
    expect(getPlayer(hot.state).c.hp!.cur).toBeLessThan(hp0);
    const rat = drinkFate(st, 3);
    expect(rat.text).toEqual(["Eek!  There's a sewer rat in the sink!"]);
    expect(monsOf(rat.state, 'nh:sewer_rat')).toHaveLength(1);
    const potion = drinkFate(st, 4);
    expect(potion.text[0]).toMatch(/^Some [a-z ]+ liquid flows from the faucet\.$/);
    // the faucet's potion is gone afterwards (obfree())
    expect(
      Object.values(potion.state.entities).filter(
        (e) => e?.c.item && !e.c.pos && e.c.item.carriedBy === null && !e.c.item.containedIn,
      ),
    ).toEqual([]);
    const ring = drinkFate(st, 5);
    expect(ring.text).toEqual(['You find a ring in the sink!']);
    expect(floorAt(ring.state, H.x, H.y).map((e) => defs.object(e.def).class)).toEqual(['ring']);
    expect(sinkBits(ring.state, 'dlvl1', H.x, H.y)).toBe(SINK_LOOT.S_LRING);
    // found once
    expect(drinkFate(ring.state, 5).text).toEqual(['Some dirty water backs up in the drain.']);
    const broke = drinkFate(st, 6);
    expect(broke.text).toEqual(['The pipes break!  Water spurts out!']);
    expect(terrainAt(broke.state, H.x, H.y)).toBe(T.fountain);
    expect(fountainBits(broke.state, 'dlvl1', H.x, H.y)).toBe(FTN_LOOTED);
    const elem = drinkFate(st, 7);
    expect(elem.text).toEqual(['The water moves as though of its own will!']);
    expect(monsOf(elem.state, 'nh:water_elemental')).toHaveLength(1);
    const xp = drinkFate(st, 8);
    expect(xp.text[0]).toBe('Yuk, this water tastes awful.');
    expect(getPlayer(xp.state).c.experience!.points).toBe(getPlayer(st).c.experience!.points + 1);
    const sewage = drinkFate(st, 9);
    expect(sewage.text[0]).toBe('Gaggg... this tastes like sewage!  You vomit.');
    expect(getPlayer(sewage.state).c.hunger!.nutrition).toBeLessThan(
      getPlayer(st).c.hunger!.nutrition - 10,
    );
    expect(drinkFate(st, 10).text.slice(0, 2)).toEqual([
      'This water contains toxic wastes!',
      'You undergo a freakish metamorphosis!',
    ]);
    expect(drinkFate(st, 11).text).toEqual(['You hear clanking from the pipes...']);
    expect(drinkFate(st, 12).text).toEqual(['You hear snatches of song from among the sewers...']);
    // m25 step 9: create_gas_cloud(u.ux, u.uy, 1, 4), her fault
    const stench = drinkFate(st, 13);
    expect(stench.text).toEqual([
      'Ew, what a stench!',
      'You are enveloped in a cloud of noxious gas!',
    ]);
    expect(levelClouds(stench.state, 'dlvl1')).toEqual([
      expect.objectContaining({ cells: [cellIndex(lvl(st), H.x, H.y)], damage: 4, fault: true }),
    ]);
    for (const fate of [14, 15, 16, 17, 18, 19])
      expect(drinkFate(st, fate).text[0]).toMatch(/^You take a sip of (cold|warm|hot) water\.$/);
  });

  test('fire resistance, blindness, hallucination and Unchanging', () => {
    const s = sinkRoom();
    const h = getPlayer(s.state);
    setIntrinsic(h, P.FIRE_RES, true);
    const hp0 = h.c.hp!.cur;
    const hot = drinkFate(s.state, 2);
    expect(hot.text).toEqual(['You take a sip of scalding hot water.', 'It seems quite tasty.']);
    expect(getPlayer(hot.state).c.hp!.cur).toBe(hp0);
    setIntrinsic(h, P.UNCHANGING, true);
    expect(drinkFate(s.state, 10).text).toEqual(['This water contains toxic wastes!']);
    setIntrinsic(h, P.BLINDED, true);
    expect(drinkFate(s.state, 3).text).toEqual(["Eek!  There's something squirmy in the sink!"]);
    expect(drinkFate(s.state, 4).text[0]).toBe('Some odd liquid flows from the faucet.');
    setIntrinsic(h, P.BLINDED, false);
    setIntrinsic(h, P.HALLUC, true);
    expect(drinkFate(s.state, 19).text).toEqual([
      'From the murky drain, a hand reaches up... --oops--',
    ]);
  });
});

describe('dipping into a sink', () => {
  const dipK = (state: GameState, k: number, what: number | 'hands') =>
    tryAt(state, k, 25, (ctx) =>
      perform(ctx, {
        type: 'mod',
        action: 'nh:dip' as DefId,
        args: what === 'hands' ? { hands: true } : { item: what },
      }),
    );
  /** Answers yes to "Dip X into the sink?" asked after `k` burnt draws; roll is the rn2(25). */
  function dipInto(state: GameState, what: number | 'hands', k: number): Tried {
    const asked = dipK(state, k, what);
    const st = asked.state;
    const pp = st.pendingPrompt;
    expect(pp?.prompt.key).toBe('dip.into_here');
    expect(pp?.prompt.params?.['what']).toBe('@terrain.sink');
    if (!pp) throw new Error('no question');
    const text = texts(engine.step(st, { type: 'answer', promptId: pp.prompt.id, value: true }));
    return { state: st, text, roll: asked.roll };
  }
  function dipWhere(state: GameState, what: number | 'hands', broke: boolean): Tried {
    for (let k = 0; k < 300; k++) {
      const t = dipInto(state, what, k);
      if ((t.roll === 0) === broke) return t;
    }
    throw new Error('not found');
  }

  test('a potion is poured down the drain; the others are held under the tap', () => {
    const s = sinkRoom();
    const juice = s.carry('nh:potion_of_fruit_juice');
    const t = dipWhere(s.state, juice, false);
    expect(t.text).toHaveLength(2);
    expect(t.text[0]).toMatch(/^You pour the .*potion.* down the drain\.$/);
    expect(t.text[1]).toBe('Nothing seems to happen.');
    expect(t.state.entities[String(juice)]).toBeUndefined();
    const lev = s.carry('nh:potion_of_levitation');
    const up = dipWhere(s.state, lev, false);
    expect(up.text.slice(1)).toEqual([
      'Flupp!  Muddy waste pops up from the drain.',
      'You see a ring shining in its midst.',
    ]);
    expect(sinkBits(up.state, 'dlvl1', H.x, H.y)).toBe(SINK_LOOT.S_LRING);
    const knife = s.carry('nh:knife');
    expect(dipWhere(s.state, knife, false).text[0]).toBe('You hold the knife under the tap.');
    expect(dipWhere(s.state, 'hands', false).text).toEqual(['You wash your hands in the water.']);
  });

  test('1 time in 25 the pipes break into a fountain', () => {
    const s = sinkRoom();
    const t = dipWhere(s.state, 'hands', true);
    expect(t.text).toEqual(['The pipes break!  Water spurts out!']);
    expect(terrainAt(t.state, H.x, H.y)).toBe(T.fountain);
  });

  test('a potion of polymorph changes the sink', () => {
    const s = sinkRoom();
    const poly = s.carry('nh:potion_of_polymorph');
    const t = dipWhere(s.state, poly, false);
    expect(t.text[1]).toMatch(
      /^The sink (transforms into (a fountain|an opulent throne|an altar|a grave)!|vanishes\.)$/,
    );
    expect(terrainAt(t.state, H.x, H.y)).not.toBe(T.sink);
  });
});

// dosinkring()'s lines for a ring dropped while she sees (spe 0: "stronger", "great", "hits")
const RING_LINES: Readonly<Record<string, string>> = {
  'nh:ring_of_levitation': 'The sink quivers upward for a moment.',
  // makeplural(fruitname(FALSE)): the test renderer has no |plural ("slime molds" in the game)
  'nh:ring_of_poison_resistance': 'You smell rotten the slime mold.',
  'nh:ring_of_aggravate_monster': 'Several flies buzz angrily around the sink.',
  'nh:ring_of_shock_resistance': 'Static electricity surrounds the sink.',
  'nh:ring_of_conflict': 'You hear loud noises coming from the drain.',
  'nh:ring_of_sustain_ability': 'The water flow seems fixed.',
  'nh:ring_of_gain_strength': 'The water flow seems stronger now.',
  'nh:ring_of_gain_constitution': 'The water flow seems greater now.',
  'nh:ring_of_increase_accuracy': 'The water flow hits the drain.',
  'nh:ring_of_increase_damage': "The water's force seems greater now.",
  'nh:meat_ring': 'Several flies buzz around the sink.',
  'nh:ring_of_adornment': 'The faucets flash brightly for a moment.',
  'nh:ring_of_regeneration': 'The sink looks as good as new.',
  'nh:ring_of_invisibility': "You don't see anything happen to the sink.",
  'nh:ring_of_free_action': 'You see the ring slide right down the drain!',
  'nh:ring_of_see_invisible': 'You see some air in the sink.',
  'nh:ring_of_stealth': 'The sink seems to blend into the floor for a moment.',
  'nh:ring_of_fire_resistance': 'The hot water faucet flashes brightly for a moment.',
  'nh:ring_of_cold_resistance': 'The cold water faucet flashes brightly for a moment.',
  'nh:ring_of_protection_from_shape_changers': 'The sink looks nothing like a fountain.',
  'nh:ring_of_protection': 'The sink glows silver for a moment.',
  'nh:ring_of_warning': 'The sink glows white for a moment.',
  'nh:ring_of_teleport_control': 'The sink looks like it is being beamed aboard somewhere.',
  'nh:ring_of_polymorph_control': 'The sink momentarily looks like a regularly erupting geyser.',
};

describe('a ring dropped into a sink', () => {
  const drop = (s: ReturnType<typeof sinkRoom>, id: EntityId) =>
    s.text(s.mod('nh:drop', { item: id }));

  test('every ring line; the ring is gone unless the sink backs up', () => {
    for (const [def, line] of Object.entries(RING_LINES)) {
      const s = sinkRoom();
      const ring = s.carry(def);
      const text = drop(s, ring);
      expect(text[0]).toMatch(/^You drop .* down the drain\.$/);
      expect(text[1]).toBe(line);
      expect(s.state.entities[String(ring)]?.c.item?.carriedBy ?? null).not.toBe(s.state.playerId);
      const back = text[2]?.startsWith('The sink backs up, leaving ') === true;
      expect(s.state.entities[String(ring)] !== undefined).toBe(back);
      if (back) expect(floorAt(s.state, H.x, H.y).map((e) => e.id)).toContain(ring);
    }
  });

  test('blind, a ring that shows nothing is heard bouncing down the drainpipe', () => {
    const s = sinkRoom();
    setIntrinsic(getPlayer(s.state), P.BLINDED, true);
    const ring = s.carry('nh:ring_of_stealth');
    const text = drop(s, ring);
    expect(text[1]).toBe('You hear the ring bouncing down the drainpipe.');
  });

  test('searching and slow digestion come back at once', () => {
    let s = sinkRoom();
    let ring = s.carry('nh:ring_of_searching');
    expect(drop(s, ring)[1]).toMatch(
      /^You thought your .* got lost in the sink, but there it is!$/,
    );
    expect(floorAt(s.state, H.x, H.y).map((e) => e.id)).toEqual([ring]);
    s = sinkRoom();
    ring = s.carry('nh:ring_of_slow_digestion');
    expect(drop(s, ring)[1]).toBe('The ring is regurgitated!');
    expect(floorAt(s.state, H.x, H.y).map((e) => e.id)).toEqual([ring]);
  });

  test('hunger eats what lies on the sink', () => {
    const s = sinkRoom();
    const things = [
      s.floor('nh:dagger'),
      s.floor('nh:knife'),
      s.floor('nh:arrow', { quantity: 2 }),
    ];
    const ring = s.carry('nh:ring_of_hunger');
    const text = drop(s, ring);
    const gone = things.filter((d) => s.state.entities[String(d)] === undefined);
    expect(gone.length).toBeGreaterThan(0); // each resists 1 time in 100
    const vanish = text.filter((t) => /^Suddenly, .* vanish(es)? from the sink!$/.test(t));
    expect(vanish).toHaveLength(gone.length);
    if (gone.includes(things[2]!))
      expect(vanish).toContain('Suddenly, 2 arrows vanish from the sink!');
  });

  test('teleportation moves the sink, polymorph changes it', () => {
    let s = sinkRoom();
    const tele = s.carry('nh:ring_of_teleportation');
    expect(drop(s, tele)[1]).toBe('The sink vanishes.');
    expect(terrainAt(s.state, H.x, H.y)).toBe(T.floor);
    const sinks: number[] = [];
    lvl(s.state).cells.forEach((c, i) => {
      if (lvl(s.state).palette[c] === T.sink) sinks.push(i);
    });
    expect(sinks).toHaveLength(1);
    s = sinkRoom();
    const poly = s.carry('nh:ring_of_polymorph');
    expect(drop(s, poly)[1]).toMatch(
      /^The sink (transforms into (a fountain|an opulent throne|an altar|a grave)!|vanishes\.)$/,
    );
    expect(terrainAt(s.state, H.x, H.y)).not.toBe(T.sink);
  });

  test('1 time in 20 the sink backs up and gives the ring back', () => {
    const s = sinkRoom();
    const ring = s.carry('nh:ring_of_stealth');
    let found: Tried | null = null;
    for (let k = 0; k < 400 && !found; k++) {
      const t = tryAt(s.state, k, 20, (ctx) =>
        perform(ctx, { type: 'mod', action: 'nh:drop' as DefId, args: { item: ring } }),
      );
      if (t.text.some((x) => x.startsWith('The sink backs up, leaving '))) found = t;
    }
    expect(found).not.toBeNull();
    expect(floorAt(found!.state, H.x, H.y).map((e) => e.id)).toEqual([ring]);
  });
});

describe('levitating onto a sink', () => {
  test('a ring of levitation: she crashes to the floor and the ring comes off', () => {
    const s = sinkRoom(1, E);
    const ring = s.carry('nh:ring_of_levitation');
    itemOf(s.state, ring).equipped = 'ringL';
    updateWornProps(s.state, defs, s.state.playerId);
    const h = getPlayer(s.state);
    expect(hasProp(h, P.LEVITATION)).toBe(true);
    s.floor('nh:dagger', { at: { level: 'dlvl1', ...E } });
    const hp0 = h.c.hp!.cur;
    const text = s.text(s.step({ type: 'move', dir: 'e' }));
    expect(text).toContain('You crash to the floor!');
    expect(text).toContain('You fell on a dagger.');
    expect(text.some((t) => /^You were wearing .*\.$/.test(t))).toBe(true);
    expect(itemOf(s.state, ring).equipped).toBeNull();
    expect(hasProp(getPlayer(s.state), P.LEVITATION)).toBe(false);
    expect(getPlayer(s.state).c.hp!.cur).toBeLessThan(hp0);
  });

  test('innate levitation wobbles and stays', () => {
    const s = sinkRoom(1, E);
    const h = getPlayer(s.state);
    setIntrinsic(h, P.LEVITATION, true);
    const hp0 = h.c.hp!.cur;
    const text = s.text(s.step({ type: 'move', dir: 'e' }));
    expect(text).toContain('You wobble unsteadily for a moment.');
    expect(hasProp(getPlayer(s.state), P.LEVITATION)).toBe(true);
    expect(getPlayer(s.state).c.hp!.cur).toBe(hp0);
  });

  test('a potion of levitation quaffed on a sink ends at once', () => {
    const s = sinkRoom();
    const pot = s.carry('nh:potion_of_levitation');
    const text = s.text(s.mod('nh:quaff', { item: pot }));
    expect(text).toContain('You crash to the floor!');
    expect(hasProp(getPlayer(s.state), P.LEVITATION)).toBe(false);
  });
});

describe('kicking a sink', () => {
  const kick = (ctx: Ctx) =>
    perform(ctx, { type: 'mod', action: 'nh:kick' as DefId, args: { dir: 'e' } });

  test('"Kick the sink" is offered on a sink next to her', () => {
    const s = sinkRoom(1, E);
    s.step({ type: 'wait' });
    const offers = engine.query(s.state).actionsFor({ kind: 'cell', pos: E });
    expect(
      offers.find((o) => o.action.type === 'mod' && o.action.action === 'nh:kick')?.labelKey,
    ).toBe('action.nh:kick_sink');
  });

  test('the pipes, the black pudding once, the dish washer once, the ring once', () => {
    const s = sinkRoom(1, E);
    const a = getPlayer(s.state).c.attributes;
    if (a) a.con = 18;
    const seen = new Map<string, Tried>();
    for (let k = 0; k < 400; k++) {
      const t = tryAt(s.state, k, 5, kick);
      const first = t.text[0] ?? '';
      if (!seen.has(first)) seen.set(first, t);
    }
    const klunk = seen.get('Klunk!  The pipes vibrate noisily.');
    expect(klunk?.roll).not.toBe(0);
    const pudding = seen.get('A black ooze gushes up from the drain!')!;
    expect(monsOf(pudding.state, 'nh:black_pudding')).toHaveLength(1);
    expect(sinkBits(pudding.state, 'dlvl1', E.x, E.y)).toBe(SINK_LOOT.S_LPUDDING);
    const washer = seen.get('The dish washer returns!')!;
    const demons = monsOf(washer.state, 'nh:incubus');
    expect(demons).toHaveLength(1);
    // the opposite of the Valkyrie's gender
    expect(
      monFemale({ state: washer.state, defs }, washer.state.entities[String(demons[0])]!),
    ).toBe(false);
    expect(sinkBits(washer.state, 'dlvl1', E.x, E.y)).toBe(SINK_LOOT.S_LDWASHER);
    const ring = seen.get('Flupp!  Muddy waste pops up from the drain.')!;
    expect(floorAt(ring.state, E.x, E.y).map((e) => defs.object(e.def).class)).toEqual(['ring']);
    expect(seen.has('Ouch!  That hurts!')).toBe(true);
    // once looted, the pudding, the dish washer and the ring never come again
    const looted = structuredClone(s.state);
    const all = SINK_LOOT.S_LPUDDING | SINK_LOOT.S_LDWASHER | SINK_LOOT.S_LRING;
    run(looted, (ctx) => {
      const nh = ctx.state.modData['nh'] as Record<string, unknown>;
      nh['sinks'] = { dlvl1: { [String(cellIndex(lvl(looted), E.x, E.y))]: all } };
    });
    for (let k = 0; k < 200; k++) {
      const t = tryAt(looted, k, 5, kick);
      expect(t.text[0]).toMatch(/^(Klunk!|Ouch!|Flupp!)/);
      expect(t.text).not.toContain('You see a ring shining in its midst.');
    }
  });

  test('floating, she kicks at empty space', () => {
    const s = sinkRoom(1, E);
    setTerrain(lvl(s.state), H.x - 1, H.y, T.stone); // rock behind her to brace against
    setIntrinsic(getPlayer(s.state), P.LEVITATION, true);
    for (let k = 0; k < 20; k++)
      expect(tryAt(s.state, k, 5, kick).text[0]).toMatch(
        /^(You kick at empty space\.|Dumb move! {2}You strain a muscle\.)$/,
      );
  });
});
