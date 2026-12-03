// m36 step 4: light. Gold dragon scales and scale mail shine while worn (radius by BUC, one more
// for the mail) and give hallucination resistance; monsters that emit light (and her form) light
// their surroundings; a gremlin flees her shining armor.
// ref: src/artifact.c artifact_light(); src/light.c arti_light_radius(); src/do_wear.c
// Armor_on(), Armor_off(), dragon_armor_handling(); include/mondata.h emits_light();
// src/polyself.c polymon(); src/worn.c m_dowear_type(); src/monmove.c flees_light(), monflee()
import {
  createEngine,
  getPlayer,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type Mod,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { artiLightRadius, objLights } from '../src/light';
import { emitsLight } from '../src/mondata';
import { fleesLight, monflee } from '../src/monflee';
import { P, hasProp, makeHallucinated, setItimeout, timeoutLeft } from '../src/props';
import { polymon } from '../src/polyself';
import { addMon } from './helpers';
import { defs, levelSetup, plainKit, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'lt',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'lt:run',
      labelKey: 'lt',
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

// a dark room 17 wide; the hero in the middle of the middle row
const ROOM = [
  '                   ',
  ' ................. ',
  ' ................. ',
  ' ........@........ ',
  ' ................. ',
  ' ................. ',
  '                   ',
];
type S = ReturnType<typeof levelSetup>;

function dark(seed = 1): S {
  const s = levelSetup(ROOM, seed);
  plainKit(s.state);
  const lv = s.state.levels['dlvl1']!;
  lv.lit = lv.lit.map(() => 0);
  return s;
}
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
function run(s: S, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return textsOf(eng.step(s.state, { type: 'mod', action: 'lt:run' }).events);
}
const ent = (s: S, id: EntityId): Entity => s.state.entities[String(id)]!;
/** Whether the cell `dx` east of her (same row) is in view. */
const seesEast = (s: S, dx: number): boolean => {
  const lv = s.state.levels['dlvl1']!;
  return s.state.visible.includes(s.here.y * lv.width + s.here.x + dx);
};
/** A new gold dragon armor of `def` with `buc`, carried. */
function gold(s: S, def: 'mail' | 'scales', buc: 'blessed' | 'uncursed' | 'cursed'): EntityId {
  const id = s.carry(def === 'mail' ? 'nh:gold_dragon_scale_mail' : 'nh:gold_dragon_scales');
  ent(s, id).c.item!.buc = buc;
  return id;
}
/** Takes off whatever she wears as a suit or cloak (the kit may hold one). */
function unsuit(s: S): void {
  for (const e of Object.values(s.state.entities))
    if (
      e?.c.item?.carriedBy === s.state.playerId &&
      (e.c.item.equipped === 'body' || e.c.item.equipped === 'cloak')
    )
      e.c.item.equipped = null;
}
const search = (s: S): string[] => s.text(s.step({ type: 'search' }));

describe('gold dragon armor', () => {
  test('the radius: 3/2/1 by BUC for the scales, one more for the mail', () => {
    const s = dark();
    const r = (def: 'mail' | 'scales', buc: 'blessed' | 'uncursed' | 'cursed'): number =>
      artiLightRadius(ent(s, gold(s, def, buc)));
    expect([r('scales', 'blessed'), r('scales', 'uncursed'), r('scales', 'cursed')]).toEqual([
      3, 2, 1,
    ]);
    expect([r('mail', 'blessed'), r('mail', 'uncursed'), r('mail', 'cursed')]).toEqual([4, 3, 2]);
  });

  test('worn blessed mail lights a dark room to distance 4, and goes out when taken off', () => {
    const s = dark();
    unsuit(s);
    const id = gold(s, 'mail', 'blessed');
    search(s);
    expect(seesEast(s, 2)).toBe(false);
    expect(objLights(s.state, defs)).toEqual([]);
    const t = s.text(s.mod('nh:wear', { item: id }));
    expect(t).toContain('Your gold dragon scale mail begins to shine radiantly!');
    expect(ent(s, id).c.item?.equipped).toBe('body');
    expect(objLights(s.state, defs)).toEqual([{ ...s.here, radius: 4 }]);
    search(s);
    expect(seesEast(s, 4)).toBe(true);
    expect(seesEast(s, 5)).toBe(false);
    expect(defs.itemName(s.state, ent(s, id))).toMatchObject({
      params: { worn: { key: 'obj.worn_lit' } },
    });
    const off = s.text(s.mod('nh:takeoff', { item: id }));
    expect(off).toContain('The gold dragon scale mail stops shining.');
    expect(objLights(s.state, defs)).toEqual([]);
    search(s);
    expect(seesEast(s, 2)).toBe(false);
  });

  test('carried, not worn, it gives no light; cursed scales light only her neighbours', () => {
    const s = dark();
    unsuit(s);
    const id = gold(s, 'scales', 'cursed');
    expect(objLights(s.state, defs)).toEqual([]);
    s.mod('nh:wear', { item: id });
    expect(objLights(s.state, defs)).toEqual([{ ...s.here, radius: 1 }]);
  });

  test('worn, hallucination cannot start; putting it on while hallucinating ends it', () => {
    const s = dark();
    unsuit(s);
    const id = gold(s, 'scales', 'uncursed');
    const hero = getPlayer(s.state);
    setItimeout(s.state, hero, P.HALLUC, 200);
    expect(hasProp(hero, P.HALLUC)).toBe(true);
    const t = s.text(s.mod('nh:wear', { item: id }));
    expect(t).toContain('Everything looks SO boring now.');
    expect(hasProp(getPlayer(s.state), P.HALLUC)).toBe(false);
    // a fresh dose shows nothing
    setItimeout(s.state, getPlayer(s.state), P.HALLUC, 0);
    run(s, (ctx) => {
      expect(makeHallucinated(ctx, 100, true)).toBe(false);
    });
    expect(timeoutLeft(s.state, getPlayer(s.state), P.HALLUC)).toBeGreaterThan(0);
    expect(hasProp(getPlayer(s.state), P.HALLUC)).toBe(false);
    // taking it off with the timer still running: cosmic again
    const off = s.text(s.mod('nh:takeoff', { item: id }));
    expect(off).toContain('Oh wow!  Everything looks so cosmic!');
    expect(hasProp(getPlayer(s.state), P.HALLUC)).toBe(true);
  });

  test('a monster wearing it shines too (m_dowear_type())', () => {
    const s = dark();
    const m = addMon(s.state, 'nh:gnome_lord', s.here.x + 6, s.here.y, { asleep: true });
    const id = s.give('nh:gold_dragon_scale_mail', { carriedBy: m });
    ent(s, id).c.item!.buc = 'uncursed';
    ent(s, id).c.item!.equipped = 'body';
    expect(objLights(s.state, defs)).toEqual([
      { level: 'dlvl1', x: s.here.x + 6, y: s.here.y, radius: 3 },
    ]);
  });
});

describe('light-emitting monsters', () => {
  test('emits_light(): the S_LIGHT class, the spheres, fire vortex and elemental, gold dragons', () => {
    const lit = defs.monsters.filter((d) => emitsLight(d) > 0).map((d) => d.id);
    expect(lit.sort()).toEqual(
      [
        'nh:baby_gold_dragon',
        'nh:black_light',
        'nh:fire_elemental',
        'nh:fire_vortex',
        'nh:flaming_sphere',
        'nh:gold_dragon',
        'nh:shocking_sphere',
        'nh:yellow_light',
      ].sort(),
    );
    expect(defs.monsters.filter((d) => emitsLight(d) > 1)).toEqual([]);
  });

  test("a yellow light in a dark room lights its square's neighbours (radius 1)", () => {
    const s = dark();
    const m = addMon(s.state, 'nh:yellow_light', s.here.x + 5, s.here.y, { asleep: true });
    ent(s, m).c.actor!.speed = 0;
    expect(objLights(s.state, defs)).toEqual([
      { level: 'dlvl1', x: s.here.x + 5, y: s.here.y, radius: 1 },
    ]);
    search(s);
    expect(seesEast(s, 4)).toBe(true);
    expect(seesEast(s, 6)).toBe(true);
    expect(seesEast(s, 3)).toBe(false);
    expect(seesEast(s, 7)).toBe(false);
  });

  test('polymorphed into a fire elemental or gold dragon she lights her surroundings (radius 2)', () => {
    // the eyeless fire elemental gives light it cannot see by
    const f = dark();
    run(f, (ctx) => polymon(ctx, 'nh:fire_elemental' as DefId, false));
    expect(objLights(f.state, defs)).toEqual([{ ...f.here, radius: 2 }]);
    const s = dark();
    unsuit(s);
    run(s, (ctx) => polymon(ctx, 'nh:gold_dragon' as DefId, false));
    expect(objLights(s.state, defs)).toEqual([{ ...s.here, radius: 2 }]);
    search(s);
    expect(seesEast(s, 2)).toBe(true);
    expect(seesEast(s, 3)).toBe(false);
  });
});

describe('gremlins and her light', () => {
  test('a gremlin in sight flees from the painful light of her gold dragon armor', () => {
    const s = dark();
    unsuit(s);
    const id = gold(s, 'mail', 'uncursed');
    s.mod('nh:wear', { item: id });
    const g = addMon(s.state, 'nh:gremlin', s.here.x + 2, s.here.y, { asleep: false });
    expect(fleesLight(s.ctx as never, ent(s, g))).toBe(true);
    const gnome = addMon(s.state, 'nh:gnome', s.here.x - 2, s.here.y, { asleep: false });
    expect(fleesLight(s.ctx as never, ent(s, gnome))).toBe(false);
    search(s); // the gremlin in view
    const t = run(s, (ctx) => monflee(ctx, g, 10, true, true));
    expect(t).toHaveLength(1);
    expect([
      'The gremlin flees from the painful light of your gold dragon scale mail.',
      '"Bright light!"',
    ]).toContain(t[0]);
  });

  test('without the light it only turns to flee', () => {
    const s = dark();
    const g = addMon(s.state, 'nh:gremlin', s.here.x + 1, s.here.y, { asleep: false });
    expect(fleesLight(s.ctx as never, ent(s, g))).toBe(false);
    expect(run(s, (ctx) => monflee(ctx, g, 10, true, true))).toEqual([
      'The gremlin turns to flee.',
    ]);
  });
});
