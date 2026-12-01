// m28 step 8: the last steed sites. Enlightenment's riding lines (riding, "You and your pony are
// flying.", the steed in a trap, the cursed saddle, the steed's legs not hers, none after a
// riding accident), the probing line's ", carrying you" and its injured legs, rndcurse() on the
// steed's saddle, the healing potions and the steed's legs, "You and your pony are noisy.".
// Outcomes are asserted; rolls are searched over seeds on cloned states.
// ref: src/insight.c status_enlightenment(), mstatusline(); src/sit.c rndcurse();
// src/potion.c peffect_extra_healing(), peffect_full_healing(); src/do_wear.c toggle_stealth()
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
import { enlightenment } from '../src/enlightenment';
import { addToInventory, mksobj, wornSaddle } from '../src/items';
import { noisy } from '../src/jewelry';
import { BOTH_SIDES, setWoundedLegs } from '../src/legs';
import { P, hasProp, setIntrinsic } from '../src/props';
import { putSaddleOnMon } from '../src/saddle';
import { rndcurse } from '../src/sit';
import { mountSteed } from '../src/steed';
import { steedState } from '../src/steedstate';
import { TRAP, maketrap } from '../src/trap';
import { setUtrap } from '../src/trapstate';
import { mstatusline } from '../src/zap';
import { addMon, playAs } from './helpers';
import { obj, plainBottles, plainKit, render } from './itemHelpers';
import { mapSetup } from './maps';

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
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));

type M = ReturnType<typeof mapSetup>;
const ROOM = ['-------------', '|...........|', '|...@.......|', '|...........|', '-------------'];

function runOn(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return textsOf(eng.step(state, { type: 'mod', action: 'lt:run' as DefId }).events);
}
const run = (m: M, fn: (ctx: Ctx) => void): string[] => runOn(m.state, fn);
const hero = (s: GameState): Entity => getPlayer(s);
const ent = (s: GameState, id: EntityId): Entity | undefined => s.entities[String(id)];

