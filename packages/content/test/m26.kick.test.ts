// m26 step 3: kicking boxes and dungeon features. A kicked box ("THUD!", the lock broken, the lid
// slammed open, its trap sprung), its contents broken by the impact (kicked or thrown, a shop's
// bill), objects in a pit or web, stuck in rock, in water and on ice; kicking a fountain (the
// boots), a grave (the ghoul, the toppled headstone and its guilt) and iron bars, and their
// offers. Each outcome is reached by burning RNG draws before the act (the same as a seed
// search) and recognised by its effect, never by a lucky seed.
// ref: src/dokick.c really_kick_object(), container_impact_dmg(), kick_nondoor(); src/dothrow.c
// throwit(); src/engrave.c disturb_grave()
import {
  createEngine,
  getPlayer,
  itemsAt,
  sortedIds,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Level,
  type Mod,
  type PlayerAction,
  type Rng,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { containerImpactDmg } from '../src/boxdmg';
import { isBoxTrapped, setBoxTrapped } from '../src/btrapstate';
import { engrAt } from '../src/engr';
import { graveDisturbed, makeGrave, setGraveDisturbed } from '../src/grave';
import { checkSpecialRoom, eshkOf, stockShops, vanillaMod } from '../src/index';
import { mksobj, objKnown } from '../src/items';
import { setU, uState } from '../src/luck';
import { P, setIntrinsic } from '../src/props';
import { T, setTerrain, terrainIdAt } from '../src/terrain';
import { TRAP, maketrap } from '../src/trap';
import { setup } from './helpers';
import { defs, itemOf, levelSetup, obj, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'kick-probe',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'kick-probe:run',
      labelKey: 'kick-probe',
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

const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) =>
    e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
  );

function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return textsOf(engine.step(state, { type: 'mod', action: 'kick-probe:run' }).events);
}

/** Runs the action `a` inside the probe (so draws can be burnt first). */
function perform(ctx: Ctx, a: PlayerAction & { type: 'mod' }): void {
  const def = ctx.defs.actions.find((d) => d.id === a.action);
  if (!def) throw new Error(`no action ${a.action}`);
  def.perform(ctx, a);
}
const kickEast = (ctx: Ctx) =>
  perform(ctx, { type: 'mod', action: 'nh:kick' as DefId, args: { dir: 'e' } });

interface Tried {
  state: GameState;
  text: string[];
}

/** Runs `act` on a copy of `state` after `k` burnt draws. */
function tryAt(state: GameState, k: number, act: (ctx: Ctx) => void): Tried {
  const st = structuredClone(state);
  const text = run(st, (ctx) => {
    for (let i = 0; i < k; i++) ctx.rng.rn2(2);
    act(ctx);
  });
  return { state: st, text };
}

/** Every outcome of `act` over `n` burnt offsets. */
const tries = (state: GameState, n: number, act: (ctx: Ctx) => void): Tried[] =>
  Array.from({ length: n }, (_, k) => tryAt(state, k, act));

/** A Ctx whose rn2() answers from `script` first. */
function scripted(ctx: Ctx, script: number[]): Ctx {
  const real = ctx.rng;
  const rng: Rng = {
    next: () => real.next(),
    rn2: (x) => {
      const v = script.shift();
      if (v === undefined) return real.rn2(x);
      if (v < 0 || v >= x) throw new Error(`scripted rn2(${x}) cannot be ${v}`);
      return v;
    },
    rnd: (x) => real.rnd(x),
    d: (n, s) => real.d(n, s),
  };
  return { ...ctx, rng };
}

const lvl = (st: GameState): Level => st.levels['dlvl1']!;
const floorAt = (st: GameState, x: number, y: number): Entity[] => itemsAt(defs, st, 'dlvl1', x, y);
const monsOf = (st: GameState, def: string): EntityId[] =>
  sortedIds(st).filter((id) => st.entities[String(id)]?.def === def && id !== st.playerId);
