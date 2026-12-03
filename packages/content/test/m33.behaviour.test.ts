// m33 step 2: the behaviour options at their sites, each on and off, and the paranoid
// confirmations' typed "yes". ref: include/flag.h; src/cmd.c paranoid_ynq(); src/hack.c
// test_move(), domove_core(), lookaround(); src/lock.c doopen_indir(); src/pickup.c
// do_loot_cont(); src/uhitm.c attack_checks(); src/wield.c dowield(); src/objnam.c doname_base();
// src/pray.c dopray()
import {
  getPlayer,
  inventoryOf,
  type DefId,
  type EntityId,
  type GameEvent,
  type GameState,
  type Json,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { OPTIONS } from '../src/options';
import { OPT } from '../src/opt';
import { mksobj } from '../src/items';
import { doname } from '../src/objnam';
import { swapWep } from '../src/wield';
import { T } from '../src/terrain';
import { addMon, setup } from './helpers';
import { ctxFor, obj, render } from './itemHelpers';

const keys = (ev: readonly GameEvent[]): string[] =>
  ev.flatMap((e) => (e.type === 'msg' ? [e.key] : []));

const heroAt = (s: GameState): { x: number; y: number } => {
  const p = getPlayer(s).c.pos;
  return { x: p?.x ?? -1, y: p?.y ?? -1 };
};

/** A carried object (uncursed, its BUC known), wielded when `wield`. */
function give(state: GameState, id: string, wield = false): EntityId {
  const o = mksobj(ctxFor(state), obj(id), { init: false, carriedBy: state.playerId });
  const it = state.entities[String(o)]!.c.item!;
  it.buc = 'uncursed';
  it.known.buc = true;
  if (wield) {
    for (const e of inventoryOf(state, state.playerId))
      if (e.c.item?.equipped === 'weapon') e.c.item.equipped = null;
    it.equipped = 'weapon';
  }
  return o;
}

/** A room with the hero at '@' and option `id` set to `value`. */
function room(rows: string[], opts: Record<string, Json> = {}) {
  const s = setup(rows);
  const h = getPlayer(s.state);
  h.c.attributes = { str: 18, int: 10, wis: 10, dex: 18, con: 18, cha: 10 };
  for (const [id, value] of Object.entries(opts))
    s.engine.step(s.state, { type: 'option', id: id as DefId, value });
  return s;
}

describe('vanilla options', () => {
  test('every planned option is registered with 5.0 defaults', () => {
    const { engine, state } = setup(['@.']);
    const views = new Map(
      engine
        .query(state)
        .options()
        .map((o) => [o.id, o]),
    );
    for (const d of OPTIONS) expect(views.get(d.id)?.value).toEqual(d.default);
    expect(views.get(OPT.paranoid)?.value).toEqual(['pray', 'swim', 'trap']);
    expect(views.get(OPT.autounlock)?.value).toEqual(['apply-key']);
    expect(views.get(OPT.autoopen)?.value).toBe(true);
    expect(views.get(OPT.pettype)?.when).toBe('new');
    expect(OPTIONS).toHaveLength(28);
  });
});

describe('autoopen', () => {
  test('on: walking into a closed door tries to open it; off: "That door is closed."', () => {
    const on = room(['@+.']);
    const k = keys(on.engine.step(on.state, { type: 'move', dir: 'e' }).events);
    expect(k.some((x) => x === 'door.opens' || x === 'door.resists')).toBe(true);
    const off = room(['@+.'], { [OPT.autoopen]: false });
    const turn = off.state.turn;
    expect(keys(off.engine.step(off.state, { type: 'move', dir: 'e' }).events)).toContain(
      'door.closed',
    );
    expect(off.state.turn).toBe(turn);
    expect(off.level.palette[off.level.cells[1] ?? 0]).toBe(T.door_closed);
  });
});

describe('autounlock', () => {
  test('apply-key (default) offers the key; none says only that it is locked', () => {
    const a = room(['@X.']);
    give(a.state, 'nh:skeleton_key');
    const r = a.engine.step(a.state, { type: 'move', dir: 'e' });
    expect(r.prompt?.id).toBe('lock-door');
    const b = room(['@X.'], { [OPT.autounlock]: [] });
    give(b.state, 'nh:skeleton_key');
    const r2 = b.engine.step(b.state, { type: 'move', dir: 'e' });
    expect(keys(r2.events)).toContain('door.locked');
    expect(r2.prompt).toBeNull();
  });

  test('kick asks "Kick it?"; yes kicks the door (a move), no does nothing', () => {
    const a = room(['@X.'], { [OPT.autounlock]: ['kick'] });
    const r = a.engine.step(a.state, { type: 'move', dir: 'e' });
    expect(r.prompt).toMatchObject({ id: 'door-kick', key: 'door.kick_it' });
    const turn = a.state.turn;
    a.engine.step(a.state, { type: 'answer', promptId: 'door-kick', value: true });
    expect(a.state.turn).toBe(turn + 1);
    const b = room(['@X.'], { [OPT.autounlock]: ['kick'] });
    b.engine.step(b.state, { type: 'move', dir: 'e' });
    const turn2 = b.state.turn;
    b.engine.step(b.state, { type: 'answer', promptId: 'door-kick', value: false });
    expect(b.state.turn).toBe(turn2);
  });
});

describe('autodig', () => {
  test('on: walking into rock with a wielded pick digs through it; off: nothing happens', () => {
    const on = room(['@ .'], { [OPT.autodig]: true });
    give(on.state, 'nh:pick_axe', true);
    const k = keys(on.engine.step(on.state, { type: 'move', dir: 'e' }).events);
    expect(k).toContain('dig.start');
    expect(on.state.occupation?.action).toEqual({ type: 'mod', action: 'nh:dig' });
    on.engine.stepAll(on.state, { type: 'continue' });
    expect(on.level.palette[on.level.cells[1] ?? 0]).toBe(T.corr);
    const off = room(['@ .']);
    give(off.state, 'nh:pick_axe', true);
    const turn = off.state.turn;
    off.engine.step(off.state, { type: 'move', dir: 'e' });
    expect(off.state.occupation).toBeNull();
    expect(off.state.turn).toBe(turn);
  });
});

describe('safe_pet and confirm', () => {
  test('safe_pet off: walking into a peaceful asks "Really attack?" instead of swapping', () => {
    const on = room(['@..']);
    addMon(on.state, 'nh:gnome', 1, 0, { peaceful: true, asleep: true });
    expect(on.engine.step(on.state, { type: 'move', dir: 'e' }).prompt).toBeNull();
    const off = room(['@..'], { [OPT.safePet]: false });
    addMon(off.state, 'nh:gnome', 1, 0, { peaceful: true, asleep: true });
    expect(off.engine.step(off.state, { type: 'move', dir: 'e' }).prompt?.id).toBe(
      'attack-peaceful',
    );
  });

  test('confirm off: a forced fight at a peaceful attacks without asking', () => {
    const fight = { type: 'mod', action: 'nh:fight', args: { dir: 'e' } } as const;
    const on = room(['@..']);
    addMon(on.state, 'nh:gnome', 1, 0, { peaceful: true, asleep: true });
    expect(on.engine.step(on.state, fight).prompt?.id).toBe('attack-peaceful');
    const off = room(['@..'], { [OPT.confirm]: false });
    const g = addMon(off.state, 'nh:gnome', 1, 0, { peaceful: true, asleep: true });
    const r = off.engine.step(off.state, fight);
    expect(r.prompt).toBeNull();
    expect(off.state.entities[String(g)]?.c.monster?.peaceful ?? false).toBe(false);
  });
});

describe('paranoid_confirmation', () => {
  test('attack: "Really attack?" wants a typed "yes"; "y" is a no', () => {
    const fight = { type: 'mod', action: 'nh:fight', args: { dir: 'e' } } as const;
    const s = room(['@..'], { [OPT.paranoid]: ['attack', 'pray', 'swim', 'trap'] });
    const g = addMon(s.state, 'nh:gnome', 1, 0, { peaceful: true, asleep: true });
    const r = s.engine.step(s.state, fight);
    expect(r.prompt).toMatchObject({ id: 'attack-peaceful', kind: 'text', key: 'paranoid.ask' });
    expect(render({ key: r.prompt!.key, params: r.prompt!.params ?? {} })).toBe(
      'Really attack the gnome? [yes|n] (n)',
    );
    const turn = s.state.turn;
    s.engine.step(s.state, { type: 'answer', promptId: 'attack-peaceful', value: 'y' });
    expect(s.state.turn).toBe(turn);
    expect(s.state.entities[String(g)]?.c.monster?.peaceful).toBe(true);
    s.engine.step(s.state, fight);
    s.engine.step(s.state, { type: 'answer', promptId: 'attack-peaceful', value: ' YES ' });
    expect(s.state.entities[String(g)]?.c.monster?.peaceful ?? false).toBe(false);
  });

  test('pray off prays at once; pray with Confirm wants "yes", asks again, "no" declines', () => {
    const off = room(['@.'], { [OPT.paranoid]: [] });
    const r0 = off.engine.step(off.state, { type: 'mod', action: 'nh:pray' });
    expect(r0.prompt).toBeNull();
    expect(keys(r0.events)).toContain('pray.begin');
    const s = room(['@.'], { [OPT.paranoid]: ['Confirm', 'pray'] });
    const r = s.engine.step(s.state, { type: 'mod', action: 'nh:pray' });
    expect(r.prompt).toMatchObject({
      id: 'pray-confirm',
      kind: 'text',
      key: 'paranoid.ask_confirm',
    });
    const r2 = s.engine.step(s.state, { type: 'answer', promptId: 'pray-confirm', value: 'y' });
    expect(r2.prompt).toMatchObject({ id: 'pray-confirm', key: 'paranoid.again' });
    const r3 = s.engine.step(s.state, { type: 'answer', promptId: 'pray-confirm', value: 'no' });
    expect(r3.prompt).toBeNull();
    expect(keys(r3.events)).not.toContain('pray.begin');
  });

  test('Confirm: six answers that are neither "yes" nor "no" decline', () => {
    const s = room(['@.'], { [OPT.paranoid]: ['Confirm', 'pray'] });
    s.engine.step(s.state, { type: 'mod', action: 'nh:pray' });
    let r = s.engine.step(s.state, { type: 'answer', promptId: 'pray-confirm', value: 'x' });
    for (let i = 0; i < 4; i++) {
      expect(r.prompt?.key).toBe('paranoid.again');
      r = s.engine.step(s.state, { type: 'answer', promptId: 'pray-confirm', value: 'x' });
    }
    expect(r.prompt?.key).toBe('paranoid.again');
    r = s.engine.step(s.state, { type: 'answer', promptId: 'pray-confirm', value: 'x' });
    expect(r.prompt).toBeNull();
    expect(keys(r.events)).not.toContain('pray.begin');
  });

  test('trap off: she steps onto a seen trap without asking', () => {
    const on = room(['@..']);
    on.level.traps.push({ def: 'nh:squeaky_board' as DefId, x: 1, y: 0, seen: true });
    expect(on.engine.step(on.state, { type: 'move', dir: 'e' }).prompt?.id).toBe('trap-confirm');
    const off = room(['@..'], { [OPT.paranoid]: ['pray', 'swim'] });
    off.level.traps.push({ def: 'nh:squeaky_board' as DefId, x: 1, y: 0, seen: true });
    expect(off.engine.step(off.state, { type: 'move', dir: 'e' }).prompt).toBeNull();
    expect(heroAt(off.state)).toEqual({ x: 1, y: 0 });
  });

  test('swim off: she walks into known water without asking', () => {
    const pool = (opts: Record<string, Json>) => {
      const s = room(['@..'], opts);
      s.level.palette.push(T.pool);
      s.level.cells[1] = s.level.palette.length - 1;
      s.state.memory['dlvl1']![1] = 1; // she has seen it
      return s;
    };
    const on = pool({});
    expect(on.engine.step(on.state, { type: 'move', dir: 'e' }).prompt?.id).toBe('swim-confirm');
    const off = pool({ [OPT.paranoid]: ['pray', 'trap'] });
    expect(off.engine.step(off.state, { type: 'move', dir: 'e' }).prompt).toBeNull();
    expect(off.state.gameOver !== null || heroAt(off.state).x !== 0).toBe(true);
  });

  test('quit: "Really quit without saving?" wants "yes"', () => {
    const s = room(['@.'], { [OPT.paranoid]: ['quit'] });
    const r = s.engine.step(s.state, { type: 'mod', action: 'nh:quit' });
    expect(r.prompt).toMatchObject({ id: 'quit-confirm', kind: 'text' });
    s.engine.step(s.state, { type: 'answer', promptId: 'quit-confirm', value: 'yes' });
    expect(s.state.gameOver?.kind).toBe('quit');
  });
});

describe('pushweapon', () => {
  test('on: the weapon wielded before becomes the alternate one', () => {
    for (const push of [false, true]) {
      const s = room(['@.'], { [OPT.pushweapon]: push });
      const dagger = give(s.state, 'nh:dagger', true);
      const sword = give(s.state, 'nh:long_sword');
      s.engine.step(s.state, { type: 'mod', action: 'nh:wield', args: { item: sword } });
      expect(getPlayer(s.state) && s.state.entities[String(sword)]?.c.item?.equipped).toBe(
        'weapon',
      );
      expect(swapWep({ state: s.state })?.id ?? null).toBe(push ? dagger : null);
    }
  });
});

describe('travel', () => {
  test('off: tapping a far square offers one step toward it instead of travel', () => {
    const on = room(['@....']);
    const far = { kind: 'cell', pos: { x: 4, y: 0 } } as const;
    expect(
      on.engine
        .query(on.state)
        .actionsFor(far)
        .map((o) => o.labelKey),
    ).toContain('action.travel');
    const off = room(['@....'], { [OPT.travel]: false });
    const offers = off.engine.query(off.state).actionsFor(far);
    expect(offers.map((o) => o.labelKey)).not.toContain('action.travel');
    expect(offers.find((o) => o.labelKey === 'action.step_toward')?.action).toEqual({
      type: 'move',
      dir: 'e',
    });
  });
});

describe('mention_walls', () => {
  test('says what stops her: stone, a wall, the edge of the map', () => {
    const on = room(['@ ', '-.'], { [OPT.mentionWalls]: true });
    expect(keys(on.engine.step(on.state, { type: 'move', dir: 'e' }).events)).toContain(
      'move.solid_stone',
    );
    const ev = on.engine.step(on.state, { type: 'move', dir: 's' }).events;
    expect(ev.some((e) => e.type === 'msg' && e.key === 'move.its')).toBe(true);
    const r = on.engine.step(on.state, { type: 'move', dir: 'n' });
    expect(keys(r.events)).toContain('move.as_far_as_possible');
    expect(render({ key: 'move.its', params: { what: '@terrain.wall' } })).toBe("It's a wall.");
    const off = room(['@ ']);
    expect(keys(off.engine.step(off.state, { type: 'move', dir: 'e' }).events)).toEqual([]);
  });
});

describe('implicit_uncursed', () => {
  test('off: "uncursed" is shown even where it is implied', () => {
    for (const implicit of [true, false]) {
      const s = room(['@.'], { [OPT.implicitUncursed]: implicit });
      const w = give(s.state, 'nh:wand_of_striking');
      s.state.entities[String(w)]!.c.item!.known.spe = true;
      const name = render(doname(s.state, s.engine.registry, s.state.entities[String(w)]!));
      expect(name.includes('uncursed')).toBe(!implicit);
    }
  });
});
