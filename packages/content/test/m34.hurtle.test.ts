// m34 step 9: knockback and the hero's hurtling. A big creature's blow knocks a much smaller one
// back (her too: stunned sometimes, out of the saddle when riding), a steadfast one "doesn't
// budge"; she hurtles when kicking or throwing while levitating; her flight stops at walls and
// monsters, drowns her in water she cannot float over. Rolls are searched over seeds; outcomes
// are asserted. ref: src/uhitm.c mhitm_knockback(), m_is_steadfast(); src/dothrow.c hurtle(),
// hurtle_step(), throwit(); src/dokick.c kick_ouch(), dokick()
import {
  createEngine,
  getPlayer,
  type AttackDef,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
  type PlayerAction,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { T, vanillaMod } from '../src/index';
import { M_ATTK } from '../src/adtyping';
import { heroAttack } from '../src/combat';
import { initedog } from '../src/dog';
import { hurtle, mhitmKnockback } from '../src/hurtle';
import { mksobj } from '../src/items';
import { paralyzeMonst } from '../src/mstate';
import { P, hasProp, setItimeout } from '../src/props';
import { putSaddleOnMon } from '../src/saddle';
import { mountSteed } from '../src/steed';
import { riding } from '../src/steedstate';
import { setUtrap } from '../src/trapstate';
import { setTerrain } from '../src/terrain';
import { addMon } from './helpers';
import { plainKit, render } from './itemHelpers';
import { mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'ht',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'ht:run',
      labelKey: 'ht',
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
const texts = (r: StepResult): string[] => textsOf(r.events);

type M = ReturnType<typeof mapSetup>;
function run(m: M, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(eng.step(m.state, { type: 'mod', action: 'ht:run' as DefId }));
}
const step = (m: M, a: PlayerAction): StepResult => eng.stepAll(m.state, a);
const act = (m: M, action: string, args?: Record<string, unknown>): string[] =>
  texts(
    step(m, { type: 'mod', action: action as DefId, ...(args ? { args: args as never } : {}) }),
  );
const answer = (m: M, value: unknown): string[] => {
  const p = m.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return texts(eng.stepAll(m.state, { type: 'answer', promptId: p.id, value: value as never }));
};
const hero = (s: GameState): Entity => getPlayer(s);
const ent = (s: GameState, id: EntityId): Entity | undefined => s.entities[String(id)];
const heroXY = (m: M): string => `${hero(m.state).c.pos!.x},${hero(m.state).c.pos!.y}`;
const posOf = (m: M, id: EntityId): string => {
  const p = ent(m.state, id)?.c.pos;
  return p ? `${p.x},${p.y}` : 'none';
};

/** A long lit room; the hero at (5, 2). */
const ROOM = [
  '-------------------',
  '|.................|',
  '|....@............|',
  '|.................|',
  '-------------------',
];

function make(seed: number, rows = ROOM): M {
  const m = mapSetup(rows, { seed });
  plainKit(m.state);
  const h = hero(m.state);
  h.c.hp = { cur: 500, max: 500 };
  Object.assign(h.c.attributes!, { str: 16, dex: 14, con: 16 });
  for (const e of Object.values(m.state.entities))
    if (e?.c.item?.carriedBy === m.state.playerId && e.c.item.equipped) e.c.item.equipped = null;
  return m;
}

/** A pinned (paralyzed) hostile monster of kind `def` with `hp` hit points at (x, y). */
function mon(m: M, def: string, x: number, y: number, hp = 200): EntityId {
  const id = addMon(m.state, def, x, y);
  const e = ent(m.state, id)!;
  e.c.hp = { cur: hp, max: hp };
  run(m, (ctx) => paralyzeMonst(ctx, id, 1000));
  return id;
}

/** An item of kind `def` in her pack (uncursed, +0), optionally wielded. */
function carry(m: M, def: string, wield = false): EntityId {
  let id = 0;
  run(m, (ctx) => {
    id = mksobj(ctx, ctx.defs.object(def as DefId), { init: false, carriedBy: ctx.state.playerId });
  });
  const it = ent(m.state, id)!.c.item!;
  it.buc = 'uncursed';
  it.spe = 0;
  if (wield) it.equipped = 'weapon';
  return id;
}

const CLAW: AttackDef = { at: 'weapon', ad: 'phys', n: 2, d: 8 };

/** The hill giant at (4, 2) west of her hits her: knockback's roll, hit flags as a hit. */
function giantHits(m: M, giant: EntityId): { msgs: string[]; did: boolean } {
  let did = false;
  const msgs = run(m, (ctx) => {
    did = mhitmKnockback(ctx, giant, ctx.state.playerId, CLAW, { v: M_ATTK.HIT }, false);
  });
  return { msgs, did };
}

describe('knockback', () => {
  test('a hill giant knocks her back one or two squares, sometimes stunning her', () => {
    let knocked = 0;
    let stunned = 0;
    let missed = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const m = make(seed);
      const giant = mon(m, 'nh:hill_giant', 4, 2);
      const { msgs, did } = giantHits(m, giant);
      if (!did) {
        missed++;
        expect(heroXY(m)).toBe('5,2');
        continue;
      }
      knocked++;
      expect(
        msgs.some((t) =>
          /^The hill giant knocks you backward with a (forceful|powerful) (blow|strike)!$/.test(t),
        ),
      ).toBe(true);
      expect(['6,2', '7,2']).toContain(heroXY(m));
      expect(hero(m.state).c.helpless?.reasonKey).toBe('helpless.hurtling');
      if (hasProp(hero(m.state), P.STUNNED)) stunned++;
    }
    expect(knocked).toBeGreaterThan(0);
    expect(missed).toBeGreaterThan(knocked); // 1 time in 6
    expect(stunned).toBeGreaterThan(0);
    expect(stunned).toBeLessThan(knocked);
  });

  test('a small blow, a non-physical attack or a missed one never knocks her back', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const m = make(seed);
      const gnome = mon(m, 'nh:gnome_lord', 4, 2);
      const giant = mon(m, 'nh:hill_giant', 5, 1);
      run(m, (ctx) => {
        const pid = ctx.state.playerId;
        expect(mhitmKnockback(ctx, gnome, pid, CLAW, { v: M_ATTK.HIT }, false)).toBe(false);
        const bite: AttackDef = { at: 'bite', ad: 'phys', n: 1, d: 4 };
        expect(mhitmKnockback(ctx, giant, pid, bite, { v: M_ATTK.HIT }, false)).toBe(false);
        expect(mhitmKnockback(ctx, giant, pid, CLAW, { v: M_ATTK.MISS }, false)).toBe(false);
      });
      expect(heroXY(m)).toBe('5,2');
    }
  });

  test('carrying a loadstone she does not budge', () => {
    let budged = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const m = make(seed);
      carry(m, 'nh:loadstone');
      const giant = mon(m, 'nh:hill_giant', 4, 2);
      const { msgs } = giantHits(m, giant);
      expect(heroXY(m)).toBe('5,2');
      if (msgs.includes("You don't budge.")) budged++;
    }
    expect(budged).toBeGreaterThan(0);
  });

  test('riding, she is knocked out of the saddle; a cursed saddle sends the steed back too', () => {
    let thrown = 0;
    let carried = 0;
    for (let seed = 1; seed <= 80 && !(thrown && carried); seed++) {
      for (const cursed of [false, true]) {
        const m = make(seed);
        const pony = addMon(m.state, 'nh:pony', 6, 2, { peaceful: true });
        const pe = ent(m.state, pony)!;
        pe.c.hp = { cur: 40, max: 40 };
        run(m, (ctx) => {
          initedog(ctx, pony, true);
          putSaddleOnMon(ctx, null, pony);
        });
        pe.c.monster!.tame = 20;
        for (const e of Object.values(m.state.entities))
          if (e?.def === 'nh:saddle' && e.c.item) e.c.item.buc = cursed ? 'cursed' : 'uncursed';
        run(m, (ctx) => void mountSteed(ctx, ent(m.state, pony)!, true));
        expect(riding(m.state)).toBe(true);
        const at = heroXY(m); // (6, 2)
        const giant = mon(m, 'nh:hill_giant', 5, 2);
        const { msgs, did } = giantHits(m, giant);
        if (!did) continue;
        if (!cursed) {
          thrown++;
          expect(msgs).toContain(
            msgs.find((t) => /^The hill giant knocks you out of your saddle with a /.test(t)),
          );
          expect(msgs).toContain('You fall off of the saddled pony!');
          expect(riding(m.state)).toBe(false);
          // she lands east of the pony (the knock's direction first)
          expect(heroXY(m)).toBe('7,2');
        } else {
          carried++;
          expect(
            msgs.some((t) => /^The hill giant knocks you and your pony backward /.test(t)),
          ).toBe(true);
          expect(riding(m.state)).toBe(true);
          expect(heroXY(m)).not.toBe(at);
        }
      }
    }
    expect(thrown).toBeGreaterThan(0);
    expect(carried).toBeGreaterThan(0);
  });

  test('her mace knocks a newt back, never a jackal (not two sizes smaller)', () => {
    let knocked = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const m = make(seed);
      carry(m, 'nh:mace', true);
      hero(m.state).c.experience!.level = 30; // she hits
      const newt = mon(m, 'nh:newt', 6, 2);
      const jackal = mon(m, 'nh:jackal', 5, 3);
      const msgs = run(m, (ctx) => {
        heroAttack(ctx, newt);
        heroAttack(ctx, jackal);
      });
      expect(posOf(m, jackal)).toBe('5,3');
      if (msgs.some((t) => /^You knock the newt backward with a /.test(t))) {
        knocked++;
        expect(['7,2', '8,2']).toContain(posOf(m, newt));
      } else expect(posOf(m, newt)).toBe('6,2');
    }
    expect(knocked).toBeGreaterThan(0);
  });

  test('a giant knocks a gnome back into another monster: it stops there', () => {
    let bumped = false;
    for (let seed = 1; seed <= 80 && !bumped; seed++) {
      const m = make(seed);
      const giant = mon(m, 'nh:hill_giant', 8, 1);
      const gnome = mon(m, 'nh:gnome', 9, 1);
      mon(m, 'nh:jackal', 10, 1);
      let did = false;
      const msgs = run(m, (ctx) => {
        did = mhitmKnockback(ctx, giant, gnome, CLAW, { v: M_ATTK.MISS }, false);
      });
      if (!did) continue;
      bumped = true;
      expect(msgs.some((t) => /^The hill giant knocks the gnome back with a /.test(t))).toBe(true);
      expect(msgs).toContain('The gnome bumps into a jackal.');
      expect(posOf(m, gnome)).toBe('9,1');
    }
    expect(bumped).toBe(true);
  });
});