const gone = (st: GameState, id: EntityId): boolean => st.entities[String(id)] === undefined;

// The hero at 2,1 of a lit room, kicking east at 3,1.
const ROOM = ['..............', '..@...........', '..............'];
const E = { x: 3, y: 1 };

function room(seed = 1, str = 18, dex = 14) {
  const s = levelSetup(ROOM, seed);
  for (const e of Object.values(s.state.entities))
    if (e.c.item?.carriedBy === s.state.playerId && e.c.item) e.c.item.buc = 'uncursed';
  const a = getPlayer(s.state).c.attributes;
  if (a) Object.assign(a, { str, dex, con: 18 });
  return s;
}
type S = ReturnType<typeof room>;
const at = (x: number, y: number) => ({ level: 'dlvl1', x, y });
function boxAt(s: S, o: { locked?: boolean; trapped?: boolean; potion?: boolean } = {}) {
  const box = mksobj(s.ctx, obj('nh:large_box'), { init: false, at: at(E.x, E.y) });
  if (o.locked) itemOf(s.state, box).locked = true;
  if (o.trapped) setBoxTrapped(s.ctx, box, true);
  let potion: EntityId | null = null;
  if (o.potion) {
    potion = mksobj(s.ctx, obj('nh:potion_of_water'), { init: false });
    itemOf(s.state, potion).containedIn = box;
  }
  return { box, potion };
}

describe('kicking a box', () => {
  test('a locked box: THUD!, the lock broken 1 time in 5 springing its trap, a potion shattered', () => {
    const s = room();
    const { box, potion } = boxAt(s, { locked: true, trapped: true, potion: true });
    const all = tries(s.state, 150, kickEast);
    let broke = 0;
    let shattered = 0;
    for (const t of all) {
      // too heavy to move with Str 18: THUD!, and never the hero's own "Ouch!"
      expect(t.text.slice(0, 2)).toEqual(['You kick a large box.', 'THUD!']);
      expect(t.text).not.toContain('Ouch!  That hurts!');
      const b = t.state.entities[String(box)];
      if (t.text.includes('You break open the lock!')) {
        broke++;
        expect(t.text).toContain('You trigger a trap!');
        if (b) {
          expect(b.c.item?.locked).toBeUndefined();
          expect(b.c.item?.broken).toBe(true);
          expect(isBoxTrapped(t.state, box)).toBe(false);
        }
      } else {
        expect(t.text).not.toContain('You trigger a trap!');
        expect(b?.c.item?.locked).toBe(true);
        expect(b?.c.pos).toMatchObject(E);
      }
      if (t.text.includes('You hear a muffled shatter.')) {
        shattered++;
        expect(gone(t.state, potion!)).toBe(true);
        if (b) expect(objKnown(t.state, 'cknown', box)).toBe(false);
      } else if (!t.text.some((x) => /explodes/.test(x))) {
        expect(gone(t.state, potion!)).toBe(false);
      }
    }
    // 1 in 5 for the lock, 2 in 3 for the potion (it resists 1 time in 3)
    expect(broke).toBeGreaterThan(10);
    expect(broke).toBeLessThan(60);
    expect(shattered).toBeGreaterThan(70);
    expect(shattered).toBeLessThan(130);
  });

  test('an unlocked box: the lid slams open 1 time in 3; else a light box flies', () => {
    const s = room(1, 125);
    const { box } = boxAt(s);
    const all = tries(s.state, 90, kickEast);
    let slams = 0;
    for (const t of all) {
      expect(t.text[0]).toBe('You kick a large box.');
      expect(t.text).not.toContain('THUD!');
      const b = t.state.entities[String(box)]!;
      if (t.text.includes('The lid slams open, then falls shut.')) {
        slams++;
        expect(b.c.pos).toMatchObject(E);
        expect(objKnown(t.state, 'lknown', box)).toBe(true);
      } else {
        expect(b.c.pos?.x).toBeGreaterThan(E.x);
        expect(objKnown(t.state, 'lknown', box)).toBe(false);
      }
    }
    expect(slams).toBeGreaterThan(15);
    expect(slams).toBeLessThan(50);
  });

  test('an egg cracks 1 time in 3, and her own costs 1 Luck', () => {
    const s = room();
    const { box } = boxAt(s);
    const egg = mksobj(s.ctx, obj('nh:egg'), { init: false });
    Object.assign(itemOf(s.state, egg), { containedIn: box, spe: 1, corpseOf: 'nh:newt' });
    const all = tries(s.state, 60, (ctx) =>
      containerImpactDmg(ctx, ctx.state.entities[String(box)]!, E.x, E.y, true),
    );
    const cracked = all.filter((t) => t.text.includes('You hear a muffled cracking.'));
    expect(cracked.length).toBeGreaterThan(8);
    expect(cracked.length).toBeLessThan(35);
    for (const t of cracked) {
      expect(gone(t.state, egg)).toBe(true);
      expect(uState(t.state).luck).toBe(uState(s.state).luck - 1);
    }
  });
});

