// #tip: a container's contents spilled out onto the floor at her feet, or tumbled into another
// container she carries (5.0); a horn of plenty or a bag of tricks emptied of every charge; a can
// of grease spilling some grease.
// ref: src/pickup.c dotip(), tipcontainer(), tipcontainer_gettarget(), tipcontainer_checks(),
// tip_ok(), able_to_loot(); src/mkobj.c hornoplenty(tipping); src/makemon.c bagotricks(tipping)
//
// Offers stand for dotip()'s questions (plan m33 step 9): "Tip the large box" on herself for
// each container at her feet (C's "There is a large box here, tip it?" and the "Tip which
// container?" menu), and "Tip" on a carried container, a horn of plenty she knows and a can of
// grease (tip_ok()'s suggested objects; the app's `Alt+T` picker lists both).
//
// Not ported (DEVIATIONS "Tipping"): tipping the other objects getobj() downplays (a lit candle's
// wax, a lamp's oil, crumbs, venom, "The potion is securely sealed.", a statue's "Nothing
// interesting happens.", tipping her hat), an unidentified horn of plenty (not offered: the offer
// would identify it), Schroedinger's cat (none in the port), the "You owe N zorkmids for lost
// merchandise." of a cursed bag of holding, terse formatting interrupted by a message from the
// floor, an engulfer digesting a tipped corpse at once, the livelog line.
import {
  NORMAL_SPEED,
  contents,
  getLevel,
  getPlayer,
  inventoryOf,
  isContainer,
  takeOut,
  trapAt,
  type ActionDef,
  type Ctx,
  type DefId,
  type Entity,
  type Json,
  type Msg,
  type Offer,
  type PromptOption,
} from '@nh/core';
import { aAlign, doaltarobj } from './align';
import { BAG_OF_TRICKS, bagotricks } from './bagtricks';
import { isBoxTrapped } from './btrapstate';
import { chestTrap } from './chesttrap';
import {
  addToContainer,
  bohExplosion,
  bohItemGone,
  floorContainers,
  isBoh,
  isMbag,
  mbagExplodes,
  mbagItemGone,
} from './container';
import { hitfloor } from './dothrow';
import { engulferOf } from './engulfstate';
import { costlySpot, shopKeeper, uShops } from './eshk';
import { floorEffectsLate } from './floorfx';
import { CAN_OF_GREASE } from './greasestate';
import { HORN_OF_PLENTY, hornoplenty } from './horn';
import { setHowLost } from './howlost';
import { losehp } from './hp';
import { nomulNow } from './hunger';
import { ICE_BOX, removedFromIcebox } from './icebox';
import { encumberMsg, invOption } from './itemactions';
import { addToInventory, objKnown, placeOnFloor, setCknown, setLknown } from './items';
import { isLava, isPool } from './liquid';
import { checkCapacity, useup } from './magic';
import { nohands, nolimbs } from './mondata';
import { consumeObjCharge } from './music';
import { isKnown } from './o_init';
import { doname, xnameOf } from './objnam';
import { freehand } from './pray';
import { canReachFloor, riderCantReach } from './reach';
import { addtobill, billUsedUp, checkUnpaid, sellobj, sellobjState, subfrombill } from './shk';
import { unskilledRider } from './steedstate';
import { surfaceKey } from './terrain';
import { isPit } from './trapstate';
import { uinwater } from './uinwater';
import { heroForm } from './upoly';
import { impactDisturbsZombies } from './zombify';

export const TIP_ID: DefId = 'nh:tip';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const hero = (ctx: Pick<Ctx, 'state'>): Entity => getPlayer(ctx.state);

const held = (ctx: Pick<Ctx, 'state'>, o: Entity): boolean =>
  o.c.item?.carriedBy === ctx.state.playerId;

/** The surface at her feet ("floor", "ground", "water"...), as a message param. */
function hereSurface(ctx: Ctx): string {
  const p = hero(ctx).c.pos;
  return p ? surfaceKey(ctx, getLevel(ctx.state, p.level), p.x, p.y) : 'floor';
}

/** The prompt data of "Where to tip the contents of X". */
interface TipData {
  tip: number;
}
const isTipData = (d: Json): d is TipData & Json =>
  typeof d === 'object' && d !== null && typeof (d as { tip?: unknown }).tip === 'number';

