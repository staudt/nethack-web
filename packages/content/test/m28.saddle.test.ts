// m28 step 3: saddles. Applying one (use_saddle(): the chance, every refusal), "saddled" in names,
// the offers (Saddle, Remove the saddle), taking it off (loot_mon()), a steed changing shape
// (mon_break_armor()'s saddle, poly_steed()), the wand of opening, remove curse and prayer on
// the steed's cursed saddle, and wizard genesis "saddled". Outcomes are asserted: chances are
// driven past 100 or below 0, or seeds searched.
// ref: src/steed.c use_saddle(), put_saddle_on_mon(), poly_steed(); src/do_name.c x_monnam(),
// y_monnam(); src/pickup.c loot_mon(); src/worn.c mon_break_armor(); src/zap.c bhitm();
// src/read.c seffect_remove_curse(); src/pray.c in_trouble(), fix_worst_trouble()
import {
  createEngine,
  getPlayer,
  inventoryOf,
  itemsAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type Mod,
  type PlayerAction,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { mksobj, wornSaddle } from '../src/items';
import { putSaddleOnMon, canSaddle } from '../src/saddle';
import { saddleChance } from '../src/saddling';
import { riding, steedState, uSteed, withSteedAt } from '../src/steedstate';
import { flying } from '../src/trapstate';
import { P, setIntrinsic, setItimeout } from '../src/props';
import { christenMonst } from '../src/mname';
import { monNam, yMonnam } from '../src/perception';
import { setUinwater } from '../src/uwater';
import { setEmin } from '../src/emin';
import { newcham } from '../src/newcham';
import { bhitm } from '../src/zap';
import { removeCurse } from '../src/read';
import { inTrouble } from '../src/pray';
import { setU } from '../src/luck';
import { createParticular, parseGenesis } from '../src/wizard/genesis';
import { addMon, playAs } from './helpers';
import { plainKit, render } from './itemHelpers';
import { mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'st',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'st:run',
      labelKey: 'st',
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
const ROOM = ['---------', '|.......|', '|...@...|', '|.......|', '---------'];

/** Runs `fn` with a real Ctx; the rendered messages. */
function run(m: M, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(eng.step(m.state, { type: 'mod', action: 'st:run' as DefId }));
}
const step = (m: M, a: PlayerAction): StepResult => eng.stepAll(m.state, a);
const hero = (m: M): Entity => getPlayer(m.state);
const ent = (m: M, id: EntityId): Entity => m.state.entities[String(id)]!;
const answer = (m: M, value: unknown): StepResult => {
  const p = m.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return eng.stepAll(m.state, { type: 'answer', promptId: p.id, value: value as never });
};
const offers = (m: M, x: number, y: number) =>
  eng.query(m.state).actionsFor({ kind: 'cell', pos: { x, y } });
const name = (m: M, fn: (ctx: Ctx) => string): string => {
  let out = '';
  run(m, (ctx) => {
    out = render({ key: 'steed.mount', params: { mon: fn(ctx) } });
  });
  return out;
};

/** A Knight (experience level 20) in a lit room, at (4, 2). */
function make(seed = 1, role: 'knight' | 'valkyrie' = 'knight', level = 20): M {
  const m = mapSetup(ROOM, { seed });
  plainKit(m.state);
  playAs(m.state, role);
  const h = hero(m);
  h.c.hp = { cur: 500, max: 500 };
  h.c.experience!.level = level;
  return m;
}

/** A monster at (x, y) that does not move; tame unless `wild`. */
function mon(m: M, def = 'nh:pony', x = 5, y = 2, wild = false): EntityId {
  const id = addMon(m.state, def, x, y, { peaceful: !wild });
  const e = ent(m, id);
  if (!wild) e.c.monster!.tame = 10;
  e.c.monster!.level = 3;
  e.c.hp = { cur: 40, max: 40 };
  e.c.actor!.speed = 0;
  return id;
}

/** A saddle in her pack (fully identified). */
function give(m: M, buc: 'blessed' | 'uncursed' | 'cursed' = 'uncursed'): EntityId {
  let id = 0;
  run(m, (ctx) => {
    id = mksobj(ctx, ctx.defs.object('nh:saddle'), { init: false, carriedBy: ctx.state.playerId });
    const it = ctx.state.entities[String(id)]!.c.item!;
    it.buc = buc;
    it.known = { buc: true, spe: true };
  });
  return id;
}

const applySaddle = (m: M, saddle: EntityId, dir: string): string[] => {
  const r = step(m, { type: 'mod', action: 'nh:apply' as DefId, args: { item: saddle } });
  expect(m.state.pendingPrompt?.prompt.key).toBe('zap.direction');
  return [...texts(r), ...texts(answer(m, dir))];
};

/** The saddled pony east of her, mounted. */
function mounted(m: M, def = 'nh:pony'): EntityId {
  const id = mon(m, def);
  run(m, (ctx) => putSaddleOnMon(ctx, null, id));
  step(m, { type: 'mod', action: 'nh:ride' as DefId, args: { dir: 'e' } });
  expect(steedState(m.state)?.id).toBe(id);
  return id;
}

/** P_SKILL(P_RIDING) (`modData.nh.skills`). */
const setRiding = (m: M, lv: number): void => {
  (m.state.modData['nh'] as { skills: Record<string, number> }).skills['riding'] = lv;
};

const carried = (m: M, id: EntityId): boolean => ent(m, id).c.item?.carriedBy === m.state.playerId;

describe('the chance', () => {
  test("Dex + Cha/2 + 2 x tameness, level x 20 tame, the Knight's +20, the riding skill", () => {
    const m = make(1, 'knight', 5);
    const a = hero(m).c.attributes!;
    a.dex = 14;
    a.cha = 11;
    const id = mon(m);
    const s = give(m);
    const chance = (): number => {
      let c = 0;
      run(m, (ctx) => {
        c = saddleChance(ctx, ent(m, id), ent(m, s));
      });
      return c;
    };
    // 14 + 5 + 20 + 5 * 20 + 20 (Knight) + 0 (Basic)
    const base = 14 + 5 + 20 + 100 + 20;
    setRiding(m, 2);
    expect(chance()).toBe(base);
    setRiding(m, 1);
    expect(chance()).toBe(base - 20); // unskilled
    setRiding(m, 0);
    expect(chance()).toBe(base - 20); // restricted
    setRiding(m, 3);
    expect(chance()).toBe(base + 15);
    setRiding(m, 4);
    expect(chance()).toBe(base + 30);
    setRiding(m, 2);
    // confused, fumbling or slippery: -20
    setItimeout(m.state, hero(m), P.CONFUSION, 20);
    expect(chance()).toBe(base - 20);
    setItimeout(m.state, hero(m), P.CONFUSION, 0);
    // cursed: -50
    ent(m, s).c.item!.buc = 'cursed';
    expect(chance()).toBe(base - 50);
    ent(m, s).c.item!.buc = 'uncursed';
    // untamed: level x 5, less 10 x its level
    delete ent(m, id).c.monster!.tame;
    expect(chance()).toBe(14 + 5 + 5 * 5 - 30 + 20);
  });

  test('a Valkyrie without the Knight bonus; gloves that look like riding gloves +10', () => {
    const m = make(1, 'valkyrie', 1);
    const a = hero(m).c.attributes!;
    a.dex = 10;
    a.cha = 10;
    const id = mon(m);
    const s = give(m);
    setRiding(m, 1);
    let gl = 0;
    run(m, (ctx) => {
      const look = (Object.keys(ctx.state.appearances) as DefId[]).find(
        (k) => ctx.state.appearances[k] === 'nh:riding_gloves',
      )!;
      gl = mksobj(ctx, ctx.defs.object(look), { init: false, carriedBy: ctx.state.playerId });
    });
    const chance = (): number => {
      let c = 0;
      run(m, (ctx) => {
        c = saddleChance(ctx, ent(m, id), ent(m, s));
      });
      return c;
    };
    const base = 10 + 5 + 20 + 20 - 20; // unskilled
    expect(chance()).toBe(base);
    ent(m, gl).c.item!.equipped = 'gloves';
    expect(chance()).toBe(base + 10);
  });
});

describe('applying a saddle', () => {
  test('a tame pony: "You put the saddle on the pony."; then it is "the saddled pony"', () => {
    const m = make();
    const id = mon(m);
    const s = give(m);
    const turn = m.state.turn;
    expect(applySaddle(m, s, 'e')).toEqual(['You put the saddle on the pony.']);
    expect(wornSaddle(m.state, id)?.id).toBe(s);
    expect(carried(m, s)).toBe(false);
    expect(m.state.turn).toBe(turn + 1);
    expect(name(m, (ctx) => monNam(ctx, ent(m, id)))).toBe('You mount the saddled pony.');
    // and she can ride it
    const r = step(m, { type: 'mod', action: 'nh:ride' as DefId, args: { dir: 'e' } });
    expect(texts(r)).toEqual(['You mount the saddled pony.']);
  });

  test('a wild horse with a cursed saddle always resists (chance below 0)', () => {
    const m = make(1, 'valkyrie', 1);
    const id = mon(m, 'nh:horse', 5, 2, true);
    ent(m, id).c.monster!.level = 7;
    const s = give(m, 'cursed');
    expect(applySaddle(m, s, 'e')).toEqual(['The horse resists!']);
    expect(wornSaddle(m.state, id)).toBe(null);
    expect(carried(m, s)).toBe(true);
  });

  test('the chance over seeds: some put it on, some resist', () => {
    let on = 0;
    let off = 0;
    // (up to 60 seeds: none of 1..30 put it on after m31 step 4's draw)
    for (let seed = 1; seed <= 60 && (on === 0 || off === 0); seed++) {
      const m = make(seed, 'valkyrie', 1);
      const a = hero(m).c.attributes!;
      a.dex = 10;
      a.cha = 10;
      // 10 + 5 + 5 x 1 - 10 x 3 + (-20 unskilled) < 0: level 9 gives 10 + 5 + 45 - 30 - 20 = 10
      hero(m).c.experience!.level = 9;
      setRiding(m, 1);
      mon(m, 'nh:horse', 5, 2, true);
      const s = give(m);
      const t = applySaddle(m, s, 'e');
      if (t[0] === 'You put the saddle on the horse.') on++;
      else if (t[0] === 'The horse resists!') off++;
    }
    expect(on).toBeGreaterThan(0);
    expect(off).toBeGreaterThan(0);
  });

  test('the refusals', () => {
    const m = make();
    const s = give(m);
    // herself: no time
    let turn = m.state.turn;
    expect(applySaddle(m, s, 'self')).toEqual(['Saddle yourself?  Very funny...']);
    expect(m.state.turn).toBe(turn);
    // nobody there: a turn
    turn = m.state.turn;
    expect(applySaddle(m, s, 'w')).toEqual(['I see nobody there.']);
    expect(m.state.turn).toBe(turn + 1);
    // already saddled
    const p = mon(m);
    run(m, (ctx) => putSaddleOnMon(ctx, null, p));
    expect(applySaddle(m, s, 'e')).toEqual(["The saddled pony doesn't need another one."]);
    // a creature that cannot wear one
    mon(m, 'nh:jackal', 3, 2);
    expect(applySaddle(m, s, 'w')).toEqual(["You can't saddle such a creature."]);
    // a minion would mind
    const angel = mon(m, 'nh:horse', 4, 1);
    run(m, (ctx) => setEmin(ctx, angel, { minAlign: 0, renegade: false }));
    expect(applySaddle(m, s, 'n')).toEqual(['I think the horse of Brigit would mind.']);
    // an amorous demon
    mon(m, 'nh:incubus', 4, 3);
    expect(applySaddle(m, s, 's')[0]).toBe('Shame on you!');
    expect(carried(m, s)).toBe(true);
  });

  test('swallowed or under water: "Never mind."', () => {
    const m = make();
    const s = give(m);
    mon(m);
    setUinwater({ state: m.state }, true);
    const r = step(m, { type: 'mod', action: 'nh:apply' as DefId, args: { item: s } });
    expect(texts(r)).toEqual(['Never mind.']);
    expect(m.state.pendingPrompt).toBeFalsy();
  });

  test('a cockatrice bare-handed: "attempting to saddle a cockatrice"', () => {
    const m = make();
    const s = give(m);
    mon(m, 'nh:cockatrice');
    const t = applySaddle(m, s, 'e');
    expect(t.slice(0, 2)).toEqual(['You touch the cockatrice.', 'You turn to stone...']);
    expect(render(m.state.gameOver?.killer ?? '')).toBe('attempting to saddle a cockatrice');
  });
});

describe('the offers', () => {
  test('"Saddle the horse" next to a monster she sees while she carries a saddle', () => {
    const m = make();
    const id = mon(m, 'nh:horse');
    const label = () =>
      offers(m, 5, 2).find((o) => o.action.type === 'mod' && o.action.action === 'nh:put_saddle');
    expect(label()).toBeUndefined();
    give(m);
    const o = label();
    expect(render({ key: o!.labelKey, params: o!.params! })).toBe('Saddle the horse');
    expect(texts(step(m, o!.action))).toEqual(['You put the saddle on the horse.']);
    expect(wornSaddle(m.state, id)).not.toBe(null);
    expect(label()).toBeUndefined(); // it wears one now
  });

  test('"Remove the saddle": "You take the saddle off of the pony."; cursed it is stuck', () => {
    const m = make();
    const id = mon(m);
    run(m, (ctx) => putSaddleOnMon(ctx, null, id));
    const rm = () =>
      offers(m, 5, 2).find((o) => o.action.type === 'mod' && o.action.action === 'nh:unsaddle');
    const o = rm()!;
    expect(render({ key: o.labelKey, params: o.params ?? {} })).toBe('Remove the saddle');
    const saddle = wornSaddle(m.state, id)!;
    saddle.c.item!.buc = 'cursed';
    let turn = m.state.turn;
    expect(texts(step(m, o.action))).toEqual([
      "You can't.  The saddle seems to be stuck to the pony.",
    ]);
    expect(m.state.turn).toBe(turn + 1);
    expect(wornSaddle(m.state, id)?.id).toBe(saddle.id);
    saddle.c.item!.buc = 'uncursed';
    turn = m.state.turn;
    expect(texts(step(m, rm()!.action))).toEqual([
      'You take the saddle off of the pony.',
      'e - an uncursed saddle.',
    ]);
    expect(m.state.turn).toBe(turn + 1);
    expect(wornSaddle(m.state, id)).toBe(null);
    expect(carried(m, saddle.id)).toBe(true);
    expect(rm()).toBeUndefined();
  });

  test('no "Remove the saddle" for her steed', () => {
    const m = make();
    mounted(m);
    for (const [x, y] of [
      [3, 2],
      [5, 2],
      [4, 1],
    ] as const)
      expect(
        offers(m, x, y).some((o) => o.action.type === 'mod' && o.action.action === 'nh:unsaddle'),
      ).toBe(false);
  });
});

describe('"saddled" in names', () => {
  test('the saddled pony; your saddled pony; your pony when she rides it; Dobbin; blind', () => {
    const m = make();
    const id = mon(m);
    run(m, (ctx) => putSaddleOnMon(ctx, null, id));
    const p = () => ent(m, id);
    expect(name(m, (ctx) => monNam(ctx, p()))).toBe('You mount the saddled pony.');
    expect(name(m, (ctx) => yMonnam(ctx, p()))).toBe('You mount your saddled pony.');
    run(m, (ctx) => christenMonst(ctx, id, 'Dobbin'));
    expect(name(m, (ctx) => monNam(ctx, p()))).toBe('You mount Dobbin.');
    run(m, (ctx) => christenMonst(ctx, id, null));
    setIntrinsic(hero(m), P.TELEPAT, true);
    setItimeout(m.state, hero(m), P.BLINDED, 20);
    expect(name(m, (ctx) => monNam(ctx, p()))).toBe('You mount the pony.');
    setItimeout(m.state, hero(m), P.BLINDED, 0);
    step(m, { type: 'mod', action: 'nh:ride' as DefId, args: { dir: 'e' } });
    expect(riding(m.state)).toBe(true);
    expect(name(m, (ctx) => yMonnam(ctx, p()))).toBe('You mount your pony.');
    expect(name(m, (ctx) => monNam(ctx, p()))).toBe('You mount the saddled pony.');
  });
});

describe('a steed changing shape', () => {
  test('into a form that cannot wear a saddle: she falls off and the saddle falls off', () => {
    const m = make();
    const id = mounted(m);
    const at = { ...hero(m).c.pos! };
    const saddle = wornSaddle(m.state, id)!;
    const t = run(m, (ctx) =>
      withSteedAt(ctx, () => void newcham(ctx, ent(m, id), ctx.defs.monster('nh:jackal'))),
    );
    expect(t).toContain('You fall off of the saddled jackal!');
    expect(t).toContain("The jackal's saddle falls off.");
    expect(riding(m.state)).toBe(false);
    expect(wornSaddle(m.state, id)).toBe(null);
    const sp = saddle.c.pos!;
    expect([sp.x, sp.y]).toEqual([at.x, at.y]); // where the jackal stands
    expect(ent(m, id).c.pos).toMatchObject({ x: at.x, y: at.y });
    expect(hero(m).c.pos).not.toMatchObject({ x: at.x, y: at.y });
  });

  test('into a horse she can still ride: "You adjust yourself in the saddle on your new horse."', () => {
    const m = make();
    const id = mounted(m);
    const t = run(m, (ctx) =>
      withSteedAt(ctx, () => void newcham(ctx, ent(m, id), ctx.defs.monster('nh:horse'))),
    );
    expect(t).toContain('You adjust yourself in the saddle on your new horse.');
    expect(uSteed(m.state)?.id).toBe(id);
    expect(ent(m, id).c.pos).toBeUndefined();
    expect(flying({ state: m.state })).toBe(false);
  });

  test('into a ki-rin: she flies with it (the steed bits are learned anew)', () => {
    const m = make();
    const id = mounted(m);
    expect(canSaddle(eng.registry.monster('nh:ki_rin' as DefId))).toBe(true);
    run(m, (ctx) =>
      withSteedAt(ctx, () => void newcham(ctx, ent(m, id), ctx.defs.monster('nh:ki_rin'))),
    );
    expect(uSteed(m.state)?.id).toBe(id);
    expect(flying({ state: m.state })).toBe(true);
  });
});

describe('the wand of opening, remove curse and prayer', () => {
  test('the wand of opening: "The saddled pony\'s saddle falls to the floor."', () => {
    const m = make();
    const id = mon(m);
    run(m, (ctx) => putSaddleOnMon(ctx, null, id));
    const t = run(m, (ctx) => {
      const w = mksobj(ctx, ctx.defs.object('nh:wand_of_opening'), { init: false });
      bhitm(
        ctx,
        ent(m, id),
        { kind: 'wand', item: ctx.state.entities[String(w)]! },
        { x: 5, y: 2 },
      );
    });
    expect(t).toContain("The saddled pony's saddle falls to the floor.");
    expect(wornSaddle(m.state, id)).toBe(null);
    expect(
      itemsAt(eng.registry, m.state, m.level.id, 5, 2).some((o) => o.def === 'nh:saddle'),
    ).toBe(true);
  });

  test('remove curse on the steed\'s cursed saddle: "Your pony\'s saddle glows amber."', () => {
    const m = make();
    const id = mounted(m);
    const saddle = wornSaddle(m.state, id)!;
    saddle.c.item!.buc = 'cursed';
    const t = run(m, (ctx) => void removeCurse(ctx, 'uncursed', false, null));
    expect(t).toContain("Your pony's saddle glows amber.");
    expect(saddle.c.item!.buc).toBe('uncursed');
  });

  test('a cursed saddle under her is a minor trouble a prayer fixes', () => {
    let fixed = false;
    for (let seed = 1; seed <= 40 && !fixed; seed++) {
      const m = make(seed);
      const id = mounted(m);
      const saddle = wornSaddle(m.state, id)!;
      saddle.c.item!.buc = 'cursed';
      let trouble = 0;
      run(m, (ctx) => {
        setU(ctx, { ublesscnt: 0, alignRecord: 10, luck: 4 });
        trouble = inTrouble(ctx);
      });
      expect(trouble).toBe(-4); // TROUBLE_SADDLE
      const ask = eng.step(m.state, { type: 'mod', action: 'nh:pray' as DefId });
      const t = textsOf(
        eng.step(m.state, { type: 'answer', promptId: ask.prompt!.id, value: true }).events,
      );
      if (t.includes("Your pony's saddle softly glows amber.")) {
        fixed = true;
        expect(saddle.c.item!.buc).toBe('uncursed');
      }
    }
    expect(fixed).toBe(true);
  });
});

describe('wizard genesis', () => {
  test('"tame saddled pony" wears a saddle; "saddled jackal" cannot', () => {
    const m = make();
    run(m, (ctx) => {
      const spec = parseGenesis(ctx, 'saddled tame pony')!;
      expect(spec).toMatchObject({ saddled: true, tame: true, which: { id: 'nh:pony' } });
      createParticular(ctx, spec);
      const j = parseGenesis(ctx, 'saddled jackal')!;
      createParticular(ctx, j);
    });
    const pony = Object.values(m.state.entities).find((e) => e.def === 'nh:pony')!;
    expect(wornSaddle(m.state, pony.id)?.c.item?.known.buc).toBe(true);
    expect(pony.c.monster?.tame).toBeGreaterThan(0);
    const jackal = Object.values(m.state.entities).find((e) => e.def === 'nh:jackal')!;
    expect(inventoryOf(m.state, jackal.id).some((o) => o.def === 'nh:saddle')).toBe(false);
  });
});
