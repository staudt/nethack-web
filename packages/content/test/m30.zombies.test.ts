// m30 step 3: zombies rising and the buried elsewhere. A buried corpse waiting to zombify rises
// as its zombie form and claws itself out of the ground, leaving a pit, unless a trap is in the
// way (it then rots as a zombie's corpse); the hero's tread (not a stealthy one's) shortens the
// wait to two thirds; a zombie's bare-handed kill rises as a zombie; a monster trapped in a pit
// with a boulder leaves its corpse buried; object and trap detection find buried things, a
// probe down lists them; a leprechaun out of sight buries its gold, which digging brings back.
// Outcomes are asserted on the objects and monsters; where draws decide (corpse_chance(), a
// claw's hit, leppie_stash()'s rn2(4)) the tests retry or search seeds.
// ref: src/do.c zombify_mon(), revive_corpse(), revive_mon(); src/zap.c revive(),
// zombie_can_dig(); src/mon.c zombie_form(), zombie_maker(), xkilled(), make_corpse();
// src/hack.c disturb_buried_zombies(); src/monmove.c leppie_stash(); src/detect.c
// object_detect(), display_trap_map(); src/invent.c display_binventory()
import {
  createEngine,
  getPlayer,
  itemShownId,
  itemsAt,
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
import { BOULDER } from '../src/boulder';
import { buryAnObj } from '../src/bury';
import { buriedAt, buriedLoc } from '../src/buriedstate';
import { isBoxTrapped, setBoxTrapped } from '../src/btrapstate';
import { objectDetect, trapDetect } from '../src/detectobj';
import { addToInventory, mkgold, mksobj } from '../src/items';
import { mattackm } from '../src/mhitm';
import { monsterDied } from '../src/mondeath';
import { leppieStash } from '../src/monmove';
import { P, setIntrinsic, setItimeout } from '../src/props';
import { TRAP, maketrap } from '../src/trap';
import { setMtrapped } from '../src/trapstate';
import { ZOMBIFY_MON, zombieForm } from '../src/zombify';
import { messagesEn } from '../src/messages.en';
import { readobjnam, wishNames } from '../src/objnam_read';
import { mkWished } from '../src/wish';
import { addMon, setup } from './helpers';
import { obj, render } from './itemHelpers';

const probe: { fn: (ctx: Ctx) => void } = { fn: () => undefined };
const probeMod: Mod = {
  id: 'zo',
  version: '1',
  register(api) {
    api.defineAction({
      id: 'zo:run',
      labelKey: 'zo',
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
/** Runs `fn` with a step's ctx (a probe step costs no time); the rendered messages. */
function run(state: GameState, fn: (ctx: Ctx) => void): string[] {
  probe.fn = fn;
  return texts(engine.step(state, { type: 'mod', action: 'zo:run' as DefId }).events);
}
const act = (state: GameState, a: PlayerAction): string[] => texts(engine.step(state, a).events);
const wait = (state: GameState): string[] => act(state, { type: 'wait' } as PlayerAction);
const ent = (s: GameState, id: EntityId): Entity | undefined => s.entities[String(id)];
const make = (s: GameState, def: string, x: number, y: number, corpseOf?: string): Entity => {
  let id = 0;
  run(s, (ctx) => {
    id = mksobj(ctx, obj(def), {
      init: false,
      at: { level: 'dlvl1', x, y },
      ...(corpseOf ? { corpseOf: corpseOf as DefId } : {}),
    });
  });
  return ent(s, id) as Entity;
};
const timersOf = (s: GameState, id: EntityId) =>
  s.timers.filter((t) => (t.data as { id?: number } | null)?.id === id);
const monstersOf = (s: GameState, def: string): Entity[] =>
  Object.values(s.entities).filter((e) => e.def === def && e.c.monster);

/** A buried corpse of `kind` at (x, y) whose rot timer is replaced by a `turns` zombify timer. */
function buriedZombie(s: GameState, kind: string, x: number, y: number, turns: number): Entity {
  const corpse = make(s, 'nh:corpse', x, y, kind);
  run(s, (ctx) => {
    expect(buryAnObj(ctx, corpse)).toBe('buried');
    ctx.state.timers = ctx.state.timers.filter(
      (t) => (t.data as { id?: number } | null)?.id !== corpse.id,
    );
    ctx.schedule(turns, ZOMBIFY_MON, { id: corpse.id });
  });
  return corpse;
}

const ROOM = ['-----------', '|.........|', '|.@.......|', '|.........|', '-----------'];

describe('zombie_form()', () => {
  test('the kinds that rise as zombies, and those that do not', () => {
    const defs = engine.registry;
    const z = (id: string): DefId | null => zombieForm({ defs }, defs.monster(id as DefId));
    expect(z('nh:kobold')).toBe('nh:kobold_zombie');
    expect(z('nh:gnome_lord')).toBe('nh:gnome_zombie');
    expect(z('nh:hill_orc')).toBe('nh:orc_zombie');
    expect(z('nh:dwarf')).toBe('nh:dwarf_zombie');
    expect(z('nh:hobbit')).toBeNull(); // S_HUMANOID but not a dwarf
    expect(z('nh:woodland_elf')).toBe('nh:elf_zombie');
    expect(z('nh:human')).toBe('nh:human_zombie');
    expect(z('nh:keystone_kop')).toBe('nh:human_zombie');
    expect(z('nh:ettin')).toBe('nh:ettin_zombie');
    expect(z('nh:hill_giant')).toBe('nh:giant_zombie');
    expect(z('nh:kobold_zombie')).toBeNull(); // already a zombie
    expect(z('nh:jackal')).toBeNull();
  });
});

describe('a buried corpse waiting to zombify', () => {
  test('rises as its zombie form, clawing out of the ground into a pit', () => {
    const t = setup(ROOM, 1);
    const corpse = buriedZombie(t.state, 'nh:kobold', 7, 2, 3);
    const out: string[] = [];
    for (let i = 0; i < 6 && ent(t.state, corpse.id); i++) out.push(...wait(t.state));
    expect(ent(t.state, corpse.id)).toBeUndefined();
    const [z] = monstersOf(t.state, 'nh:kobold_zombie');
    expect(z?.c.pos).toMatchObject({ x: 7, y: 2 });
    expect(out).toContain('A kobold zombie claws itself out of the ground!');
    expect(t.level.traps).toContainEqual(
      expect.objectContaining({ def: TRAP.pit, x: 7, y: 2, seen: true }),
    );
  });

  test('what else lay buried there comes up into its pit', () => {
    const t = setup(ROOM, 1);
    const dagger = make(t.state, 'nh:dagger', 7, 2);
    run(t.state, (ctx) => buryAnObj(ctx, dagger));
    const corpse = buriedZombie(t.state, 'nh:gnome', 7, 2, 2);
    for (let i = 0; i < 5 && ent(t.state, corpse.id); i++) wait(t.state);
    expect(monstersOf(t.state, 'nh:gnome_zombie')).toHaveLength(1);
    expect(buriedAt(t.state, 'dlvl1', 7, 2)).toEqual([]);
    expect(itemsAt(engine.registry, t.state, 'dlvl1', 7, 2).map((e) => e.id)).toContain(dagger.id);
  });

  test('under a trap it cannot dig itself out: it stays buried as a zombie corpse and rots', () => {
    const t = setup(ROOM, 1);
    t.level.traps.push({ def: TRAP.squeaky, x: 7, y: 2, seen: true });
    const corpse = buriedZombie(t.state, 'nh:kobold', 7, 2, 2);
    const out: string[] = [];
    for (let i = 0; i < 4; i++) out.push(...wait(t.state));
    expect(monstersOf(t.state, 'nh:kobold_zombie')).toEqual([]);
    expect(ent(t.state, corpse.id)?.c.item?.corpseOf).toBe('nh:kobold_zombie');
    expect(buriedLoc(t.state, corpse.id)).toEqual({ level: 'dlvl1', x: 7, y: 2 });
    // set_corpsenm() gave it a rot timer, so revive_mon() says nothing and adds none
    expect(timersOf(t.state, corpse.id).map((x) => x.kind)).toEqual(['nh:rot_corpse']);
    expect(out).not.toContain('You feel less hassled.');
  });

  test("her tread next to it cuts the wait to two thirds; a stealthy hero's does not", () => {
    for (const stealthy of [false, true]) {
      const t = setup(ROOM, 1);
      setIntrinsic(getPlayer(t.state), P.STEALTH, stealthy);
      const corpse = buriedZombie(t.state, 'nh:kobold', 4, 2, 300);
      const at0 = timersOf(t.state, corpse.id)[0]!.at;
      const turn0 = t.state.turn;
      act(t.state, { type: 'move', dir: 'e' } as PlayerAction); // onto (3, 2), next to it
      expect(getPlayer(t.state).c.pos).toMatchObject({ x: 3, y: 2 });
      const at1 = timersOf(t.state, corpse.id)[0]!.at;
      if (stealthy) expect(at1).toBe(at0);
      else
        expect(Math.abs(at1 - turn0 - Math.trunc(((at0 - turn0) * 2) / 3))).toBeLessThanOrEqual(1);
    }
  });

  test('a buried troll reviving digs itself out the same way', () => {
    const t = setup(ROOM, 1);
    const corpse = make(t.state, 'nh:corpse', 7, 2, 'nh:troll');
    run(t.state, (ctx) => {
      buryAnObj(ctx, corpse);
      ctx.state.timers = ctx.state.timers.filter(
        (x) => (x.data as { id?: number } | null)?.id !== corpse.id,
      );
      ctx.schedule(2, 'nh:revive_mon' as DefId, { id: corpse.id });
    });
    const out: string[] = [];
    for (let i = 0; i < 4 && ent(t.state, corpse.id); i++) out.push(...wait(t.state));
    expect(monstersOf(t.state, 'nh:troll')).toHaveLength(1);
    expect(out).toContain('A troll claws itself out of the ground!');
  });

  test('a buried corpse more than a square away is left alone', () => {
    const t = setup(ROOM, 1);
    setIntrinsic(getPlayer(t.state), P.STEALTH, false);
    const corpse = buriedZombie(t.state, 'nh:kobold', 6, 2, 300);
    const at0 = timersOf(t.state, corpse.id)[0]!.at;
    act(t.state, { type: 'move', dir: 'e' } as PlayerAction);
    expect(timersOf(t.state, corpse.id)[0]!.at).toBe(at0);
  });
});

describe("a zombie's kill rises as a zombie", () => {
  test('a gnome zombie clawing a gnome to death leaves a corpse that rises as a gnome zombie', () => {
    let checked = false;
    for (let seed = 1; seed <= 40 && !checked; seed++) {
      const t = setup(ROOM, seed);
      const zid = addMon(t.state, 'nh:gnome_zombie', 6, 2);
      const gid = addMon(t.state, 'nh:gnome', 7, 2);
      ent(t.state, gid)!.c.hp = { cur: 1, max: 1 };
      run(t.state, (ctx) => {
        for (let i = 0; i < 30 && ent(ctx.state, gid)?.c.monster; i++) mattackm(ctx, zid, gid);
      });
      if (ent(t.state, gid)?.c.monster) continue;
      const corpse = itemsAt(engine.registry, t.state, 'dlvl1', 7, 2).find(
        (e) => e.def === 'nh:corpse' && e.c.item?.corpseOf === 'nh:gnome',
      );
      if (!corpse) continue; // corpse_chance() left none
      const left = timersOf(t.state, corpse.id);
      expect(left.map((x) => x.kind)).toEqual([ZOMBIFY_MON]);
      const turns = left[0]!.at - t.state.turn;
      expect(turns >= 5 && turns <= 19).toBe(true);
      delete t.state.entities[String(zid)]; // the killer goes away
      for (let i = 0; i < 25 && ent(t.state, corpse.id); i++) wait(t.state);
      expect(ent(t.state, corpse.id)).toBeUndefined();
      expect(monstersOf(t.state, 'nh:gnome_zombie')).toHaveLength(1);
      checked = true;
    }
    expect(checked).toBe(true);
  });

  test('a jackal killing a gnome leaves an ordinary corpse', () => {
    let checked = false;
    for (let seed = 1; seed <= 40 && !checked; seed++) {
      const t = setup(ROOM, seed);
      const jid = addMon(t.state, 'nh:jackal', 6, 2);
      const gid = addMon(t.state, 'nh:gnome', 7, 2);
      ent(t.state, gid)!.c.hp = { cur: 1, max: 1 };
      run(t.state, (ctx) => {
        for (let i = 0; i < 30 && ent(ctx.state, gid)?.c.monster; i++) mattackm(ctx, jid, gid);
      });
      const corpse = itemsAt(engine.registry, t.state, 'dlvl1', 7, 2).find(
        (e) => e.def === 'nh:corpse',
      );
      if (ent(t.state, gid)?.c.monster || !corpse) continue;
      expect(timersOf(t.state, corpse.id).map((x) => x.kind)).toEqual(['nh:rot_corpse']);
      checked = true;
    }
    expect(checked).toBe(true);
  });
});

describe('a wished-for "zombifying" corpse', () => {
  test('rises as a zombie 10..14 turns later', () => {
    const t = setup(ROOM, 1);
    const spec = readobjnam(
      'zombifying kobold corpse',
      wishNames(t.state, engine.registry, messagesEn),
    );
    if (spec === null || spec === 'nothing') throw new Error('no spec');
    expect(spec.zombify).toBe(true);
    let id = 0;
    run(t.state, (ctx) => {
      id = mkWished(ctx, spec, { wizard: true })!;
    });
    const z = timersOf(t.state, id).find((x) => x.kind === ZOMBIFY_MON);
    expect(z).toBeDefined();
    const turns = z!.at - t.state.turn;
    expect(turns >= 10 && turns <= 14).toBe(true);
  });
});

describe('a corpse that ends up buried', () => {
  test('a giant trapped in a pit with a boulder: its corpse is buried under the filled pit', () => {
    let checked = false;
    for (let seed = 1; seed <= 40 && !checked; seed++) {
      const t = setup(ROOM, seed);
      const gid = addMon(t.state, 'nh:hill_giant', 4, 2);
      t.level.traps.push({ def: TRAP.pit, x: 4, y: 2, seen: true });
      const b = make(t.state, BOULDER, 1, 1);
      const out = run(t.state, (ctx) => {
        setMtrapped(ctx, gid, true);
        delete ctx.state.entities[String(b.id)]!.c.pos;
        addToInventory(ctx, gid, b.id);
        monsterDied(ctx, gid, true);
      });
      const buried = buriedAt(t.state, 'dlvl1', 4, 2).filter((e) => e.def === 'nh:corpse');
      if (buried.length === 0) continue; // corpse_chance() left none
      expect(out).toContain("The hill giant's corpse ends up buried.");
      expect(out).toContain('The boulder fills a pit.');
      expect(
        itemsAt(engine.registry, t.state, 'dlvl1', 4, 2).some((e) => e.def === 'nh:corpse'),
      ).toBe(false);
      checked = true;
    }
    expect(checked).toBe(true);
  });
});

describe('detection finds buried objects', () => {
  test('object detection maps a buried ring; an object on the floor there shows over it', () => {
    const t = setup(ROOM, 1);
    const ring = make(t.state, 'nh:ring_of_adornment', 7, 3);
    const dagger = make(t.state, 'nh:dagger', 8, 1);
    make(t.state, 'nh:arrow', 8, 1);
    run(t.state, (ctx) => {
      buryAnObj(ctx, ring);
      buryAnObj(ctx, dagger); // a buried dagger under an arrow on the floor
    });
    // blind, so that the detected objects stay in her memory (seen squares show what is there)
    setItimeout(t.state, getPlayer(t.state), P.BLINDED, 50);
    const out = run(t.state, (ctx) => {
      objectDetect(ctx, null);
    });
    expect(out).toContain('You detect the presence of objects.');
    const mem = t.state.objectMemory['dlvl1'] ?? {};
    const w = t.level.width;
    expect(mem[String(3 * w + 7)]).toBe(itemShownId(engine.registry, t.state, ring));
    expect(mem[String(1 * w + 8)]).toBe('nh:arrow');
  });

  test('only a buried object under her: "You sense objects nearby."', () => {
    const t = setup(ROOM, 1);
    const ring = make(t.state, 'nh:ring_of_adornment', 2, 2);
    run(t.state, (ctx) => buryAnObj(ctx, ring));
    const out = run(t.state, (ctx) => {
      objectDetect(ctx, null);
    });
    expect(out).toContain('You sense objects nearby.');
  });

  test('trap detection finds a trapped chest buried away from her', () => {
    const t = setup(ROOM, 1);
    const chest = make(t.state, 'nh:chest', 8, 3);
    run(t.state, (ctx) => {
      setBoxTrapped(ctx, chest.id, true);
      buryAnObj(ctx, chest);
    });
    expect(isBoxTrapped(t.state, chest.id)).toBe(true);
    const out = run(t.state, (ctx) => {
      trapDetect(ctx, { buc: 'uncursed', cls: 'scroll', item: null });
    });
    expect(out).toContain('You feel entrapped.');
  });

  test('a probe down lists what is buried under her', () => {
    const t = setup(ROOM, 1);
    const dagger = make(t.state, 'nh:dagger', 2, 2);
    run(t.state, (ctx) => buryAnObj(ctx, dagger));
    const wand = make(t.state, 'nh:wand_of_probing', 1, 1);
    run(t.state, (ctx) => {
      delete ctx.state.entities[String(wand.id)]!.c.pos;
      addToInventory(ctx, ctx.state.playerId, wand.id);
      wand.c.item!.spe = 5;
    });
    const first = engine.step(t.state, {
      type: 'mod',
      action: 'nh:zap' as DefId,
      args: { item: wand.id },
    });
    const p = t.state.pendingPrompt?.prompt;
    expect(p).toBeDefined();
    const events = [
      ...first.events,
      ...engine.step(t.state, { type: 'answer', promptId: p!.id, value: 'down' as never }).events,
    ];
    expect(texts(events)).toContain('You probe beneath the floor.');
    expect(texts(events)).not.toContain('Your probe reveals nothing.');
    const lists = events.flatMap((e) => (e.type === 'list' ? [e] : []));
    expect(lists.map((l) => l.titleKey)).toContain('zap.probe.buried');
  });
});

describe("a leprechaun's stash", () => {
  test('out of her sight on room floor it buries its gold (3 times in 4); digging brings it back', () => {
    const t = setup(ROOM, 1);
    setIntrinsic(getPlayer(t.state), P.INVIS, true);
    const lid = addMon(t.state, 'nh:leprechaun', 7, 2);
    run(t.state, (ctx) => {
      const g = mkgold(ctx, 50, { level: 'dlvl1', x: 7, y: 2 });
      const gold = itemsAt(ctx.defs, ctx.state, 'dlvl1', 7, 2).find(
        (e) => e.def === 'nh:gold_piece',
      )!;
      delete gold.c.pos;
      addToInventory(ctx, lid, gold.id);
      expect(g).toBeDefined();
    });
    run(t.state, (ctx) => {
      for (let i = 0; i < 30 && buriedAt(ctx.state, 'dlvl1', 7, 2).length === 0; i++)
        leppieStash(ctx, ent(ctx.state, lid)!);
    });
    const buried = buriedAt(t.state, 'dlvl1', 7, 2);
    expect(buried.map((e) => [e.def, e.c.item?.quantity])).toEqual([['nh:gold_piece', 50]]);
    expect(Object.values(t.state.entities).some((e) => e.c.item?.carriedBy === lid)).toBe(false);
    run(t.state, (ctx) => maketrap(ctx, 'dlvl1', 7, 2, TRAP.pit));
    expect(itemsAt(engine.registry, t.state, 'dlvl1', 7, 2).map((e) => e.def)).toEqual([
      'nh:gold_piece',
    ]);
  });

  test('on a trap, or where it can see her, it keeps its gold', () => {
    for (const trap of [true, false]) {
      const t = setup(ROOM, 1);
      if (trap) {
        setIntrinsic(getPlayer(t.state), P.INVIS, true);
        t.level.traps.push({ def: TRAP.squeaky, x: 7, y: 2, seen: true });
      }
      const lid = addMon(t.state, 'nh:leprechaun', 7, 2);
      run(t.state, (ctx) => {
        mkgold(ctx, 50, { level: 'dlvl1', x: 7, y: 2 });
        const gold = itemsAt(ctx.defs, ctx.state, 'dlvl1', 7, 2).find(
          (e) => e.def === 'nh:gold_piece',
        )!;
        delete gold.c.pos;
        addToInventory(ctx, lid, gold.id);
        for (let i = 0; i < 30; i++) leppieStash(ctx, ent(ctx.state, lid)!);
      });
      expect(buriedAt(t.state, 'dlvl1', 7, 2)).toEqual([]);
      expect(Object.values(t.state.entities).some((e) => e.c.item?.carriedBy === lid)).toBe(true);
    }
  });
});
