// m28 step 1: mounting and dismounting. #ride with every refusal and the slip, the dismount
// reasons, the steed off the map (its id in modData.nh.steed), the hero drawn as her steed, the
// "Ride" status, the offers (Ride, Dismount, wiz:ride), the steed dying or turning feral under
// her, and the steed along on level changes. Outcomes are asserted; rolls are searched or forced.
// ref: src/steed.c doride(), mount_steed(), dismount_steed(), landing_spot(), maybewakesteed();
// src/dog.c keepdogs(), wary_dog(); src/mon.c m_detach(); include/display.h display_self()
import {
  createEngine,
  getPlayer,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameEvent,
  type Mod,
  buildSnapshot,
  cellIndex,
  getLevel,
  inventoryOf,
  type PlayerAction,
  type StepResult,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { vanillaMod } from '../src/index';
import { wizardMod } from '../src/wizard';
import { edogOf, initedog, meating, setMeating } from '../src/dog';
import { dismountSteed, isSteed, riding, steedState, uSteed } from '../src/steedstate';
import { mountSteed } from '../src/steed';
import { P, hasProp, setIntrinsic, setItimeout, timeoutLeft } from '../src/props';
import { addToInventory, mksobj, setWornSaddle, wornSaddle } from '../src/items';
import { christenMonst } from '../src/mname';
import { setLevAtWill, setMtrapped, setUtrap } from '../src/trapstate';
import { setUinwater } from '../src/uwater';
import { setLeash, mleashed } from '../src/leashstate';
import { setUndetected } from '../src/hidestate';
import { setMinvis } from '../src/invis';
import { monsterDied, mondead } from '../src/mondeath';
import { setGenocided } from '../src/vanquished';
import { killGenocidedMonsters } from '../src/genocide';
import { woundedLegSides, BOTH_SIDES } from '../src/legs';
import { uState } from '../src/luck';
import { T } from '../src/terrain';
import { safeTeleds } from '../src/trap';
import { addMon, playAs } from './helpers';
import { obj, plainKit, quiet, render } from './itemHelpers';
import { mapSetup } from './maps';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'rt',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'rt:run',
      labelKey: 'rt',
      handles: 'mod',
      offer: () => [],
      perform(ctx) {
        probe.fn(ctx);
        return 0;
      },
    });
  },
};
const eng = createEngine([vanillaMod, wizardMod, probeMod]);
/** Without wizard mode, whose "Die?" keeps her alive. */
const vanilla = createEngine([vanillaMod, probeMod]);
const textsOf = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));
const texts = (r: StepResult): string[] => textsOf(r.events);

type M = ReturnType<typeof mapSetup>;
const ROOM = ['---------', '|.......|', '|...@...|', '|.......|', '---------'];

/** Runs `fn` with a real Ctx; the rendered messages. */
function run(m: M, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(eng.step(m.state, { type: 'mod', action: 'rt:run' as DefId }));
}
const step = (m: M, a: PlayerAction): StepResult => eng.stepAll(m.state, a);
const ride = (m: M, dir?: string, e = eng): StepResult =>
  e.stepAll(m.state, {
    type: 'mod',
    action: 'nh:ride' as DefId,
    ...(dir ? { args: { dir } } : {}),
  });
const hero = (m: M): Entity => getPlayer(m.state);
const at = (m: M) => ({ x: hero(m).c.pos!.x, y: hero(m).c.pos!.y });
const ent = (m: M, id: EntityId): Entity | undefined => m.state.entities[String(id)];

/** A Knight (experience level 20: she never slips) in a lit room, at (4, 2). */
function make(rows = ROOM, seed = 1, role: 'knight' | 'valkyrie' = 'knight'): M {
  const m = mapSetup(rows, { seed });
  plainKit(m.state);
  playAs(m.state, role);
  const h = hero(m);
  h.c.hp = { cur: 500, max: 500 };
  h.c.experience!.level = 20;
  return m;
}

/**
 * A new, fully identified saddle on the monster, whether or not can_saddle() allows it (a dog or a
 * cockatrice "steed" for the refusals).
 */
function forceSaddle(ctx: Ctx, id: EntityId): void {
  const s = mksobj(ctx, ctx.defs.object('nh:saddle'), { init: true });
  ctx.state.entities[String(s)]!.c.item!.known = { buc: true, spe: true };
  setWornSaddle(ctx, addToInventory(ctx, id, s), id);
}

