// The periodic side of attribute exercise: exerper()'s hunger, encumbrance and status checks and
// exerchk()'s test, once a turn after age_spells() and before invault(). Registered from index.ts
// only (it reads hunger, encumbrance and properties); the accumulators are exercise.ts's.
// ref: src/attrib.c exerper(), exerchk(); src/allmain.c moveloop_core() exerchk()
import { getPlayer, type Ctx, type ModApi } from '@nh/core';
import {
  AVAL,
  EX_ATTRS,
  aexe,
  exercise,
  nextAttribCheck,
  setAexe,
  setExerciseEncumberMsg,
  setNextAttribCheck,
} from './exercise';
import { abase, adjattrib, attrMax, attrMin } from './attrstate';
import { upolyd } from './upoly';
import { P, clairvoyanceBlocked, hasFromForm, hasProp, timeoutLeft } from './props';
import { nearCapacity } from './stats';
import { roleIs } from './urole';
import { encumberMsg } from './itemactions';
import { riding } from './steedstate';

/** HFoo & (INTRINSIC | TIMEOUT): held permanently, by the form or on a timer (not worn). */
function hIntrinsic(ctx: Ctx, name: string): boolean {
  const hero = getPlayer(ctx.state);
  return (
    hero.c.props?.[name]?.intrinsic === true ||
    timeoutLeft(ctx.state, hero, name) > 0 ||
    hasFromForm(hero, name)
  );
}

/** u.usick_type and Vomiting, read without filling in the hunger record. */
function sickOrVomiting(ctx: Ctx): boolean {
  const nh = ctx.state.modData['nh'] as { sick?: unknown; vomiting?: number } | undefined;
  return (nh?.sick ?? null) !== null || (nh?.vomiting ?? 0) > 0;
}

/** ref: src/attrib.c exerper() */
function exerper(ctx: Ctx): void {
  const { state } = ctx;
  const hero = getPlayer(state);
  if (state.turn % 10 === 0) {
    // Hunger Checks
    const uhunger = hero.c.hunger?.nutrition ?? 900;
    const hs =
      uhunger > 1000
        ? 'satiated'
        : uhunger > 150
          ? 'not_hungry'
          : uhunger > 50
            ? 'hungry'
            : uhunger > 0
              ? 'weak'
              : 'fainting';
    switch (hs) {
      case 'satiated':
        exercise(ctx, 'dex', false);
        if (roleIs(state, 'monk')) exercise(ctx, 'wis', false);
        break;
      case 'not_hungry':
        exercise(ctx, 'con', true);
        break;
      case 'weak':
        exercise(ctx, 'str', false);
        if (roleIs(state, 'monk')) exercise(ctx, 'wis', true); // fasting
        break;
      case 'fainting':
        exercise(ctx, 'con', false);
        break;
    }
    // Encumbrance Checks
    switch (nearCapacity(state, ctx.defs, state.playerId)) {
      case 2: // MOD_ENCUMBER
        exercise(ctx, 'str', true);
        break;
      case 3: // HVY_ENCUMBER
        exercise(ctx, 'str', true);
        exercise(ctx, 'dex', false);
        break;
      case 4: // EXT_ENCUMBER
        exercise(ctx, 'dex', false);
        exercise(ctx, 'con', false);
        break;
    }
  }
  // status checks
  if (state.turn % 5 === 0) {
    if (hIntrinsic(ctx, P.CLAIRVOYANT) && !clairvoyanceBlocked(state)) exercise(ctx, 'wis', true);
    if (hIntrinsic(ctx, P.REGENERATION)) exercise(ctx, 'str', true);
    if (sickOrVomiting(ctx)) exercise(ctx, 'con', false);
    if (hasProp(hero, P.CONFUSION) || hasProp(hero, P.HALLUC)) exercise(ctx, 'wis', false);
    // while she rides, Wounded_legs are the steed's
    if (
      (hasProp(hero, P.WOUNDED_LEGS) && !riding(state)) ||
      hasProp(hero, P.FUMBLING) ||
      hIntrinsic(ctx, P.STUNNED)
    )
      exercise(ctx, 'dex', false);
  }
}

/**
 * gm.multi: helpless (negative) or repeating a move (running and travel; the port has no
 * search count).
 */
function multi(ctx: Ctx): boolean {
  if (getPlayer(ctx.state).c.helpless !== undefined) return true;
  const occ = ctx.state.occupation?.action;
  return occ?.type === 'mod' && (occ.action === 'nh:run' || occ.action === 'nh:travel');
}

/**
 * The periodic accumulations, then, from turn 600 and every rn1(200, 800) turns after (when the
 * hero is not in the middle of something), the test: each accumulator may move its attribute
 * by one with C's message, and wears off by half either way.
 * ref: src/attrib.c exerchk()
 */
export function exerchk(ctx: Ctx): void {
  const { state } = ctx;
  if (state.gameOver) return;
  exerper(ctx);
  // Are we ready for a test?
  if (state.turn < nextAttribCheck(state) || multi(ctx)) return;
  // Law of diminishing returns (Part II): the effects of "exercise" and "abuse" wear off over
  // time. Even if you *don't* get an increase/decrease, you lose some of the accumulated effects.
  for (const i of EX_ATTRS) {
    let ax = aexe(state, i);
    // nothing to do here if no exercise or abuse has occurred
    if (!ax) continue;
    const modVal = Math.sign(ax);
    // no further effect for exercise if at max or abuse if at min; can't exceed 18 via exercise
    // even if actual max is higher
    const lolim = attrMin(state, i);
    const hilim = Math.min(attrMax(state, i), 18);
    const atLimit = ax < 0 ? abase(state, i) <= lolim : abase(state, i) >= hilim;
    // can't exercise non-Wisdom while polymorphed; previous exercise/abuse gradually wears off
    // without impact then.
    // Law of diminishing returns (Part III): you don't *always* gain by exercising.
    if (
      !atLimit &&
      !(upolyd(state) && i !== 'wis') &&
      !(ctx.rng.rn2(AVAL) > (i !== 'wis' ? Math.trunc((Math.abs(ax) * 2) / 3) : Math.abs(ax))) &&
      adjattrib(ctx, i, modVal, true)
    ) {
      // if you actually changed an attrib - zero accumulation, then print an explanation
      ax = 0;
      ctx.emit({ type: 'msg', key: `exercise.${modVal > 0 ? 'gain' : 'loss'}.${i}` });
    }
    setAexe(ctx, i, Math.trunc(Math.abs(ax) / 2) * modVal);
  }
  setNextAttribCheck(ctx, nextAttribCheck(state) + ctx.rng.rn2(200) + 800); // rn1(200, 800)
}

export function registerExercise(api: ModApi): void {
  setExerciseEncumberMsg(encumberMsg);
  // ref: src/allmain.c moveloop_core(): exerchk() after gethungry() and age_spells(), before
  // invault() (-10)
  api.on('endOfTurn', exerchk, { priority: -9 });
}
