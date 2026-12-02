// m32 step 1: doors and stairs. Opening rolls `rnl(20) < (Str + Dex + Con) / 3` ("The door
// resists!"), by the Open action and by walking into the door (C's autoopen), and the bump when
// she cannot open it; a locked door offers her key; #close with its refusals and its own roll;
// the burdened fall down the stairs; maybe_wail(). Rolls are asserted over seeds on cloned
// states, never on one lucky seed.
// ref: src/lock.c doopen_indir(), obstructed(), doclose(); src/hack.c test_move(), losehp(),
// maybe_wail(); src/do.c goto_level()
import {
  getLevel,
  getPlayer,
  seedRng,
  type Ctx,
  type DefId,
  type GameEvent,
  type GameState,
  type PlayerAction,
} from '@nh/core';
import { describe, expect, test } from 'vitest';
import { T, messagesEn } from '../src/index';
import { losehp } from '../src/hp';
import { mksobj } from '../src/items';
import { P, setIntrinsic, setItimeout } from '../src/props';
import { setTerrain } from '../src/terrain';
import { setUtrap } from '../src/trapstate';
import { addMon, playAs, setup } from './helpers';
import { ctxFor, obj, render } from './itemHelpers';

type S = ReturnType<typeof setup>;

const texts = (events: readonly GameEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : []));

const open = (dir: string): PlayerAction => ({
  type: 'mod',
  action: 'nh:open' as DefId,
  args: { dir },
});
const close = (dir?: string): PlayerAction => ({
  type: 'mod',
  action: 'nh:close' as DefId,
  ...(dir ? { args: { dir } } : {}),
});

function attrs(state: GameState, str: number, dex: number, con: number): void {
  Object.assign(getPlayer(state).c.attributes ?? {}, { str, dex, con });
}

const terrainAt = (state: GameState, x: number, y: number): DefId => {
  const l = getLevel(state);
  return l.palette[l.cells[y * l.width + x] ?? 0] as DefId;
};

/** A copy of the game with its own RNG seed. */
function reseeded(state: GameState, seed: number): GameState {
  const s = structuredClone(state);
  s.rng.core = seedRng(seed);
  return s;
}

const step = (m: S, state: GameState, a: PlayerAction): GameEvent[] =>
  m.engine.stepAll(state, a).events;

// a door in a vertical wall east of her
const DOOR = ['.|.', '@+.', '.|.'];

