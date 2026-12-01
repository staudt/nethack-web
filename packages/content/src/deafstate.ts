// Deaf, readable from anywhere: a leaf (core only), so hear.ts can sit under items.ts (material.ts
// breakmsg()'s "You hear something shatter!"). The rest of deafness is deaf.ts's.
// ref: include/youprop.h Deaf
import type { GameState } from '@nh/core';

/**
 * The hero cannot hear: `HDeaf || EDeaf` (no `u.uroleplay.deaf`), read from her `deaf` property
 * entries as props.ts hasProp() reads them (the timer or the permanent flag, or a worn, form or
 * invoked source: none in vanilla). ref: include/youprop.h Deaf
 */
export function deaf(state: Readonly<GameState>): boolean {
  const props = state.entities[String(state.playerId)]?.c.props;
  if (!props) return false;
  const p = props['deaf'];
  if (p && (p.intrinsic || p.timeout > 0)) return true;
  return ['deaf:worn', 'deaf:form', 'deaf:invoked'].some((k) => props[k] !== undefined);
}