/** A tame, saddled pony at (x, y) that does not move (speed 0). */
function pony(m: M, x = 5, y = 2, def = 'nh:pony'): EntityId {
  const id = addMon(m.state, def, x, y, { peaceful: true });
  const e = ent(m, id)!;
  e.c.monster!.tame = 10;
  e.c.monster!.level = 3;
  e.c.hp = { cur: 40, max: 40 };
  e.c.actor!.speed = 0;
  run(m, (ctx) => forceSaddle(ctx, id));
  return id;
}

const view = (m: M) =>
  buildSnapshot(eng.registry, m.state).entities.find((e) => e.id === m.state.playerId)!;
const status = (m: M) => buildSnapshot(eng.registry, m.state).status;
const offers = (m: M, target: Parameters<ReturnType<typeof eng.query>['actionsFor']>[0]) =>
  eng.query(m.state).actionsFor(target);
const hp = (m: M): number => hero(m).c.hp!.cur;
/** Sets the terrain at (x, y). */
function terrain(m: M, x: number, y: number, id: string): void {
  let i = m.level.palette.indexOf(id as DefId);
  if (i === -1) i = m.level.palette.push(id as DefId) - 1;
  m.level.cells[cellIndex(m.level, x, y)] = i;
}
/** Mounts the saddled pony east of her (it must work). */
function mounted(m: M, id = pony(m)): EntityId {
  ride(m, 'e');
  expect(steedState(m.state)?.id).toBe(id);
  return id;
}
const answer = (m: M, value: unknown): StepResult => {
  const p = m.state.pendingPrompt?.prompt;
  if (!p) throw new Error('no prompt');
  return eng.stepAll(m.state, { type: 'answer', promptId: p.id, value: value as never });
};

describe('mounting', () => {
  test('Ride the pony: she moves onto its square, which it leaves; drawn as the pony; "Ride"', () => {
    const m = make();
    const id = pony(m);
    const before = m.state.turn;
    expect(view(m).g).not.toBe('nh:pony');
    expect(status(m)['ride']).toBeUndefined();
    const r = ride(m, 'e');
    expect(texts(r)).toEqual(['You mount the saddled pony.']);
    expect(at(m)).toEqual({ x: 5, y: 2 });
    expect(ent(m, id)?.c.pos).toBeUndefined();
    expect(steedState(m.state)).toEqual({ id });
    expect(isSteed(m.state, id) && riding(m.state)).toBe(true);
    expect(m.state.turn).toBeGreaterThan(before); // it took time
    expect(view(m).g).toBe('nh:pony');
    expect(status(m)['ride']).toBe(1);
  });

  test('the offers: "Ride the pony" next to a saddled monster she sees; "Dismount" when riding', () => {
    const m = make();
    pony(m);
    const ridePony = offers(m, { kind: 'cell', pos: { x: 5, y: 2 } }).find(
      (o) => o.labelKey === 'action.nh:ride_mon',
    );
    expect(ridePony?.action).toEqual({ type: 'mod', action: 'nh:ride', args: { dir: 'e' } });
    expect(render({ key: 'action.nh:ride_mon', params: ridePony!.params! })).toBe('Ride the pony');
    expect(offers(m, { kind: 'self' }).some((o) => o.labelKey === 'action.nh:dismount')).toBe(
      false,
    );
    // not on an unsaddled pet, nor two squares away
    const plain = addMon(m.state, 'nh:pony', 3, 2, { peaceful: true });
    ent(m, plain)!.c.monster!.tame = 10;
    expect(
      offers(m, { kind: 'cell', pos: { x: 3, y: 2 } }).some(
        (o) => o.action.type === 'mod' && o.action.action === 'nh:ride',
      ),
    ).toBe(false);
    ride(m, 'e');
    const self = offers(m, { kind: 'self' }).find((o) => o.labelKey === 'action.nh:dismount');
    expect(self?.action).toEqual({ type: 'mod', action: 'nh:ride' });
    expect(render({ key: 'action.nh:dismount' })).toBe('Dismount');
  });

  test('#ride without a direction asks for one', () => {
    const m = make();
    pony(m);
    const r = ride(m);
    expect(r.prompt?.kind).toBe('direction');
    expect(texts(answer(m, 'e'))).toEqual(['You mount the saddled pony.']);
    expect(riding(m.state)).toBe(true);
  });

  test('a sleeping pony wakes up as she gets on', () => {
    const m = make();
    const id = pony(m);
    ent(m, id)!.c.monster!.asleep = true;
    setMeating({ state: m.state }, id, 5);
    expect(texts(ride(m, 'e'))).toEqual([
      'The saddled pony wakes up.',
      'You mount the saddled pony.',
    ]);
    expect(ent(m, id)!.c.monster!.asleep).toBe(false);
    expect(meating({ state: m.state }, id)).toBe(0);
  });

  test('her Stealth goes while she rides and comes back when she gets off', () => {
    const m = make();
    pony(m);
    setIntrinsic(hero(m), P.STEALTH, true);
    expect(texts(ride(m, 'e'))).toEqual([
      'You mount the saddled pony.',
      "You aren't stealthy anymore.",
    ]);
    expect(texts(ride(m))).toContain('You seem less noisy now.');
  });
});

