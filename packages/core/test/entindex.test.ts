import { afterEach, describe, expect, test } from 'vitest';
import type { GameState } from '../src/types/state';
import type { Entity } from '../src/types/entity';
import { withIdCache } from '../src/util';
import {
  creaturesOn,
  entitiesAt,
  floorItemsOn,
  heldBy,
  insideOf,
  reindex,
  setEntityIndexCheck,
} from '../src/entindex';

const item = (carriedBy: number | null, containedIn?: number) => ({
  quantity: 1,
  buc: 'uncursed' as const,
  spe: 0,
  known: { buc: false, spe: false },
  carriedBy,
  letter: null,
  equipped: null,
  placed: 0,
  ...(containedIn !== undefined ? { containedIn } : {}),
});
const mon = (id: number, x: number, y: number, level = 'a'): Entity => ({
  id,
  def: 't:mon',
  c: { pos: { level, x, y } },
});
const floor = (id: number, x: number, y: number, level = 'a'): Entity => ({
  id,
  def: 't:obj',
  c: { pos: { level, x, y }, item: item(null) },
});

function world(): GameState {
  const ents: Entity[] = [
    mon(1, 1, 1),
    floor(2, 1, 1),
    mon(3, 2, 1),
    { id: 4, def: 't:obj', c: { item: item(1) } },
    { id: 5, def: 't:obj', c: { item: item(null, 2) } },
    floor(6, 1, 1, 'b'),
    { id: 7, def: 't:obj', c: { item: item(1) } },
  ];
  const entities: Record<string, Entity> = {};
  for (const e of ents) entities[String(e.id)] = e;
  return { nextEntityId: 8, entities } as unknown as GameState;
}

const ids = (l: Entity[]): number[] => l.map((e) => e.id);

/** Every lookup the index answers, as ids. */
const answers = (s: GameState) => ({
  at11: ids(entitiesAt(s, 'a', 1, 1)),
  at21: ids(entitiesAt(s, 'a', 2, 1)),
  at11b: ids(entitiesAt(s, 'b', 1, 1)),
  itemsA: ids(floorItemsOn(s, 'a')),
  itemsB: ids(floorItemsOn(s, 'b')),
  othersA: ids(creaturesOn(s, 'a')),
  held1: ids(heldBy(s, 1)),
  held3: ids(heldBy(s, 3)),
  in2: ids(insideOf(s, 2)),
});

describe('entity index', () => {
  afterEach(() => setEntityIndexCheck(false));

  test('answers as a scan does, in a scope and out of one', () => {
    const s = world();
    const want = {
      at11: [1, 2],
      at21: [3],
      at11b: [6],
      itemsA: [2],
      itemsB: [6],
      othersA: [1, 3],
      held1: [4, 7],
      held3: [],
      in2: [5],
    };
    expect(answers(s)).toEqual(want);
    expect(withIdCache(() => answers(s))).toEqual(want);
  });

  test('follows moves, new owners, additions and removals made in a scope', () => {
    const s = world();
    setEntityIndexCheck(true);
    withIdCache(() => {
      answers(s); // made
      const m1 = s.entities['1'] as Entity;
      // moved in place, then re-filed
      if (m1.c.pos) m1.c.pos.x = 2;
      reindex(s, m1);
      // given to another carrier, then re-filed
      const i7 = (s.entities['7'] as Entity).c.item;
      if (i7) i7.carriedBy = 3;
      reindex(s, s.entities['7']);
      // put in a box
      const i4 = (s.entities['4'] as Entity).c.item;
      if (i4) {
        i4.carriedBy = null;
        i4.containedIn = 2;
      }
      reindex(s, s.entities['4']);
      // removed (no re-filing needed)
      delete s.entities['6'];
      // added under a fresh id, then moved before any lookup
      const m8 = mon(8, 2, 1);
      s.entities['8'] = m8;
      s.nextEntityId = 9;
      if (m8.c.pos) m8.c.pos.y = 1;
      expect(answers(s)).toEqual({
        at11: [2],
        at21: [1, 3, 8],
        at11b: [],
        itemsA: [2],
        itemsB: [],
        othersA: [1, 3, 8],
        held1: [],
        held3: [7],
        in2: [4, 5],
      });
      // leaving a place is seen without re-filing; the moved floor object is gone from (1, 1)
      delete (s.entities['2'] as Entity).c.pos;
      expect(ids(entitiesAt(s, 'a', 1, 1))).toEqual([]);
      expect(ids(floorItemsOn(s, 'a'))).toEqual([]);
    });
  });

  test('the check catches an arrival that was not re-filed', () => {
    const s = world();
    setEntityIndexCheck(true);
    withIdCache(() => {
      answers(s);
      const m3 = s.entities['3'] as Entity;
      if (m3.c.pos) m3.c.pos.x = 1;
      expect(() => entitiesAt(s, 'a', 1, 1)).toThrow(/entity index out of date/);
    });
  });
});