describe('a thrown box', () => {
  test('lands on the floor and its potion may break', () => {
    let broke = 0;
    let whole = 0;
    for (let seed = 1; seed <= 40 && (broke < 2 || whole < 2); seed++) {
      const s = room(seed);
      const box = mksobj(s.ctx, obj('nh:large_box'), {
        init: false,
        carriedBy: s.state.playerId,
      });
      const potion = mksobj(s.ctx, obj('nh:potion_of_water'), { init: false });
      itemOf(s.state, potion).containedIn = box;
      engine.step(s.state, { type: 'mod', action: 'nh:throw' as DefId, args: { item: box } });
      const p = s.state.pendingPrompt?.prompt;
      if (!p) throw new Error('no prompt');
      const text = textsOf(
        engine.stepAll(s.state, { type: 'answer', promptId: p.id, value: 'e' }).events,
      );
      if (itemOf(s.state, box).carriedBy !== null) continue;
      if (text.includes('You hear a muffled shatter.')) {
        broke++;
        expect(gone(s.state, potion)).toBe(true);
      } else {
        whole++;
        expect(gone(s.state, potion)).toBe(false);
      }
    }
    expect(broke).toBeGreaterThan(0);
    expect(whole).toBeGreaterThan(0);
  });
});

// A shop (interior 1..5 x 1..3) with a closed door in its east wall at 6,2 onto a corridor.
const SHOP = ['-------   ', '|.....|   ', '|.....+...', '|.....|   ', '-------   '];

function shop(heroAt: { x: number; y: number }) {
  const s = setup(SHOP, 1);
  s.level.rooms = [{ lx: 1, ly: 1, hx: 5, hy: 3, lit: true, type: 'nh:tool_shop' as DefId }];
  run(s.state, (ctx) => stockShops(ctx, s.level));
  let shkId: EntityId | null = null;
  run(s.state, (ctx) => {
    shkId = sortedIds(ctx.state).find((id) => eshkOf(ctx, id) !== null) ?? null;
  });
  if (shkId === null) throw new Error('no shopkeeper');
  for (const o of Object.values(s.state.entities))
    if (o.c.item && o.c.item.carriedBy === null) delete s.state.entities[String(o.id)];
  const hp = getPlayer(s.state).c.pos;
  if (hp) Object.assign(hp, heroAt);
  run(s.state, (ctx) => checkSpecialRoom(ctx, false));
  return { ...s, shkId: shkId as EntityId };
}