describe('the refusals', () => {
  /** The saddled pony east, `prep` applied, then #ride east: the messages; she is not riding after. */
  function refused(
    prep: (m: M, id: EntityId) => void,
    o: { role?: 'knight' | 'valkyrie'; e?: typeof eng } = {},
  ) {
    const m = make(ROOM, 1, o.role ?? 'knight');
    const id = pony(m);
    prep(m, id);
    const turn = m.state.turn;
    const t = texts(ride(m, 'e', o.e));
    expect(riding(m.state)).toBe(false);
    expect(ent(m, id)?.c.pos).toEqual({ level: 'dlvl1', x: 5, y: 2 });
    return { m, id, t, tookTime: m.state.turn > turn };
  }

  test('already riding', () => {
    const m = make();
    const id = mounted(m);
    expect(run(m, (ctx) => mountSteed(ctx, ent(m, id)!, false))).toEqual([
      'You are already riding the saddled pony.',
    ]);
  });

  test.each([
    [
      'hallucinating',
      (m: M) => setItimeout(m.state, hero(m), P.HALLUC, 50),
      'Maybe you should find a designated driver.',
    ],
    [
      'wounded legs',
      (m: M) => setItimeout(m.state, hero(m), P.WOUNDED_LEGS, 50),
      'Your right leg is in no shape for riding.',
    ],
    ['blind', (m: M) => setItimeout(m.state, hero(m), P.BLINDED, 50), 'I see nobody there.'],
    [
      'a hidden pony',
      (m: M, id: EntityId) => setUndetected({ state: m.state }, id, true),
      'I see nobody there.',
    ],
    [
      'in a bear trap',
      (m: M) => setUtrap({ state: m.state }, 4, 'beartrap'),
      'You are stuck here for now.',
    ],
    [
      'not tame',
      (m: M, id: EntityId) => {
        delete ent(m, id)!.c.monster!.tame;
      },
      'I think the saddled pony would mind.',
    ],
    [
      'under water',
      (m: M) => setUinwater({ state: m.state }, true),
      "You can't ride that creature while under water.",
    ],
    [
      'levitating without control',
      (m: M) => setItimeout(m.state, hero(m), P.LEVITATION, 50),
      'You cannot reach the saddled pony.',
    ],
    [
      'confused: the slip',
      (m: M) => setItimeout(m.state, hero(m), P.CONFUSION, 50),
      'You slip while trying to get on the saddled pony.',
    ],
  ] as const)('%s', (_name, prep, msg) => {
    const { t, tookTime } = refused(prep);
    expect(t).toContain(msg);
    expect(tookTime).toBe(false); // mount_steed() failing is ECMD_OK
  });

  test('nobody there; not saddled; a creature she cannot ride', () => {
    const m = make();
    pony(m);
    expect(texts(ride(m, 'w'))).toEqual(['I see nobody there.']);
    ride(m); // "In what direction?" '.': her own square
    expect(texts(answer(m, 'self'))).toEqual(['I see nobody there.']);
    const bare = addMon(m.state, 'nh:pony', 4, 1, { peaceful: true });
    ent(m, bare)!.c.monster!.tame = 10;
    expect(texts(ride(m, 'n'))).toEqual(['The pony is not saddled.']);
    const dog = addMon(m.state, 'nh:little_dog', 4, 3, { peaceful: true });
    ent(m, dog)!.c.monster!.tame = 10;
    run(m, (ctx) => forceSaddle(ctx, dog)); // (put_saddle_on_mon() refuses a dog)
    expect(texts(ride(m, 's'))).toEqual(["You can't ride such a creature."]);
    expect(riding(m.state)).toBe(false);
  });

  test('carrying too much', () => {
    const { t } = refused((m) => {
      for (let i = 0; i < 4; i++)
        mksobj(m.ctx, obj('nh:boulder'), { init: false, carriedBy: m.state.playerId });
    });
    expect(t).toEqual(["You can't do that while carrying so much stuff."]);
  });

  test('diagonally out of a doorway', () => {
    const m = make(['-----', '|...|', '--o--', '|...|', '-----']);
    // hero in an open door (2, 2); the pony diagonal at (3, 3)
    terrain(m, 2, 2, T.door_open_h);
    Object.assign(hero(m).c.pos!, { x: 2, y: 2 });
    m.step({ type: 'wait' });
    pony(m, 3, 3);
    expect(texts(ride(m, 'se'))).toEqual(['You are unable to swing your leg over.']);
  });

  test('a trapped pony', () => {
    const { t } = refused((m, id) => {
      m.level.traps.push({ def: 'nh:bear_trap' as DefId, x: 5, y: 2, seen: true });
      setMtrapped({ state: m.state }, id, true);
    });
    expect(t[0]).toMatch(
      /^You can't mount the saddled pony while (he|she|it)'s trapped in a bear trap\.$/,
    );
  });

  test('rusty or corroded body armor', () => {
    const { t } = refused((m) => {
      for (const e of inventoryOf(m.state, m.state.playerId))
        if (e.c.item?.equipped === 'body') e.c.item.equipped = null;
      const mail = mksobj(m.ctx, obj('nh:plate_mail'), {
        init: false,
        carriedBy: m.state.playerId,
      });
      const it = m.state.entities[String(mail)]!.c.item!;
      it.equipped = 'body';
      it.erosion = { e1: 0, e2: 2 };
    });
    expect(t).toEqual(['Your corroded armor is too stiff to be able to mount the saddled pony.']);
  });

  test('a non-Knight costs the pony a point of tameness; at none it resists, leash and all', () => {
    const a = refused(
      (m, id) => {
        ent(m, id)!.c.monster!.tame = 1;
        const leash = mksobj(m.ctx, obj('nh:leash'), { init: false, carriedBy: m.state.playerId });
        setLeash({ state: m.state }, leash, id);
      },
      { role: 'valkyrie' },
    );
    expect(a.t).toEqual(['The saddled pony resists and its leash comes off!']);
    expect(ent(a.m, a.id)!.c.monster!.tame).toBeUndefined();
    expect(mleashed({ state: a.m.state }, a.id)).toBe(false);
    const b = make(ROOM, 1, 'valkyrie');
    const id = pony(b);
    expect(texts(ride(b, 'e'))).toEqual(['You mount the saddled pony.']);
    expect(ent(b, id)!.c.monster!.tame).toBe(9);
    // a Knight's pony loses none
    const c = make();
    const kid = mounted(c);
    expect(ent(c, kid)!.c.monster!.tame).toBe(10);
  });

  test('levitating at will, the pony slips away (no damage)', () => {
    const { m, t } = refused((m) => {
      setItimeout(m.state, hero(m), P.LEVITATION, 50);
      setLevAtWill({ state: m.state }, true);
      setItimeout(m.state, hero(m), P.CONFUSION, 50);
    });
    expect(t).toEqual(['The saddled pony slips away from you.']);
    expect(hp(m)).toBe(500);
  });

  test('the slip costs rn1(5, 10) hit points; at a low level she slips by the roll too', () => {
    const { m } = refused((m) => setItimeout(m.state, hero(m), P.CONFUSION, 50));
    expect(500 - hp(m)).toBeGreaterThanOrEqual(10);
    expect(500 - hp(m)).toBeLessThanOrEqual(14);
    // experience level 1, tameness 10: `1 + 10 < rnd(20)` slips 9 times in 20
    let slips = 0;
    let mounts = 0;
    for (let seed = 1; seed <= 30 && (slips === 0 || mounts === 0); seed++) {
      const k = make(ROOM, seed);
      hero(k).c.experience!.level = 1;
      pony(k);
      const t = texts(ride(k, 'e'));
      if (t.includes('You slip while trying to get on the saddled pony.')) {
        slips++;
        expect(riding(k.state)).toBe(false);
        expect(500 - hp(k)).toBeGreaterThanOrEqual(10);
      } else if (t.includes('You mount the saddled pony.')) mounts++;
    }
    expect(slips).toBeGreaterThan(0);
    expect(mounts).toBeGreaterThan(0);
  });

  test('a slip can kill: "slipped while mounting a saddled pony"', () => {
    const { m } = refused(
      (m) => {
        setItimeout(m.state, hero(m), P.CONFUSION, 50);
        hero(m).c.hp = { cur: 5, max: 5 };
      },
      { e: vanilla },
    );
    const killer = m.state.gameOver?.killer ?? '';
    expect(killer.startsWith('!@killer.steed.slipped|')).toBe(true);
    const what = killer.slice(killer.indexOf('|') + 1);
    expect(render({ key: 'killer.steed.slipped', params: { what } })).toBe(
      'slipped while mounting a saddled pony',
    );
  });

  test('a cockatrice steed: touching it petrifies', () => {
    const m = make();
    const id = pony(m, 5, 2, 'nh:chickatrice');
    ent(m, id)!.c.monster!.tame = 10;
    setIntrinsic(hero(m), P.STONE_RES, true); // no touch: no harm
    expect(texts(ride(m, 'e'))).toEqual(["You can't ride such a creature."]);
    const k = make();
    pony(k, 5, 2, 'nh:cockatrice');
    expect(texts(ride(k, 'e', vanilla)).slice(0, 2)).toEqual([
      'You touch the saddled cockatrice.',
      'You turn to stone...',
    ]);
    expect(k.state.gameOver?.killer).toBe('@killer.ston.riding.nh:cockatrice');
  });
});