/** A Knight (experience level 20, many hit points, Basic riding) in a lit room, at (4, 2). */
function make(seed = 1): M {
  const m = mapSetup(ROOM, { seed });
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

/** The enlightenment window's lines, rendered. */
function enl(m: M): string[] {
  let out: string[] = [];
  run(m, (ctx) => {
    out = enlightenment(ctx).map((l) => render(l));
  });
  return out;
}

const saddleOf = (m: M, steed: EntityId): Entity => {
  const s = wornSaddle(m.state, steed);
  if (!s) throw new Error('no saddle');
  return s;
};

describe('enlightenment while riding', () => {
  test('"You are riding your pony." first; "the pony" when it is not tame; nothing on foot', () => {
    const m = make();
    expect(enl(m).some((l) => l.includes('riding'))).toBe(false);
    const id = mounted(m);
    const lines = enl(m);
    expect(lines[lines.indexOf('Status:') + 1]).toBe('You are riding your pony.');
    ent(m.state, id)!.c.monster!.tame = 0;
    expect(enl(m)).toContain('You are riding the pony.');
  });

  test('its real kind while she hallucinates', () => {
    const m = make();
    mounted(m);
    setIntrinsic(hero(m.state), P.HALLUC, true);
    expect(enl(m)).toContain('You are riding your pony.');
  });

  test('a flying steed: "You and your pony are flying."', () => {
    const m = make();
    mounted(m);
    expect(enl(m).some((l) => l.includes('flying'))).toBe(false);
    (steedState(m.state) as { flyer?: true }).flyer = true;
    const lines = enl(m);
    expect(lines).toContain('You and your pony are flying.');
    expect(lines).not.toContain('You are flying.');
  });

  test('a trap holds the steed: "Your pony is trapped in a pit."', () => {
    const m = make();
    mounted(m);
    run(m, (ctx) => {
      maketrap(ctx, 'dlvl1', 5, 2, TRAP.pit);
      setUtrap(ctx, 3, 'pit');
    });
    const lines = enl(m);
    expect(lines).toContain('Your pony is trapped in a pit.');
    expect(lines.some((l) => l.startsWith('You are trapped'))).toBe(false);
  });

  test('a cursed saddle: "You are stuck to your pony\'s saddle."', () => {
    const m = make();
    const id = mounted(m);
    expect(enl(m).some((l) => l.includes('stuck'))).toBe(false);
    saddleOf(m, id).c.item!.buc = 'cursed';
    expect(enl(m)).toContain("You are stuck to your pony's saddle.");
  });

  test("wounded legs are the steed's while she rides (not listed), hers on foot", () => {
    const m = make();
    const on = make();
    run(on, (ctx) => setWoundedLegs(ctx, 50, BOTH_SIDES));
    expect(enl(on)).toContain('You have wounded legs.');
    mounted(m); // (her own wounded legs would refuse the mount)
    run(m, (ctx) => setWoundedLegs(ctx, 50, BOTH_SIDES));
    expect(hasProp(hero(m.state), P.WOUNDED_LEGS)).toBe(true);
    expect(enl(m).some((l) => l.includes('wounded'))).toBe(false);
  });

  test('after a death by a riding accident the steed is ignored', () => {
    const m = make();
    mounted(m);
    m.state.gameOver = {
      kind: 'died',
      killer: '@killer.riding_accident',
      turn: m.state.turn,
      depth: 1,
      level: 20,
    };
    // (the game is over: no step, the window as the end's disclosure draws it)
    const lines = (): string[] => enlightenment(m.ctx as unknown as Ctx).map((l) => render(l));
    expect(lines().some((l) => l.includes('riding'))).toBe(false);
    m.state.gameOver.killer = '@nh:jackal';
    expect(lines()).toContain('You are riding your pony.');
  });
});

describe('probing the steed', () => {
  test('", carrying you", and her wounded legs as its injured rear legs', () => {
    const m = make();
    const id = mounted(m);
    const line = (): string => run(m, (ctx) => mstatusline(ctx, ent(m.state, id)!))[0] ?? '';
    expect(line()).toMatch(/^Status of the saddled pony: .*, tame, carrying you\.$/);
    run(m, (ctx) => setWoundedLegs(ctx, 50));
    expect(line()).toMatch(/, carrying you, injured rear leg\.$/);
    run(m, (ctx) => setWoundedLegs(ctx, 50, BOTH_SIDES));
    expect(line()).toMatch(/, carrying you, injured rear legs\.$/);
  });
});

describe("rndcurse() and the steed's saddle", () => {
  function curse(base: GameState, ok: (s: GameState, msgs: string[]) => boolean) {
    for (let seed = 1; seed <= 200; seed++) {
      const s = structuredClone(base);
      s.rng.core = seedRng(seed);
      const msgs = runOn(s, (ctx) => rndcurse(ctx));
      if (ok(s, msgs)) return { s, msgs };
    }
    throw new Error('no seed');
  }

  test('1 time in 4 it is cursed ("Your pony\'s saddle glows black."), or unblessed (brown)', () => {
    const m = make();
    const id = mounted(m);
    const sad = saddleOf(m, id).id;
    const buc = (s: GameState) => s.entities[String(sad)]!.c.item!.buc;
    const hit = curse(m.state, (s) => buc(s) === 'cursed');
    expect(hit.msgs).toContain("Your pony's saddle glows black.");
    expect(hit.s.entities[String(sad)]!.c.item!.known.buc).toBe(true);
    curse(m.state, (s, msgs) => buc(s) === 'uncursed' && msgs.length === 1); // the other 3 in 4
    m.state.entities[String(sad)]!.c.item!.buc = 'blessed';
    const unb = curse(m.state, (s) => buc(s) === 'uncursed');
    expect(unb.msgs).toContain("Your pony's saddle glows brown.");
    // a cursed saddle stays as it is
    m.state.entities[String(sad)]!.c.item!.buc = 'cursed';
    for (let seed = 1; seed <= 20; seed++) {
      const s = structuredClone(m.state);
      s.rng.core = seedRng(seed);
      expect(runOn(s, (ctx) => rndcurse(ctx)).some((l) => l.includes('saddle'))).toBe(false);
    }
  });
});

describe("healing potions and the steed's legs", () => {
  function drink(m: M, name: string, buc: 'blessed' | 'uncursed' | 'cursed'): string[] {
    plainBottles(m.state, `nh:potion_of_${name}`);
    let id = 0;
    run(m, (ctx) => {
      id = mksobj(ctx, obj(`nh:potion_of_${name}`), { init: false });
      addToInventory(ctx, m.state.playerId, id);
    });
    m.state.entities[String(id)]!.c.item!.buc = buc;
    return textsOf(
      eng.step(m.state, { type: 'mod', action: 'nh:quaff' as DefId, args: { item: id } }).events,
    );
  }
  const legs = (m: M): boolean => hasProp(hero(m.state), P.WOUNDED_LEGS);

  test("blessed extra healing heals her legs on foot, not the steed's", () => {
    const m = make();
    run(m, (ctx) => setWoundedLegs(ctx, 50));
    expect(drink(m, 'extra_healing', 'blessed')).toContain('Your leg feels better.');
    expect(legs(m)).toBe(false);
    mounted(m);
    run(m, (ctx) => setWoundedLegs(ctx, 50));
    drink(m, 'extra_healing', 'blessed');
    expect(legs(m)).toBe(true);
  });

  test("full healing: blessed heals the steed's legs silently, uncursed only hers", () => {
    const m = make();
    mounted(m);
    run(m, (ctx) => setWoundedLegs(ctx, 50));
    drink(m, 'full_healing', 'uncursed');
    expect(legs(m)).toBe(true);
    const out = drink(m, 'full_healing', 'blessed');
    expect(legs(m)).toBe(false);
    expect(out.some((l) => l.includes('feels better'))).toBe(false);
  });
});

test('"You and your pony are noisy." (her stealth lost on a steed that does not block it)', () => {
  const m = make();
  expect(run(m, (ctx) => noisy(ctx))).toEqual(['You sure are noisy.']);
  mounted(m);
  expect(run(m, (ctx) => noisy(ctx))).toEqual(['You and your pony are noisy.']);
});