/**
 * She has a hand to do it with: "You have no hands!" / "You have no free hand.".
 * ref: src/pickup.c u_handsy()
 */
function uHandsy(ctx: Ctx): boolean {
  const form = heroForm(ctx);
  if (form && nohands(form)) {
    say(ctx, 'saddle.no_hands');
    return false;
  }
  if (!freehand(ctx)) {
    say(ctx, 'loot.no_free_hand');
    return false;
  }
  return true;
}

/**
 * Whether she can tip a container at her feet: she reaches the floor (not the pit's bottom from
 * its edge), it is not deep in water (unless she is underwater) or lava, and she has limbs.
 * ref: src/pickup.c able_to_loot(x, y, FALSE)
 */
function ableToTip(ctx: Ctx): boolean {
  const p = hero(ctx).c.pos;
  if (!p) return false;
  const level = getLevel(ctx.state, p.level);
  const t = trapAt(level, p.x, p.y) ?? null;
  if (!canReachFloor(ctx, !!t && isPit(t.def))) {
    if (unskilledRider(ctx.state)) riderCantReach(ctx);
    else
      say(ctx, 'lev.cant_reach_floor', {
        surface: canReachFloor(ctx, false) ? '@engr.pit_bottom' : hereSurface(ctx),
      });
    return false;
  }
  const lava = isLava(ctx, level, p.x, p.y);
  if ((isPool(ctx, level, p.x, p.y) && !uinwater(ctx)) || lava) {
    say(ctx, lava ? 'tip.deep_lava' : 'tip.deep_water');
    return false;
  }
  const form = heroForm(ctx);
  if (form && nolimbs(form)) {
    say(ctx, 'tip.no_limbs');
    return false;
  }
  return true;
}

/**
 * dropy(): a detached object onto the floor at her feet (into the engulfer when swallowed),
 * through flooreffects(), sold without asking on a costly spot. ref: src/do.c dropy(), dropz()
 */
function dropy(ctx: Ctx, o: Entity): void {
  const p = hero(ctx).c.pos;
  if (!p) return;
  const sw = engulferOf(ctx.state);
  if (sw !== null) {
    addToInventory(ctx, sw, o.id); // mpickobj(u.ustuck, obj)
    return;
  }
  if (floorEffectsLate(ctx, o, p.x, p.y, 'drop')) return;
  impactDisturbsZombies(ctx, o, p.x, p.y, false);
  sellobj(ctx, o, p.x, p.y, sellobjState('normal'));
  placeOnFloor(ctx, o.id, p.level, p.x, p.y);
}

/**
 * Where a horn of plenty's gift goes while it is tipped: into the target container, or down at
 * her feet ("A food ration drops to the floor.", an altar's own message, or hitfloor() when she
 * cannot reach the floor). ref: src/mkobj.c hornoplenty() (tipping)
 */
function hornPlace(ctx: Ctx, target: Entity | null): (obj: Entity) => void {
  return (obj) => {
    if (target) {
      addToContainer(ctx, target, obj);
      if (held(ctx, target)) encumberMsg(ctx);
      return;
    }
    const p = hero(ctx).c.pos;
    if (!canReachFloor(ctx, true)) {
      hitfloor(ctx, obj); // does altar check, message, drop
      return;
    }
    if (p && aAlign(ctx, p.x, p.y) !== null) doaltarobj(ctx, obj);
    else
      say(ctx, (obj.c.item?.quantity ?? 1) !== 1 ? 'tip.drops_pl' : 'tip.drops', {
        item: doname(ctx.state, ctx.defs, obj, { noPrice: true }),
        surface: hereSurface(ctx),
      });
    dropy(ctx, obj);
  };
}

type Check = 'ok' | 'locked' | 'trapped' | 'cannot' | 'empty';

/**
 * Whether `box` can be tipped: an undiscovered bag of tricks chosen as the target is applied
 * instead; a locked box says so; a trapped one goes off (and takes another move); a bag of tricks
 * or horn of plenty is applied until empty (one usage fee for all of it in a shop, "Nothing seems
 * to happen." when no monster was seen) and that is all; an empty one "is empty." (`allowempty`:
 * the target may be empty). ref: src/pickup.c tipcontainer_checks()
 */