describe('opening a door', () => {
  test('with Str, Dex and Con 3 it resists or opens, a turn either way', () => {
    const m = setup(DOOR);
    attrs(m.state, 3, 3, 3);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40 && seen.size < 2; seed++) {
      const s = reseeded(m.state, seed);
      const turn = s.turn;
      const t = texts(step(m, s, open('e')));
      expect(s.turn).toBe(turn + 1);
      if (t.includes('The door resists!')) {
        seen.add('resists');
        expect(terrainAt(s, 1, 1)).toBe(T.door_closed);
      } else {
        expect(t).toContain('The door opens.');
        expect(terrainAt(s, 1, 1)).toBe(T.door_open_v);
        seen.add('opens');
      }
    }
    expect([...seen].sort()).toEqual(['opens', 'resists']);
  });

  test('with 18s and Luck 0 it opens nearly always', () => {
    const m = setup(DOOR);
    attrs(m.state, 18, 18, 18);
    let opened = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = reseeded(m.state, seed);
      step(m, s, open('e'));
      if (terrainAt(s, 1, 1) === T.door_open_v) opened++;
    }
    // rnl(20) < 18: 18 in 20 with Luck 0
    expect(opened).toBeGreaterThanOrEqual(30);
  });

  test('walking into the door rolls the same way', () => {
    const m = setup(DOOR);
    attrs(m.state, 3, 3, 3);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 40 && seen.size < 2; seed++) {
      const s = reseeded(m.state, seed);
      const turn = s.turn;
      const t = texts(step(m, s, { type: 'move', dir: 'e' }));
      expect(s.turn).toBe(turn + 1);
      expect(getPlayer(s).c.pos).toMatchObject({ x: 0, y: 1 });
      seen.add(t.includes('The door resists!') ? 'resists' : 'opens');
    }
    expect(seen.size).toBe(2);
  });

  test('fumbling, she bumps into it (a move); confused with good Dex: "That door is closed."', () => {
    const m = setup(DOOR);
    attrs(m.state, 18, 18, 18);
    const s = structuredClone(m.state);
    setItimeout(s, getPlayer(s), P.FUMBLING, 1000);
    const turn = s.turn;
    const t = texts(step(m, s, { type: 'move', dir: 'e' }));
    expect(t).toContain('Ouch!  You bump into a door.');
    expect(s.turn).toBe(turn + 1);
    expect(terrainAt(s, 1, 1)).toBe(T.door_closed);

    const c = structuredClone(m.state);
    setItimeout(c, getPlayer(c), P.CONFUSION, 1000);
    // (confusion may turn the step aside: retry over seeds until it goes east)
    let said = false;
    for (let seed = 1; seed <= 40 && !said; seed++) {
      const k = reseeded(c, seed);
      const before = k.turn;
      const tt = texts(step(m, k, { type: 'move', dir: 'e' }));
      if (getPlayer(k).c.pos?.x === 0 && tt.includes('That door is closed.')) {
        said = true;
        expect(k.turn).toBe(before);
        expect(terrainAt(k, 1, 1)).toBe(T.door_closed);
      }
    }
    expect(said).toBe(true);
  });

  test('a locked door with a key at hand asks "Unlock it with your skeleton key?"', () => {
    const m = setup(['.|.', '@X.', '.|.']);
    mksobj(ctxFor(m.state), obj('nh:skeleton_key'), { carriedBy: m.state.playerId });
    for (const a of [open('e'), { type: 'move', dir: 'e' } as PlayerAction]) {
      const s = structuredClone(m.state);
      const turn = s.turn;
      const t = texts(step(m, s, a));
      expect(t).toContain('This door is locked.');
      expect(s.turn).toBe(turn);
      const p = s.pendingPrompt;
      expect(p && render({ key: p.prompt.key, params: p.prompt.params ?? {} })).toBe(
        'Unlock it with your key?',
      );
      step(m, s, { type: 'answer', promptId: p?.prompt.id ?? '', value: true });
      // she works on the lock (or it gave at once)
      const xlock = (s.modData['nh'] as { xlock?: { door?: unknown } }).xlock;
      expect(xlock?.door !== undefined || terrainAt(s, 1, 1) === T.door_closed).toBe(true);
    }
  });

  test('a locked door without a key: no question, no time', () => {
    const m = setup(['.|.', '@X.', '.|.']);
    const turn = m.state.turn;
    const t = texts(step(m, m.state, { type: 'move', dir: 'e' }));
    expect(t).toEqual(['This door is locked.']);
    expect(m.state.pendingPrompt).toBeNull();
    expect(m.state.turn).toBe(turn);
  });

  test('travel stops at a closed door: "That door is closed."', () => {
    const m = setup(['.|...', '@+...', '.|...']);
    attrs(m.state, 18, 18, 18);
    const turn = m.state.turn;
    const t = texts(
      step(m, m.state, { type: 'mod', action: 'nh:travel' as DefId, args: { x: 4, y: 1 } }),
    );
    expect(t).toContain('That door is closed.');
    expect(terrainAt(m.state, 1, 1)).toBe(T.door_closed);
    expect(m.state.turn).toBe(turn);
  });
});