/** Runs `fn` with a real Ctx of the vanilla engine (no wizard mode's "Die?"). */
function runV(m: M, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(vanilla.step(m.state, { type: 'mod', action: 'rt:run' as DefId }));
}
const cheb = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

describe('dismounting by choice', () => {
  test('"You\'ve been through the dungeon on a pony with no name.": the pony stays, she steps off', () => {
    const m = make();
    const id = mounted(m);
    const turn = m.state.turn;
    const r = ride(m);
    expect(texts(r)).toEqual(["You've been through the dungeon on a pony with no name."]);
    expect(riding(m.state)).toBe(false);
    expect(ent(m, id)?.c.pos).toEqual({ level: 'dlvl1', x: 5, y: 2 });
    // the nearest squares first: an orthogonal one
    expect(Math.abs(at(m).x - 5) + Math.abs(at(m).y - 2)).toBe(1);
    expect(m.state.turn).toBeGreaterThan(turn);
    expect(view(m).g).not.toBe('nh:pony');
    expect(status(m)['ride']).toBeUndefined();
    expect(ent(m, id)!.c.monster!.tame).toBe(10);
  });

  test('a named steed: "You dismount Dobbin."; hallucinating: out of the rain', () => {
    const m = make();
    const id = mounted(m);
    run(m, (ctx) => christenMonst(ctx, id, 'Dobbin'));
    expect(texts(ride(m))).toEqual(['You dismount Dobbin.']);
    const h = make();
    mounted(h);
    setItimeout(h.state, hero(h), P.HALLUC, 50);
    expect(texts(ride(h))).toEqual([
      "You've been through the dungeon on a pony with no name.",
      'It felt good to get out of the rain.',
    ]);
  });

  test('a cursed saddle keeps her on: "seems to be", then "is" once she knows', () => {
    const m = make();
    const id = mounted(m);
    const it = wornSaddle(m.state, id)!.c.item!;
    it.buc = 'cursed';
    it.known.buc = false;
    expect(texts(ride(m))).toEqual(["You can't.  The saddle seems to be cursed."]);
    expect(texts(ride(m))).toEqual(["You can't.  The saddle is cursed."]);
    expect(riding(m.state)).toBe(true);
    expect(it.known.buc).toBe(true);
  });

  test('nowhere to stand: she stays on (the turn is spent)', () => {
    const m = make();
    mounted(m);
    for (const [x, y] of [
      [4, 1],
      [5, 1],
      [6, 1],
      [4, 2],
      [6, 2],
      [4, 3],
      [5, 3],
      [6, 3],
    ] as const)
      terrain(m, x, y, T.vwall);
    const turn = m.state.turn;
    expect(texts(ride(m))).toEqual(["You can't.  There isn't anywhere for you to stand."]);
    expect(riding(m.state)).toBe(true);
    expect(m.state.turn).toBeGreaterThan(turn);
  });

  test('known traps are avoided unimpaired; boulders also when impaired', () => {
    const m = make();
    mounted(m);
    for (const [x, y] of [
      [4, 2],
      [6, 2],
      [5, 1],
      [5, 3],
    ] as const)
      m.level.traps.push({ def: 'nh:squeaky_board' as DefId, x, y, seen: true });
    ride(m);
    const p = at(m);
    expect(Math.abs(p.x - 5)).toBe(1);
    expect(Math.abs(p.y - 2)).toBe(1); // a diagonal: the orthogonal squares hold known traps
    // stunned: the traps are allowed, so the nearest (orthogonal) square
    const s = make();
    mounted(s);
    for (const [x, y] of [
      [4, 2],
      [6, 2],
      [5, 1],
      [5, 3],
    ] as const)
      s.level.traps.push({ def: 'nh:squeaky_board' as DefId, x, y, seen: true });
    setItimeout(s.state, hero(s), P.STUNNED, 50);
    ride(s);
    expect(Math.abs(at(s).x - 5) + Math.abs(at(s).y - 2)).toBe(1);
  });

  test("wounded legs while riding are the steed's: healed without a word", () => {
    const m = make();
    mounted(m);
    setItimeout(m.state, hero(m), P.WOUNDED_LEGS, 30);
    const t = texts(ride(m));
    expect(t).toEqual(["You've been through the dungeon on a pony with no name."]);
    expect(hasProp(hero(m), P.WOUNDED_LEGS)).toBe(false);
  });

  test('the steed is named even when she cannot see it', () => {
    const m = make();
    mounted(m);
    setItimeout(m.state, hero(m), P.BLINDED, 50);
    expect(texts(ride(m))).toEqual(["You've been through the dungeon on a pony with no name."]);
  });
});