/** A shop's box with a potion at 3,2 broken by an impact (rn2(100) = 99: it does not resist). */
function shopImpact(heroAt: { x: number; y: number }, kicked: boolean, own = false) {
  const s = shop(heroAt);
  let box: EntityId = 0;
  let debit = 0;
  let peaceful = true;
  run(s.state, (ctx) => {
    box = mksobj(ctx, obj('nh:large_box'), { init: false, at: at(3, 2) });
    const potion = mksobj(ctx, obj('nh:potion_of_water'), { init: false });
    itemOf(ctx.state, potion).containedIn = box;
    if (own) itemOf(ctx.state, box).noCharge = true;
  });
  const text = run(s.state, (ctx) =>
    containerImpactDmg(scripted(ctx, [99]), ctx.state.entities[String(box)]!, 3, 2, kicked),
  );
  run(s.state, (ctx) => {
    debit = eshkOf(ctx, s.shkId)?.debit ?? 0;
    peaceful = ctx.state.entities[String(s.shkId)]?.c.monster?.peaceful === true;
  });
  return { text, debit, peaceful };
}

describe('a box in a shop', () => {
  test('broken goods: owed while she is in the shop', () => {
    const r = shopImpact({ x: 2, y: 2 }, true);
    expect(r.text[0]).toBe('You hear a muffled shatter.');
    expect(r.text[1]).toMatch(/^You owe \S+ \d+ zorkmids? for objects destroyed\.$/);
    expect(r.debit).toBeGreaterThan(0);
    expect(r.peaceful).toBe(true);
  });

  test('broken goods from outside: damage, and the keeper gets angry', () => {
    const r = shopImpact({ x: 8, y: 2 }, true);
    expect(r.text[0]).toBe('You hear a muffled shatter.');
    expect(r.text[1]).toMatch(/^You caused \d+ zorkmids? worth of damage!$/);
    expect(r.peaceful).toBe(false);
  });

  test('her own box thrown in: its contents are no charge', () => {
    const r = shopImpact({ x: 2, y: 2 }, false, true);
    expect(r.text).toEqual(['You hear a muffled shatter.']);
    expect(r.debit).toBe(0);
  });
});

describe('kicked objects', () => {
  test('in a pit or a web: "You can\'t kick something that\'s in a pit!", the trap found', () => {
    for (const [trap, word] of [
      [TRAP.pit, 'pit'],
      [TRAP.web, 'web'],
    ] as const) {
      const s = room();
      const dagger = mksobj(s.ctx, obj('nh:dagger'), { init: false, at: at(E.x, E.y) });
      run(s.state, (ctx) => maketrap(ctx, 'dlvl1', E.x, E.y, trap));
      const text = run(s.state, kickEast);
      expect(text).toContain(`You can't kick something that's in a ${word}!`);
      expect(lvl(s.state).traps.find((t) => t.x === E.x && t.y === E.y)?.seen).toBe(true);
      expect(itemOf(s.state, dagger).carriedBy).toBeNull();
      expect(s.state.entities[String(dagger)]?.c.pos).toMatchObject(E);
    }
  });

  test('stuck in rock: it comes loose onto her square, or does not', () => {
    const s = room(1, 18, 10);
    setTerrain(lvl(s.state), E.x, E.y, T.stone);
    const dagger = mksobj(s.ctx, obj('nh:dagger'), { init: false, at: at(E.x, E.y) });
    let loose = 0;
    let stuck = 0;
    for (const t of tries(s.state, 40, kickEast)) {
      const p = t.state.entities[String(dagger)]?.c.pos;
      if (t.text.includes('The dagger comes loose.')) {
        loose++;
        expect(p).toMatchObject({ x: 2, y: 1 });
      } else {
        stuck++;
        expect(t.text).toContain("The dagger doesn't come loose.");
        expect(p).toMatchObject(E);
      }
    }
    // rn2(20) > Dex 10: 9 in 20 stuck
    expect(loose).toBeGreaterThan(8);
    expect(stuck).toBeGreaterThan(8);
  });

  test('in water a kicked dagger flies a third as far; on ice it slides ("Whee!")', () => {
    const fly = (terrain: DefId | null) => {
      const s = room();
      if (terrain) setTerrain(lvl(s.state), E.x, E.y, terrain);
      const dagger = mksobj(s.ctx, obj('nh:dagger'), { init: false, at: at(E.x, E.y) });
      const text = run(s.state, kickEast);
      return { text, x: s.state.entities[String(dagger)]?.c.pos?.x ?? -1 };
    };
    // Str 18, a dagger: range 9, so 8 squares on the floor
    expect(fly(null).x).toBe(E.x + 8);
    // in a pool: 9 / 3 + 1 = 4, so 3 squares
    expect(fly(T.pool).x).toBe(E.x + 3);
    const ice = fly(T.ice);
    expect(ice.text).toContain('Whee!  A dagger slides across the ice.');
    expect(ice.x).toBeGreaterThan(E.x + 8);
  });
});

