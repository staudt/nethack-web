// Shopkeeping: what happens as the hero comes into a shop and leaves it, and the bill: picking up
// shop goods puts them on it, putting them back takes them off, using them up keeps them there;
// selling what she drops, charging for what she throws or kicks out and for using unpaid goods;
// robbery, his anger and making up, and what he says when she chats with him (6b3 steps 2-5).
// Never import actions, itemactions, monmove, combat, peaceful, chat, priest, dothrow or rooms
// here: they import this module.
// ref: src/shk.c u_entered_shop(), u_left_shop(), deserted_shop(), pacify_shk(), shkname(),
// addtobill(), add_one_tobill(), bill_box_content(), billable(), picked_container(),
// dropped_container(), sub_one_frombill(), subfrombill(), obfree(), shk_names_obj(),
// append_honorific(), sellobj_state(), sellobj(), check_credit(), pay(), rouse_shk(),
// find_objowner(), costly_adjacent(), stolen_container(), stolen_value(), cost_per_charge(),
// check_unpaid_usage(), rob_shop(), call_kops(), setpaid(), clear_unpaid(), clear_no_charge(),
// hot_pursuit(), rile_shk(), make_happy_shk(), make_happy_shoppers(), home_shk(),
// make_angry_shk(), shkgone(), shk_chat(), shop_object(), price_quote(), shk_embellish();
// src/mkobj.c costly_alteration(), bill_dummy_object(); src/invent.c count_contents();
// src/dothrow.c check_shop_obj(); src/role.c Hello(); src/dog.c losedogs() (dismiss_kops)
//
// Shop gold (m29 step 2): costly_gold(), donate_gold(), the loan. Goods she breaks on his floor
// (m29 step 4): breakobj()'s hero-caused branch, fracture_rock()'s charge, credit_report().
// Not ported: mute keepers by nature (none is an animal or silent), globs, remembered price quotes (record_price_quote()),
// special_stock() (Izchak refusing the Candelabrum: m23 leaves it out), balls and chains, the
// spellbook, oil, horn and bag usage fees (no callers yet). The Keystone
// Kops are kops.ts's (call_kops(), kops_gone()).
import { deaf } from './deaf';
import { isBallOrChain } from './ballstate';
import { recordAchievement } from './achieve';
import { apAsThing } from './mimicstate';
import {
  NORMAL_SPEED,
  contents,
  getLevel,
  getPlayer,
  inRooms,
  inventoryOf,
  itemsAt,
  roomHas,
  sortedIds,
  type Ctx,
  type Entity,
  type EntityId,
  type Json,
  type Level,
  type Params,
  type Pos,
  type Prompt,
  reindex,
} from '@nh/core';
import {
  BILLSZ,
  billOf,
  costlySpot,
  dropBillEntry,
  eshkOf,
  inhishop,
  insideShop,
  isShopType,
  onbill,
  shkName,
  shopKeeper,
  uShops,
  usedUpEntry,
  type BillEntry,
  type Eshk,
} from './eshk';
import { heroFemale } from './gender';
import { plname } from './plname';
import { polydRace } from './race';
import { heroForm } from './upoly';
import { mnextoPos } from './generation';
import { isCandle } from './items';
import { adjalign, uState } from './luck';
import { money2mon, money2u, moneyCnt } from './money';
import { isFrozen, unfreezeMonst } from './mstate';
import { heroInvisible } from './invis';
import { discover, isKnown } from './o_init';
import { doname, paydoname, xnameOf, zorkmids } from './objnam';
import { canSpotMon, sensemon, yMonnam } from './perception';
import { uSteed } from './steedstate';
import {
  containedCost,
  containedGold,
  containedSellCost,
  countUnpaid,
  getCost,
  isUnpaid,
  pricingUnits,
  setCost,
  topContainer,
  unpaidCost,
} from './price';
import { P, hasProp } from './props';
import { discardDamageOwnedBy } from './shopdamage';
import { SHTYPES, saleable, shopType } from './shtypes';
import { isGlob } from './globstate';
import { emptyShops, setEmptyShops, setURooms, uRooms } from './urooms';
import { angryGuards, pacifyGuards } from './watch';
import { roleIs, urole } from './urole';
import { exercise } from './exercise';
import { heroSeqNum } from './heroseq';
import { buriedLoc } from './buriedstate';
import { noitMhe, noitMhim, noitMhis } from './pronoun';

const MATTOCK = 'nh:dwarvish_mattock';
const PICK_AXE = 'nh:pick_axe';
const isDigTool = (def: string): boolean => def === PICK_AXE || def === MATTOCK;