describe('the dismount reasons', () => {
  const off = (m: M, reason: Parameters<typeof dismountSteed>[1]): string[] =>
    run(m, (ctx) => dismountSteed(ctx, reason));

  test('thrown: rn1(10, 10) hit points and both legs wounded for rn1(5, 5) more turns', () => {
    const m = make();
    const id = mounted(m);
    expect(off(m, 'thrown')).toEqual(['You are thrown off of the saddled pony!']);
    expect(500 - hp(m)).toBeGreaterThanOrEqual(10);
    expect(500 - hp(m)).toBeLessThanOrEqual(19);
    expect(woundedLegSides({ state: m.state })).toBe(BOTH_SIDES);
    expect(timeoutLeft(m.state, hero(m), P.WOUNDED_LEGS)).toBeGreaterThanOrEqual(5);
    expect(riding(m.state)).toBe(false);
    expect(ent(m, id)?.c.pos).toEqual({ level: 'dlvl1', x: 5, y: 2 });
    expect(cheb(at(m), { x: 5, y: 2 })).toBe(1);
  });

  test('fell; levitating she floats off unhurt; poly; engulfed and generic say nothing', () => {
    const f = make();
    mounted(f);
    expect(off(f, 'fell')).toEqual(['You fall off of the saddled pony!']);
    expect(hp(f)).toBeLessThan(500);
    const l = make();
    mounted(l);
    setItimeout(l.state, hero(l), P.LEVITATION, 50);
    expect(off(l, 'fell')).toEqual(['You float off of the saddled pony!']);
    expect(hp(l)).toBe(500);
    const p = make();
    mounted(p);
    expect(off(p, 'poly')).toEqual(['You can no longer ride the saddled pony.']);
    expect(hp(p)).toBe(500);
    for (const reason of ['engulfed', 'generic'] as const) {
      const g = make();
      const id = mounted(g);
      expect(off(g, reason)).toEqual([]);
      expect(riding(g.state)).toBe(false);
      expect(ent(g, id)?.c.pos).toEqual({ level: 'dlvl1', x: 5, y: 2 });
      expect(cheb(at(g), { x: 5, y: 2 })).toBe(1);
    }
  });

  test('a fall can kill: "killed by a riding accident"', () => {
    const m = make();
    mounted(m);
    hero(m).c.hp = { cur: 5, max: 5 };
    runV(m, (ctx) => dismountSteed(ctx, 'thrown'));
    expect(m.state.gameOver?.killer).toBe('@killer.riding_accident');
    expect(render({ key: 'killer.riding_accident' })).toBe('a riding accident');
  });

  test('a grounded steed left on water falls in and drowns: her kill, -1 alignment', () => {
    const m = make();
    const id = mounted(m);
    terrain(m, 5, 2, T.pool);
    const align = uState(m.state).alignRecord;
    const t = off(m, 'generic');
    expect(t[0]).toBe('The saddled pony falls into the water!');
    expect(ent(m, id)).toBeUndefined();
    expect(uState(m.state).alignRecord).toBeLessThan(align);
    // the steed died, so she is not moved; coming down (float_down()) she is in the water and
    // crawls out
    expect(t.slice(0, 2)).toEqual([
      'The saddled pony falls into the water!',
      'You kill the saddled pony!',
    ]);
    expect(t).toContain('You fall into the pool of water!');
    expect(riding(m.state)).toBe(false);
  });

  test('no room for either of them: the steed is killed', () => {
    const m = make(['----', '|@.|', '----']);
    const id = pony(m, 2, 1);
    ride(m, 'e');
    expect(riding(m.state)).toBe(true);
    terrain(m, 1, 1, T.vwall);
    // (then float_down()'s look here: "You see here a saddle and a pony corpse.")
    expect(off(m, 'generic')[0]).toBe('The saddled pony is killed!');
    expect(ent(m, id)).toBeUndefined();
    expect(at(m)).toEqual({ x: 2, y: 1 });
    expect(riding(m.state)).toBe(false);
  });
});