describe('hurtle()', () => {
  test('she flies until a wall stops her ("Ouch!") and is helpless for the flight', () => {
    const m = make(1);
    const hp0 = hero(m.state).c.hp!.cur;
    const msgs = run(m, (ctx) => hurtle(ctx, -1, 0, 8, true));
    expect(msgs[0]).toBe('You hurtle in the opposite direction.');
    expect(msgs).toContain('Ouch!');
    expect(heroXY(m)).toBe('1,2');
    expect(hero(m.state).c.hp!.cur).toBeLessThan(hp0);
    expect(hero(m.state).c.helpless?.reasonKey).toBe('helpless.hurtling');
  });

  test('a monster in the way stops her: "You bump into the jackal."', () => {
    const m = make(1);
    const jackal = mon(m, 'nh:jackal', 9, 2);
    const msgs = run(m, (ctx) => hurtle(ctx, 1, 0, 6, false));
    expect(msgs).toContain('You bump into a jackal.');
    expect(heroXY(m)).toBe('8,2');
    expect(posOf(m, jackal)).toBe('9,2');
  });

  test('held in a web she is anchored; floating over water she says so once', () => {
    const m = make(1);
    run(m, (ctx) => setUtrap(ctx, 5, 'web'));
    expect(run(m, (ctx) => hurtle(ctx, 1, 0, 3, true))).toEqual(['You are anchored by the web.']);
    expect(heroXY(m)).toBe('5,2');

    const w = make(1);
    for (const x of [6, 7, 8]) setTerrain(w.level, x, 2, T.pool);
    setItimeout(w.state, hero(w.state), P.LEVITATION, 50);
    const msgs = run(w, (ctx) => hurtle(ctx, 1, 0, 3, false));
    expect(msgs.filter((t) => t === 'You move over a pool.')).toHaveLength(1);
    expect(heroXY(w)).toBe('8,2');
  });

  test('not floating, she falls into the water on her way', () => {
    const m = make(1);
    setTerrain(m.level, 7, 2, T.pool);
    const msgs = run(m, (ctx) => hurtle(ctx, 1, 0, 4, false));
    expect(msgs.some((t) => /water/.test(t))).toBe(true);
    expect(heroXY(m)).not.toBe('9,2');
  });
});

