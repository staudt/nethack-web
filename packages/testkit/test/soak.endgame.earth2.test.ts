import { describe } from 'vitest';
import { endgameSoaks } from './helpers/endgame';

// The endgame soak's second seed on the Plane of Earth (see soak.endgame.earth1.test.ts), in its
// own file so it runs on a parallel worker.
describe('soak in the endgame', () => {
  endgameSoaks(['earth'], [2]);
});
