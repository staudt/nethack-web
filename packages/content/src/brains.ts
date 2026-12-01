import type { BrainDef } from '@nh/core';
import { dogMove } from './dogmove';
import { dochug } from './monmove';
import { monMovement } from './mcalcmove';

// ref: src/monmove.c dochug(), m_move(); src/mon.c mcalcmove()
export const BRAINS: readonly BrainDef[] = [
  {
    id: 'nh:melee',
    // pets move with dog_move() (passed in so monmove.ts need not import dogmove.ts)
    act: (ctx, self) => dochug(ctx, self, dogMove),
    movement: (ctx, self) => monMovement(ctx, self),
  },
];