describe('#close', () => {
  const OPEN = ['.|.', '@o.', '.|.'];
  function opened(seed = 1): S {
    const m = setup(OPEN, seed);
    setTerrain(getLevel(m.state), 1, 1, T.door_open_v);
    m.wait(); // she sees it open
    return m;
  }
  const offers = (m: S) =>
    m.engine
      .query(m.state)
      .actionsFor({ kind: 'self' })
      .filter((o) => o.action.type === 'mod' && o.action.action === 'nh:close');

  test('offered on herself only next to an open door or a doorway; the door cell still walks', () => {
    const m = opened();
    expect(offers(m)).toHaveLength(1);
    expect(messagesEn['action.nh:close']).toBe('Close a door');
    const cell = m.engine.query(m.state).actionsFor({ kind: 'cell', pos: { x: 1, y: 1 } });
    expect(cell[0]?.action).toEqual({ type: 'move', dir: 'e' });
    expect(cell.some((o) => o.action.type === 'mod' && o.action.action === 'nh:close')).toBe(false);
    expect(offers(setup(['...', '.@.', '...']))).toHaveLength(0);
    expect(offers(setup(DOOR))).toHaveLength(0); // closed: nothing to close
    expect(offers(setup(['.|.', '@o.', '.|.']))).toHaveLength(1); // a doorway
  });

  test('the offer asks for a direction; the door closes with good stats over seeds', () => {
    const m = opened();
    attrs(m.state, 18, 18, 18);
    const s = structuredClone(m.state);
    step(m, s, close());
    expect(s.pendingPrompt?.prompt.kind).toBe('direction');
    let closed = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const k = reseeded(s, seed);
      const turn = k.turn;
      const t = texts(step(m, k, { type: 'answer', promptId: 'close-direction', value: 'e' }));
      expect(k.turn).toBe(turn + 1);
      if (t.includes('The door closes.')) {
        closed++;
        expect(terrainAt(k, 1, 1)).toBe(T.door_closed);
      } else expect(t).toContain('The door resists!');
    }
    // rn2(25) < 18
    expect(closed).toBeGreaterThanOrEqual(10);
  });

  test('with Str, Dex and Con 3 it resists or closes', () => {
    const m = opened();
    attrs(m.state, 3, 3, 3);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60 && seen.size < 2; seed++) {
      const k = reseeded(m.state, seed);
      const t = texts(step(m, k, close('e')));
      seen.add(
        t.includes('The door closes.')
          ? 'closes'
          : t.includes('The door resists!')
            ? 'resists'
            : '?',
      );
    }
    expect([...seen].sort()).toEqual(['closes', 'resists']);
  });

  test('the refusals', () => {
    const m = opened();
    const say = (s: GameState, a: PlayerAction): { t: string[]; dt: number } => {
      const turn = s.turn;
      const t = texts(step(m, s, a));
      return { t, dt: s.turn - turn };
    };
    expect(say(structuredClone(m.state), close('self'))).toEqual({
      t: ['You are in the way!'],
      dt: 1,
    });
    expect(say(structuredClone(m.state), close('w'))).toEqual({
      t: ['You see no door there.'],
      dt: 0,
    });
    const doorway = setup(['.|.', '@o.', '.|.']);
    expect(texts(step(doorway, doorway.state, close('e')))).toEqual(['This doorway has no door.']);
    const shut = setup(DOOR);
    expect(texts(step(shut, shut.state, close('e')))).toEqual(['This door is already closed.']);
    // something in the doorway
    const g = structuredClone(m.state);
    addMon(g, 'nh:gnome', 1, 1, { asleep: true, peaceful: true });
    m.engine.stepAll(g, { type: 'search' }); // she sees it
    expect(texts(step(m, g, close('e')))).toContain('The gnome blocks the way!');
    expect(terrainAt(g, 1, 1)).toBe(T.door_open_v);
    const d = structuredClone(m.state);
    mksobj(ctxFor(d), obj('nh:dagger'), { at: { level: 'dlvl1', x: 1, y: 1 } });
    expect(say(d, close('e'))).toEqual({ t: ["Something's in the way."], dt: 0 });
    // in a pit: before the direction
    const p = structuredClone(m.state);
    setUtrap(ctxFor(p), 3, 'pit');
    expect(texts(step(m, p, close()))).toEqual(["You can't reach over the edge of the pit."]);
    expect(p.pendingPrompt).toBeNull();
  });
});

