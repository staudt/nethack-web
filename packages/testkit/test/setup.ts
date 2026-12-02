// Testkit's test setup (vitest `setupFiles`). m31: every soak (the golden run included) extracts
// its final level as a bones payload in strict mode, so a `modData.nh` key or content timer kind
// that content's bonestab.ts does not classify fails the soak that wrote it.
import { extractBones, setBonesStrict } from '@nh/content';
import { setSoakFinalCheck } from '../src/index';

setBonesStrict(true);
setSoakFinalCheck((state) => {
  if (state.levels[state.currentLevel]) extractBones(state, state.currentLevel, state.turn);
});