function tipChecks(ctx: Ctx, box: Entity, target: Entity | null, allowempty: boolean): Check {
  const it = box.c.item;
  if (!it) return 'cannot';
  // undiscovered bag of tricks is acceptable as a container-to-container destination but it
  // can't receive items; it has to be opened in preparation so apply it once
  if (target && target.def === BAG_OF_TRICKS) {
    bagotricks(ctx, target);
    return 'cannot';
  }
  setLknown(ctx, box.id, true);
  if (it.locked) {
    say(ctx, 'loot.is_locked', { box: xnameOf(ctx.state, ctx.defs, box) });
    return 'locked';
  }
  if (isBoxTrapped(ctx.state, box.id)) {
    // we're not reaching inside but we're still handling it...
    chestTrap(ctx, box, 'hand', false);
    // even if the trap fails, you've used up this turn
    if (!ctx.state.gameOver && !hero(ctx).c.helpless)
      nomulNow(ctx, 1, 'helpless.tipping_container', null);
    return 'trapped';
  }
  if (box.def === BAG_OF_TRICKS || box.def === HORN_OF_PLENTY) {
    const bag = box.def === BAG_OF_TRICKS;
    if (target) {
      const res = tipChecks(ctx, target, null, true);
      if (res !== 'ok') return res;
    }
    const oldSpe = it.spe;
    const bp = hero(ctx).c.pos;
    const maybeshop = !held(ctx, box) && !!bp && costlySpot(ctx, bp.x, bp.y);
    const room = uShops(ctx)[0];
    if (maybeshop && !it.noCharge) addtobill(ctx, box, false, false, true);
    // apply this bag/horn until empty or monster/object creation fails (if the latter occurs,
    // force the former...)
    const seen = { n: 0 };
    const place = hornPlace(ctx, target);
    do {
      if (!(bag ? bagotricks(ctx, box, true, seen) : hornoplenty(ctx, box, place))) break;
    } while (it.spe > 0 && !ctx.state.gameOver);
    if (it.spe < oldSpe) {
      if (bag && !seen.n) say(ctx, 'bag.nothing_seems');
      // check_unpaid wants to see a non-zero charge count
      it.spe = oldSpe;
      checkUnpaid(ctx, box, true);
      it.spe = 0; // empty
      setCknown(ctx, box.id, true);
    }
    if (maybeshop && !it.noCharge && room !== undefined) {
      const shk = shopKeeper(ctx, ctx.state.currentLevel, room);
      if (shk !== null) subfrombill(ctx, box, shk);
    }
    return 'cannot'; // actually means 'already done'
  }
  if (!allowempty && contents(ctx.state, box.id).length === 0) {
    setCknown(ctx, box.id, true);
    say(ctx, 'tip.is_empty', { box: xnameOf(ctx.state, ctx.defs, box) });
    return 'empty';
  }
  return 'ok';
}

/**
 * The carried containers `box` could be tipped into: not the box, not a bag of tricks she knows
 * as one, not one known to be locked; none without a free hand ("You have no free hand." when she
 * carries another container). ref: src/pickup.c tipcontainer_gettarget()
 */
function tipTargets(ctx: Ctx, box: Entity): Entity[] {
  const others = inventoryOf(ctx.state, ctx.state.playerId).filter(
    (o) =>
      o.id !== box.id &&
      isContainer(ctx.defs, o) &&
      !(o.def === BAG_OF_TRICKS && isKnown(ctx.state, ctx.defs, BAG_OF_TRICKS)),
  );
  if (others.length === 0) return [];
  // container-to-container tip requires free hands
  if (!uHandsy(ctx)) return [];
  return others.filter((o) => !(o.c.item?.locked && objKnown(ctx.state, 'lknown', o.id)));
}

/**
 * Empties `box` (carried or at her feet) onto the floor, or into `target`. "Objects spill out:"
 * then each object named, or one "drops to the floor." each where a shop, an altar or a height
 * makes it matter; an ice box's contents start rotting again; a cursed bag of holding loses some
 * on the way; a floor container's contents in a shop pass through the bill (her own are sold);
 * a bag of holding as the target explodes as when putting things in. ref: src/pickup.c
 * tipcontainer()
 */
