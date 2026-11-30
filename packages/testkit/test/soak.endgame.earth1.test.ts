import { describe } from 'vitest';
import { endgameSoaks } from './helpers/endgame';

// The hero starts on each plane (endgameStartMod) with the Amulet and the bot plays there, with
// every invariant checked as it goes (no monster or object on rock, the hero on a passable cell
// or in the water) and the bubbles kept in bounds. One file per plane (the Plane of Earth, the
// longest, one per seed: seed 2 in soak.endgame.earth2.test.ts) so they run on parallel workers.
describe('soak in the endgame', () => {
  endgameSoaks(['earth'], [1]);
});
