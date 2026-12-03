export const TESTKIT_VERSION = 1;

export { createScenario, runScenario, DEFAULT_LEGEND } from './scenario';
export type {
  AsciiLegend,
  ItemOpts,
  ItemSpec,
  ScenarioBuilder,
  ScenarioFn,
  ScenarioOptions,
  ScenarioResult,
} from './scenario';
export { runReplay, recordGame, bonesSource } from './replay';
export type { ReplayResult } from './replay';
export {
  ARTIFACT_BASES,
  boulderCells,
  boulderMoveErrors,
  checkInvariants,
  noteWallwalkers,
  wallwalkRecord,
  type InvariantOpts,
  type WallwalkRecord,
} from './invariants';
export { boulderPushesSince, boulderSnapshot, setSoakFinalCheck, soak } from './soak';
export type { BoulderSnapshot, SoakOptions, SoakResult, SoakViolation } from './soak';
export { branchStartMod, optionsKitMod, soakKitMod, specialStartMod } from './kitmod';