describe('the steed dies or turns', () => {
  test('killed under her: its saddle drops on her square and she is on foot', () => {
    const m = make();
    const id = mounted(m);
    const saddle = wornSaddle(m.state, id)!;
    // m_detach(): a generic dismount (silent), then float_down()'s look here
    expect(run(m, (ctx) => mondead(ctx, id))).toEqual(['You see here an uncursed saddle.']);
    expect(ent(m, id)).toBeUndefined();
    expect(riding(m.state)).toBe(false);
    expect(at(m)).toEqual({ x: 5, y: 2 });
    expect(ent(m, saddle.id)?.c.pos).toEqual({ level: 'dlvl1', x: 5, y: 2 });
    expect(view(m).g).not.toBe('nh:pony');
  });

  test('killed by her hand under her: the corpse on her square', () => {
    // a seed whose corpse roll leaves one (searched: the roll is not the point)
    let found = false;
    for (let seed = 1; seed <= 30 && !found; seed++) {
      const m = make(ROOM, seed);
      const id = mounted(m);
      run(m, (ctx) => monsterDied(ctx, id, true));
      expect(riding(m.state)).toBe(false);
      const corpses = Object.values(m.state.entities).filter((e) => e?.def === 'nh:corpse');
      for (const c of corpses) expect(c!.c.pos).toMatchObject({ x: 5, y: 2 });
      found = corpses.length > 0;
    }
    expect(found).toBe(true);
  });

  test('genocided under her', () => {
    const m = make();
    const id = mounted(m);
    run(m, (ctx) => {
      setGenocided(ctx, 'nh:pony' as DefId);
      killGenocidedMonsters(ctx);
    });
    expect(ent(m, id)).toBeUndefined();
    expect(riding(m.state)).toBe(false);
  });

  test('life-saved but no longer tame: she is thrown off', () => {
    const m = make();
    const id = mounted(m);
    run(m, (ctx) => {
      initedog(ctx, id, true);
      edogOf(ctx, id)!.abuse = 3; // a much-abused pet goes wild
      const amu = mksobj(ctx, obj('nh:amulet_of_life_saving'), { init: false, carriedBy: id });
      m.state.entities[String(amu)]!.c.item!.equipped = 'amulet';
    });
    const t = run(m, (ctx) => monsterDied(ctx, id, false));
    expect(t).toContain('You are thrown off of the saddled pony!');
    expect(riding(m.state)).toBe(false);
    expect(ent(m, id)?.c.monster?.tame).toBeUndefined();
    expect(ent(m, id)?.c.pos).toEqual({ level: 'dlvl1', x: 5, y: 2 });
  });
});

