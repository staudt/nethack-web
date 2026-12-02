// m32 step 2: the far look. `describe()` names a creature as C's lookat() does ("tame kitten
// called Tibbles, leashed to you") and the hero as self_lookat() does; a named monster's corpse
// and statue keep its name. Pinned monsters, states set directly, no seeds.
// ref: src/pager.c look_at_monster(), self_lookat(), mhidden_description(), lookat();
// src/do_name.c x_monnam(), coyotename(); src/mon.c make_corpse(), monstone()
import {
  createEngine,
  getPlayer,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameState,
  type Mod,
  type Pos,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { initedog } from '../src/dog';
import { setUswallow } from '../src/engulfstate';
import { setUstuck } from '../src/hackmove';
import { vanillaMod } from '../src/index';
import { setMinvis } from '../src/invis';
import { mksobj } from '../src/items';
import { setLeash } from '../src/leashstate';
import { setMappearance } from '../src/mimicstate';
import { christenMonst } from '../src/mname';
import { mondied } from '../src/mondeath';
import { setMfrozen, setStrat, unfreezeMonst } from '../src/mstate';
import { P, setIntrinsic } from '../src/props';
import { putSaddleOnMon } from '../src/saddle';
import { mountSteed } from '../src/steed';
import { monstone } from '../src/stoning';
import { T } from '../src/terrain';
import { setMtrapped, setUtrap } from '../src/trapstate';
import { setWormRec } from '../src/wormstate';
import { addMon, playAs } from './helpers';
import { obj, plainKit, render } from './itemHelpers';
import { mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'lk',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'lk:run',
      labelKey: 'lk',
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

type M = ReturnType<typeof mapSetup>;
const ROOM = ['-----------', '|.........|', '|...@.....|', '|.........|', '-----------'];

function run(m: M, fn: (ctx: Ctx) => void): void {
  probe.fn = fn;
  eng.step(m.state, { type: 'mod', action: 'lk:run' as DefId });
}
const hero = (m: M): Entity => getPlayer(m.state);
const ent = (m: M, id: EntityId): Entity => m.state.entities[String(id)]!;

/** A human Valkyrie named Brunhilde in a lit room, at (4, 2). */
function make(): M {
  const m = mapSetup(ROOM);
  plainKit(m.state);
  playAs(m.state, 'valkyrie', 'human');
  const h = hero(m);
  h.c.player!.name = 'Brunhilde';
  h.c.hp = { cur: 500, max: 500 };
  return m;
}

/** A pinned monster east of her (speed 0; awake unless `asleep`). */
function mon(m: M, def: string, o: { asleep?: boolean; peaceful?: boolean; x?: number } = {}) {
  const h = hero(m).c.pos!;
  const id = addMon(m.state, def, o.x ?? h.x + 1, h.y, {
    asleep: o.asleep ?? false,
    peaceful: o.peaceful ?? false,
  });
  ent(m, id).c.actor!.speed = 0;
  return id;
}

/** The far-look words for the creatures at `p` (the shown kind when none). */
function look(m: M, p: Pos): string[] {
  return eng
    .query(m.state)
    .describe(p)
    .entities.map((e) => render(e.name ?? `@${e.def}`));
}
const east = (m: M): Pos => ({ x: hero(m).c.pos!.x + 1, y: hero(m).c.pos!.y });
const here = (m: M): Pos => ({ x: hero(m).c.pos!.x, y: hero(m).c.pos!.y });

describe('m32 the far look at a creature (ref: src/pager.c look_at_monster())', () => {
  test('a pet: "tame kitten", then "tame kitten called Tibbles"', () => {
    const m = make();
    const id = mon(m, 'nh:kitten', { peaceful: true });
    run(m, (ctx) => initedog(ctx, id, true));
    expect(look(m, east(m))).toEqual(['tame kitten']);
    christenMonst(m.ctx, id, 'Tibbles');
    expect(look(m, east(m))).toEqual(['tame kitten called Tibbles']);
  });

  test('a peaceful watchman; a hostile jackal is just "jackal"', () => {
    const m = make();
    mon(m, 'nh:watchman', { peaceful: true });
    expect(look(m, east(m))).toEqual(['peaceful watchman']);
    const j = mon(m, 'nh:jackal', { x: hero(m).c.pos!.x - 1 });
    expect(look(m, { x: hero(m).c.pos!.x - 1, y: hero(m).c.pos!.y })).toEqual(['jackal']);
    expect(j).toBeGreaterThan(0);
  });

  test('asleep, paralyzed, meditating', () => {
    const m = make();
    const id = mon(m, 'nh:jackal', { asleep: true });
    expect(look(m, east(m))).toEqual(['jackal, asleep']);
    setMfrozen(m.ctx, id, 5);
    expect(look(m, east(m))).toEqual(["jackal, can't move (paralyzed or sleeping or busy)"]);
    unfreezeMonst(m.ctx, id);
    ent(m, id).c.monster!.asleep = false;
    setStrat(m.ctx, id, 'waitForU');
    expect(look(m, east(m))).toEqual(['jackal, meditating']);
  });

  test('trapped in a bear trap she sees', () => {
    const m = make();
    const id = mon(m, 'nh:jackal');
    run(m, (ctx) => {
      const p = east(m);
      ctx.placeTrap('dlvl1', { def: 'nh:bear_trap', x: p.x, y: p.y, seen: true });
    });
    setMtrapped(m.ctx, id, true);
    expect(look(m, east(m))).toEqual(['jackal, trapped in a bear trap']);
  });

  test('a leashed little dog; an invisible one she sees through see invisible', () => {
    const m = make();
    const id = mon(m, 'nh:little_dog', { peaceful: true });
    run(m, (ctx) => initedog(ctx, id, true));
    const leash = mksobj(m.ctx, obj('nh:leash'), { carriedBy: m.state.playerId, init: false });
    setLeash(m.ctx, leash, id);
    expect(look(m, east(m))).toEqual(['tame little dog, leashed to you']);
    setMinvis(m.ctx, ent(m, id));
    setIntrinsic(hero(m), P.SEE_INVIS, true);
    expect(look(m, east(m))).toEqual([
      'tame invisible little dog, leashed to you [seen: see invisible]',
    ]);
  });

  test('holding her, being held, engulfing her', () => {
    const m = make();
    const id = mon(m, 'nh:owlbear');
    setUstuck(m.ctx, id);
    expect(look(m, east(m))).toEqual(['owlbear, holding you']);
    setUstuck(m.ctx, null);
    // an engulfer on her square
    const v = mon(m, 'nh:fog_cloud', { x: hero(m).c.pos!.x });
    setUstuck(m.ctx, v);
    setUswallow(m.ctx, { mon: v, tim: 5 });
    expect(look(m, here(m))).toEqual([
      'human valkyrie called Brunhilde',
      'fog cloud, engulfing you',
    ]);
  });

  test('a telepathic blind hero senses a jackal: "jackal [seen: telepathy]"', () => {
    const m = make();
    mon(m, 'nh:jackal', { x: hero(m).c.pos!.x + 3 });
    setIntrinsic(hero(m), P.TELEPAT, true);
    setIntrinsic(hero(m), P.BLINDED, true);
    m.step({ type: 'wait' });
    expect(look(m, { x: hero(m).c.pos!.x + 3, y: hero(m).c.pos!.y })).toEqual([
      'jackal [seen: telepathy]',
    ]);
  });

  test('a sensed mimic is "mimicking" what it pretends to be', () => {
    const m = make();
    const id = mon(m, 'nh:small_mimic');
    setMappearance(m.ctx, id, { type: 'furniture', id: T.door_closed });
    // unsensed: shown as the door, no name
    expect(eng.query(m.state).describe(east(m)).entities[0]).not.toHaveProperty('name');
    setIntrinsic(hero(m), P.DETECT_MONSTERS, true);
    expect(look(m, east(m))).toEqual([
      'small mimic, mimicking a closed door [seen: normal vision, monster detection]',
    ]);
  });

  test('the coyote has its latin name; a hallucinating hero gets no name or prefix', () => {
    const m = make();
    const id = mon(m, 'nh:coyote', { peaceful: true });
    const [line] = look(m, east(m));
    expect(line).toMatch(/^peaceful coyote - [A-Z]/);
    setIntrinsic(hero(m), P.HALLUC, true);
    const d = eng.query(m.state).describe(east(m)).entities;
    expect(d).toHaveLength(1);
    expect(d[0]).not.toHaveProperty('name');
    expect(id).toBeGreaterThan(0);
  });

  test('a long worm\'s tail: "tail of a long worm"', () => {
    const m = make();
    const h = hero(m).c.pos!;
    const w = mon(m, 'nh:long_worm', { asleep: true, x: h.x + 2 });
    const seg = m.ctx.spawn({
      def: 'nh:long_worm_tail' as DefId,
      c: { pos: { level: 'dlvl1', x: h.x + 1, y: h.y } },
    });
    setWormRec(m.ctx, w, { segs: [seg], wgrowtime: 0 });
    expect(look(m, east(m))).toEqual(['tail of a long worm, asleep']);
    expect(look(m, { x: h.x + 2, y: h.y })).toEqual(['long worm, asleep']);
  });

  test('the far look reads state only', () => {
    const m = make();
    const id = mon(m, 'nh:kitten', { peaceful: true });
    run(m, (ctx) => initedog(ctx, id, true));
    christenMonst(m.ctx, id, 'Tibbles');
    // a stale u.ustuck (the monster is far away) stays as it is
    setUstuck(m.ctx, mon(m, 'nh:jackal', { x: 8 }));
    const before = JSON.stringify(m.state);
    look(m, east(m));
    look(m, here(m));
    look(m, { x: 8, y: hero(m).c.pos!.y });
    expect(JSON.stringify(m.state)).toBe(before);
  });
});

describe('m32 the far look at herself (ref: src/pager.c self_lookat())', () => {
  test('"human valkyrie called Brunhilde"; trapped; invisible with "[seen: ...]"', () => {
    const m = make();
    expect(look(m, here(m))).toEqual(['human valkyrie called Brunhilde']);
    setUtrap(m.ctx, 4, 'beartrap');
    run(m, (ctx) => {
      const p = here(m);
      ctx.placeTrap('dlvl1', { def: 'nh:bear_trap', x: p.x, y: p.y, seen: true });
    });
    expect(look(m, here(m))).toEqual(['human valkyrie called Brunhilde, trapped in a bear trap']);
    setUtrap(m.ctx, 0, 'beartrap');
    setIntrinsic(hero(m), P.INVIS, true);
    setIntrinsic(hero(m), P.TELEPAT, true);
    // (an intrinsic is not Unblind_telepat: no "[seen: ...]" without an extrinsic sense)
    expect(look(m, here(m))).toEqual(['invisible human valkyrie called Brunhilde']);
  });

  test('a female elven Priest is an "elven priestess" (pmname() by her gender)', () => {
    const m = make();
    playAs(m.state, 'priest', 'elf');
    expect(look(m, here(m))).toEqual(['elven priestess called Brunhilde']);
  });

  test('mounted: "human knight called Brunhilde, mounted on your pony"', () => {
    const m = make();
    playAs(m.state, 'knight', 'human');
    hero(m).c.experience!.level = 20;
    const id = mon(m, 'nh:pony', { peaceful: true });
    ent(m, id).c.hp = { cur: 40, max: 40 };
    run(m, (ctx) => {
      initedog(ctx, id, true);
      putSaddleOnMon(ctx, null, id);
    });
    ent(m, id).c.monster!.tame = 20;
    run(m, (ctx) => void mountSteed(ctx, ent(m, id), true));
    const [line] = look(m, here(m));
    expect(line).toMatch(/^human knight called Brunhilde, mounted on your pony$/);
  });
});

describe('m32 names left behind (ref: src/mon.c make_corpse(), monstone())', () => {
  const nameOf = (s: GameState, id: EntityId): string =>
    render(eng.registry.itemName(s, s.entities[String(id)]!));

  test("a named kitten's corpse and a named jackal's statue keep the name", () => {
    const m = make();
    const p = east(m);
    // corpse_chance() rolls: kill named kittens until some corpses are left; each is named
    const corpses: Entity[] = [];
    for (let i = 0; i < 40 && corpses.length < 3; i++) {
      const k = mon(m, 'nh:kitten');
      christenMonst(m.ctx, k, 'Tibbles');
      run(m, (ctx) => mondied(ctx, k));
      for (const e of Object.values(m.state.entities))
        if (e.def === 'nh:corpse' && e.c.pos?.x === p.x && e.c.pos.y === p.y) {
          corpses.push(e);
          delete m.state.entities[String(e.id)];
        }
    }
    expect(corpses.length).toBeGreaterThan(0);
    for (const c of corpses) {
      m.state.entities[String(c.id)] = c;
      expect(nameOf(m.state, c.id)).toMatch(/kitten corpse named Tibbles$/);
      delete m.state.entities[String(c.id)];
    }
    // a jackal is not tiny: always a statue
    const j = mon(m, 'nh:jackal', { x: hero(m).c.pos!.x - 1 });
    christenMonst(m.ctx, j, 'Fido');
    run(m, (ctx) => monstone(ctx, ent(m, j)));
    const statue = Object.values(m.state.entities).find(
      (e) => e.def === 'nh:statue' && e.c.pos?.x === hero(m).c.pos!.x - 1,
    );
    expect(nameOf(m.state, statue!.id)).toMatch(/statue of a jackal named Fido$/);
  });
});
