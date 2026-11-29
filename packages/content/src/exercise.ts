// Attribute exercise and abuse: the accumulators (u.aexe, `modData.nh.aexe`) that exerchk()
// (exerchk.ts) turns into gains and losses. A leaf (core and upoly only), so that any module,
// props.ts and items.ts included, can call exercise(). encumber_msg() lives high in the graph
// (itemactions.ts): exerchk.ts hands it down through setExerciseEncumberMsg().
// ref: src/attrib.c exercise(); include/you.h u.aexe; include/attrib.h AEXE()
import { getPlayer, type AttributesComponent, type Ctx, type GameState } from '@nh/core';
import { upolyd } from './upoly';

type Attr = keyof AttributesComponent;
/** The attributes exercise moves (Int and Cha never do). */
export type ExAttr = 'str' | 'wis' | 'dex' | 'con';
export const EX_ATTRS: readonly ExAttr[] = ['str', 'wis', 'dex', 'con'];

/** ref: src/attrib.c AVAL, the tune value for exercise gains */
export const AVAL = 50;

type Aexe = Partial<Record<ExAttr, number>>;
interface ExData {
  aexe?: Aexe;
  /** svc.context.next_attrib_check; absent: 600, u_init()'s first setting */
  nextAttribCheck?: number;
}

const exData = (state: Readonly<GameState>): ExData | undefined =>
  state.modData['nh'] as ExData | undefined;

const isEx = (a: Attr): a is ExAttr => a === 'str' || a === 'wis' || a === 'dex' || a === 'con';

/** AEXE(i): the accumulated exercise (positive) or abuse (negative); 0 for Int and Cha. */
export function aexe(state: Readonly<GameState>, attr: Attr): number {
  return isEx(attr) ? (exData(state)?.aexe?.[attr] ?? 0) : 0;
}

/** AEXE(i) = v; the record is dropped when every accumulator is back to zero. */
export function setAexe(ctx: Pick<Ctx, 'state'>, attr: Attr, v: number): void {
  if (!isEx(attr)) return;
  const nh = (ctx.state.modData['nh'] ??= {}) as ExData;
  if (v) (nh.aexe ??= {})[attr] = v;
  else if (nh.aexe) {
    delete nh.aexe[attr];
    if (Object.keys(nh.aexe).length === 0) delete nh.aexe;
  }
}

/** svc.context.next_attrib_check */
export const nextAttribCheck = (state: Readonly<GameState>): number =>
  exData(state)?.nextAttribCheck ?? 600;

export function setNextAttribCheck(ctx: Pick<Ctx, 'state'>, turn: number): void {
  ((ctx.state.modData['nh'] ??= {}) as ExData).nextAttribCheck = turn;
}

let encumberMsgFn: ((ctx: Ctx) => void) | null = null;

/** exerchk.ts hands down itemactions.ts's encumber_msg(). */
export function setExerciseEncumberMsg(fn: (ctx: Ctx) => void): void {
  encumberMsgFn = fn;
}

/**
 * Exercises (`inc`) or abuses an attribute: while |AEXE| is under AVAL, a gain adds 1 when
 * `rn2(19) > ACURR` (harder at high values), a loss takes 1 half the time. No physical exercise
 * while polymorphed (Wisdom still counts). Str and Con recheck the encumbrance after turn 0.
 * ref: src/attrib.c exercise()
 */
export function exercise(ctx: Ctx, attr: Attr, inc: boolean): void {
  if (!isEx(attr)) return; // can't exercise these
  // no physical exercise while polymorphed; the body's temporary
  if (upolyd(ctx.state) && attr !== 'wis') return;
  const ax = aexe(ctx.state, attr);
  if (Math.abs(ax) < AVAL) {
    // Law of diminishing returns (Part I): gain is harder at higher attribute values (79% at
    // "3", 0% at "18"); loss is even at all levels (50%). *YES* ACURR is the right one.
    const acurr = getPlayer(ctx.state).c.attributes?.[attr] ?? 10;
    setAexe(ctx, attr, ax + (inc ? (ctx.rng.rn2(19) > acurr ? 1 : 0) : -ctx.rng.rn2(2)));
  }
  if (ctx.state.turn > 0 && (attr === 'str' || attr === 'con')) encumberMsgFn?.(ctx);
}
