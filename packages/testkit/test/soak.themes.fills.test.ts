import { THEMEROOM_FILLS } from '@nh/content';
import { describe, expect, test } from 'vitest';
import { FILL_CHOICES, themeLevels } from './helpers/themes';

// m27 step 7, the theme soak (fills): each of themerms.lua's 16 fills forced through the
// wizard's choice, in the fill rooms, on the random Dungeons of Doom levels 1-12 of two games,
// with the soak invariants and every joined room reached from the stairs (helpers/themes.ts).
describe('the theme soak: every themed fill', () => {
  FILL_CHOICES.forEach((choice, i) => {
    const id = THEMEROOM_FILLS[i]?.id ?? '';
    test(choice.fill ?? '', { timeout: 120000 }, () => {
      const t = themeLevels(choice, [1, 2]);
      expect(t.levels).toBeGreaterThan(10);
      expect(t.fills[id]).toBeGreaterThan(0);
      // no other fill is drawn (the rooms that record their own contents aside)
      const others = Object.keys(t.fills).filter(
        (f) => f !== id && f !== 'nh:mausoleum' && f !== 'nh:water_vault',
      );
      expect(others).toEqual([]);
    });
  });
});
