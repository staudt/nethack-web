// m31 step 6: the bones names. Killed by her ghost, the death is "killed by the ghost of
// Brunhilde"; by her risen self (EBONES), "killed by a human zombie of Brunhilde"; neither will
// accept another name. Pinned monsters, no seeds. ref: src/end.c done_in_by(); src/do_name.c
// do_mgivenname()
import {
  createEngine,
  getPlayer,
  type Ctx,
  type DefId,
  type EntityId,
  type GameEvent,
  type Mod,
  type Pos,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { deathMsg } from '../src/bones';
import { doneInByKiller, setEbones, type Ebones } from '../src/bonesopt';
import { mdamageu } from '../src/mhitu';
import { christenMonst, mgivenname } from '../src/mname';
import { makemon } from '../src/generation';
import { vanillaMod } from '../src/index';
import { addMon } from './helpers';
import { levelSetup, render } from './itemHelpers';

type S = ReturnType<typeof levelSetup>;

const EBONES: Ebones = {
  role: 'Val',
  race: 'Hum',
  oldalign: { type: 0, record: 10 },
  deathlevel: 8,
  luck: 0,
  mnum: 'nh:valkyrie',
  female: true,
  demigod: false,
  crowned: false,
};

/** A pinned monster east of the hero (asleep, speed 0), named `name` when given. */
function pinned(s: S, def: string, name?: string): EntityId {
  const h = getPlayer(s.state).c.pos!;
  const id = addMon(s.state, def, h.x + 1, h.y, { asleep: true });
  s.state.entities[String(id)]!.c.actor!.speed = 0;
  if (name !== undefined) christenMonst(s.ctx, id, name);
  return id;
}

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'nm',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'nm:run',
      labelKey: 'nm',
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

/**
 * A new game: `make` puts a pinned monster next to her (and names it), then it kills her (a
 * real ctx: the game ends). Returns the game over's killer param.
 */
function killedBy(make: (ctx: Ctx, at: Pos) => EntityId): string {
  const { state } = engine.newGame({ seed: 1 });
  probe.fn = (ctx) => {
    const p = getPlayer(ctx.state).c.pos!;
    const id = make(ctx, p);
    const mon = ctx.state.entities[String(id)]!;
    mon.c.actor!.speed = 0;
    mdamageu(ctx, 10000, `@${mon.def}`, mon);
  };
  engine.step(state, { type: 'mod', action: 'nm:run' as DefId });
  return state.gameOver?.kind === 'died' ? state.gameOver.killer : '';
}

/** A monster of kind `def` next to her (asleep), named `name` (null: none). */
const named =
  (def: string, name: string | null, ebones = false) =>
  (ctx: Ctx, p: Pos): EntityId => {
    const id = makemon(ctx, ctx.defs.monster(def as DefId), p, {
      adjacentOk: true,
      asleep: true,
      nogroup: true,
    })!;
    christenMonst(ctx, id, name);
    if (ebones) setEbones(ctx, id, EBONES);
    return id;
  };

const lines = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));

describe('m31 killer names', () => {
  test('her ghost: "killed by the ghost of Brunhilde"; an unnamed ghost as before', () => {
    const killer = killedBy(named('nh:ghost', 'Brunhilde'));
    expect(killer).toBe('@killer.ghost_of|=Brunhilde');
    expect(render(deathMsg(killer, 'died'))).toBe('killed by the ghost of Brunhilde');
    expect(killedBy(named('nh:ghost', null))).toBe('@nh:ghost');
  });

  test('her risen self: "killed by a human zombie of Brunhilde"; another named zombie is "called"', () => {
    const killer = killedBy(named('nh:human_zombie', 'Brunhilde', true));
    expect(render(deathMsg(killer, 'died'))).toBe('killed by a human zombie of Brunhilde');
    // no EBONES: no "of" but "called" (m32)
    const fredKiller = killedBy(named('nh:human_zombie', 'Fred'));
    expect(render(deathMsg(fredKiller, 'died'))).toBe('killed by a human zombie called Fred');
    const s = levelSetup();
    const fred = pinned(s, 'nh:human_zombie', 'Fred');
    expect(doneInByKiller(s.state, { id: fred }, 'nh:human_zombie')).toBe(fredKiller);
    const nameless = pinned(s, 'nh:human_zombie');
    expect(doneInByKiller(s.state, { id: nameless }, 'nh:human_zombie')).toBe('@nh:human_zombie');
  });
});

describe('m31 #name refusals', () => {
  test('her ghost and her risen self will not accept a name', () => {
    const s = levelSetup();
    const h = getPlayer(s.state).c.pos!;
    const z = pinned(s, 'nh:human_zombie', 'Brunhilde');
    setEbones(s.ctx, z, EBONES);
    s.mod('nh:mname', { x: h.x + 1, y: h.y });
    const r = s.step({ type: 'answer', promptId: s.state.pendingPrompt!.prompt.id, value: 'Fred' });
    expect(lines(r.events)).toEqual(['Brunhilde will not accept the name Fred.']);
    expect(mgivenname(s.state, z)).toBe('Brunhilde');
    // without EBONES the zombie takes it
    const t = levelSetup();
    const plain = pinned(t, 'nh:human_zombie', 'Brunhilde');
    t.mod('nh:mname', { x: h.x + 1, y: h.y });
    t.step({ type: 'answer', promptId: t.state.pendingPrompt!.prompt.id, value: 'Fred' });
    expect(mgivenname(t.state, plain)).toBe('Fred');
  });
});