describe('kicking and throwing while levitating', () => {
  test('kicking a boulder while levitating hurtles her back through the doorway behind her', () => {
    const m = make(1);
    setTerrain(m.level, 4, 2, T.door_open_v); // something to brace against
    setItimeout(m.state, hero(m.state), P.LEVITATION, 50);
    run(m, (ctx) => {
      mksobj(ctx, ctx.defs.object('nh:boulder' as DefId), {
        init: false,
        at: { level: 'dlvl1', x: 6, y: 2 },
      });
    });
    act(m, 'nh:kick');
    const msgs = answer(m, 'e');
    expect(msgs).toContain('Ouch!  That hurts!');
    expect(msgs).toContain('You hurtle in the opposite direction.');
    // rn1(2, 4) squares west: through the doorway, stopped by the west wall
    expect(heroXY(m)).toBe('1,2');
  });

  test('throwing while levitating pushes her the other way, farther for a heavier object', () => {
    const m = make(1);
    setItimeout(m.state, hero(m.state), P.LEVITATION, 50);
    const dagger = carry(m, 'nh:dagger');
    act(m, 'nh:throw', { item: dagger });
    // a light dagger: urange 8 - range 8 leaves her one square of reaction
    expect(answer(m, 'e')).toContain('You float in the opposite direction.');
    expect(heroXY(m)).toBe('4,2');
    // a two-handed sword (weight 150: range 8 - 3 = 5) pushes her 3 squares back
    const chain = carry(m, 'nh:two_handed_sword');
    act(m, 'nh:throw', { item: chain });
    expect(answer(m, 'e')).toContain('You hurtle in the opposite direction.');
    expect(heroXY(m)).toBe('1,2');
  });
});
