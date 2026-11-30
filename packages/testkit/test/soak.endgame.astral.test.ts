import { describe } from 'vitest';
import { endgameSoaks } from './helpers/endgame';

// The endgame soak on the Astral Plane (see soak.endgame.earth1.test.ts), in its own file so it runs
// on a parallel worker.
describe('soak in the endgame', () => {
  endgameSoaks(['astral']);
});
