// m30 step 8: the Underwater view. In the water (u.uinwater) an amphibious hero sees only the
// water next to her: the rest of the map is blank, monsters on land beside her are not shown,
// and the remembered map comes back when she surfaces. (The Plane of Water keeps its own view:
// m23.bubbles.) ref: src/vision.c vision_recalc() (the Underwater branch); src/display.c
// under_water(), newsym(), docrt(); src/hack.c pooleffects()
import { buildSnapshot, getPlayer, heroConfine, type DefId, type GameState } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { underwaterCells } from '../src/perception';
import { P, setIntrinsic } from '../src/props';
import { T, setTerrain } from '../src/terrain';
import { setUinwater, uinwater } from '../src/uwater';
import { engine, render } from './itemHelpers';
import { heroAt, mapSetup, newtAt } from './maps';

// a lit room with a moat east and south-east of the hero
const ROOM = ['----------', '|........|', '|..@}}...|', '|...}....|', '----------'];
const MOAT = [
  { x: 4, y: 2 },
  { x: 5, y: 2 },
  { x: 4, y: 3 },
];

function make() {
  const m = mapSetup(ROOM, { seed: 3 }); // searched: the turbulence lets her out at once (1 until m35 step 6)
  for (const p of MOAT) setTerrain(m.level, p.x, p.y, T.moat);
  getPlayer(m.state).c.hp = { cur: 200, max: 200 };
  setIntrinsic(getPlayer(m.state), P.MAGICAL_BREATHING, true);
  return m;
}

/** A pinned (asleep, speed 0) monster of kind `def` at x,y. */
function pinned(s: GameState, def: string, x: number, y: number): number {
  const id = newtAt(s, x, y);
  const e = s.entities[String(id)];
  if (!e?.c.actor) throw new Error('no monster');
  e.def = def as DefId;
  e.c.actor.speed = 0;
  return id;
}

const texts = (s: GameState, r: ReturnType<typeof engine.stepAll>): string[] =>
  r.events.flatMap((e) =>
    e.type === 'msg' ? [render({ key: e.key, params: e.params ?? {} })] : [],
  );

/** Steps east into the moat, answering the "Really step" question. */
function dive(s: GameState): string[] {
  const out = texts(s, engine.stepAll(s, { type: 'move', dir: 'e' }));
  const p = s.pendingPrompt?.prompt;
  if (p) out.push(...texts(s, engine.stepAll(s, { type: 'answer', promptId: p.id, value: true })));
  return out;
}

describe('the Underwater view', () => {
  test('in a moat she sees the adjacent water only; surfacing restores the map', () => {
    const m = make();
    const s = m.state;
    const newt = pinned(s, 'nh:newt', 3, 3); // on land, next to the moat square she enters
    const eel = pinned(s, 'nh:giant_eel', 5, 2); // in the water next to it
    engine.stepAll(s, { type: 'wait' });
    const dry = buildSnapshot(engine.registry, s);
    const w = dry.width;
    const far = 1 * w + 8;
    expect(dry.cells[far]).toEqual({ g: T.floor, v: true });
    expect(dry.entities.map((e) => e.id)).toEqual(expect.arrayContaining([newt, eel]));
    expect(heroConfine(engine.registry, s)).toBeNull();

    const t = dive(s);
    expect(t).toContain("But you aren't drowning.");
    expect(t).toContain('You touch bottom.');
    expect(heroAt(s)).toEqual({ x: 4, y: 2 });
    expect(uinwater({ state: s })).toBe(true);

    // her own square and the two moat squares next to her, nothing else
    const idx = (p: { x: number; y: number }) => p.y * w + p.x;
    expect(underwaterCells(s, engine.registry)).toEqual(MOAT.slice().sort((a, b) => a.y - b.y));
    expect(s.visible).toEqual(MOAT.map(idx).sort((a, b) => a - b));
    const under = buildSnapshot(engine.registry, s);
    const shown = under.cells.flatMap((c, i) => (c.g !== null || c.v ? [i] : []));
    expect(shown).toEqual(MOAT.map(idx).sort((a, b) => a - b));
    for (const p of MOAT) expect(under.cells[idx(p)]).toEqual({ g: T.moat, v: true });
    expect(under.cells[far]).toEqual({ g: null, v: false });
    // the eel in the water is seen, the newt on land beside her is not
    const ids = under.entities.map((e) => e.id);
    expect(ids).toContain(eel);
    expect(ids).not.toContain(newt);
    const q = engine.query(s);
    expect(q.describe({ x: 3, y: 3 }).entities).toEqual([]);
    expect(q.describe({ x: 8, y: 1 }).terrain).toBeNull();
    // her memory of the room is kept
    const floorIdx = m.level.palette.indexOf(T.floor);
    expect(s.memory['dlvl1']?.[far]).toBe(floorIdx);

    // waiting under water keeps the view confined
    engine.stepAll(s, { type: 'wait' });
    expect(buildSnapshot(engine.registry, s).cells[far]).toEqual({ g: null, v: false });

    // back on land: the room is seen again, the newt with it
    const back = texts(s, engine.stepAll(s, { type: 'move', dir: 'w' }));
    expect(back).toContain('You are back on solid ground.');
    expect(uinwater({ state: s })).toBe(false);
    const after = buildSnapshot(engine.registry, s);
    expect(after.cells[far]).toEqual({ g: T.floor, v: true });
    expect(after.entities.map((e) => e.id)).toEqual(expect.arrayContaining([newt, eel]));
  });

  test('the hook follows u.uinwater: dry she is not confined', () => {
    const m = make();
    const s = m.state;
    expect(underwaterCells(s, engine.registry)).toBeNull();
    // u.uinwater on dry land (as when she leaves the water mid-move): no water next to her but
    // the moat, so she sees only that
    setUinwater({ state: s }, true);
    expect(underwaterCells(s, engine.registry)).toEqual([
      { x: 4, y: 2 },
      { x: 4, y: 3 },
    ]);
    setUinwater({ state: s }, false);
    expect(underwaterCells(s, engine.registry)).toBeNull();
  });
});
