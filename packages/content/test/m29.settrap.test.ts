// m29 step 5: setting traps. Applying a beartrap or land mine ("Set") takes the moves Dexterity
// and Strength say, as an occupation a monster coming next to her interrupts and the same apply
// resumes; it is refused on stairs and on a trap; the trap is hers and seen, the object used up;
// a cursed land mine may go off under her; a monster caught in her trap may get angry; a squeaky
// board is repaired with a potion of oil. Outcomes on placed objects and pinned monsters; where a
// draw decides (the cursed roll, rnl(5), untrap_prob()) the test looks over seeds for both cases.
// ref: src/apply.c use_trap(), set_trap(), reset_trapset(); src/trap.c dotrap(), mintrap(),
// trapeffect_bear_trap(), trapeffect_landmine(), disarm_squeaky_board(); src/pager.c doidtrap()
import {
  createEngine,
  getPlayer,
  trapAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Mod,
  type PlayerAction,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { addToInventory, mksobj } from '../src/items';
import { POT_OIL } from '../src/dilute';
import { APPLY_ID } from '../src/apply';
import { SETTRAP_ID, trapsetOf } from '../src/settrap';
import { TRAP, dataOf, mintrap } from '../src/trap';
import { isMtrapped } from '../src/trapstate';
import { UNTRAP_ID } from '../src/untrap';
import { initedog } from '../src/dog';
import { putSaddleOnMon } from '../src/saddle';
import { mountSteed } from '../src/steed';
import { steedState } from '../src/steedstate';
import { addMon, playAs } from './helpers';
import { obj, plainKit, render } from './itemHelpers';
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
const engine = createEngine([vanillaMod, probeMod]);
const texts = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(engine.step(state, { type: 'mod', action: 'st:run' }).events);
}
const step = (state: GameState, a: PlayerAction): string[] => texts(engine.step(state, a).events);
const ent = (s: GameState, id: EntityId): Entity | undefined => s.entities[String(id)];

type M = ReturnType<typeof mapSetup>;
const ROOM = ['---------', '|.......|', '|...@...|', '|.......|', '---------'];
function make(rows = ROOM, seed = 1): M {
  const m = mapSetup(rows, { seed });
  plainKit(m.state);
  const h = getPlayer(m.state);
  h.c.hp = { cur: 500, max: 500 };
  h.c.attributes = { ...h.c.attributes!, dex: 18, str: 18 }; // 2 moves for either trap
  return m;
}
/** A carried object (made in a probe step, so with the step's ctx). */
function carry(m: M, def: string, buc: 'cursed' | 'uncursed' = 'uncursed'): EntityId {
  let id = 0;
  run(m.state, (ctx) => {
    id = mksobj(ctx, obj(def), { init: false });
    ctx.state.entities[String(id)]!.c.item!.buc = buc;
    addToInventory(ctx, ctx.state.playerId, id);
  });
  return id;
}
const apply = (m: M, id: EntityId): string[] =>
  step(m.state, { type: 'mod', action: APPLY_ID, args: { item: id } });
/** `continue` until the occupation ends; the messages and the number of moves. */
function finish(m: M): { out: string[]; moves: number } {
  const out: string[] = [];
  let moves = 0;
  while (m.state.occupation && moves < 20) {
    out.push(...step(m.state, { type: 'continue' }));
    moves++;
  }
  return { out, moves };
}
const heroAt = (m: M): { x: number; y: number } => {
  const p = getPlayer(m.state).c.pos!;
  return { x: p.x, y: p.y };
};