describe('kicking a fountain', () => {
  function fountainRoom(boots: string | null) {
    const s = room();
    setTerrain(lvl(s.state), E.x, E.y, T.fountain);
    for (const e of Object.values(s.state.entities))
      if (e.c.item?.equipped === 'boots') e.c.item.equipped = null;
    if (boots) {
      const b = mksobj(s.ctx, obj(boots), { init: false, carriedBy: s.state.playerId });
      itemOf(s.state, b).equipped = 'boots';
      return { s, boots: b };
    }
    return { s, boots: null };
  }

  test('"Kick the fountain" is offered on a fountain next to her', () => {
    const { s } = fountainRoom(null);
    s.step({ type: 'wait' });
    const offers = engine.query(s.state).actionsFor({ kind: 'cell', pos: E });
    expect(offers.find((o) => o.labelKey === 'action.nh:kick_fountain')?.action).toEqual({
      type: 'mod',
      action: 'nh:kick',
      args: { dir: 'e' },
    });
  });

  test('1 in 3 it hurts; else her low boots get wet 2 times in 3', () => {
    const { s } = fountainRoom('nh:low_boots');
    let ouch = 0;
    let wet = 0;
    for (const t of tries(s.state, 60, kickEast)) {
      expect(t.text[0]).toBe('You kick the fountain.');
      if (t.text[1] === 'Ouch!  That hurts!') ouch++;
      else if (t.text[1] === 'Your boots get wet.') wet++;
      else expect(t.text[1]).toBeUndefined();
      expect(terrainIdAt(lvl(t.state), E.x, E.y)).toBe(T.fountain);
    }
    expect(ouch).toBeGreaterThan(8);
    expect(wet).toBeGreaterThan(12);
  });

  test('iron shoes rust as "metal boots"', () => {
    const { s, boots } = fountainRoom('nh:iron_shoes');
    const all = tries(s.state, 60, kickEast);
    const rusted = all.filter((t) => t.text.includes('Your metal boots rust!'));
    expect(rusted.length).toBeGreaterThan(0);
    for (const t of rusted) expect(itemOf(t.state, boots!).erosion?.e1).toBe(1);
    expect(all.some((t) => t.text.includes('Your boots get wet.'))).toBe(false);
  });

  test('floating, she kicks at empty space', () => {
    const { s } = fountainRoom(null);
    setTerrain(lvl(s.state), 1, 1, T.stone); // rock behind her to brace against
    setIntrinsic(getPlayer(s.state), P.LEVITATION, true);
    for (const t of tries(s.state, 10, kickEast))
      expect(t.text[0]).toMatch(
        /^(You kick at empty space\.|Dumb move! {2}You strain a muscle\.)$/,
      );
  });
});