describe('the steed comes along', () => {
  /** A new Knight game (seed `seed`): her own saddled pony on the down stairs, she next to it. */
  function knightAtStairs(seed: number) {
    const { state } = eng.newGame({
      seed,
      character: {
        role: 'nh:role_knight' as DefId,
        race: 'nh:race_human' as DefId,
        gender: 'female',
        align: 1,
      },
    });
    quiet(state);
    const level = getLevel(state);
    const down = level.down!;
    const h = getPlayer(state);
    h.c.experience!.level = 20;
    const pet = Object.values(state.entities).find((e) => e?.def === 'nh:pony')!;
    pet.c.pos = { level: level.id, x: down.x, y: down.y };
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
    ]) {
      const x = down.x + dx!;
      const y = down.y + dy!;
      const t = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
      const taken = Object.values(state.entities).some(
        (e) => e?.c.pos?.level === level.id && e.c.pos.x === x && e.c.pos.y === y,
      );
      if (t && eng.registry.terrain(t).passable && !eng.registry.terrain(t).liquid && !taken) {
        h.c.pos = { level: level.id, x, y };
        break;
      }
    }
    eng.stepAll(state, { type: 'wait' });
    const dir = (['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const).find((k) => {
      const v = {
        n: [0, -1],
        s: [0, 1],
        e: [1, 0],
        w: [-1, 0],
        ne: [1, -1],
        nw: [-1, -1],
        se: [1, 1],
        sw: [-1, 1],
      }[k];
      return h.c.pos!.x + v[0]! === down.x && h.c.pos!.y + v[1]! === down.y;
    })!;
    const r = eng.stepAll(state, { type: 'mod', action: 'nh:ride' as DefId, args: { dir } });
    expect(textsOf(r.events)).toContain('You mount the saddled pony.');
    return { state, pet, down, level };
  }

  test('down and up the stairs: off the map on every level, its meal ended, the Amulet left', () => {
    const { state, pet, down, level } = knightAtStairs(3);
    let amulet = 0;
    probe.fn = (ctx) => {
      amulet = mksobj(ctx, obj('nh:amulet_of_yendor'), { init: false, carriedBy: pet.id });
    };
    eng.step(state, { type: 'mod', action: 'rt:run' as DefId });
    setMeating({ state }, pet.id, 4);
    // a steed in the middle of a meal won't take the stairs (m28 step 2: stucksteed(TRUE))
    const r = eng.stepAll(state, { type: 'mod', action: 'nh:down' as DefId });
    expect(textsOf(r.events)).toContain('Your pony is still eating.');
    expect(state.currentLevel).toBe('dlvl1');
    // any other way down ends the meal (keepdogs())
    probe.fn = (ctx) => ctx.goToLevel({ dungeon: level.dungeon, dlevel: 2 }, 'up');
    eng.step(state, { type: 'mod', action: 'rt:run' as DefId });
    expect(state.currentLevel).toBe('dlvl2');
    expect(riding(state)).toBe(true);
    expect(state.entities[String(pet.id)]!.c.pos).toBeUndefined();
    expect(meating({ state }, pet.id)).toBe(0);
    expect(state.entities[String(amulet)]!.c.pos).toEqual({ level: 'dlvl1', x: down.x, y: down.y });
    eng.stepAll(state, { type: 'mod', action: 'nh:up' as DefId });
    expect(state.currentLevel).toBe('dlvl1');
    expect(riding(state)).toBe(true);
    eng.stepAll(state, { type: 'mod', action: 'nh:ride' as DefId });
    expect(riding(state)).toBe(false);
    expect(state.entities[String(pet.id)]!.c.pos?.level).toBe('dlvl1');
  });

  test('a teleport takes her steed along', () => {
    const { state, pet } = knightAtStairs(4);
    probe.fn = (ctx) => void safeTeleds(ctx);
    eng.step(state, { type: 'mod', action: 'rt:run' as DefId });
    expect(riding(state)).toBe(true);
    expect(state.entities[String(pet.id)]!.c.pos).toBeUndefined();
    const hp = getPlayer(state).c.pos!;
    eng.stepAll(state, { type: 'mod', action: 'nh:ride' as DefId });
    expect(cheb(state.entities[String(pet.id)]!.c.pos!, hp)).toBe(0);
  });
});

