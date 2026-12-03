import { describe } from 'vitest';
import { shapeshiftSoaks } from './helpers/shapeshift';

// The second shapeshifter seed set (see soak.shapeshift.test.ts and helpers/shapeshift.ts), in
// its own file so the two run on parallel workers.
describe('shapeshifter soak', () => {
  shapeshiftSoaks([4, 5, 6]);
});