describe('down the stairs', () => {
  const STAIRS = Array.from({ length: 12 }, (_, y) => (y === 1 ? '..@.........' : '............'));
  function onStairs(): S {
    const m = setup(STAIRS);
    setTerrain(getLevel(m.state), 2, 1, T.stairs_down);
    getPlayer(m.state).c.hp = { cur: 50, max: 50 };
    return m;
  }
  const down: PlayerAction = { type: 'mod', action: 'nh:down' as DefId };

  test('burdened, she falls for 1-3 HP; unburdened, none', () => {
    const m = onStairs();
    const light = structuredClone(m.state);
    const t0 = texts(step(m, light, down));
    expect(light.currentLevel).not.toBe('dlvl1');
    expect(t0).not.toContain('You fall down the stairs.');
    expect(getPlayer(light).c.hp?.cur).toBe(50);

    const heavy = structuredClone(m.state);
    for (let i = 0; i < 4; i++)
      mksobj(ctxFor(heavy), obj('nh:plate_mail'), { carriedBy: heavy.playerId });
    // rnd(3): with 3 HP left the tumble kills her in some seeds and not in others, with 4 never
    // (the new level's monsters act after the fall, so the killer tells the tumble apart)
    const tumbled = (hp: number): Set<boolean> => {
      const out = new Set<boolean>();
      for (let seed = 1; seed <= 30; seed++) {
        const k = reseeded(heavy, seed);
        getPlayer(k).c.hp = { cur: hp, max: 50 };
        const t = texts(step(m, k, down));
        expect(t).toContain('You fall down the stairs.');
        out.add(k.gameOver?.killer === '@killer.stairs_tumble');
      }
      return out;
    };
    expect([...tumbled(3)].sort()).toEqual([false, true]);
    expect([...tumbled(4)]).toEqual([false]);
    expect([...tumbled(1)]).toEqual([true]);
    expect(render({ key: 'end.killer.died', params: { killer: '@killer.stairs_tumble' } })).toBe(
      'killed by tumbling down a flight of stairs',
    );
  });

  test('fumbling falls too; flying says "You fly down the stairs."', () => {
    const m = onStairs();
    const f = structuredClone(m.state);
    setItimeout(f, getPlayer(f), P.FUMBLING, 1000);
    expect(texts(step(m, f, down))).toContain('You fall down the stairs.');
    const fly = structuredClone(m.state);
    setIntrinsic(getPlayer(fly), P.FLYING, true);
    const t = texts(step(m, fly, down));
    expect(t).toContain('You fly down the stairs.');
    expect(getPlayer(fly).c.hp?.cur).toBe(50);
  });
});

/** The item-test context with an interrupt and the events kept, for losehp(). */
const hpCtx = (ctx: ReturnType<typeof ctxFor>, events: GameEvent[]): Ctx =>
  ({
    ...ctx,
    interrupt: () => undefined,
    emit: (e: GameEvent) => void events.push(e),
  }) as unknown as Ctx;

describe('maybe_wail()', () => {
  test('a Valkyrie at 1 HP: "Valkyrie is about to die."; once in 50 turns', () => {
    const m = setup(['.@.']);
    playAs(m.state, 'valkyrie');
    m.state.turn = 100;
    const ctx = ctxFor(m.state);
    const h = getPlayer(m.state);
    h.c.hp = { cur: 9, max: 100 };
    const said: string[] = [];
    const run = (n: number): void => {
      const events: GameEvent[] = [];
      losehp(hpCtx(ctx, events), n, '@killer.stairs_tumble');
      said.push(...texts(events));
    };
    run(8);
    expect(said).toEqual(['Valkyrie is about to die.']);
    h.c.hp = { cur: 5, max: 100 };
    run(1);
    expect(said).toHaveLength(1); // not again within 50 turns
    m.state.turn = 151;
    run(1);
    expect(said[1]).toBe('Valkyrie, your life force is running out.');
  });

  test('four of the twelve powers: "all your powers will be lost..."; an elf; others hear', () => {
    const line = (
      role: Parameters<typeof playAs>[1],
      race: Parameters<typeof playAs>[2],
      powers: number,
    ): string[] => {
      const m = setup(['.@.']);
      playAs(m.state, role, race);
      m.state.turn = 100;
      const h = getPlayer(m.state);
      for (const p of [P.FIRE_RES, P.COLD_RES, P.SHOCK_RES, P.STEALTH].slice(0, powers))
        setIntrinsic(h, p, true);
      h.c.hp = { cur: 9, max: 100 };
      const events: GameEvent[] = [];
      losehp(hpCtx(ctxFor(m.state), events), 5, '@killer.stairs_tumble');
      return texts(events);
    };
    expect(line('wizard', 'human', 4)).toEqual(['Wizard, all your powers will be lost...']);
    expect(line('ranger', 'elf', 0)).toEqual(['Elf, your life force is running out.']);
    expect(line('samurai', 'human', 0)).toEqual(['You hear the howling of the CwnAnnwn...']);
  });
});