describe('the view', () => {
  test('hallucinating she shows as a random monster; an invisible steed, as herself', () => {
    const m = make();
    const id = mounted(m);
    setItimeout(m.state, hero(m), P.HALLUC, 50);
    expect(eng.registry.isMonster(view(m).g)).toBe(true);
    expect(uSteed(m.state)?.id).toBe(id);
    const s = make();
    const sid = mounted(s);
    run(s, (ctx) => setMinvis(ctx, ent(s, sid)!));
    expect(view(s).g).not.toBe('nh:pony');
    setIntrinsic(hero(s), P.SEE_INVIS, true);
    expect(view(s).g).toBe('nh:pony');
  });
});

describe('wizard mode: a forced mount', () => {
  test('offered on a saddled monster; it skips the hallucination and the slip, silently', () => {
    const m = make();
    hero(m).c.experience!.level = 1;
    pony(m);
    const o = offers(m, { kind: 'cell', pos: { x: 5, y: 2 } }).find(
      (x) => x.action.type === 'mod' && x.action.action === 'wiz:ride',
    );
    expect(o?.action).toEqual({ type: 'mod', action: 'wiz:ride', args: { dir: 'e' } });
    setItimeout(m.state, hero(m), P.HALLUC, 50);
    setItimeout(m.state, hero(m), P.CONFUSION, 50);
    expect(texts(step(m, o!.action))).toEqual([]);
    expect(riding(m.state)).toBe(true);
  });

  test('with wounded legs it asks "Heal your legs?" first', () => {
    const m = make();
    pony(m);
    setItimeout(m.state, hero(m), P.WOUNDED_LEGS, 50);
    const r = step(m, { type: 'mod', action: 'wiz:ride' as DefId, args: { dir: 'e' } });
    expect(texts(r)).toEqual(['Your right leg is in no shape for riding.']);
    expect(r.prompt?.kind).toBe('yn');
    expect(texts(answer(m, true))).toEqual(['Your leg feels better.']);
    expect(riding(m.state)).toBe(true);
    const n = make();
    pony(n);
    setItimeout(n.state, hero(n), P.WOUNDED_LEGS, 50);
    step(n, { type: 'mod', action: 'wiz:ride' as DefId, args: { dir: 'e' } });
    answer(n, false);
    expect(riding(n.state)).toBe(false);
  });
});