function tipcontainer(ctx: Ctx, box: Entity, target: Entity | null): void {
  if (tipChecks(ctx, box, target, false) !== 'ok') return;
  if (target && tipChecks(ctx, target, null, true) !== 'ok') return;
  const p = hero(ctx).c.pos;
  if (!p || !box.c.item) return;
  const srcheld = held(ctx, box);
  const dstheld = !!target && held(ctx, target);
  const costly = costlySpot(ctx, p.x, p.y);
  const maybeshopgoods = !srcheld && costly;
  let highdrop = !canReachFloor(ctx, true);
  let altarizing = aAlign(ctx, p.x, p.y) !== null;
  const cursedMbag = isMbag(ctx, box) && box.c.item.buc === 'cursed';
  if (engulferOf(ctx.state) !== null) highdrop = altarizing = false;
  let terse = !(highdrop || altarizing || costly);
  setCknown(ctx, box.id, true);
  const items = contents(ctx.state, box.id);
  const many = items.length > 1;
  if (target)
    say(ctx, many ? 'tip.tumble' : 'tip.tumble_one', {
      box: xnameOf(ctx.state, ctx.defs, target),
    });
  else say(ctx, `tip.${many ? 'spill' : 'spill_one'}${terse ? '_terse' : ''}`);
  const tgt = target;
  for (let i = 0; i < items.length; i++) {
    const o = items[i];
    if (!o?.c.item || ctx.state.gameOver) break;
    const last = i === items.length - 1;
    takeOut(ctx.state, o.id);
    if (box.def === ICE_BOX) {
      removedFromIcebox(ctx, o); // resume rotting for corpse
    } else if (cursedMbag && bohItemGone(ctx)) {
      mbagItemGone(ctx, o, false);
      // abbreviated drop format is no longer appropriate
      terse = false;
      continue;
    }
    if (maybeshopgoods) addtobill(ctx, o, false, false, true, undefined, { x: p.x, y: p.y });
    const name = doname(ctx.state, ctx.defs, o, { noPrice: maybeshopgoods });
    if (tgt) {
      if (isMbag(ctx, tgt) && mbagExplodes(ctx, o, 0)) {
        // explicitly mention what item is triggering explosion
        say(ctx, o.c.item.quantity !== 1 ? 'tip.explosion_pl' : 'tip.explosion', { item: name });
        // if putting one bag of holding into another, first blow up the one going in, then
        // blow up the one it's going into
        if (isBoh(ctx, o)) bohExplosion(ctx, o);
        billUsedUp(ctx, o); // obfree()
        ctx.remove(o.id);
        bohExplosion(ctx, tgt);
        if (dstheld) useup(ctx, tgt.id);
        else ctx.remove(tgt.id);
        losehp(ctx, ctx.rng.d(6, 6), '@killer.magical_explosion');
        break; // stop tipping
      }
      addToContainer(ctx, tgt, o);
    } else if (highdrop) {
      setHowLost(ctx, o.id, 'dropped');
      hitfloor(ctx, o); // might break; handles altars itself
    } else {
      if (altarizing) doaltarobj(ctx, o);
      else if (!terse)
        say(ctx, o.c.item.quantity !== 1 ? 'tip.drops_pl' : 'tip.drops', {
          item: name,
          surface: hereSurface(ctx),
        });
      else say(ctx, last ? 'tip.item_last' : 'tip.item', { item: name });
      setHowLost(ctx, o.id, 'dropped');
      dropy(ctx, o);
    }
  }
  if (srcheld || dstheld) encumberMsg(ctx);
}

/**
 * Tips `box`: asks where to when she carries another container that could take its contents
 * (the floor is preselected), else empties it onto the floor. Every outcome takes the move (C's
 * dotip() returns ECMD_TIME after tipcontainer(), even when cancelled or locked).
 */