describe('kicking a grave', () => {
  function graveRoom(role?: string) {
    const s = room();
    run(s.state, (ctx) => makeGrave(ctx, lvl(ctx.state), E.x, E.y, 'Here lies a test.'));
    if (role) {
      const pl = getPlayer(s.state).c.player;
      if (pl) pl.role = `nh:role_${role}` as DefId;
    }
    return s;
  }

  test('"Kick the grave" and "Kick the iron bars" are offered next to her', () => {
    const s = graveRoom();
    setTerrain(lvl(s.state), 2, 2, T.iron_bars);
    s.step({ type: 'wait' });
    const q = engine.query(s.state);
    expect(
      q.actionsFor({ kind: 'cell', pos: E }).some((o) => o.labelKey === 'action.nh:kick_grave'),
    ).toBe(true);
    expect(
      q
        .actionsFor({ kind: 'cell', pos: { x: 2, y: 2 } })
        .some((o) => o.labelKey === 'action.nh:kick_bars'),
    ).toBe(true);
  });

  test('3 in 4 it hurts; the ghoul once; else the headstone topples into a rock', () => {
    const s = graveRoom();
    setU(s.ctx, { alignType: 0, alignRecord: 5 });
    let ouch = 0;
    let ghoul = 0;
    let topple = 0;
    for (const t of tries(s.state, 120, kickEast)) {
      const l = lvl(t.state);
      if (t.text[0] === 'Ouch!  That hurts!') {
        ouch++;
        expect(terrainIdAt(l, E.x, E.y)).toBe(T.grave);
      } else if (t.text[0] === 'You disturb the undead!') {
        ghoul++;
        expect(monsOf(t.state, 'nh:ghoul')).toHaveLength(1);
        expect(graveDisturbed({ state: t.state }, l, E.x, E.y)).toBe(true);
      } else {
        topple++;
        expect(t.text[0]).toBe('The headstone topples over and breaks!');
        expect(terrainIdAt(l, E.x, E.y)).toBe(T.floor);
        expect(engrAt({ state: t.state }, l, E.x, E.y)).toBeNull();
        expect(floorAt(t.state, E.x, E.y).map((e) => e.def)).toEqual(['nh:rock']);
        // a neutral Valkyrie feels no guilt
        expect(uState(t.state).alignRecord).toBe(5);
      }
    }
    expect(ouch).toBeGreaterThan(70);
    expect(ghoul).toBeGreaterThan(3);
    expect(topple).toBeGreaterThan(3);

    // a disturbed grave never gives another ghoul
    run(s.state, (ctx) => setGraveDisturbed(ctx, lvl(ctx.state), E.x, E.y, true));
    for (const t of tries(s.state, 60, kickEast))
      expect(t.text[0]).toMatch(/^(Ouch!|The headstone topples)/);
  });

  test('toppling it costs an Archeologist, a Samurai or a lawful alignment', () => {
    const cases: [string | undefined, number, number][] = [
      ['archeologist', 1, 4],
      ['samurai', 1, 4],
      [undefined, 1, 4], // a lawful Valkyrie
      [undefined, 1, -10 + 0], // a lawful in bad standing: none (-10 stays)
      ['archeologist', 0, 5], // a neutral Archeologist: sgn(0)
    ];
    for (const [role, alignType, after] of cases) {
      const s = graveRoom(role);
      const record = after === -10 ? -10 : 5;
      setU(s.ctx, { alignType, alignRecord: record });
      const t = tries(s.state, 200, kickEast).find((x) =>
        x.text.includes('The headstone topples over and breaks!'),
      )!;
      expect(uState(t.state).alignRecord, `${role} ${alignType}`).toBe(after);
    }
  });
});

describe('kicking iron bars', () => {
  test('it hurts, and kills as "kicking an iron bar"', () => {
    const s = room();
    setTerrain(lvl(s.state), E.x, E.y, T.iron_bars);
    const t = tryAt(s.state, 0, kickEast);
    expect(t.text[0]).toBe('Ouch!  That hurts!');
    expect(render({ key: 'killer.kick.bars' })).toBe('kicking an iron bar');
  });
});
