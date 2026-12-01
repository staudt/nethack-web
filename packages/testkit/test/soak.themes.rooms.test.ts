import { describe, expect, test } from 'vitest';
import { ROOM_CHOICES, themeLevels } from './helpers/themes';

// m27 step 7, the theme soak (rooms): each of themerms.lua's 31 rooms forced through the wizard's
// choice on the random Dungeons of Doom levels 1-12 of two games, with the soak invariants and
// every joined room reached from the stairs (helpers/themes.ts).
describe('the theme soak: every themed room', () => {
  for (const choice of ROOM_CHOICES) {
    const room = choice.room ?? '';
    test(room, { timeout: 120000 }, () => {
      const t = themeLevels(choice, [1, 2]);
      expect(t.levels).toBeGreaterThan(10);
      // the room is made: a themed room, a shaped room or a subroom on some level ("default" is
      // the plain room)
      if (room !== 'default') expect(t.themedLevels).toBeGreaterThan(0);
      // the rooms that record their own contents, and the fill rooms
      if (room === 'Mausoleum') expect(t.fills['nh:mausoleum']).toBeGreaterThan(0);
      if (room === 'Water-surrounded vault') expect(t.fills['nh:water_vault']).toBeGreaterThan(0);
      if (/themed fill/.test(room)) expect(Object.keys(t.fills).length).toBeGreaterThan(0);
    });
  }
});