describe('setting a trap (use_trap(), set_trap())', () => {
  test('"Set" is offered on a carried beartrap and land mine, through #apply', () => {
    const m = make();
    for (const def of ['nh:beartrap', 'nh:land_mine']) {
      const id = carry(m, def);
      const offers = engine
        .query(m.state)
        .actionsFor({ kind: 'item', id })
        .filter((o) => o.action.type === 'mod' && o.action.action === APPLY_ID);
      expect(offers.map((o) => o.labelKey)).toEqual(['action.nh:apply.set']);
    }
  });

  test('a bear trap: begun, two more moves, finished; hers and seen, the object gone', () => {
    const m = make();
    const id = carry(m, 'nh:beartrap');
    const p = heroAt(m);
    expect(apply(m, id)).toEqual(['You begin setting your bear trap.']);
    expect(m.state.occupation?.action).toEqual({ type: 'mod', action: SETTRAP_ID });
    const { out, moves } = finish(m);
    // time_needed 2 at Dex 18 and Str 18: the apply's move, then two occupation moves
    expect(moves).toBe(2);
    expect(out).toContain('You finish arming the bear trap.');
    const t = trapAt(m.level, p.x, p.y);
    expect(t?.def).toBe(TRAP.bear);
    expect(t?.seen).toBe(true);
    expect(dataOf(t!).madeby_u).toBe(true);
    expect(ent(m.state, id)).toBeUndefined();
    expect(trapsetOf({ state: m.state })).toBeNull();
    // `^` tells it from another's
    expect(step(m.state, { type: 'mod', action: 'nh:idtrap', args: {} })).toEqual([
      'That is a bear trap set by you.',
    ]);
  });

  test('lower Dexterity and Strength and blindness take longer', () => {
    const m = make();
    const h = getPlayer(m.state);
    h.c.attributes = { ...h.c.attributes!, dex: 10, str: 10 };
    const id = carry(m, 'nh:beartrap');
    apply(m, id);
    // Dex 8..12: 4, Str 8..12: 2 more for a bear trap
    expect(finish(m).moves).toBe(6);
    const m2 = make();
    const mine = carry(m2, 'nh:land_mine');
    getPlayer(m2.state).c.attributes!.str = 3; // Strength counts only for a bear trap
    apply(m2, mine);
    expect(finish(m2).moves).toBe(2);
  });

  test('interrupted by a monster, then resumed; moving away starts over', () => {
    const m = make();
    const id = carry(m, 'nh:land_mine');
    const p = heroAt(m);
    apply(m, id);
    // a hostile jackal comes next to her (pinned: it does not move or attack)
    const jackal = addMon(m.state, 'nh:jackal', p.x + 1, p.y);
    ent(m.state, jackal)!.c.actor!.speed = 0;
    expect(step(m.state, { type: 'continue' })).toContain('You stop setting the trap.');
    expect(m.state.occupation).toBeNull();
    expect(trapAt(m.level, p.x, p.y)).toBeUndefined();
    expect(trapsetOf({ state: m.state })?.obj).toBe(id);
    delete m.state.entities[String(jackal)];
    expect(apply(m, id)).toEqual(['You resume setting your land mine.']);
    const { out } = finish(m);
    expect(out).toContain('You finish arming the land mine.');
    expect(trapAt(m.level, p.x, p.y)?.def).toBe(TRAP.landmine);

    const m2 = make();
    const id2 = carry(m2, 'nh:beartrap');
    apply(m2, id2);
    const j2 = addMon(m2.state, 'nh:jackal', p.x + 1, p.y - 1);
    ent(m2.state, j2)!.c.actor!.speed = 0;
    step(m2.state, { type: 'continue' });
    delete m2.state.entities[String(j2)];
    step(m2.state, { type: 'move', dir: 'w' });
    expect(trapsetOf({ state: m2.state })).toBeNull();
    step(m2.state, { type: 'move', dir: 'e' });
    expect(apply(m2, id2)).toEqual(['You begin setting your bear trap.']);
  });

  test('refused on the stairs and on a trap (a move taken, nothing set)', () => {
    const m = make(['-------', '|.....|', '|..@>.|', '|.....|', '-------']);
    const id = carry(m, 'nh:beartrap');
    step(m.state, { type: 'move', dir: 'e' });
    const turn = m.state.turn;
    expect(apply(m, id)).toEqual(["You can't set a trap on the stairs!"]);
    expect(m.state.turn).toBe(turn + 1);
    expect(m.state.occupation).toBeNull();
    step(m.state, { type: 'move', dir: 'e' });
    m.level.traps.push({ def: TRAP.rust, x: heroAt(m).x, y: heroAt(m).y, seen: false });
    expect(apply(m, id)).toEqual(["You can't set a trap here!"]);
    expect(ent(m.state, id)?.c.item?.carriedBy).toBe(m.state.playerId);
  });

  test('a cursed land mine goes off under her 4 times in 10 at Luck 0, else it is armed', () => {
    let blew = 0;
    let armed = 0;
    for (let seed = 1; seed <= 30 && (blew === 0 || armed === 0); seed++) {
      const m = make(ROOM, seed);
      const id = carry(m, 'nh:land_mine', 'cursed');
      const p = heroAt(m);
      apply(m, id);
      const { out } = finish(m);
      expect(ent(m.state, id)).toBeUndefined();
      const t = trapAt(m.level, p.x, p.y);
      if (out.includes('KAABLAMM!!!  You triggered your land mine!')) {
        blew++;
        // the mine became an ordinary pit that is not hers; she was hurt
        expect(t?.def).toBe(TRAP.pit);
        expect(dataOf(t!).madeby_u).toBeUndefined();
        expect(getPlayer(m.state).c.hp!.cur).toBeLessThan(500);
      } else if (out.includes('You escape your land mine.')) {
        // (the seen trap's escape: no FORCEBUNGLE on a cursed one)
        expect(t?.def).toBe(TRAP.landmine);
      } else {
        armed++;
        expect(t?.def).toBe(TRAP.landmine);
        expect(dataOf(t!).madeby_u).toBe(true);
      }
    }
    expect(blew).toBeGreaterThan(0);
    expect(armed).toBeGreaterThan(0);
  });
});