const say = (ctx: Ctx, key: string, params?: Params): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** ref: src/shk.c angrytexts[] (ROLL_FROM(): the deaf hero's lines) */
export const ANGRYTEXTS = [
  '@shk.angry.quite_upset',
  '@shk.angry.ticked_off',
  '@shk.angry.furious',
] as const;

/**
 * The shopkeeper's name as a proper-name param; while the hero hallucinates, a random name from a
 * random non-unique shop type's list. ref: src/shknam.c shkname()
 */
export function shkname(ctx: Pick<Ctx, 'state' | 'cosmetic'>, e: Eshk): string {
  if (hasProp(getPlayer(ctx.state), P.HALLUC) && !ctx.state.gameOver) {
    const num = SHTYPES.findIndex((t) => t.prob === 0);
    const types = num === -1 ? SHTYPES : SHTYPES.slice(0, num);
    const names = types[ctx.cosmetic.rn2(types.length)]?.names ?? [];
    const n = names[ctx.cosmetic.rn2(names.length)];
    if (n !== undefined) return shkName({ ...e, shknam: n });
  }
  return shkName(e);
}

/**
 * The role's greeting, as a message key param: to a shopkeeper, or (`toShk` false) to nobody in
 * particular, where a Samurai says "Konnichi wa". ref: src/role.c Hello()
 */
export function hello(ctx: Pick<Ctx, 'state'>, toShk = true): string {
  switch (urole(ctx.state)) {
    case 'knight':
      return '@shk.hello.knight';
    case 'samurai':
      return toShk ? '@shk.hello.samurai' : '@shk.hello.samurai_other';
    case 'tourist':
      return '@shk.hello.tourist';
    case 'valkyrie':
      return '@shk.hello.valkyrie';
    default:
      return '@shk.hello';
  }
}

/** The hero's name as a message param (plname.ts, a leaf). ref: svp.plname */
export { plname };

/** The shop's name as a message param ("lighting store"). ref: shtypes[].name */
export function shopNameParam(level: Level, room: number): string {
  const t = shopType(level.rooms[room]?.type);
  return t ? `@${t.nameKey}` : '@shop.name.general';
}

/** Makes him peaceful, taking back the anger surcharge on the bill. ref: src/shk.c pacify_shk() */
export function pacifyShk(ctx: Pick<Ctx, 'state'>, shk: EntityId, clearSurcharge: boolean): void {
  const m = ctx.state.entities[String(shk)]?.c.monster;
  const e = eshkOf(ctx, shk);
  if (m) m.peaceful = true;
  if (clearSurcharge && e?.surcharge) {
    e.surcharge = false;
    for (const bp of e.bill) bp.price -= Math.trunc((bp.price + 3) / 4); // undo 33% increase
  }
}

/** The pick-axes and mattocks the hero carries. ref: carrying(PICK_AXE), carrying(DWARVISH_MATTOCK) */
export function carriedPicks(ctx: Pick<Ctx, 'state'>): number {
  return inventoryOf(ctx.state, ctx.state.playerId).filter((o) => isDigTool(o.def)).length;
}

/**
 * She is fast with a pick-axe or mattock at her feet, so could pick it up inside.
 * ref: `Fast && (sobj_at(PICK_AXE, u.ux, u.uy) || sobj_at(DWARVISH_MATTOCK, u.ux, u.uy))`
 */
export function fastWithPickHere(ctx: Pick<Ctx, 'state' | 'defs'>): boolean {
  const hero = getPlayer(ctx.state);
  const p = hero.c.pos;
  if (!p || !hasProp(hero, P.FAST)) return false;
  return itemsAt(ctx.defs, ctx.state, p.level, p.x, p.y).some((o) => isDigTool(o.def));
}

/** The monster stands still and silent (asleep or paralyzed). ref: helpless() in muteshk() */
export function helpless(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  const m = ctx.state.entities[String(id)]?.c.monster;
  return !m || m.asleep || isFrozen(ctx, id);
}

/**
 * The message on entering a shop whose keeper is dead or away: "deserted" when the hero knows
 * no one is in it, "untended" when someone is; "is" when she sees them all, "seems to be" else.
 * ref: src/shk.c deserted_shop()
 */
function desertedShop(ctx: Ctx, level: Level, room: number): void {
  const r = level.rooms[room];
  if (!r) return;
  const hero = getPlayer(ctx.state);
  const hp = hero.c.pos;
  let m = 0;
  let n = 0;
  for (const id of sortedIds(ctx.state)) {
    const mon = ctx.state.entities[String(id)];
    const p = mon?.c.pos;
    if (!mon?.c.monster || !p || p.level !== level.id) continue;
    // C's rectangle, an irregular shop's too
    if (p.x < r.lx || p.x > r.hx || p.y < r.ly || p.y > r.hy) continue;
    if (hp && p.x === hp.x && p.y === hp.y) continue;
    ++n;
    // sensemon() || ((not posing as an object or furniture) && canseemon())
    if (sensemon(ctx, mon) || (!apAsThing(ctx, id) && canSpotMon(ctx, mon))) ++m;
  }
  // force feedback to be less specific
  if (hasProp(hero, P.BLINDED) && !hasProp(hero, P.TELEPAT)) ++n;
  ctx.emit({
    type: 'msg',
    key: n === 0 ? 'shk.deserted' : m < n ? 'shk.seems_untended' : 'shk.untended',
  });
}

/**
 * The hero has just come into shop `room` (its door or floor). With no keeper in it: the deserted
 * message once, and she counts as in no shop (u.ushops cleared) until he is back. Else a new
 * customer is welcomed (and he is pacified), an angry keeper or one with a surcharge warns her, one
 * who was robbed mutters; at the door with a pick-axe or mattock she is asked to leave it outside
 * (riding, "Will you please leave your pony outside?") and he gets an extra move to block her way
 * in. An invisible hero is told "Invisible customers are not welcome!" and nothing else (he blocks
 * her by standing on his spot: shk_move()). ref: src/shk.c u_entered_shop()
 */
export function uEnteredShop(ctx: Ctx, room: number): void {
  const level = getLevel(ctx.state);
  const shk = shopKeeper(ctx, level.id, room);
  const eshk = shk === null ? null : eshkOf(ctx, shk);
  if (shk === null || !eshk || !inhishop(ctx, shk)) {
    // (C's in_rooms() comparison for the no-keeper case is folded into empty_shops)
    if (!emptyShops(ctx).includes(room)) desertedShop(ctx, level, room);
    setEmptyShops(ctx, uShops(ctx));
    setURooms(ctx, uRooms(ctx), []);
    return;
  }
  recordAchievement(ctx, 'shop');
  const mon = ctx.state.entities[String(shk)];
  if (!eshk.customer) {
    // You seem to be new here (C: `(!visitct || *customer) && customer != plname`; there is only
    // one hero, so that is her first visit)
    eshk.visitct = 0;
    eshk.following = false;
    eshk.customer = true;
    pacifyShk(ctx, shk, true);
  }
  if (helpless(ctx, shk) || eshk.following) return; // no dialog

  // !Deaf && !muteshk(): a deaf hero sees what he means instead (he is not helpless here)
  const hears = !deaf(ctx.state);
  if (heroInvisible(ctx.state)) {
    ctx.emit({ type: 'msg', key: 'shk.senses_presence', params: { shk: shkname(ctx, eshk) } });
    if (hears) ctx.emit({ type: 'msg', key: 'shk.invisible_not_welcome' });
    else if (mon) say(ctx, 'shk.stands_firm', { shk: shkname(ctx, eshk), he: noitMhe(ctx, mon) });
    return;
  }
  const shop = shopNameParam(level, room);
  const name = plname(ctx);
  if (!mon?.c.monster?.peaceful) {
    if (hears)
      ctx.emit({
        type: 'msg',
        key: 'shk.dare_return',
        params: { name, shk: shkname(ctx, eshk), shop },
      });
    else if (mon) {
      const angry = ANGRYTEXTS[ctx.rng.rn2(ANGRYTEXTS.length)] ?? ANGRYTEXTS[0]; // ROLL_FROM()
      say(ctx, 'shk.seems_upset_return', {
        shk: shkname(ctx, eshk),
        angry,
        his: noitMhis(ctx, mon),
        shop,
      });
    }
  } else if (eshk.surcharge) {
    if (hears) ctx.emit({ type: 'msg', key: 'shk.back_again', params: { name } });
    else say(ctx, 'shk.unwelcoming', { shk: shkname(ctx, eshk), shop });
  } else if (eshk.robbed > 0) {
    if (hears) ctx.emit({ type: 'msg', key: 'shk.mutters', params: { shk: shkname(ctx, eshk) } });
    else if (mon) say(ctx, 'shk.combing', { shk: shkname(ctx, eshk), his: noitMhis(ctx, mon) });
  } else {
    const again = eshk.visitct++;
    if (hears)
      ctx.emit({
        type: 'msg',
        key: again ? 'shk.welcome_again' : 'shk.welcome',
        params: { hello: hello(ctx), name, shk: shkname(ctx, eshk), shop },
      });
    else
      say(ctx, again ? 'shk.you_enter_again' : 'shk.you_enter', { shk: shkname(ctx, eshk), shop });
  }
  // can't do anything about blocking if teleported in
  const hp = getPlayer(ctx.state).c.pos;
  if (!hp || insideShop(level, hp.x, hp.y) !== null) return;
  const notUpset = !eshk.surcharge;
  const inv = inventoryOf(ctx.state, ctx.state.playerId);
  const picks = inv.filter((o) => o.def === PICK_AXE).length;
  const mattocks = inv.filter((o) => o.def === MATTOCK).length;
  const steed = uSteed(ctx.state);
  let shouldBlock: boolean;
  if (picks + mattocks > 0) {
    // carrying both types: "digging tools" (`more than 1' is all that matters)
    let tool: string;
    if (picks && mattocks) tool = 'digging_tools';
    else if (picks) tool = picks > 1 ? 'pick_axes' : 'pick_axe';
    else {
      tool = mattocks > 1 ? 'mattocks' : 'mattock';
      // [ALI] Shopkeeper identifies mattock(s)
      if (!hasProp(getPlayer(ctx.state), P.BLINDED)) discover(ctx, MATTOCK);
    }
    if (hears)
      ctx.emit({
        type: 'msg',
        key: notUpset ? 'shk.leave_outside_please' : 'shk.leave_outside',
        params: { tool: `@shk.${tool}` },
      });
    else
      say(ctx, notUpset ? 'shk.hesitant_tool' : 'shk.refuses_tool', {
        shk: shkname(ctx, eshk),
        tool: `@shk.${tool}`,
      });
    shouldBlock = true;
  } else if (steed) {
    if (hears)
      ctx.emit({
        type: 'msg',
        key: notUpset ? 'shk.leave_steed_outside_please' : 'shk.leave_steed_outside',
        params: { mon: yMonnam(ctx, steed) },
      });
    else
      say(ctx, notUpset ? 'shk.doesnt_want_steed' : 'shk.refuses_steed', {
        shk: shkname(ctx, eshk),
        mon: yMonnam(ctx, steed),
      });
    shouldBlock = true;
  } else shouldBlock = fastWithPickHere(ctx);
  // shk gets extra move (C calls dochug(); here a turn's worth of energy, so he moves next)
  const actor = mon?.c.actor;
  if (shouldBlock && actor) actor.energy += NORMAL_SPEED;
}

// ---------------------------------------------------------------------------------------------
// leaving a shop

/** On a room's wall or door: C's `levl[x][y].edge`. */
function isEdge(level: Level, x: number, y: number): boolean {
  return inRooms(level, x, y).some((r) => !roomHas(level, r, x, y));
}

/**
 * The hero was in a shop before her last move (u.ushops0) and `left` are the shops she has left.
 * Stepping from the floor onto the door with an unpaid bill or debt gets a warning (unless he is
 * asleep or paralysed); leaving with them is robbery and sounds the alarm. `from`: her square
 * before the move (u.ux0/u.uy0), when known. `newlev`: she is leaving the level (the caller has
 * the old level current). ref: src/shk.c u_left_shop()
 */
export function uLeftShop(
  ctx: Ctx,
  ushops0: readonly number[],
  left: readonly number[],
  newlev: boolean,
  from?: Pos,
): void {
  const level = getLevel(ctx.state);
  const hp = getPlayer(ctx.state).c.pos;
  if (left.length === 0) {
    // she didn't leave outright: nothing to do unless she just stepped from the shop floor onto
    // its edge
    if (newlev || !hp || !from || !isEdge(level, hp.x, hp.y) || isEdge(level, from.x, from.y))
      return;
  }
  const room = left[0] ?? ushops0[0];
  const shk = room === undefined ? null : shopKeeper(ctx, level.id, room);
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (shk === null || !e || !inhishop(ctx, shk)) return; // shk died, teleported, changed levels...
  if (e.bill.length === 0 && e.debit === 0) return; // bill is settled
  if (left.length === 0 && !helpless(ctx, shk)) {
    // Player just stepped onto shop-boundary: try to intimidate him into paying his bill
    // (a mute keeper cannot, and she has robbed him)
    if (!deaf(ctx.state))
      ctx.emit({
        type: 'msg',
        key: e.surcharge ? 'shk.dont_leave' : 'shk.pay_before_leaving',
        params: { name: plname(ctx) },
      });
    else
      say(ctx, e.surcharge ? 'shk.makes_clear_pay' : 'shk.points_out_pay', {
        shk: shkname(ctx, e),
      });
    return;
  }
  // nearshop: she merely stepped out (from the shop's edge, not leaving the level)
  if (robShop(ctx, shk, e))
    callKops(ctx, shk, !newlev && from !== undefined && isEdge(level, from.x, from.y));
}

// ---------------------------------------------------------------------------------------------
// the bill

/** A free object id for a used-up bill entry's object. ref: src/mkobj.c next_ident() */
function nextIdent(ctx: Pick<Ctx, 'state'>): EntityId {
  return ctx.state.nextEntityId++;
}

/** A copy of the object for a used-up bill entry (billobjs). */
function snapshot(obj: Entity, quantity: number): NonNullable<BillEntry['gone']> {
  const it = obj.c.item;
  if (!it) throw new Error('snapshot: not an item');
  const item = {
    ...it,
    known: { ...it.known },
    ...(it.erosion ? { erosion: { ...it.erosion } } : {}),
    quantity,
    carriedBy: null,
    letter: null,
    equipped: null,
  };
  delete item.containedIn;
  delete item.lit;
  delete item.unpaid;
  delete item.noCharge;
  return { def: obj.def, item };
}

/** The object a bill entry is for: the live one, or the used-up copy. ref: src/shk.c bp_to_obj() */
export function bpToObj(ctx: Pick<Ctx, 'state'>, bp: BillEntry): Entity | null {
  if (bp.useup) return bp.gone ? { id: bp.oid, def: bp.gone.def, c: { item: bp.gone.item } } : null;
  return ctx.state.entities[String(bp.oid)] ?? null;
}

/** Clears no_charge on everything inside `obj`. ref: src/shk.c picked_container() */
export function pickedContainer(ctx: Ctx, obj: Entity): void {
  for (const o of contents(ctx.state, obj.id)) {
    if (ctx.defs.object(o.def).class === 'coin') continue;
    if (o.c.item) delete o.c.item.noCharge;
    pickedContainer(ctx, o);
  }
}

/**
 * Marks everything inside `obj` that is not on the bill (nor just sold to him: `sale`) as
 * no-charge. ref: src/shk.c dropped_container()
 */
function droppedContainer(ctx: Ctx, obj: Entity, e: Eshk, sale: boolean): void {
  for (const o of contents(ctx.state, obj.id)) {
    const it = o.c.item;
    if (!it || ctx.defs.object(o.def).class === 'coin') continue;
    if (!it.unpaid && !(sale && saleable(ctx, e, o))) it.noCharge = true;
    droppedContainer(ctx, o, e, sale);
  }
}

/** The outermost container of `obj` is not carried, and lies on the keeper's own spot. */
function floorState(ctx: Ctx, obj: Entity, e: Eshk): { onFloor: boolean; freespot: boolean } {
  const top = topContainer(ctx.state, obj);
  // pick_obj() takes it off the floor before billing: a free object counts as on the floor, at
  // the hero's feet
  const onFloor = top.c.item?.carriedBy === null;
  const p = (onFloor ? top.c.pos : null) ?? getPlayer(ctx.state).c.pos;
  return { onFloor, freespot: onFloor && !!p && p.x === e.shk.x && p.y === e.shk.y };
}

/**
 * The keeper of shop `roomno` when he is there and thinks the object is his to bill (it is not
 * on his bill yet, nor eaten into; a no-charge object only for its contents, and picking it up
 * clears no_charge: `resetNocharge`). ref: src/shk.c billable()
 */
function billable(
  ctx: Ctx,
  obj: Entity,
  roomno: number | undefined,
  resetNocharge: boolean,
  known: EntityId | null = null,
): EntityId | null {
  let shk = known;
  if (shk === null) {
    if (roomno === undefined) return null;
    shk = shopKeeper(ctx, ctx.state.currentLevel, roomno);
    if (shk === null || !inhishop(ctx, shk)) return null;
  }
  const e = eshkOf(ctx, shk);
  const it = obj.c.item;
  if (!e || !it) return null;
  // perhaps we threw it away earlier
  if (onbill(ctx, obj.id, shk) || (ctx.defs.object(obj.def).class === 'food' && it.eaten))
    return null;
  // outer container might be marked no_charge but still have contents which should be charged
  // for; clear no_charge when picking things up
  if (it.noCharge) {
    let ok = true;
    const { onFloor, freespot } = floorState(ctx, obj, e);
    if (
      contents(ctx.state, obj.id).length === 0 ||
      (containedGold(ctx.state, ctx.defs, obj) === 0 &&
        containedCost(ctx.state, ctx.defs, obj, e, 0, !resetNocharge, onFloor, freespot) === 0)
    )
      ok = false; // not billable
    if (resetNocharge && !ok && ctx.defs.object(obj.def).class !== 'coin') {
      delete it.noCharge;
      pickedContainer(ctx, obj);
    }
    if (!ok) return null;
  }
  return shk;
}

/** Puts the object on `shk`'s bill (`dummy`: a used-up copy). ref: src/shk.c add_one_tobill() */
function addOneTobill(ctx: Ctx, obj: Entity, dummy: boolean, shk: EntityId): void {
  const e = eshkOf(ctx, shk);
  const it = obj.c.item;
  if (!e || !it) return;
  if (billable(ctx, obj, undefined, true, shk) === null) return; // shk doesn't want it
  if (e.bill.length >= BILLSZ) {
    ctx.emit({ type: 'msg', key: 'shk.free' }); // shk's bill is completely full
    return;
  }
  const bp: BillEntry = {
    oid: obj.id,
    bquan: it.quantity,
    price: getCost(ctx.state, ctx.defs, obj, e),
    useup: dummy,
  };
  // ref: add_one_tobill(): for globs, the amount charged for quan 1 depends on owt (the weight
  // at billing is not remembered: OMID is not kept)
  if (isGlob(obj.def)) bp.price *= pricingUnits(ctx.state, ctx.defs, obj);
  if (dummy) bp.gone = snapshot(obj, it.quantity);
  e.bill.push(bp);
  it.unpaid = true;
}

/** Bills the shop goods inside `obj`, nested too. ref: src/shk.c bill_box_content() */
function billBoxContent(ctx: Ctx, obj: Entity, dummy: boolean, shk: EntityId): void {
  for (const o of contents(ctx.state, obj.id)) {
    if (ctx.defs.object(o.def).class === 'coin') continue;
    // the "top" box is added in addtobill()
    if (!o.c.item?.noCharge) addOneTobill(ctx, o, dummy, shk);
    billBoxContent(ctx, o, dummy, shk);
  }
}

/**
 * "esteemed lady": a vampire form is a dark lady or lord, an elf (form or race) a hiril or hir,
 * another form not human a creature; "most renowned and sacred" may come once the Wizard has
 * been killed or the invocation performed (udemigod). ref: src/shk.c append_honorific()
 */
function honorific(ctx: Ctx): { hon: string; title: string } {
  // (chooses among [0]..[3] normally; [1]..[4] after the Wizard has been killed or invocation
  // ritual performed)
  const hon = `@shk.hon.${ctx.rng.rn2(4) + (uState(ctx.state).udemigod ? 1 : 0)}`;
  const female = heroFemale(ctx.state);
  const form = heroForm(ctx); // her own form is her role's, a human
  const title =
    form && form.glyph.ch === 'V' // is_vampire()
      ? female
        ? '@shk.dark_lady'
        : '@shk.dark_lord'
      : polydRace(ctx, 'elf')
        ? female
          ? '@shk.hiril'
          : '@shk.hir'
        : form && !form.flags.includes('human')
          ? '@shk.creature'
          : female
            ? '@shk.lady'
            : '@shk.sir';
  return { hon, title };
}

/** The object's name, singular. ("fool xname() into giving singular") */
function xname1(ctx: Ctx, obj: Entity) {
  const it = obj.c.item;
  if (!it || it.quantity === 1) return xnameOf(ctx.state, ctx.defs, obj);
  return xnameOf(ctx.state, ctx.defs, { ...obj, c: { ...obj.c, item: { ...it, quantity: 1 } } });
}

/**
 * Puts a shop object the hero takes on the bill of the shop she is in (`roomno`: the shop it lay
 * in, as pick_obj() fakes u.ushops) and tells her the price: "For you, esteemed lady; only 13
 * zorkmids for this tallow candle." (`ininv`: she has it), "The X will cost you N zorkmids." A
 * container is billed with its contents, each its own entry. `dummy`: a used-up copy (eating
 * floor food). `oxy`: where a detached object was (C's `obj->ox, oy`; gold scattered out of the
 * shop). ref: src/shk.c addtobill()
 */
export function addtobill(
  ctx: Ctx,
  obj: Entity,
  ininv: boolean,
  dummy: boolean,
  silent: boolean,
  roomno: number | undefined = uShops(ctx)[0],
  oxy?: Pos,
): void {
  const shk = billable(ctx, obj, roomno, true);
  const e = shk === null ? null : eshkOf(ctx, shk);
  const it = obj.c.item;
  if (shk === null || !e || !it) return;
  if (ctx.defs.object(obj.def).class === 'coin') {
    const at = oxy ?? objXY(ctx, obj);
    costlyGold(ctx, at.x, at.y, it.quantity, silent);
    return;
  }
  if (e.bill.length >= BILLSZ) {
    if (!silent) ctx.emit({ type: 'msg', key: 'shk.free' });
    return;
  }
  let ltmp = 0;
  const container = contents(ctx.state, obj.id).length > 0;
  if (!it.noCharge) {
    ltmp = getCost(ctx.state, ctx.defs, obj, e);
    if (isGlob(obj.def)) ltmp *= pricingUnits(ctx.state, ctx.defs, obj);
  }
  if (it.noCharge && !container) {
    delete it.noCharge;
    return;
  }
  let contentscount = 0;
  if (container) {
    const { onFloor, freespot } = floorState(ctx, obj, e);
    const cltmp = containedCost(ctx.state, ctx.defs, obj, e, 0, false, onFloor, freespot);
    const gltmp = containedGold(ctx.state, ctx.defs, obj);
    if (ltmp) addOneTobill(ctx, obj, dummy, shk);
    if (cltmp) billBoxContent(ctx, obj, dummy, shk);
    pickedContainer(ctx, obj); // reset contained obj->no_charge
    ltmp += cltmp;
    if (gltmp) {
      const at = objXY(ctx, obj);
      costlyGold(ctx, at.x, at.y, gltmp, silent);
      if (!ltmp) return;
    }
    delete it.noCharge;
    contentscount = countUnpaid(ctx.state, obj);
  } else addOneTobill(ctx, obj, dummy, shk);
  if (silent) return;
  const zm = ltmp === 1 ? '@shk.zorkmid' : '@shk.zorkmids';
  const shkn = shkname(ctx, e);
  if (deaf(ctx.state) || helpless(ctx, shk)) {
    // Deaf || muteshk()
    if (ltmp)
      ctx.emit({
        type: 'msg',
        key: contentscount && !it.unpaid ? 'shk.list_price_contents' : 'shk.list_price',
        params: {
          item: xnameOf(ctx.state, ctx.defs, obj),
          contents: contentscount && it.unpaid ? '@shk.and_its_contents' : '',
          n: ltmp,
          zm,
          each: it.quantity > 1 ? '@shk.each' : '',
        },
      });
    else ctx.emit({ type: 'msg', key: 'shk.does_not_notice', params: { shk: shkn } });
    return;
  }
  if (!ltmp) {
    ctx.emit({
      type: 'msg',
      key: 'shk.no_interest',
      params: { shk: shkn, item: xnameOf(ctx.state, ctx.defs, obj) },
    });
    return;
  }
  if (!ininv) {
    ctx.emit({
      type: 'msg',
      key: 'shk.will_cost',
      params: {
        item: xnameOf(ctx.state, ctx.defs, obj),
        n: ltmp,
        zm,
        each: it.quantity > 1 ? '@shk.each' : '',
      },
    });
    return;
  }
  const angry = !ctx.state.entities[String(shk)]?.c.monster?.peaceful;
  const params = {
    n: ltmp,
    zm,
    per:
      it.quantity > 1
        ? '@shk.per'
        : contentscount && !it.unpaid
          ? '@shk.for_contents_of_this'
          : '@shk.for_this',
    item: xname1(ctx, obj),
    contents: contentscount && it.unpaid ? '@shk.and_its_contents' : '',
  };
  if (angry) ctx.emit({ type: 'msg', key: 'shk.for_you_scum', params });
  else if (!e.surcharge)
    ctx.emit({ type: 'msg', key: 'shk.for_you', params: { ...params, ...honorific(ctx) } });
  else ctx.emit({ type: 'msg', key: 'shk.for_you_plain', params });
}

/**
 * Where the object is, as C's `obj->ox, obj->oy`: its own square, its outermost container's, or
 * (taken off the floor before billing, as pick_obj() does) the hero's.
 */
function objXY(ctx: Ctx, obj: Entity): Pos {
  const p = obj.c.pos ?? topContainer(ctx.state, obj).c.pos ?? getPlayer(ctx.state).c.pos;
  return p ? { x: p.x, y: p.y } : { x: -1, y: -1 };
}

/**
 * She takes `amount` of the shop's gold from x,y (a costly spot): it comes off her credit
 * ("Your credit is reduced by 10 zorkmids.", "Your credit is erased."), and what the credit does
 * not cover is a debt and a loan ("Your debt increases by 5 zorkmids.", "You owe Izchak 23
 * zorkmids."). Gold never goes on the bill. ref: src/shk.c costly_gold()
 */
export function costlyGold(ctx: Ctx, x: number, y: number, amount: number, silent: boolean): void {
  if (!costlySpot(ctx, x, y)) return;
  const level = getLevel(ctx.state);
  const room = shopRoomAt(level, x, y);
  const shk = room === undefined ? null : shopKeeper(ctx, level.id, room);
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (!e) return;
  if (e.credit >= amount) {
    if (!silent) {
      if (e.credit > amount)
        ctx.emit({
          type: 'msg',
          key: 'shk.credit_reduced',
          params: { n: amount, zm: zorkmids(amount) },
        });
      else ctx.emit({ type: 'msg', key: 'shk.credit_erased' });
    }
    e.credit -= amount;
    return;
  }
  const delta = amount - e.credit;
  if (!silent) {
    if (e.credit) ctx.emit({ type: 'msg', key: 'shk.credit_erased' });
    if (e.debit)
      ctx.emit({
        type: 'msg',
        key: 'shk.debt_increases',
        params: { n: delta, zm: zorkmids(delta) },
      });
    else
      ctx.emit({
        type: 'msg',
        key: 'shk.owe_gold',
        params: { shk: shkname(ctx, e), n: delta, zm: zorkmids(delta) },
      });
  }
  e.debit += delta;
  e.loan = (e.loan ?? 0) + delta;
  e.credit = 0;
}

/**
 * The opposite of costlyGold(): she has dropped (`selling`) or kicked `amount` of gold into
 * `shk`'s shop. It pays off her debt, the loan first ("Your debt is partially paid off.", "Your
 * debt is paid off."); the rest is credit ("You have established 20 zorkmids credit.", "5
 * zorkmids added to your credit; total is now 25 zorkmids."; kicked: "re-established", "added
 * back"). ref: src/shk.c donate_gold()
 */
export function donateGold(ctx: Ctx, amount: number, shk: EntityId, selling: boolean): void {
  const e = eshkOf(ctx, shk);
  if (!e) return;
  if (e.debit >= amount) {
    if (e.loan) {
      // you carry shop's gold
      if (e.loan > amount) e.loan -= amount;
      else delete e.loan;
    }
    e.debit -= amount;
    ctx.emit({ type: 'msg', key: e.debit ? 'shk.debt_partially_paid' : 'shk.debt_paid_off' });
    return;
  }
  const delta = amount - e.debit;
  e.credit += delta;
  if (e.debit) {
    e.debit = 0;
    delete e.loan;
    ctx.emit({ type: 'msg', key: 'shk.debt_paid_off' });
  }
  if (e.credit === delta)
    ctx.emit({
      type: 'msg',
      key: selling ? 'shk.credit_established' : 'shk.credit_reestablished',
      params: { n: delta, zm: zorkmids(delta) },
    });
  else
    ctx.emit({
      type: 'msg',
      key: selling ? 'shk.credit_added' : 'shk.credit_added_back',
      params: { n: delta, zm: zorkmids(delta), total: e.credit, tzm: zorkmids(e.credit) },
    });
}

/**
 * The object goes back to `shk`: off his bill, and when part of the billed stack was used up,
 * that part stays on it as used up. ref: src/shk.c sub_one_frombill()
 */
function subOneFrombill(ctx: Ctx, obj: Entity, shk: EntityId): void {
  const it = obj.c.item;
  if (!it) return;
  const bp = onbill(ctx, obj.id, shk);
  delete it.unpaid;
  if (!bp) return;
  if (bp.bquan > it.quantity) {
    bp.oid = nextIdent(ctx);
    bp.bquan -= it.quantity;
    bp.useup = true;
    bp.gone = snapshot(obj, bp.bquan);
    return;
  }
  dropBillEntry(ctx, shk, bp);
}

/** Takes the object and its contents off `shk`'s bill. ref: src/shk.c subfrombill() */
export function subfrombill(ctx: Ctx, obj: Entity, shk: EntityId): void {
  subOneFrombill(ctx, obj, shk);
  for (const o of contents(ctx.state, obj.id)) {
    if (ctx.defs.object(o.def).class === 'coin') continue;
    subfrombill(ctx, o, shk);
  }
}

/**
 * An unpaid object (and what it holds) is about to be deleted after being used up: it stays on
 * the bill as used up. Call before `ctx.remove`. ref: src/shk.c obfree(obj, NULL)
 */
export function billUsedUp(ctx: Ctx, obj: Entity): void {
  for (const o of contents(ctx.state, obj.id)) billUsedUp(ctx, o);
  const it = obj.c.item;
  if (!it?.unpaid) return;
  const found = billOf(ctx, obj.id);
  delete it.unpaid;
  if (!found) return;
  found.bp.useup = true;
  found.bp.gone = snapshot(obj, it.quantity);
}

/**
 * A copy of the object goes on the bill as used up and the object itself is no longer the
 * shop's (no-charge where it lies on the floor). ref: src/mkobj.c bill_dummy_object()
 */
export function billDummyObject(ctx: Ctx, obj: Entity, onFloor: boolean): void {
  const it = obj.c.item;
  if (!it) return;
  let cost = 0;
  if (it.unpaid) {
    cost = unpaidCost(ctx.state, ctx.defs, obj, 'single');
    const found = billOf(ctx, obj.id);
    if (found) subfrombill(ctx, obj, found.shk);
  }
  const item = { ...it, known: { ...it.known } };
  delete item.lit;
  delete item.unpaid;
  const dummy: Entity = { id: nextIdent(ctx), def: obj.def, c: { item } };
  addtobill(ctx, dummy, false, true, true);
  if (cost) {
    // alter_cost(dummy, -cost)
    const bp = usedUpEntry(ctx, dummy.id);
    if (bp) bp.price = cost;
  }
  // no_charge is only valid for some locations
  if (onFloor) it.noCharge = true;
  else delete it.noCharge;
  delete it.unpaid;
}

/**
 * The hero has just altered a shop object (bitten into food, cancelled it): she pays for it.
 * `at`: where it lies on the floor, or null when she has it. Uncursing or unblessing tells her
 * its BUC. ref: src/mkobj.c costly_alteration() (COST_BITE, COST_CANCEL, COST_UNCURS,
 * COST_UNBLSS, COST_DECHNT, COST_DSTROY, COST_DRAIN, COST_SPLAT, COST_NUTRLZ, COST_OPEN)
 */
export function costlyAlteration(
  ctx: Ctx,
  obj: Entity,
  how:
    | 'bite'
    | 'cancel'
    | 'uncurse'
    | 'unbless'
    | 'disenchant'
    | 'destroy'
    | 'drain'
    | 'splat'
    | 'neutralize'
    | 'open',
  at: Pos | null,
): void {
  const it = obj.c.item;
  if (!it) return;
  // the shopkeeper describes it as uncursed or unblessed: she will know it is now uncursed
  const learnBknown = how === 'uncurse' || how === 'unbless';
  const level = getLevel(ctx.state);
  const those = it.quantity === 1 ? '@shk.that' : '@shk.those';
  const them = it.quantity === 1 ? '@pronoun.it' : '@pronoun.them';
  const verb = `@shk.alter.${how}`;
  if (at === null) {
    if (!it.unpaid) return;
    if (learnBknown) it.known.buc = true;
    ctx.emit({
      type: 'msg',
      key: 'shk.alter_inv',
      params: { verb, those, item: xnameOf(ctx.state, ctx.defs, obj), them },
    });
    billDummyObject(ctx, obj, false);
    return;
  }
  if (!costlySpot(ctx, at.x, at.y)) return;
  const objroom = inRooms(level, at.x, at.y).find((r) => isShopType(level.rooms[r]?.type));
  // if no shop cares about it, we're done
  if (billable(ctx, obj, objroom, false) === null) return;
  const hp = getPlayer(ctx.state).c.pos;
  if (learnBknown) it.known.buc = true;
  if (hp && costlySpot(ctx, hp.x, hp.y) && objroom === uShops(ctx)[0]) {
    ctx.emit({ type: 'msg', key: 'shk.alter_floor', params: { verb, those, them } });
    billDummyObject(ctx, obj, true);
  } else stolenValue(ctx, obj, at.x, at.y, false, false);
}

/**
 * An unpaid object's price on the bill changes: `amt` 0 uses the regular shop price, else that
 * amount (negative: its absolute value even when lower). Only a higher price replaces the old
 * one unless forced. ref: src/shk.c alter_cost()
 */
export function alterCost(ctx: Ctx, obj: Entity, amt: number): void {
  const found = billOf(ctx, obj.id);
  if (!found) return;
  const e = eshkOf(ctx, found.shk);
  if (!e) return;
  const price = !amt ? getCost(ctx.state, ctx.defs, obj, e) : Math.abs(amt);
  if (price > found.bp.price || amt < 0) found.bp.price = price;
}

// ---------------------------------------------------------------------------------------------
// paying and being paid

/** The price is taken from her credit first. ref: src/shk.c check_credit() */
export function checkCredit(ctx: Ctx, tmp: number, e: Eshk): number {
  const credit = e.credit;
  if (credit === 0) return tmp;
  if (credit >= tmp) {
    ctx.emit({ type: 'msg', key: 'pay.credit_deducted' });
    e.credit -= tmp;
    return 0;
  }
  ctx.emit({ type: 'msg', key: 'pay.credit_partial' });
  e.credit = 0;
  return tmp - credit;
}

/** She pays him `tmp` (he pays her when it is negative). ref: src/shk.c pay() */
export function shkPay(ctx: Ctx, tmp: number, shk: EntityId, e: Eshk): void {
  const balance = tmp <= 0 ? tmp : checkCredit(ctx, tmp, e);
  if (balance > 0) money2mon(ctx, shk, balance);
  else if (balance < 0) money2u(ctx, shk, -balance);
  if (e.robbed) e.robbed = Math.max(0, e.robbed - tmp);
}

/** Wakes an asleep or paralyzed keeper: "Izchak wakes up." ref: src/shk.c rouse_shk() */
export function rouseShk(ctx: Ctx, shk: Entity, e: Eshk): void {
  const m = shk.c.monster;
  if (!m || !helpless(ctx, shk.id)) return;
  // greed induced recovery...
  if (canSpotMon(ctx, shk))
    ctx.emit({
      type: 'msg',
      key: m.asleep ? 'pay.wakes_up' : 'pay.can_move_again',
      params: { shk: shkname(ctx, e) },
    });
  m.asleep = false;
  unfreezeMonst(ctx, shk.id);
}

// ---------------------------------------------------------------------------------------------
// selling

/** How a drop sells. ref: SELL_NORMAL, SELL_DELIBERATE, SELL_DONTSELL */
export type SellHow = 'normal' | 'deliberate' | 'dontsell';

/**
 * One command's selling state: how it sells, the answer given for all ('y' or 'n' after "a" or
 * "q"; '' asks), and whether all credit offers are accepted.
 * ref: gs.sell_how, gs.sell_response, ga.auto_credit
 */
export interface SellState {
  how: SellHow;
  response: '' | 'y' | 'n';
  autoCredit: boolean;
}

/**
 * The state for a command that drops things. A deliberate drop asks; anything else that lands
 * on a costly spot is sold without asking. ref: src/shk.c sellobj_state()
 */
export function sellobjState(how: SellHow): SellState {
  return { how, response: how !== 'normal' ? '' : 'y', autoCredit: false };
}

/** A pending question of sellobj(): the shopkeeper's offer, or credit when he has no gold. */
export interface SellOffer {
  shk: EntityId;
  obj: EntityId;
  /** "Will you accept N zorkmids in credit for X?" (else "Izchak offers N gold pieces ...") */
  credit: boolean;
  /** The gold or credit offered. */
  offer: number;
  ltmp: number;
  cltmp: number;
  saleitem: boolean;
  partial: boolean;
  key: string;
  params: Params;
}

/** Her answer to a sell question. */
export type SellReply = 'y' | 'n' | 'a' | 'q';

/**
 * The question to ask for a pending offer: a yn prompt for a single drop, else a menu of
 * y/n/a/q (C's nyaq/ynaq; dismissing it is 'q').
 */
export function sellPrompt(o: SellOffer, multi: boolean): Prompt {
  if (!multi) return { id: 'sell', kind: 'yn', key: o.key, params: o.params, cancellable: true };
  return {
    id: 'sell',
    kind: 'menu',
    key: o.key,
    params: o.params,
    cancellable: true,
    options: (['y', 'n', 'a', 'q'] as const).map((c) => ({
      value: c,
      key: `shk.sell.${c}`,
      letter: c,
    })),
  };
}

/** The answer to sellPrompt(): yes/no for the yn prompt, the letter for the menu. */
export function sellReply(value: Json): SellReply {
  if (value === true) return 'y';
  if (value === 'y' || value === 'n' || value === 'a') return value;
  return value === false ? 'n' : 'q';
}

/**
 * The objects in `obj`, nested too (`quantity`: counting each one of a stack): all, or only the
 * shop's: unpaid, and with `newdrop` false, the not no-charge ones when it lies on a costly spot.
 * ref: src/invent.c count_contents(nested = TRUE)
 */
function countContents(
  ctx: Ctx,
  obj: Entity,
  quantity: boolean,
  everything: boolean,
  newdrop: boolean,
): number {
  let shoppy = false;
  if (!everything && !newdrop) {
    const top = topContainer(ctx.state, obj);
    const p = top.c.item?.carriedBy === null ? top.c.pos : undefined;
    shoppy = !!p && p.level === ctx.state.currentLevel && costlySpot(ctx, p.x, p.y);
  }
  let count = 0;
  for (const o of contents(ctx.state, obj.id)) {
    if (contents(ctx.state, o.id).length > 0)
      count += countContents(ctx, o, quantity, everything, newdrop);
    const it = o.c.item;
    if (everything || it?.unpaid || (shoppy && !it?.noCharge))
      count += quantity ? (it?.quantity ?? 1) : 1;
  }
  return count;
}

/** The shop room at x,y on the hero's level. ref: `*in_rooms(x, y, SHOPBASE)` */
function shopRoomAt(level: Level, x: number, y: number): number | undefined {
  return inRooms(level, x, y).find((r) => isShopType(level.rooms[r]?.type));
}

/**
 * The hero has just put her object down on x,y in a shop (it is not yet merged with a pile).
 * An unpaid one goes back off the bill; one of hers he wants he offers to buy: null when that
 * is settled, else the question to ask (sellAnswer() takes the reply). An angry keeper takes
 * it ("Thank you, scum!"); one who does not deal in it "seems uninterested" and it stays hers
 * (no charge); one with no gold offers credit. Gold (loose or in a container) pays her debt or
 * becomes credit (donateGold()) and is his. ref: src/shk.c sellobj()
 */
export function sellobj(
  ctx: Ctx,
  obj: Entity,
  x: number,
  y: number,
  st: SellState,
): SellOffer | null {
  const ushop = uShops(ctx)[0];
  const it = obj.c.item;
  if (ushop === undefined || !it) return null; // do cheapest exclusion test first
  const level = getLevel(ctx.state);
  const room = shopRoomAt(level, x, y);
  const shk = room === undefined ? null : shopKeeper(ctx, level.id, room);
  const shkMon = shk === null ? undefined : ctx.state.entities[String(shk)];
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (shk === null || !shkMon || !e || !inhishop(ctx, shk) || !costlySpot(ctx, x, y)) return null;
  const container = contents(ctx.state, obj.id).length > 0;
  const def = ctx.defs.object(obj.def);
  const isgold = def.class === 'coin';
  if (it.unpaid && !container && !isgold) {
    subOneFrombill(ctx, obj, shk);
    return null;
  }
  // find the price of content before subfrombill, and the value of contained gold
  const cltmp = container ? containedSellCost(ctx.state, ctx.defs, obj, e, shk, 0) : 0;
  let gltmp = container ? containedGold(ctx.state, ctx.defs, obj) : 0;
  const cgold = gltmp > 0;
  const saleitem = saleable(ctx, e, obj);
  const ltmp = !isgold && !it.unpaid && saleitem ? setCost(ctx.state, ctx.defs, obj, shk) : 0;
  let offer = ltmp + cltmp;

  // you dropped something of your own - probably want to sell it
  rouseShk(ctx, shkMon, e); // wake up sleeping or paralyzed shk
  if (!shkMon.c.monster?.peaceful) {
    // they become shop-objects, no pay
    if (!deaf(ctx.state) && !helpless(ctx, shk))
      ctx.emit({ type: 'msg', key: 'shk.thank_you_scum' });
    else say(ctx, 'shk.smirks', { shk: shkname(ctx, e) });
    subfrombill(ctx, obj, shk);
    return null;
  }
  // get one case out of the way: nothing to sell, and no gold
  if (!(isgold || cgold) && (offer === 0 || st.how === 'dontsell')) {
    const unpaid = isUnpaid(ctx.state, obj);
    if (container) {
      droppedContainer(ctx, obj, e, false);
      if (!it.unpaid) it.noCharge = true;
      if (unpaid) subfrombill(ctx, obj, shk);
    } else it.noCharge = true;
    if (!unpaid && st.how !== 'dontsell')
      ctx.emit({ type: 'msg', key: 'shk.uninterested', params: { shk: shkname(ctx, e) } });
    return null;
  }
  if (e.robbed) {
    // shop robbed by previous customer. C's `(robbed -= offer < 0L)` subtracts nothing and then
    // clears it: any contribution (gold too, the gold then his) makes up for the robbery
    e.robbed = 0;
    if (!deaf(ctx.state) && !helpless(ctx, shk))
      ctx.emit({ type: 'msg', key: 'shk.restock_thanks' });
    subfrombill(ctx, obj, shk);
    return null;
  }
  if (isgold || cgold) {
    if (!cgold) gltmp = it.quantity;
    donateGold(ctx, gltmp, shk, true);
    if (!offer || st.how === 'dontsell') {
      if (!isgold) {
        if (container) droppedContainer(ctx, obj, e, false);
        if (!it.unpaid) it.noCharge = true;
        subfrombill(ctx, obj, shk);
      }
      return null;
    }
  }
  if (
    (!saleitem && !(container && cltmp > 0)) ||
    e.bill.length >= BILLSZ ||
    def.class === 'ball' ||
    def.class === 'chain' ||
    offer === 0 ||
    (def.class === 'food' && it.eaten) ||
    (isCandle(obj.def) && (it.age ?? 0) < 20 * def.cost)
  ) {
    ctx.emit({ type: 'msg', key: 'shk.uninterested', params: { shk: shkname(ctx, e) } });
    if (container) droppedContainer(ctx, obj, e, false);
    it.noCharge = true;
    return null;
  }
  const base = { shk, obj: obj.id, ltmp, cltmp, saleitem };
  const shkmoney = moneyCnt(ctx, shk);
  if (!shkmoney) {
    const tmpcr = Math.trunc((offer * 9) / 10) + (offer <= 1 ? 1 : 0);
    const o: SellOffer = {
      ...base,
      credit: true,
      offer: tmpcr,
      partial: false,
      key: 'shk.credit_prompt',
      params: { n: tmpcr, zm: zorkmids(tmpcr), item: paydoname(ctx.state, ctx.defs, obj) },
    };
    if (st.how === 'normal' || st.autoCredit) {
      sellAnswer(ctx, o, 'y', st);
      return null;
    }
    if (st.response === 'n') {
      // previously specified "quit"
      sellAnswer(ctx, o, 'n', st);
      return null;
    }
    ctx.emit({ type: 'msg', key: 'shk.cannot_pay', params: { shk: shkname(ctx, e) } });
    return o;
  }
  const shortFunds = offer > shkmoney;
  if (shortFunds) offer = shkmoney;
  let yourc = 0;
  let partial = false;
  if (container) {
    // number of items owned by shk, and by you
    const shksc = countContents(ctx, obj, true, false, true);
    yourc = countContents(ctx, obj, true, true, true) - shksc;
    partial = shksc > 0 && yourc > 0;
  }
  const one = !ltmp ? yourc === 1 : it.quantity === 1 && !cltmp;
  const o: SellOffer = {
    ...base,
    credit: false,
    offer,
    partial,
    key: 'shk.sell_offer',
    params: {
      shk: shkname(ctx, e),
      only: shortFunds ? '@shk.only' : '',
      n: offer,
      gp: offer === 1 ? '@shk.gold_piece' : '@shk.gold_pieces',
      inside: cltmp && !ltmp ? (yourc === 1 ? '@shk.your_item_in' : '@shk.your_items_in') : '',
      whose: it.unpaid ? '@shk.the' : '@shk.your',
      item: xnameOf(ctx.state, ctx.defs, obj),
      suffix:
        cltmp && ltmp
          ? partial
            ? yourc === 1
              ? '@shk.and_item_inside'
              : '@shk.and_items_inside'
            : '@shk.and_its_contents'
          : '',
      it: one ? '@pronoun.it' : '@pronoun.them',
    },
  };
  if (st.response) {
    sellAnswer(ctx, o, st.response, st);
    return null;
  }
  return o;
}

/**
 * Settles a sell question with her reply: sold (he pays her, or credits her), or kept (no
 * charge). 'a' answers yes and 'q' no for the rest of the command. ref: src/shk.c sellobj()
 */
export function sellAnswer(ctx: Ctx, o: SellOffer, reply: SellReply, st: SellState): void {
  const obj = ctx.state.entities[String(o.obj)];
  const it = obj?.c.item;
  const e = eshkOf(ctx, o.shk);
  if (!obj || !it || !e) return;
  const container = contents(ctx.state, obj.id).length > 0;
  let c = reply;
  if (o.credit) {
    if (c === 'a') {
      c = 'y';
      st.autoCredit = true;
    }
    if (c === 'y') {
      shkNamesObj(
        ctx,
        e,
        obj,
        st.how !== 'normal' ? 'traded_credit' : 'relinquish_credit',
        o.offer,
        e.credit > 0,
      );
      e.credit += o.offer;
      if (container) droppedContainer(ctx, obj, e, true);
      subfrombill(ctx, obj, o.shk);
    } else {
      if (c === 'q') st.response = 'n';
      if (container) droppedContainer(ctx, obj, e, false);
      if (!it.unpaid) it.noCharge = true;
      subfrombill(ctx, obj, o.shk);
    }
    return;
  }
  if (c === 'q') st.response = 'n';
  if (c === 'a') st.response = 'y';
  if (c === 'n' || c === 'q') {
    if (container) droppedContainer(ctx, obj, e, false);
    if (!it.unpaid) it.noCharge = true;
    subfrombill(ctx, obj, o.shk);
    return;
  }
  if (container) droppedContainer(ctx, obj, e, true);
  if (!it.unpaid && !o.saleitem) it.noCharge = true;
  subfrombill(ctx, obj, o.shk);
  shkPay(ctx, -o.offer, o.shk, e);
  shkNamesObj(
    ctx,
    e,
    obj,
    st.how !== 'normal' ? (!o.ltmp && o.cltmp && o.partial ? 'sold_some' : 'sold') : 'relinquish',
    o.offer,
  );
}

/** The wording of shk_names_obj(): "You bought X for N gold pieces." and its kin. */
export type ShkNamesFmt =
  | 'bought'
  | 'paid_for'
  | 'sold'
  | 'sold_some'
  | 'relinquish'
  | 'traded_credit'
  | 'relinquish_credit';

/**
 * "You bought X for N gold pieces." (or paid for, sold, relinquished...); ordinary weapons,
 * armor, scrolls and books the shop deals in are named first ("X; you bought it ...").
 * `additional`: "in additional credit". ref: src/shk.c shk_names_obj()
 */
export function shkNamesObj(
  ctx: Ctx,
  e: Eshk,
  obj: Entity,
  fmt: ShkNamesFmt,
  amt: number,
  additional = false,
): void {
  let wasUnknown = false; // (dknown is always set)
  const def = ctx.defs.object(obj.def);
  if (
    !def.magic &&
    saleable(ctx, e, obj) &&
    (def.class === 'weapon' ||
      def.class === 'armor' ||
      def.class === 'scroll' ||
      def.class === 'spellbook' ||
      obj.def === 'nh:mirror')
  ) {
    wasUnknown ||= !isKnown(ctx.state, ctx.defs, def);
    discover(ctx, def);
  }
  const quan = obj.c.item?.quantity ?? 1;
  ctx.emit({
    type: 'msg',
    key: `shk.${fmt}${wasUnknown ? '_unknown' : ''}`,
    params: {
      item: paydoname(ctx.state, ctx.defs, obj),
      it: quan > 1 ? '@pronoun.them' : '@pronoun.it',
      n: amt,
      gp: amt === 1 ? '@shk.gold_piece' : '@shk.gold_pieces',
      zm: zorkmids(amt),
      additional: additional ? '@shk.additional' : '',
    },
  });
}

// ---------------------------------------------------------------------------------------------
// stolen goods

/**
 * The keeper whose shop at x,y has the object on his bill, else the first keeper there.
 * ref: src/shk.c find_objowner()
 */
export function findObjowner(ctx: Ctx, obj: Entity, x: number, y: number): EntityId | null {
  const level = getLevel(ctx.state);
  let deflt: EntityId | null = null;
  for (const r of inRooms(level, x, y)) {
    if (!isShopType(level.rooms[r]?.type)) continue;
    const shk = shopKeeper(ctx, level.id, r);
    if (shk === null) continue;
    if (onbill(ctx, obj.id, shk)) return shk;
    deflt ??= shk;
  }
  return deflt;
}

/**
 * x,y is a wall or door of his shop, or his own spot, while he is in it.
 * ref: src/shk.c costly_adjacent()
 */
export function costlyAdjacent(ctx: Ctx, shk: EntityId, x: number, y: number): boolean {
  const e = eshkOf(ctx, shk);
  if (!e || !inhishop(ctx, shk)) return false;
  // adjacent if <x,y> is a shop wall spot, including door; also treat "free spot" one step
  // inside the door as adjacent
  return isEdge(getLevel(ctx.state), x, y) || (x === e.shk.x && y === e.shk.y);
}

/** The value of the shop goods inside `obj`, taken off the bill. ref: stolen_container() */
function stolenContainer(
  ctx: Ctx,
  obj: Entity,
  shk: EntityId,
  e: Eshk,
  price: number,
  ininv: boolean,
): number {
  for (const o of contents(ctx.state, obj.id)) {
    const it = o.c.item;
    if (!it || ctx.defs.object(o.def).class === 'coin') continue;
    let billamt = 0;
    if (billable(ctx, o, undefined, true, shk) === null) {
      // billable() returns false for objects already on bill
      const bp = onbill(ctx, o.id, shk);
      if (!bp) continue;
      billamt = bp.bquan * bp.price;
      subOneFrombill(ctx, o, shk); // avoid double billing
    }
    if (billamt) price += billamt;
    else if (ininv ? it.unpaid : !it.noCharge)
      price += pricingUnits(ctx.state, ctx.defs, o) * getCost(ctx.state, ctx.defs, o, e);
    if (contents(ctx.state, o.id).length > 0) price = stolenContainer(ctx, o, shk, e, price, ininv);
  }
  return price;
}

/**
 * The shop object (or shop goods in it) left the shop or was destroyed by the hero: its price
 * comes off the bill and is owed: a peaceful keeper adds it to her debt ("You owe Izchak 10
 * zorkmids for it!"), after her credit; an angry one counts it as robbed. Not peaceful: "you are a
 * thief!" (hot pursuit and the Watch: step 5). Returns the value. `ininv`: the object is
 * carried or detached (in flight), else it lies somewhere. ref: src/shk.c stolen_value()
 */
export function stolenValue(
  ctx: Ctx,
  obj: Entity,
  x: number,
  y: number,
  peaceful: boolean,
  silent: boolean,
): number {
  const it = obj.c.item;
  if (!it) return 0;
  const level = getLevel(ctx.state);
  const owner = findObjowner(ctx, obj, x, y);
  const roomno = owner !== null ? eshkOf(ctx, owner)?.shoproom : shopRoomAt(level, x, y);
  // gather information for message(s) prior to manipulating bill
  const wasUnpaid = !!it.unpaid;
  const container = contents(ctx.state, obj.id).length > 0;
  const cCount = container ? countContents(ctx, obj, false, true, false) : 0;
  const uCount = container ? countContents(ctx, obj, false, false, false) : 0;

  const shk = roomno === undefined ? null : shopKeeper(ctx, level.id, roomno);
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (shk === null || !e || !inhishop(ctx, shk)) return 0;
  let billamt = 0;
  if (billable(ctx, obj, undefined, true, shk) === null) {
    // things already on the bill yield a not-billable result, so we need to check bill before
    // deciding that shk doesn't care
    const bp = onbill(ctx, obj.id, shk);
    if (bp) {
      // shk does care; take obj off bill to avoid double billing
      billamt = bp.bquan * bp.price;
      subOneFrombill(ctx, obj, shk);
    }
    if (!bp && !uCount) return 0;
  }
  let value = 0;
  let gvalue = 0;
  if (ctx.defs.object(obj.def).class === 'coin') gvalue += it.quantity;
  else {
    if (billamt) value += billamt;
    else if (!it.noCharge)
      value += pricingUnits(ctx.state, ctx.defs, obj) * getCost(ctx.state, ctx.defs, obj, e);
    if (container) {
      const ininv = it.carriedBy === ctx.state.playerId || (it.carriedBy === null && !obj.c.pos);
      value += stolenContainer(ctx, obj, shk, e, 0, ininv);
      if (!ininv) gvalue += containedGold(ctx.state, ctx.defs, obj);
    }
  }
  if (gvalue + value === 0) return 0;
  value += gvalue;

  const shkMon = ctx.state.entities[String(shk)];
  if (peaceful) {
    const creditUse = !!e.credit;
    value = checkCredit(ctx, value, e);
    // 'peaceful' affects general treatment, but doesn't affect the fact that other code
    // expects that all charges after the shopkeeper is angry are included in robbed, not debit
    if (!shkMon?.c.monster?.peaceful) e.robbed += value;
    else e.debit += value;
    if (!silent) {
      let still = '';
      if (creditUse) {
        if (e.credit) {
          ctx.emit({
            type: 'msg',
            key: 'shk.credit_remaining',
            params: { n: e.credit, zm: zorkmids(e.credit) },
          });
          return value;
        } else if (!value) {
          ctx.emit({ type: 'msg', key: 'shk.no_credit_remaining' });
          return 0;
        }
        still = '@shk.still';
      }
      ctx.emit({
        type: 'msg',
        key: 'shk.owe',
        params: {
          still,
          shk: shkname(ctx, e),
          n: value,
          zm: zorkmids(value),
          forwhat: uCount
            ? {
                key: 'shk.for_contents',
                params: {
                  it: wasUnpaid ? '@shk.it_and' : '',
                  some: cCount > uCount ? '@shk.some_of' : '',
                },
              }
            : it.quantity > 1
              ? '@shk.for_them'
              : '@shk.for_it',
        },
      });
    }
  } else {
    e.robbed += value;
    if (!silent) {
      if (shkMon && canSpotMon(ctx, shkMon))
        ctx.emit({
          type: 'msg',
          key: 'shk.thief',
          params: { shk: shkname(ctx, e), name: plname(ctx) },
        });
      else if (!deaf(ctx.state)) ctx.emit({ type: 'msg', key: 'shk.thief_scream' });
    }
    hotPursuit(ctx, shk);
    angryGuards(ctx, false);
  }
  return value;
}

/**
 * bury_objs()'s shop bill at (x, y) of the hero's level, or null where nothing is for sale (no
 * costly spot of a shop with its keeper in it): each object buried there is charged as stolen
 * (stolen_value(), silent: a debt while he is peaceful, else a theft) and anything but gold
 * becomes his for free (`no_charge`); then "You owe Izchak 12 zorkmids for burying
 * merchandise.". ref: src/dig.c bury_objs() (`costly`, `loss`)
 */
export function buryBilling(
  ctx: Ctx,
  x: number,
  y: number,
): { charge(ctx: Ctx, obj: Entity): number; owe(ctx: Ctx, loss: number): void } | null {
  const level = getLevel(ctx.state);
  const room = shopRoomAt(level, x, y);
  const shk = room === undefined ? null : shopKeeper(ctx, level.id, room);
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (shk === null || !e || !costlySpot(ctx, x, y)) return null;
  return {
    charge(c, obj) {
      const peaceful = !!c.state.entities[String(shk)]?.c.monster?.peaceful;
      const loss = stolenValue(c, obj, x, y, peaceful, true);
      const it = obj.c.item;
      if (it && c.defs.object(obj.def).class !== 'coin') it.noCharge = true;
      return loss;
    },
    owe(c, loss) {
      c.emit({
        type: 'msg',
        key: 'bury.owe',
        params: { shk: shkname(c, e), n: loss, zm: zorkmids(loss) },
      });
    },
  };
}

/**
 * The hero's thrown object has landed on x,y (or broke: `broken`) while she is in a shop:
 * thrown out of the shop (or into another), unpaid goods are owed; thrown onto his floor, unpaid
 * goods go back to him and her own are sold without asking. ref: src/dothrow.c check_shop_obj()
 * (no levitation recoil: u.ushops0 is not needed)
 */
export function checkShopObj(ctx: Ctx, obj: Entity, x: number, y: number, broken: boolean): void {
  const ushop = uShops(ctx)[0];
  const level = getLevel(ctx.state);
  const shk = ushop === undefined ? null : shopKeeper(ctx, level.id, ushop);
  const it = obj.c.item;
  if (shk === null || !it) return;
  const costlyXy = costlySpot(ctx, x, y);
  const hp = getPlayer(ctx.state).c.pos;
  const peaceful = !!ctx.state.entities[String(shk)]?.c.monster?.peaceful;
  if (broken || !costlyXy || shopRoomAt(level, x, y) !== ushop) {
    // thrown out of a shop or into a different shop
    if (isUnpaid(ctx.state, obj) && hp) stolenValue(ctx, obj, hp.x, hp.y, peaceful, false);
    if (broken) it.noCharge = true;
    return;
  }
  if (isUnpaid(ctx.state, obj)) {
    const gtg = containedGold(ctx.state, ctx.defs, obj);
    subfrombill(ctx, obj, shk);
    if (gtg > 0) donateGold(ctx, gtg, shk, true);
  } else {
    const sp = ctx.state.entities[String(shk)]?.c.pos;
    if (!sp || x !== sp.x || y !== sp.y) sellobj(ctx, obj, x, y, sellobjState('normal'));
  }
}

/**
 * The hero broke a shop object lying on x,y (she kicked or struck it, or fractured a boulder or
 * statue): an unpaid one is owed as check_shop_obj() says; his goods on a costly spot are owed
 * (stolen_value(): "You owe Izchak 10 zorkmids for it!"), and when she did it from outside his
 * shop (or from another shop) he gets angry, only at the first breakage of her move, which also
 * decides whether the rest of that move's breakage is a debt or a theft (`breakSeq`,
 * `seqPeaceful`). The caller then uses the object up (or turns it into rocks).
 * ref: src/dothrow.c breakobj() (hero_caused, !from_invent)
 */
export function heroBreaksFloorObj(ctx: Ctx, obj: Entity, x: number, y: number): void {
  const it = obj.c.item;
  if (!it) return;
  if (it.unpaid) {
    checkShopObj(ctx, obj, x, y, true);
    return;
  }
  if (it.noCharge || !costlySpot(ctx, x, y)) return;
  // it is assumed that the obj is a floor-object
  const level = getLevel(ctx.state);
  const oShop = shopRoomAt(level, x, y);
  const shk = oShop === undefined ? null : shopKeeper(ctx, level.id, oShop);
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (shk === null || !e) return;
  // base shk actions on her peacefulness at start of this turn, so that "simultaneous" multiple
  // breakage isn't drastically worse than single breakage
  const seq = heroSeqNum(ctx);
  if (seq !== e.breakSeq) e.seqPeaceful = !!ctx.state.entities[String(shk)]?.c.monster?.peaceful;
  const hp = getPlayer(ctx.state).c.pos;
  const fromOutside = oShop !== uShops(ctx)[0] || !hp || insideShop(level, hp.x, hp.y) === null;
  if (stolenValue(ctx, obj, x, y, e.seqPeaceful === true, false) > 0 && fromOutside) {
    // make_angry_shk() is only called on the first instance of breakage during any particular
    // hero move
    if (seq !== e.breakSeq) makeAngryShk(ctx, shk);
  }
  e.breakSeq = seq;
}

/**
 * The hero is about to fracture a boulder or statue (into rocks): one of his goods on a costly
 * spot is charged as broken, after "You fracture Izchak's boulder." (what the "it" of the charge
 * is). One already on her bill is not (billable()). ref: src/zap.c fracture_rock() (by_you)
 */
export function fractureShopBill(ctx: Ctx, obj: Entity): void {
  // get_obj_location(obj, &x, &y, 0): the floor, or whoever carries it
  const it = obj.c.item;
  const carrier =
    it?.carriedBy !== null && it?.carriedBy !== undefined
      ? ctx.state.entities[String(it.carriedBy)]
      : undefined;
  const p = obj.c.pos ?? carrier?.c.pos;
  if (!p || p.level !== ctx.state.currentLevel || !costlySpot(ctx, p.x, p.y)) return;
  const shk = billable(ctx, obj, shopRoomAt(getLevel(ctx.state), p.x, p.y), false);
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (!e) return;
  // shop message says "you owe <shk> <$> for it!" so we need to precede that with a message
  // explaining what "it" is
  ctx.emit({
    type: 'msg',
    key: 'shk.fracture',
    params: { shk: shkname(ctx, e), item: xnameOf(ctx.state, ctx.defs, obj) },
  });
  // breakobj won't destroy fracturing statue or boulder but will charge for shop goods
  heroBreaksFloorObj(ctx, obj, p.x, p.y);
}

/** His credit, debit and loan, for creditReport(). ref: src/shk.c credit_report() (idx 0) */
export function creditSnap(ctx: Pick<Ctx, 'state'>, shk: EntityId): [number, number, number] {
  const e = eshkOf(ctx, shk);
  return e ? [e.credit, e.debit, e.loan ?? 0] : [0, 0, 0];
}

/**
 * What her account lost since `before` (creditSnap()): "Your credit has been reduced by 10
 * zorkmids." or "Your debt has increased by 10 zorkmids." (a debit or loan rise).
 * ref: src/shk.c credit_report() (idx 1)
 */
export function creditReport(ctx: Ctx, shk: EntityId, before: [number, number, number]): void {
  const now = creditSnap(ctx, shk);
  let amt = 0;
  let key = 'shk.report_debt_increased';
  if (now[0] < before[0]) {
    amt = before[0] - now[0];
    key = 'shk.report_credit_reduced';
  } else if (now[1] > before[1]) amt = now[1] - before[1];
  else if (now[2] > before[2]) amt = now[2] - before[2];
  if (amt) ctx.emit({ type: 'msg', key, params: { n: amt, zm: zorkmids(amt) } });
}

// ---------------------------------------------------------------------------------------------
// usage fees

/** objects.h's MAGIC_FLUTE .. DRUM_OF_EARTHQUAKE (the horn of plenty is caught first; no bells). */
const MAGIC_FLUTE_TO_DRUM: readonly string[] = [
  'nh:magic_flute',
  'nh:tooled_horn',
  'nh:frost_horn',
  'nh:fire_horn',
  'nh:wooden_harp',
  'nh:magic_harp',
  'nh:bell',
  'nh:bugle',
  'nh:leather_drum',
  'nh:drum_of_earthquake',
];

/**
 * What one use of an unpaid object costs, making its exhaustive use dearer than buying it.
 * ref: src/shk.c cost_per_charge() (the objects that exist)
 */
function costPerCharge(ctx: Ctx, shk: EntityId, e: Eshk, obj: Entity, altusage: boolean): number {
  if (!inhishop(ctx, shk)) return 0; // insurance
  let tmp = getCost(ctx.state, ctx.defs, obj, e);
  const def = ctx.defs.object(obj.def);
  if (obj.def === 'nh:magic_lamp') {
    // normal use (ie, as light source) of a magic lamp never degrades its value, but not
    // charging anything would make identification too easy; charge an amount comparable to
    // what is charged for an ordinary lamp
    if (!altusage) tmp = ctx.defs.object('nh:oil_lamp').cost;
    else tmp += Math.trunc(tmp / 3); // djinni is being released
  } else if (obj.def === 'nh:magic_marker') {
    // 70 - 100: no way to determine in advance how many charges will be wasted, so,
    // arbitrarily, one half of the price per use
    tmp = Math.trunc(tmp / 2);
  } else if (obj.def === 'nh:bag_of_tricks' || obj.def === 'nh:horn_of_plenty') {
    // 1 - 20; altusage: emptying of all the contents at once
    if (!altusage) tmp = Math.trunc(tmp / 5);
  } else if (
    obj.def === 'nh:crystal_ball' || // 1 - 5
    obj.def === 'nh:oil_lamp' ||
    obj.def === 'nh:brass_lantern' ||
    MAGIC_FLUTE_TO_DRUM.includes(obj.def) || // 5 - 9
    def.class === 'wand'
  ) {
    if ((obj.c.item?.spe ?? 0) > 1) tmp = Math.trunc(tmp / 4);
  } else if (def.class === 'spellbook') tmp -= Math.trunc(tmp / 5);
  else if (
    obj.def === 'nh:can_of_grease' ||
    obj.def === 'nh:tinning_kit' ||
    obj.def === 'nh:expensive_camera'
  )
    tmp = Math.trunc(tmp / 10);
  else if (obj.def === 'nh:potion_of_oil') tmp = Math.trunc(tmp / 5);
  return tmp;
}

/**
 * Charges for one use of an unpaid object (zapping a wand, lighting a lamp): "Usage fee, N
 * zorkmids." goes on her debt; `altusage` is the "alternate" use (a magic lamp's djinni
 * released). ref: src/shk.c check_unpaid_usage(), check_unpaid()
 */
export function checkUnpaid(ctx: Ctx, obj: Entity, altusage = false): void {
  const it = obj.c.item;
  const ushop = uShops(ctx)[0];
  if (!it?.unpaid || ushop === undefined) return;
  // oc_charged (wands; the marker is billed before its ink is checked)
  if (it.spe <= 0 && (ctx.defs.object(obj.def).class === 'wand' || obj.def === 'nh:magic_marker'))
    return;
  const shk = shopKeeper(ctx, ctx.state.currentLevel, ushop);
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (shk === null || !e || !inhishop(ctx, shk)) return;
  const tmp = costPerCharge(ctx, shk, e, obj, altusage);
  if (tmp === 0) return;
  const hey = ctx.rng.rn2(3) === 0 ? '@shk.hey' : '';
  const ahem = ctx.rng.rn2(3) === 0 ? '@shk.ahem' : '';
  if (!deaf(ctx.state) && !helpless(ctx, shk)) {
    ctx.emit({
      type: 'msg',
      key: 'shk.usage_fee',
      params: { hey, ahem, n: tmp, zm: zorkmids(tmp) },
    });
    exercise(ctx, 'wis', true); // you just got info
  }
  e.debit += tmp;
}

/** The gold in containers the hero carries. ref: src/vault.c hidden_gold(TRUE) */
export function hiddenGold(ctx: Pick<Ctx, 'state' | 'defs'>): number {
  let n = 0;
  for (const o of inventoryOf(ctx.state, ctx.state.playerId))
    n += containedGold(ctx.state, ctx.defs, o);
  return n;
}

// ---------------------------------------------------------------------------------------------
// robbery, anger and making up

/** What the bill comes to. ref: src/shk.c addupbill() */
export function addupbill(e: Eshk): number {
  let total = 0;
  for (const bp of e.bill) total += bp.price * bp.bquan;
  return total;
}

/** ref: Role_if(PM_ROGUE): stealing is lawful for a Rogue */
const isRogue = (ctx: Ctx): boolean => roleIs(ctx.state, 'rogue');

/** The sign of the hero's alignment type. ref: sgn(u.ualign.type) */
const alignSgn = (ctx: Ctx): number => Math.sign(uState(ctx.state).alignType);

/** The item entities, in id order. */
function allItems(ctx: Ctx): Entity[] {
  const out: Entity[] = [];
  for (const id of sortedIds(ctx.state)) {
    const o = ctx.state.entities[String(id)];
    if (o?.c.item) out.push(o);
  }
  return out;
}

/**
 * Clears no_charge on the floor and buried objects of the hero's level (and what they hold):
 * with `shk`, only those in his shop, outside any shop or in a deserted one; with null, all of
 * them. ref: src/shk.c clear_no_charge(), clear_no_charge_obj()
 */
function clearNoCharge(ctx: Ctx, shk: EntityId | null): void {
  const level = getLevel(ctx.state);
  for (const o of allItems(ctx)) {
    const it = o.c.item;
    if (!it?.noCharge) continue;
    const top = topContainer(ctx.state, o);
    const p =
      top.c.item?.carriedBy === null ? (top.c.pos ?? buriedLoc(ctx.state, top.id)) : undefined;
    // OBJ_FLOOR, OBJ_CONTAINED or OBJ_BURIED on this level only
    if (!p || p.level !== level.id) continue;
    const rno = shopRoomAt(level, p.x, p.y);
    const resident = rno === undefined ? null : residentOf(ctx, level, rno);
    if (shk === null || resident === null || resident === shk) delete it.noCharge;
  }
}

/** The shopkeeper of room `rno` while he is on its level. ref: rooms[].resident */
function residentOf(ctx: Ctx, level: Level, rno: number): EntityId | null {
  const shk = shopKeeper(ctx, level.id, rno);
  return shk !== null && ctx.state.entities[String(shk)]?.c.pos?.level === level.id ? shk : null;
}

/** Clears no_charge on what the hero's pets carry. ref: src/shk.c clear_no_charge_pets() */
function clearNoChargePets(ctx: Ctx): void {
  for (const o of allItems(ctx)) {
    const it = o.c.item;
    if (!it?.noCharge) continue;
    const top = topContainer(ctx.state, o);
    const by = top.c.item?.carriedBy;
    const m = by === null || by === undefined ? undefined : ctx.state.entities[String(by)];
    if (m?.c.monster?.tame && m.c.pos?.level === ctx.state.currentLevel) delete it.noCharge;
  }
}

/**
 * She paid, left the shop or he died: nothing is unpaid to him any more, the no-charge goods in
 * his shop are his again, and the bill (used-up goods too), credit and debt are gone.
 * ref: src/shk.c setpaid(), clear_unpaid()
 */
export function setpaid(ctx: Ctx, shk: EntityId): void {
  for (const o of allItems(ctx))
    if (o.c.item?.unpaid && onbill(ctx, o.id, shk)) delete o.c.item.unpaid;
  clearNoCharge(ctx, shk);
  const e = eshkOf(ctx, shk);
  if (!e) return;
  e.bill = [];
  e.credit = 0;
  e.debit = 0;
  delete e.loan;
}

/** Makes him angry and puts the anger surcharge on the bill. ref: src/shk.c rile_shk() */
export function rileShk(ctx: Ctx, shk: EntityId): void {
  const m = ctx.state.entities[String(shk)]?.c.monster;
  const e = eshkOf(ctx, shk);
  if (m) m.peaceful = false; // make angry
  if (e && !e.surcharge) {
    e.surcharge = true;
    for (const bp of e.bill) bp.price += Math.trunc((bp.price + 2) / 3);
  }
}

/**
 * He goes after the hero: angry, following her (off the level too), and every floor object on
 * the level is fair game again ("shopkeeper networking"). ref: src/shk.c hot_pursuit()
 */
export function hotPursuit(ctx: Ctx, shk: EntityId): void {
  const e = eshkOf(ctx, shk);
  if (!e) return;
  rileShk(ctx, shk);
  e.customer = true;
  e.following = true;
  clearNoCharge(ctx, null);
  clearNoChargePets(ctx);
}

/**
 * Robbery from outside the shop (a grappling hook): unless the shopkeeper of the shop at (x, y)
 * is gone from it or her bill is settled, it is robbed (rob_shop()) and the Kops are called.
 * ref: src/shk.c remote_burglary()
 */
export function remoteBurglary(ctx: Ctx, x: number, y: number): void {
  const level = getLevel(ctx.state);
  const room = inRooms(level, x, y).find((r) => isShopType(level.rooms[r]?.type));
  const shk = room === undefined ? null : shopKeeper(ctx, level.id, room);
  if (shk === null || !inhishop(ctx, shk)) return; // shk died, teleported, changed levels...
  const e = eshkOf(ctx, shk);
  if (!e || (!e.bill.length && !e.debit)) return; // bill is settled
  // [might want to set 2nd arg based on distance from shop doorway]
  if (robShop(ctx, shk, e)) callKops(ctx, shk, false);
}

/**
 * She left the shop with goods or a debt: paid from her credit, or robbery: "You escaped the shop
 * without paying!", "You stole N zorkmids worth of merchandise.", alignment and hot pursuit.
 * Returns whether he was robbed. ref: src/shk.c rob_shop()
 */
function robShop(ctx: Ctx, shk: EntityId, e: Eshk): boolean {
  const mon = ctx.state.entities[String(shk)];
  if (mon) rouseShk(ctx, mon, e);
  let total = addupbill(e) + e.debit;
  if (e.credit >= total) {
    ctx.emit({
      type: 'msg',
      key: 'shk.credit_covers',
      params: { n: e.credit, zm: zorkmids(e.credit) },
    });
    total = 0; // credit gets cleared by setpaid()
  } else {
    ctx.emit({ type: 'msg', key: 'shk.escaped' });
    total -= e.credit;
  }
  setpaid(ctx, shk);
  if (!total) return false;
  // by this point, we know an actual robbery has taken place
  e.robbed += total;
  ctx.emit({ type: 'msg', key: 'shk.stole', params: { n: total, zm: zorkmids(total) } });
  if (!isRogue(ctx)) adjalign(ctx, -alignSgn(ctx)); // stealing is unlawful
  hotPursuit(ctx, shk);
  return true;
}

type CallKops = (ctx: Ctx, shk: Entity, nearshop: boolean) => void;
type KopsGone = (ctx: Ctx, silent: boolean) => void;
/** kops.ts's call_kops() and kops_gone() (kops.ts sits above this module) */
let callKopsFn: CallKops | null = null;
let kopsGoneFn: KopsGone | null = null;

export function setKopsHooks(call: CallKops, gone: KopsGone): void {
  callKopsFn = call;
  kopsGoneFn = gone;
}

/**
 * "An alarm sounds!" and the Keystone Kops (kops.ts); without them only the Watch turns on her.
 * ref: src/shk.c call_kops()
 */
function callKops(ctx: Ctx, shk: EntityId, nearshop: boolean): void {
  const mon = ctx.state.entities[String(shk)];
  if (!mon) return;
  if (callKopsFn) {
    callKopsFn(ctx, mon, nearshop);
    return;
  }
  const isDeaf = deaf(ctx.state);
  if (!isDeaf) ctx.emit({ type: 'msg', key: 'shk.alarm' });
  if (!angryGuards(ctx, isDeaf) && !isDeaf) ctx.emit({ type: 'msg', key: 'shk.no_one_responds' });
}

/** A shopkeeper on the hero's level is angry. ref: src/shk.c angry_shk_exists() */
function angryShkExists(ctx: Ctx): boolean {
  for (const id of sortedIds(ctx.state)) {
    const m = ctx.state.entities[String(id)];
    if (m?.c.monster && m.c.pos?.level === ctx.state.currentLevel && eshkOf(ctx, id))
      if (!m.c.monster.peaceful) return true;
  }
  return false;
}

/**
 * With no angry shopkeeper left, the Kops leave (kops_gone(): "The Kops (disappointed) vanish
 * into thin air." unless `silentkops`) and the Watch calms down.
 * ref: src/shk.c make_happy_shoppers()
 */
export function makeHappyShoppers(ctx: Ctx, silentkops: boolean): void {
  if (!angryShkExists(ctx)) {
    kopsGoneFn?.(ctx, silentkops);
    pacifyGuards(ctx);
  }
}

/** No monster (nor the hero) stands on x,y of the level. */
function spotFree(ctx: Ctx, levelId: string, x: number, y: number): EntityId | true {
  for (const id of sortedIds(ctx.state)) {
    const p = ctx.state.entities[String(id)]?.c.pos;
    if (p?.level === levelId && p.x === x && p.y === y && !ctx.state.entities[String(id)]?.c.item)
      return id;
  }
  return true;
}

/**
 * Puts monster `mid` on x,y of level `levelId`: a monster standing there is moved next to it;
 * with the hero there, it goes next to it. ref: src/mon.c mnearto(move_other = TRUE)
 */
export function mnearto(ctx: Ctx, mid: EntityId, levelId: string, x: number, y: number): void {
  const mon = ctx.state.entities[String(mid)];
  const level = ctx.state.levels[levelId];
  if (!mon?.c.pos || !level) return;
  if (mon.c.pos.level === level.id && mon.c.pos.x === x && mon.c.pos.y === y) return;
  const other = spotFree(ctx, level.id, x, y);
  let to: Pos | null = { x, y };
  if (other === ctx.state.playerId) to = mnextoPos(ctx, level, mid, { x, y });
  else if (other !== true) {
    const o = ctx.state.entities[String(other)];
    const away = mnextoPos(ctx, level, other, { x, y });
    if (o?.c.pos && away) {
      o.c.pos = { level: level.id, x: away.x, y: away.y };
      reindex(ctx.state, o);
    } else to = mnextoPos(ctx, level, mid, { x, y });
  }
  if (!to) return;
  mon.c.pos = { level: level.id, x: to.x, y: to.y };
  reindex(ctx.state, mon);
}

/** Puts him on his spot on his shop level. ref: src/shk.c home_shk() mnearto() */
function putHome(ctx: Ctx, shk: EntityId, e: Eshk): void {
  mnearto(ctx, shk, e.shoplevel, e.shk.x, e.shk.y);
}

/**
 * He goes back to his spot, and her shop occupancy is checked again.
 * ref: src/shk.c home_shk(killkops = FALSE)
 */
export function homeShk(ctx: Ctx, shk: EntityId): void {
  const e = eshkOf(ctx, shk);
  if (!e) return;
  putHome(ctx, shk, e);
  afterHome(ctx, shk, e);
}

/**
 * She is in his shop's rooms but not counted in it (she came in while he was away): with him
 * back, her shop occupancy is checked again and he greets her.
 * ref: src/shk.c after_shk_move() -> check_special_room(FALSE) (the shop half; rooms.ts has
 * the whole, which imports this module)
 */
function afterHome(ctx: Ctx, shk: EntityId, e: Eshk): void {
  if (ctx.state.gameOver || e.shoplevel !== ctx.state.currentLevel) return;
  const rooms = uRooms(ctx);
  const ushops0 = uShops(ctx);
  if (!rooms.includes(e.shoproom) || ushops0.includes(e.shoproom) || !inhishop(ctx, shk)) return;
  const level = getLevel(ctx.state);
  const ushops = rooms.filter((r) => isShopType(level.rooms[r]?.type));
  setURooms(ctx, rooms, ushops);
  const entered = ushops.find((r) => !ushops0.includes(r));
  if (entered !== undefined) uEnteredShop(ctx, entered);
}

/**
 * He is paid off (or tamed): peaceful, no longer following or robbed, and back to his shop:
 * "Izchak returns to his shop." on his level, "Satisfied, Izchak suddenly disappears!" from
 * another one (he is put straight back on his spot: levels persist), or "Izchak calms down." in
 * his shop. ref: src/shk.c make_happy_shk(), home_shk()
 */
export function makeHappyShk(ctx: Ctx, shk: EntityId): void {
  const mon = ctx.state.entities[String(shk)];
  const e = eshkOf(ctx, shk);
  if (!mon?.c.monster || !e) return;
  const wasmad = !mon.c.monster.peaceful;
  pacifyShk(ctx, shk, false);
  e.following = false;
  e.robbed = 0;
  if (!isRogue(ctx)) adjalign(ctx, alignSgn(ctx));
  if (!inhishop(ctx, shk)) {
    const name = shkname(ctx, e);
    let vanished = canSpotMon(ctx, mon); // canseemon()
    if (e.shoplevel === ctx.state.currentLevel) {
      putHome(ctx, shk, e); // home_shk()
      afterHome(ctx, shk, e);
      if (canSpotMon(ctx, mon)) {
        ctx.emit({
          type: 'msg',
          key: 'shk.returns_home',
          params: { shk: shkname(ctx, e), his: noitMhis(ctx, mon) },
        });
        vanished = false; // don't give 'Shk disappears' message
      }
    } else {
      // arrive at his shop (C migrates him near its door); the Watch there calms down when the
      // hero next arrives
      putHome(ctx, shk, e);
      e.dismissKops = true;
    }
    if (vanished) ctx.emit({ type: 'msg', key: 'shk.disappears', params: { shk: name } });
  } else if (wasmad)
    ctx.emit({ type: 'msg', key: 'shk.calms_down', params: { shk: shkname(ctx, e) } });
  makeHappyShoppers(ctx, false);
}

/**
 * Her pending transactions are past due: the bill, debt and credit become robbery, "Izchak gets
 * angry!" (or "is furious!") and he goes after her. For a keeper teleported or fallen out of his
 * shop, or damage done from outside it (trap.ts, dig.ts, boxdmg.ts, chesttrap.ts, polyobj.ts,
 * heroBreaksFloorObj()).
 * ref: src/shk.c make_angry_shk()
 */
export function makeAngryShk(ctx: Ctx, shk: EntityId): void {
  const mon = ctx.state.entities[String(shk)];
  const e = eshkOf(ctx, shk);
  if (!mon?.c.monster || !e) return;
  if (e.bill.length || e.debit || e.loan || e.credit) {
    // (C counts the loan twice: it is part of the debit too)
    e.robbed = Math.max(0, e.robbed + addupbill(e) + e.debit + (e.loan ?? 0) - e.credit);
    setpaid(ctx, shk);
  }
  ctx.emit({
    type: 'msg',
    key: mon.c.monster.peaceful ? 'shk.gets_angry' : 'shk.is_furious',
    params: { shk: shkname(ctx, e) },
  });
  hotPursuit(ctx, shk);
}

/**
 * The shopkeeper dies (call before his Eshk is dropped): on his level the goods on his shop's
 * floor are ordinary objects again and, when the hero is in his shop, her bill is void and she
 * counts as in no shop, and the damage to his shop stays unrepaired. ref: src/shk.c shkgone()
 */
export function shkgone(ctx: Ctx, shk: EntityId): void {
  const e = eshkOf(ctx, shk);
  if (!e || e.shoplevel !== ctx.state.currentLevel) return;
  discardDamageOwnedBy(ctx, shk);
  const level = getLevel(ctx.state);
  const r = level.rooms[e.shoproom];
  if (!r) return;
  // items on shop floor revert to ordinary objects
  for (const o of allItems(ctx)) {
    const p = o.c.pos;
    if (o.c.item?.carriedBy !== null || !p || p.level !== level.id) continue;
    // (C's rectangle, an irregular shop's too)
    if (p.x >= r.lx && p.x <= r.hx && p.y >= r.ly && p.y <= r.hy) delete o.c.item.noCharge;
  }
  // make sure bill is set only when the dead shk is the resident shk
  const ushops = uShops(ctx);
  if (ushops.includes(e.shoproom)) {
    setpaid(ctx, shk);
    setURooms(
      ctx,
      uRooms(ctx),
      ushops.filter((x) => x !== e.shoproom),
    );
  }
}

/**
 * On arrival on a level: a shopkeeper paid off elsewhere and sent home here takes his Kops away
 * (silently) and the Watch calms down, if no shopkeeper is angry. ref: src/dog.c losedogs()
 * (dismiss_kops)
 */
export function shkArrivals(ctx: Ctx, levelId: string): void {
  let dismiss = false;
  for (const id of sortedIds(ctx.state)) {
    const e = eshkOf(ctx, id);
    const m = ctx.state.entities[String(id)];
    if (!e || !m?.c.monster || m.c.pos?.level !== levelId) continue;
    if (e.dismissKops) {
      delete e.dismissKops;
      dismiss = true;
    }
  }
  if (dismiss) makeHappyShoppers(ctx, true);
}

/** The turn of the last "Didn't you forget to pay?". ref: gf.followmsg */
export function followmsg(ctx: Pick<Ctx, 'state'>): number {
  const nh = ctx.state.modData['nh'];
  const v = nh !== null && typeof nh === 'object' && !Array.isArray(nh) ? nh['followmsg'] : 0;
  return typeof v === 'number' ? v : 0;
}

export function setFollowmsg(ctx: Pick<Ctx, 'state'>, turn: number): void {
  const md = ctx.state.modData;
  let nh = md['nh'];
  if (nh === null || typeof nh !== 'object' || Array.isArray(nh)) {
    nh = {};
    md['nh'] = nh;
  }
  nh['followmsg'] = turn;
}

// ---------------------------------------------------------------------------------------------
// chatting

const IZCHAK_SPEAKS = 9;

/**
 * What he says when she chats with him: his anger, "Didn't you forget to pay?" while following
 * her, the bill, debt or credit, the robbery, the surcharge, business, or small talk (Izchak's
 * sayings). Its Deaf/muteshk() alternatives ("indicates") are not needed: #chat refuses a deaf
 * hero and a helpless keeper first. ref: src/shk.c shk_chat()
 */
export function shkChat(ctx: Ctx, shk: EntityId): void {
  const mon = ctx.state.entities[String(shk)];
  const e = eshkOf(ctx, shk);
  if (!mon?.c.monster) return;
  const say = (key: string, params: Params = {}): void => ctx.emit({ type: 'msg', key, params });
  if (!e) {
    // a shopkeeper type that is no shopkeeper (an animated statue)
    say('shk.chat.untended_shops', { mon: `@${mon.def}` });
    return;
  }
  const shkn = shkname(ctx, e);
  if (!mon.c.monster.peaceful) {
    say('shk.chat.dislikes', {
      shk: shkn,
      he: noitMhe(ctx, mon),
      which: e.robbed ? '@shk.chat.non_paying' : '@shk.chat.rude',
    });
  } else if (e.following) {
    // (the customer is always this hero: no "I was looking for")
    say('shk.chat.forget_to_pay', { hello: hello(ctx), name: plname(ctx) });
  } else if (e.bill.length) {
    const total = addupbill(e) + e.debit;
    say('shk.chat.bill', { shk: shkn, n: total, zm: zorkmids(total) });
  } else if (e.debit) {
    say('shk.chat.debit', {
      shk: shkn,
      him: noitMhim(ctx, mon),
      n: e.debit,
      zm: zorkmids(e.debit),
    });
  } else if (e.credit) {
    say('shk.chat.credit', { shk: shkn, n: e.credit, zm: zorkmids(e.credit) });
  } else if (e.robbed) {
    say('shk.chat.robbery', { shk: shkn });
  } else if (e.surcharge) {
    say('shk.chat.watching', { shk: shkn, he: noitMhe(ctx, mon) });
  } else {
    const shkmoney = moneyCnt(ctx, shk);
    if (shkmoney < 50) say('shk.chat.business_bad', { shk: shkn });
    else if (shkmoney > 4000) say('shk.chat.business_good', { shk: shkn });
    else if (!hasProp(getPlayer(ctx.state), P.HALLUC) && shkName(e) === '=Izchak')
      say(`shk.chat.izchak.${ctx.rng.rn2(IZCHAK_SPEAKS)}`, { shk: shkn });
    else say('shk.chat.shoplifters', { shk: shkn });
  }
}

/**
 * Something other than gold lies on x,y, a costly spot of a shop whose keeper is there, peaceful
 * and awake: he will quote its price. ref: src/shk.c shop_object()
 */
export function shopObject(ctx: Ctx, x: number, y: number): Entity | null {
  const level = getLevel(ctx.state);
  const rno = shopRoomAt(level, x, y);
  const shk = rno === undefined ? null : shopKeeper(ctx, level.id, rno);
  if (shk === null || !inhishop(ctx, shk)) return null;
  const otmp = itemsAt(ctx.defs, ctx.state, level.id, x, y).find(
    (o) => ctx.defs.object(o.def).class !== 'coin',
  );
  const peaceful = !!ctx.state.entities[String(shk)]?.c.monster?.peaceful;
  return otmp && costlySpot(ctx, x, y) && peaceful && !helpless(ctx, shk) ? otmp : null;
}

/** ", a real bargain." and the like after a quoted price. ref: src/shk.c shk_embellish() */
function shkEmbellish(ctx: Ctx, itm: Entity, cost: number): string {
  if (!ctx.rng.rn2(3)) {
    let choice = ctx.rng.rn2(5);
    if (choice === 0) choice = cost < 100 ? 1 : cost < 500 ? 2 : 3;
    switch (choice) {
      case 4: {
        if (cost < 10) break;
        const def = ctx.defs.object(itm.def);
        const o = def.class;
        if (o === 'food') return '@shk.emb.gourmet';
        if (
          isKnown(ctx.state, ctx.defs, def)
            ? !!def.magic
            : o === 'amulet' ||
              o === 'ring' ||
              o === 'wand' ||
              o === 'potion' ||
              o === 'scroll' ||
              o === 'spellbook'
        )
          return '@shk.emb.developed';
        return '@shk.emb.craftsmanship';
      }
      case 3:
        return '@shk.emb.finest';
      case 2:
        return '@shk.emb.excellent';
      case 1:
        return '@shk.emb.bargain';
      default:
        break;
    }
  } else if (itm.c.item?.artifact !== undefined) {
    return '@shk.emb.one_of_a_kind';
  }
  return '@shk.emb.plain';
}

/**
 * He tells her the price of everything on her square (not gold): one object in a sentence
 * ("Tallow candle, price 13 zorkmids, a real bargain."), several in a list ("Fine goods for
 * sale:"). ref: src/shk.c price_quote()
 */
export function priceQuote(ctx: Ctx, first: Entity): void {
  const hp = getPlayer(ctx.state).c.pos;
  const level = getLevel(ctx.state);
  const room = hp ? insideShop(level, hp.x, hp.y) : null;
  const shk = room === null ? null : shopKeeper(ctx, level.id, room);
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (shk === null || !e || !inhishop(ctx, shk) || !hp) return;
  const lines: { key: string; params: Params }[] = [];
  let cost = 0;
  let contentsonly = false;
  for (const o of itemsAt(ctx.defs, ctx.state, level.id, hp.x, hp.y)) {
    if (ctx.defs.object(o.def).class === 'coin') continue;
    cost =
      o.c.item?.noCharge || isBallOrChain(ctx.state, o.id) ? 0 : getCost(ctx.state, ctx.defs, o, e);
    contentsonly = !cost;
    if (contents(ctx.state, o.id).length > 0)
      cost += containedCost(ctx.state, ctx.defs, o, e, 0, false, true, false);
    // always quantity 1, varies by weight
    if (isGlob(o.def)) cost *= pricingUnits(ctx.state, ctx.defs, o);
    const item = doname(ctx.state, ctx.defs, o, { noPrice: true });
    if (!cost) {
      contentsonly = false;
      lines.push({ key: 'shk.quote.line', params: { item, price: '@shk.quote.no_charge' } });
    } else {
      const price = {
        key: 'shk.quote.price',
        params: {
          n: cost,
          zm: zorkmids(cost),
          each: (o.c.item?.quantity ?? 1) > 1 ? '@shk.each' : '',
        },
      };
      lines.push({
        key: contentsonly ? 'shk.quote.line_contents' : 'shk.quote.line',
        params: { item, price },
      });
    }
  }
  if (lines.length > 1) {
    ctx.emit({ type: 'list', titleKey: 'shk.quote.title', items: lines });
    return;
  }
  if (lines.length !== 1) return;
  const item = doname(ctx.state, ctx.defs, first, { noPrice: true });
  if (!cost) {
    ctx.emit({ type: 'msg', key: 'shk.quote.one_free', params: { item } });
    return;
  }
  ctx.emit({
    type: 'msg',
    key: contentsonly ? 'shk.quote.one_contents' : 'shk.quote.one',
    params: {
      item,
      n: cost,
      zm: zorkmids(cost),
      each: (first.c.item?.quantity ?? 1) > 1 ? '@shk.each' : '',
      emb: contentsonly ? '@shk.emb.plain' : shkEmbellish(ctx, first, cost),
    },
  });
}

/**
 * Glob `absorbed` is about to be absorbed by glob `absorber` (obj_absorb()): their bills are
 * sorted out. A shop glob absorbed into a shop glob moves its price to the absorber's entry; her
 * own glob absorbed into a shop glob is a donation (it pays off debt or becomes credit) unless
 * the absorber is on her bill, which then grows by its worth; a shop glob absorbed into her own
 * (a no-charge or out-of-shop absorber) is billed as used up ("You owe me 6 zorkmids for my glob
 * of gray ooze that you just mixed with yours."); her own into her own: nothing.
 * ref: src/shk.c globby_bill_fixup()
 */
export function globbyBillFixup(ctx: Ctx, absorber: Entity, absorbed: Entity): void {
  const ra = absorber.c.item;
  const rb = absorbed.c.item;
  if (!ra || !rb) return;
  const p = absorber.c.pos;
  const floorAbsorber = ra.carriedBy === null && ra.containedIn === undefined && !!p;
  const x = floorAbsorber && p ? p.x : 0;
  const y = floorAbsorber && p ? p.y : 0;
  const here = (): number | undefined => {
    const level = getLevel(ctx.state);
    return insideShop(level, x, y) ?? undefined;
  };
  let shk: EntityId | null = null;
  if (ra.unpaid) {
    // look for a shopkeeper who owns this object
    shk = billOf(ctx, absorber.id)?.shk ?? null;
  } else if (rb.unpaid) {
    const free = rb.carriedBy === null && rb.containedIn === undefined && !absorbed.c.pos;
    if (free && floorAbsorber && costlySpot(ctx, x, y)) {
      const room = here();
      shk = room === undefined ? null : shopKeeper(ctx, ctx.state.currentLevel, room);
    }
  }
  // sanity check, in case obj is on bill but not marked 'unpaid'
  if (shk === null) {
    const room = uShops(ctx)[0];
    shk = room === undefined ? null : shopKeeper(ctx, ctx.state.currentLevel, room);
  }
  const e = shk === null ? null : eshkOf(ctx, shk);
  if (shk === null || !e) return;
  const bpAbsorber = onbill(ctx, absorber.id, shk);
  const bp = onbill(ctx, absorbed.id, shk);
  const perUnitCost = setCost(ctx.state, ctx.defs, absorbed, shk);
  // Scenario 1: shop-owned glob absorbing into shop-owned glob
  if (bp && (!ra.noCharge || billable(ctx, absorber, e.shoproom, false, shk) !== null)) {
    // the glob being absorbed has a billing record
    const amount = bp.price * bp.bquan;
    dropBillEntry(ctx, shk, bp);
    delete rb.unpaid; // clear_unpaid_obj()
    if (bpAbsorber) bpAbsorber.price += amount;
    return;
  }
  // Scenario 2: player-owned glob absorbing into shop-owned glob
  const name = { key: `${ctx.defs.object(absorbed.def).nameKey}` };
  if (!bpAbsorber && !bp && !ra.noCharge) {
    // there are no billing records
    const amount = pricingUnits(ctx.state, ctx.defs, absorbed) * perUnitCost;
    if (saleable(ctx, e, absorbed)) {
      if (e.debit >= amount) {
        if (e.loan) {
          // you carry shop's gold
          if (e.loan > amount) e.loan -= amount;
          else delete e.loan;
        }
        e.debit -= amount;
        ctx.emit({
          type: 'msg',
          key: 'shk.glob_pays_debt',
          params: { glob: name, partly: e.debit ? '@shk.glob_partially' : '' },
        });
      } else {
        const delta = amount - e.debit;
        e.credit += delta;
        if (e.debit) {
          e.debit = 0;
          delete e.loan;
          ctx.emit({ type: 'msg', key: 'shk.debt_paid_off' });
        }
        if (e.credit === delta)
          ctx.emit({
            type: 'msg',
            key: 'shk.glob_credit',
            params: { glob: name, n: delta, zm: zorkmids(delta) },
          });
        else
          ctx.emit({
            type: 'msg',
            key: 'shk.glob_credit_added',
            params: {
              glob: name,
              n: delta,
              zm: zorkmids(delta),
              total: e.credit,
              tzm: zorkmids(e.credit),
            },
          });
      }
    }
    return;
  } else if (bpAbsorber) {
    // absorber has a billing record
    bpAbsorber.price += perUnitCost * pricingUnits(ctx.state, ctx.defs, absorbed);
    return;
  }
  // Scenario 3: shop-owned glob merging into player-owned glob
  if (bp && (ra.noCharge || (floorAbsorber && !costlySpot(ctx, x, y)))) {
    const amount = bp.price * bp.bquan;
    billDummyObject(ctx, absorbed, false);
    const angry = !ctx.state.entities[String(shk)]?.c.monster?.peaceful;
    ctx.emit({
      type: 'msg',
      key: angry ? 'shk.glob_mixed_angry' : 'shk.glob_mixed',
      params: { n: amount, zm: zorkmids(amount), glob: name },
    });
  }
  // Scenario 4: player-owned glob merging into player-owned glob: nothing
}