function startTip(ctx: Ctx, box: Entity): number {
  const targets = tipTargets(ctx, box);
  if (targets.length > 0) {
    const options: PromptOption[] = [
      { value: '-', key: 'tip.on_surface', params: { surface: hereSurface(ctx) }, letter: '-' },
      ...targets.map((o) => invOption(ctx, o)),
    ];
    ctx.ask(
      {
        id: 'tip-where',
        kind: 'menu',
        key: 'tip.where',
        params: { box: doname(ctx.state, ctx.defs, box) },
        options,
        cancellable: true,
      },
      TIP_ID,
      { tip: box.id },
    );
    return 0;
  }
  tipcontainer(ctx, box, null);
  return NORMAL_SPEED;
}

/**
 * dotip()'s other objects: a charged can of grease spills some ("Some grease spills onto the
 * floor."; into water it gradually dissipates, onto lava it burns away) and a charge is used;
 * else "Nothing happens." and no time. ref: src/pickup.c dotip()
 */
function tipOther(ctx: Ctx, obj: Entity): number {
  const p = hero(ctx).c.pos;
  if (obj.def === CAN_OF_GREASE && (obj.c.item?.spe ?? 0) > 0 && p) {
    const level = getLevel(ctx.state, p.level);
    const how = isPool(ctx, level, p.x, p.y)
      ? '_pool'
      : isLava(ctx, level, p.x, p.y)
        ? '_lava'
        : '';
    say(ctx, `tip.grease${how}`, { surface: hereSurface(ctx) });
    // shop usage message comes after the spill message
    consumeObjCharge(ctx, obj);
    return NORMAL_SPEED;
  }
  say(ctx, 'bag.nothing_happens');
  return 0;
}

/** What she may tip from her pack: tip_ok()'s suggested objects, and a can of grease. */
const carriedTippable = (ctx: Ctx, o: Entity): boolean =>
  isContainer(ctx.defs, o) ||
  (o.def === HORN_OF_PLENTY && isKnown(ctx.state, ctx.defs, HORN_OF_PLENTY)) ||
  o.def === CAN_OF_GREASE;

export const tipAction: ActionDef = {
  id: TIP_ID,
  labelKey: 'action.nh:tip',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (target.kind === 'self')
      return floorContainers(ctx).map((b) => ({
        action: { type: 'mod', action: TIP_ID, args: { item: b.id } },
        labelKey: 'action.nh:tip_floor',
        params: { box: ctx.defs.itemName(ctx.state, b) },
      }));
    if (target.kind !== 'item') return [];
    const o = ctx.state.entities[String(target.id)];
    if (!o || !held(ctx, o) || !carriedTippable(ctx, o)) return [];
    return [
      { action: { type: 'mod', action: TIP_ID, args: { item: o.id } }, labelKey: 'action.nh:tip' },
    ];
  },
  perform(ctx, action) {
    if (action.type !== 'mod') return 0;
    const id = (action.args as { item?: unknown } | undefined)?.item;
    const obj = typeof id === 'number' ? ctx.state.entities[String(id)] : undefined;
    if (!obj?.c.item) return 0;
    if (held(ctx, obj)) {
      if (isContainer(ctx.defs, obj) || obj.def === HORN_OF_PLENTY) return startTip(ctx, obj);
      return tipOther(ctx, obj);
    }
    // a floor container at her feet
    const p = hero(ctx).c.pos;
    const bp = obj.c.pos;
    if (!p || !bp || bp.level !== p.level || bp.x !== p.x || bp.y !== p.y) return 0;
    if (!isContainer(ctx.defs, obj)) return 0;
    if (checkCapacity(ctx, 'tip.cant_carry')) return 0;
    if (!ableToTip(ctx)) return 0;
    return startTip(ctx, obj);
  },
  answer(ctx, value, data) {
    if (!isTipData(data)) return 0;
    const box = ctx.state.entities[String(data.tip)];
    if (!box?.c.item) return 0;
    // cancelled: C's tipcontainer() returns, and dotip() still takes the move
    if (value === null) return NORMAL_SPEED;
    const t = typeof value === 'number' ? ctx.state.entities[String(value)] : undefined;
    const target = t && held(ctx, t) && isContainer(ctx.defs, t) ? t : null;
    tipcontainer(ctx, box, target);
    return NORMAL_SPEED;
  },
};