describe('an unskilled rider (use_trap() u.usteed)', () => {
  /** A Knight on a tame saddled pony (forced), her riding skill Unskilled. */
  function riding(seed: number): M {
    const m = make(ROOM, seed);
    playAs(m.state, 'knight');
    const p = heroAt(m);
    const id = addMon(m.state, 'nh:pony', p.x + 1, p.y, { peaceful: true });
    const e = ent(m.state, id)!;
    e.c.monster!.level = 3;
    e.c.hp = { cur: 40, max: 40 };
    run(m.state, (ctx) => {
      initedog(ctx, id, true);
      putSaddleOnMon(ctx, null, id);
    });
    e.c.monster!.tame = 20;
    run(m.state, (ctx) => void mountSteed(ctx, ent(m.state, id)!, true));
    expect(steedState(m.state)?.id).toBe(id);
    const nh = m.state.modData['nh'] as { skills?: Record<string, number> };
    nh.skills = { ...nh.skills, riding: 1 }; // P_UNSKILLED
    return m;
  }
  const answer = (m: M, value: unknown): string[] => {
    const pr = m.state.pendingPrompt?.prompt;
    if (!pr) throw new Error('no prompt');
    return step(m.state, { type: 'answer', promptId: pr.id, value: value as never });
  };

  test('asked first; no ends it; yes may drop a bear trap unarmed or go on', () => {
    const m = riding(1);
    const id = carry(m, 'nh:beartrap');
    expect(apply(m, id)).toEqual(["You aren't very skilled at reaching from the saddled pony."]);
    expect(m.state.pendingPrompt?.prompt.key).toBe('settrap.continue_q');
    expect(render({ key: 'settrap.continue_q', params: { trap: '@nh:bear_trap' } })).toBe(
      'Continue your attempt to set the bear trap?',
    );
    const turn = m.state.turn;
    expect(answer(m, false)).toEqual([]);
    expect(m.state.turn).toBe(turn + 1);
    expect(trapsetOf({ state: m.state })).toBeNull();
    let dropped = 0;
    let begun = 0;
    for (let seed = 1; seed <= 30 && (dropped === 0 || begun === 0); seed++) {
      const r = riding(seed);
      const t = carry(r, 'nh:beartrap');
      apply(r, t);
      const out = answer(r, true);
      if (out.includes('You drop the bear trap!')) {
        dropped++;
        expect(ent(r.state, t)?.c.item?.carriedBy).toBeNull();
        expect(r.state.occupation).toBeNull();
      } else {
        begun++;
        expect(out).toEqual(['You begin setting your bear trap.']);
        expect(r.state.occupation?.action).toEqual({ type: 'mod', action: SETTRAP_ID });
      }
    }
    expect(dropped).toBeGreaterThan(0);
    expect(begun).toBeGreaterThan(0);
  });
});

