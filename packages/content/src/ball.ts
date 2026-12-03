// Punishment: the ball and chain put on, taken off and carried between levels.
// ref: src/read.c punish(), unpunish(); src/ball.c placebc_core(), unplacebc_core(), placebc(),
// unplacebc(); src/do.c goto_level() (unplacebc() before leaving, placebc() on arrival)
//
// The record and its reads are ballstate.ts's (a leaf). Not ported here (m35 step 3): dragging
// (drag_ball(), move_bc(), drop_ball(), drag_down(), ballfall(), ballrelease(), litter()); the
// chain stays where it was placed until then. C's `bcrestriction` pin
// (unplacebc_and_covet_placebc(), lift_covet_and_placebc()) has no caller yet. Feeling the ball
// and chain while blind (set_bc(), u.bc_felt, the remembered glyphs) is not modelled (m35 Q5).
import { getPlayer, reindex, type Ctx, type Entity, type ModApi } from '@nh/core';
import {
  HEAVY_IRON_BALL,
  WT_IRON_BALL_INCR,
  ballOwt,
  punished,
  setBallOwt,
  setPlacebc,
  setPunishState,
  uball,
  uchain,
} from './ballstate';
import { mkobj } from './mkobj';
import { addToInventory, placeOnFloor, placeObject } from './items';
import { floorEffectsLate } from './floorfx';
import { maybeUnhideAt } from './hide';
import { isWhirly, uswallow } from './engulfstate';
import { heroForm } from './upoly';
import { amorphous } from './mondata';

const say = (ctx: Ctx, key: string): void => ctx.emit({ type: 'msg', key });

/** dropy() for a free object: into the engulfer, else onto the floor (flooreffects()). */
function dropy(ctx: Ctx, obj: Entity): void {
  const pos = getPlayer(ctx.state).c.pos;
  if (!pos) return;
  const sw = uswallow(ctx);
  const engulfer = sw ? ctx.state.entities[String(sw.mon)] : undefined;
  if (engulfer) {
    addToInventory(ctx, engulfer.id, obj.id); // mpickobj()
    return;
  }
  if (floorEffectsLate(ctx, obj, pos.x, pos.y, 'drop')) return;
  placeOnFloor(ctx, obj.id, pos.level, pos.x, pos.y);
}

/**
 * The ball and chain are put on her: "You are being punished for your misbehavior!" (not when
 * `sobj` is a heavy iron ball to reuse); already punished, "Your iron ball gets heavier." (+160,
 * +320 for a cursed scroll); an amorphous, whirly or unsolid form sees "A ball and chain appears,
 * then falls away." and the ball drops; else a new chain and ball (or the reused one) are hers,
 * placed at her feet unless she is swallowed (the next placebc() places them). `sobj` is the
 * scroll, a heavy iron ball to reuse, or null (an angry god). ref: src/read.c punish()
 */
export function punish(ctx: Ctx, sobj: Entity | null): void {
  const reuseBall = sobj && sobj.def === HEAVY_IRON_BALL ? sobj : null;
  const cursedLevy = sobj?.c.item?.buc === 'cursed' ? 1 : 0;
  // KMH -- Punishment is still okay when you are riding
  if (!reuseBall) say(ctx, 'punish.punished');
  if (punished(ctx.state)) {
    say(ctx, 'punish.heavier');
    const b = uball(ctx.state);
    if (b)
      setBallOwt(
        ctx,
        b.id,
        ballOwt(ctx.state, b, ctx.defs.object(HEAVY_IRON_BALL).weight) +
          WT_IRON_BALL_INCR * (1 + cursedLevy),
      );
    return;
  }
  const form = heroForm(ctx);
  if (form && (amorphous(form) || isWhirly(form) || form.flags.includes('unsolid'))) {
    if (!reuseBall) {
      say(ctx, 'punish.falls_away');
      const id = mkobj(ctx, 'ball');
      const ball = id === null ? undefined : ctx.state.entities[String(id)];
      if (ball) dropy(ctx, ball);
    } else dropy(ctx, reuseBall);
    return;
  }
  const chainId = mkobj(ctx, 'chain');
  const ballId = reuseBall ? reuseBall.id : mkobj(ctx, 'ball');
  if (chainId === null || ballId === null) return;
  setPunishState(ctx, { ball: ballId, chain: chainId });
  // Place ball & chain if not swallowed. If swallowed, the ball & chain variables will be set at
  // the next call to placebc().
  if (!uswallow(ctx)) placebc(ctx);
}

