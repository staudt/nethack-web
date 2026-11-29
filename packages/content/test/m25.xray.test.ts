// M25 step 8: the Eyes of the Overworld give X-ray vision (SPFX_XRAY, range 3) while worn.
import { buildSnapshot, cellIndex, heroXray } from '@nh/core';
import type { DefId } from '@nh/core';
import { describe, expect, test } from 'vitest';
import { heroXrayRange } from '../src/props';
import { addMon } from './helpers';
import { defs, levelSetup } from './itemHelpers';

// a stone column at x = 3 between the hero (2, 1) and the floor behind it
const ROWS = ['... ....', '..@ ....', '... ....'];

describe('X-ray vision (the Eyes of the Overworld)', () => {
  test('worn, she sees a monster behind rock within 3 squares, not one 4 away', () => {
    const s = levelSetup(ROWS);
    const level = s.state.levels['dlvl1']!;
    const near = addMon(s.state, 'nh:newt', 5, 1, { asleep: true });
    const far = addMon(s.state, 'nh:newt', 6, 1, { asleep: true });
    const shown = (): number[] => buildSnapshot(defs, s.state).entities.map((e) => e.id);
    const eyes = s.carry('nh:lenses');
    s.state.entities[String(eyes)]!.c.item!.artifact = 'nh:eyes_of_the_overworld' as DefId;
    s.step({ type: 'wait' });
    expect(heroXrayRange(s.state)).toBe(0);
    expect(s.state.visible).not.toContain(cellIndex(level, 5, 1));
    expect(shown()).not.toContain(near);

    s.state.entities[String(eyes)]!.c.item!.equipped = 'blindfold';
    s.step({ type: 'wait' });
    expect(heroXray(defs, s.state)).toBe(3);
    expect(s.state.visible).toContain(cellIndex(level, 5, 1));
    expect(s.state.visible).not.toContain(cellIndex(level, 6, 1));
    expect(shown()).toContain(near);
    expect(shown()).not.toContain(far);

    // plain lenses give nothing
    delete s.state.entities[String(eyes)]!.c.item!.artifact;
    expect(heroXrayRange(s.state)).toBe(0);
  });
});