describe('her own traps', () => {
  test('a peaceful monster caught in her bear trap gets angry (rnl(5)), and the line says so', () => {
    let angry = 0;
    let calm = 0;
    for (let seed = 1; seed <= 40 && (angry === 0 || calm === 0); seed++) {
      const m = make(ROOM, seed);
      const p = heroAt(m);
      const orc = addMon(m.state, 'nh:hill_orc', p.x + 2, p.y, { peaceful: true });
      ent(m.state, orc)!.c.actor!.speed = 0;
      m.level.traps.push({
        def: TRAP.bear,
        x: p.x + 2,
        y: p.y,
        seen: true,
        data: { madeby_u: true },
      });
      const out = run(m.state, (ctx) => {
        mintrap(ctx, orc);
      });
      if (!isMtrapped({ state: m.state }, orc)) continue;
      expect(out).toContain('The hill orc is caught in your bear trap!');
      if (ent(m.state, orc)?.c.monster?.peaceful === false) angry++;
      else calm++;
    }
    expect(angry).toBeGreaterThan(0);
    expect(calm).toBeGreaterThan(0);
  });

  test('her own bear trap closing on her says so', () => {
    const m = make();
    const p = heroAt(m);
    m.level.traps.push({
      def: TRAP.bear,
      x: p.x + 1,
      y: p.y,
      seen: false,
      data: { madeby_u: true },
    });
    expect(step(m.state, { type: 'move', dir: 'e' })).toContain(
      'Your bear trap closes on your foot!',
    );
  });
});

describe('the squeaky board and a potion of oil (disarm_squeaky_board())', () => {
  const untrapEast = (m: M): string[] =>
    step(m.state, { type: 'mod', action: UNTRAP_ID, args: { dir: 'e' } });
  const answer = (m: M, value: unknown): string[] => {
    const pr = m.state.pendingPrompt?.prompt;
    if (!pr) throw new Error('no prompt');
    return texts(
      engine.stepAll(m.state, { type: 'answer', promptId: pr.id, value: value as never }).events,
    );
  };

  test('oil repairs it (over seeds: untrap_prob() 1 in 3), used up and identified', () => {
    let repaired = 0;
    for (let seed = 1; seed <= 30 && repaired === 0; seed++) {
      const m = make(ROOM, seed);
      const p = heroAt(m);
      const oil = carry(m, POT_OIL);
      m.level.traps.push({ def: TRAP.squeaky, x: p.x + 1, y: p.y, seen: true, data: { tnote: 0 } });
      expect(untrapEast(m)).toEqual([]);
      expect(m.state.pendingPrompt?.prompt.key).toBe('untrap.with_what');
      const exp = getPlayer(m.state).c.experience!.points;
      const out = answer(m, oil);
      if (!out.includes('You repair the squeaky board.')) continue;
      repaired++;
      expect(trapAt(m.level, p.x + 1, p.y)).toBeUndefined();
      expect(ent(m.state, oil)).toBeUndefined();
      expect(m.state.discovered).toContain(POT_OIL);
      expect(getPlayer(m.state).c.experience!.points).toBe(exp + 1);
    }
    expect(repaired).toBe(1);
  });

  test('another potion never repairs it', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const m = make(ROOM, seed);
      const p = heroAt(m);
      const water = carry(m, 'nh:potion_of_water' as DefId);
      m.level.traps.push({ def: TRAP.squeaky, x: p.x + 1, y: p.y, seen: true, data: { tnote: 0 } });
      untrapEast(m);
      expect(answer(m, water)).not.toContain('You repair the squeaky board.');
      expect(trapAt(m.level, p.x + 1, p.y)?.def).toBe(TRAP.squeaky);
      expect(ent(m.state, water)?.c.item?.carriedBy).toBe(m.state.playerId);
    }
  });
});