/**
 * The chain goes away and the ball, no longer attached, stays where it is. An unplaced ball (she
 * is swallowed) is gone with it: C leaves it OBJ_FREE, attached to nothing, and no placebc()
 * brings it back. ref: src/read.c unpunish()
 */
export function unpunish(ctx: Ctx): void {
  const chain = uchain(ctx.state);
  const ball = uball(ctx.state);
  setPunishState(ctx, null);
  const bit = ball?.c.item;
  if (ball && bit && !ball.c.pos && bit.carriedBy === null && bit.containedIn === undefined)
    ctx.remove(ball.id);
  if (!chain) return;
  // delobj(): for floor, unhides monster hidden under chain
  const p = chain.c.pos;
  ctx.remove(chain.id);
  if (p) maybeUnhideAt(ctx, p.level, p.x, p.y);
}

/**
 * The unplaced ball and chain go down at her feet, the chain on top (the ball only when she does
 * not carry it); each meets the floor (the chain might rust). ref: src/ball.c placebc_core(),
 * placebc() ("bc already placed?": a placed chain stays)
 */
export function placebc(ctx: Ctx): void {
  const chain = uchain(ctx.state);
  const ball = uball(ctx.state);
  const pos = getPlayer(ctx.state).c.pos;
  if (!chain || !ball || !pos || chain.c.pos) return;
  floorEffectsLate(ctx, chain, pos.x, pos.y, 'drop'); // chain might rust
  const it = ball.c.item;
  if (it && it.carriedBy === null && it.containedIn === undefined) {
    // ball might rust -- already checked when carried
    floorEffectsLate(ctx, ball, pos.x, pos.y, 'drop');
    if (ctx.state.entities[String(ball.id)]) placeObject(ctx, ball.id, pos.level, pos.x, pos.y);
  }
  if (ctx.state.entities[String(chain.id)]) placeObject(ctx, chain.id, pos.level, pos.x, pos.y);
}

/**
 * The ball (unless she carries it) and the chain leave the map: no square and no carrier (C's
 * OBJ_FREE), a monster hiding under them comes out. Already unplaced (swallowed), nothing
 * happens. ref: src/ball.c unplacebc_core(), unplacebc()
 */
export function unplacebc(ctx: Ctx): void {
  const chain = uchain(ctx.state);
  const ball = uball(ctx.state);
  if (!chain || !ball || !chain.c.pos) return;
  const lift = (e: Entity): void => {
    const p = e.c.pos;
    if (!p) return;
    delete e.c.pos;
    reindex(ctx.state, e);
    maybeUnhideAt(ctx, p.level, p.x, p.y);
  };
  if (ball.c.item?.carriedBy === null) lift(ball);
  lift(chain);
}

/**
 * goto_level(): `if (Punished) unplacebc()` before she leaves and `if (Punished) placebc()` on
 * arrival, before obj_delivery() and the pets: the ball and chain go with her (a carried ball is
 * simply carried). Here both halves run on arrival, which is the same as long as nothing on the
 * way looks at them. ref: src/do.c goto_level()
 */
export function registerBall(api: ModApi): void {
  api.on('levelChange', (ctx, change) => {
    if (change.from === null || change.from === change.to || !punished(ctx.state)) return;
    unplacebc(ctx);
    placebc(ctx);
  });
}

setPlacebc(placebc);
