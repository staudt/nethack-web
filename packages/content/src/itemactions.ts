// Item actions: pick up, drop, wield, wear, take off, discoveries, and looking at the floor.
// ref: src/pickup.c, src/do.c, src/wield.c, src/do_wear.c, src/o_init.c, src/invent.c look_here()
import { artiSpeak } from './artispeak';
import { riderCorpseRevival } from './rider';
import { clearGhostly, isGhostly } from './ghostly';
import { isHighAltar } from './highaltar';
import { retouchObject, touchArtifact } from './artitouch';
import { leashMon } from './leashstate';
import { isIce, isLava, isPool } from './liquid';
import { breathless, likesLavaId, uinwater, wwalking } from './uwater';
import { floorEffectsLate } from './floorfx';
import { shipObjectLate } from './objmigrate';
import { cantWieldCorpse, fatalCorpseMistake } from './stonetouch';
import { digests, engulferOf, isSwallowed, uswallow } from './engulfstate';
import { readEngrAt } from './engrread';
import { canReachFloor, riderCantReach } from './reach';
import { unskilledRider } from './steedstate';
import { monNam } from './perception';
import {
  NORMAL_SPEED,
  cellIndex,
  getLevel,
  getPlayer,
  inRooms,
  inventoryOf,
  itemsAt,
  shownId,
  trapAt,
  type ActionDef,
  type ArmorSlot,
  type EquipSlot,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type Msg,
  type ObjectDef,
  type Offer,
  type PlayerAction,
  type PromptOption,
} from '@nh/core';
import { SCR_SCARE_MONSTER } from './scary';
import {
  bknownOf,
  NOINVSYM,
  addToInventory,
  invCount,
  mergable,
  nhData,
  placeObject,
  placeOnFloor,
  removeFromInventory,
  splitStack,
  stackobj,
  weight,
} from './items';
import { T, surfaceKey, terrainIdAt } from './terrain';
import { stairsDescription } from './stairs';
import { flying, isHole, isPit, levitating, utrap } from './trapstate';
import { P, hasProp } from './props';
import { armorOff, armorOn } from './dowear';
import { hardHelmet, isFlimsy, isWeaponOrWeptool } from './material';
import {
  cantweararm,
  cantwield,
  isClinger,
  isFloater,
  notake,
  hasHorns,
  nohands,
  numHorns,
  slithy,
  verysmall,
  wrappingAllowed,
} from './mondata';
import { heroForm, uThrowsRocks } from './upoly';
import { aAlign, alignGname, alignStr, altarAlign, doaltarobj } from './align';
import { nomul } from './nomul';
import { setSwapWep, setTwoweap, swapWep, twoweaponOk, untwoweapon, uTwoweap } from './wield';
import { isQuiver, setuqwep, uquiver } from './quiver';
import { shkYour } from './light';
import { OC_SYM, OPT, optBool, pickupBurden } from './opt';
import { howLost, setHowLost } from './howlost';
import { prevDecor, setPrevDecor } from './decorstate';
import { fingersOrGloves, glovesSimpleName, isGlib } from './glib';
import { actualNameKey, descNameKey, xnameOf } from './objnam';
import { artiAlign, discoveredArtifacts } from './artistate';
import { artifactRowOrNull } from './artilist';
import { A_NONE } from './aligntyp';
import { discover, isKnown } from './o_init';
import { trycall } from './trycall';
import { setU, ualignBase, ualignCur } from './luck';
import { inQuest } from './levelflags';
import { JAPANESE_ITEMS } from './kittab';
import { roleIs } from './urole';
import { calcCapacity, invWeight, moneyCount, nearCapacity, weightCap } from './stats';
import { HERE } from './priority';
import { BOULDER, boulderSlotFree } from './boulder';
import { isSokoban } from './sokoban';
import { regDamg, visibleRegionAt } from './region';
import { costlySpot, isShopType, uShops } from './eshk';
import { uLefty } from './handed';
import {
  addtobill,
  sellAnswer,
  sellPrompt,
  sellReply,
  sellobj,
  sellobjState,
  type SellOffer,
  type SellState,
  remoteBurglary,
} from './shk';
import { impactDisturbsZombies } from './zombify';
import { isUball, isUchain } from './ballstate';

// ---------------------------------------------------------------------------------------------
// helpers

const hero = (ctx: Ctx): Entity => getPlayer(ctx.state);

/** The hero's item with this id, or null. */
function heroItem(ctx: Ctx, id: unknown): Entity | null {
  if (typeof id !== 'number') return null;
  const e = ctx.state.entities[String(id)];
  return e?.c.item?.carriedBy === ctx.state.playerId ? e : null;
}

function itemArg(action: PlayerAction): number | null | undefined {
  if (action.type !== 'mod') return undefined;
  const a = action.args as { item?: unknown } | undefined;
  if (a?.item === null) return null;
  return typeof a?.item === 'number' ? a.item : undefined;
}

const wielded = (ctx: Ctx): Entity | null =>
  inventoryOf(ctx.state, ctx.state.playerId).find((o) => o.c.item?.equipped === 'weapon') ?? null;

const wornIn = (ctx: Ctx, slot: ArmorSlot): Entity | null =>
  inventoryOf(ctx.state, ctx.state.playerId).find((o) => o.c.item?.equipped === slot) ?? null;

const defOf = (ctx: Ctx, e: Entity): ObjectDef => ctx.defs.object(e.def);

/** The item's full name (doname) as if it had `quantity` items. */
function nameQty(ctx: Ctx, e: Entity, quantity?: number): Msg {
  const it = e.c.item;
  if (!it || quantity === undefined || quantity === it.quantity)
    return ctx.defs.itemName(ctx.state, e);
  return ctx.defs.itemName(ctx.state, { ...e, c: { ...e.c, item: { ...it, quantity } } });
}

/**
 * "j - a food ration." ref: src/invent.c prinv()/xprname(). `count` is the number just added when
 * it is less than the stack's quantity ("(5 in total)"). `prefix` is a pickup encumbrance Msg.
 */
export function prinv(ctx: Ctx, e: Entity, count = 0, prefix: Msg | null = null): void {
  const it = e.c.item;
  if (!it) return;
  const totalOf = count > 0 && count < it.quantity;
  const total: Msg | string = totalOf ? { key: 'inv.total', params: { n: it.quantity } } : '.';
  ctx.emit({
    type: 'msg',
    key: 'inv.item',
    params: {
      prefix: prefix ? { key: 'inv.prefix', params: { load: prefix } } : '',
      letter: it.letter ?? NOINVSYM,
      item: nameQty(ctx, e, totalOf ? count : undefined),
      total,
    },
  });
}

/** ref: src/pickup.c slightloadpfx etc. */
const loadPrefix = (level: number): Msg | null =>
  level >= 4
    ? { key: 'load.extreme' }
    : level >= 3
      ? { key: 'load.much' }
      : level >= 2
        ? { key: 'load.moderate' }
        : level >= 1
          ? { key: 'load.slight' }
          : null;

/** ref: src/pickup.c encumber_msg(): says so when the load level changed. */
export function encumberMsg(ctx: Ctx): void {
  const data = nhData(ctx);
  const old = data.oldcap ?? 0;
  const now = nearCapacity(ctx.state, ctx.defs, ctx.state.playerId);
  if (old < now) ctx.emit({ type: 'msg', key: `encumber.up.${Math.min(now, 4)}` });
  else if (old > now && now <= 3) ctx.emit({ type: 'msg', key: `encumber.down.${now}` });
  if (old !== now) data.oldcap = now;
}

const selfOffer = (id: DefId, labelKey: string): Offer[] => [
  { action: { type: 'mod', action: id }, labelKey },
];
const itemOffer = (action: DefId, id: EntityId, labelKey: string, item: Json = id): Offer => ({
  action: { type: 'mod', action, args: { item } },
  labelKey,
});

/** ref: include/objclass.h is_sword(): short sword .. saber skills */
const SWORD_SKILLS = ['short_sword', 'broad_sword', 'long_sword', 'two_handed_sword', 'saber'];
/** ref: include/objclass.h is_sword() */
export const isSword = (def: ObjectDef): boolean =>
  !!def.weapon && def.weapon.role !== 'ammo' && SWORD_SKILLS.includes(def.weapon.skill);
/** "sword", "axe" or "weapon" for the two-handed messages. ref: src/wield.c, src/do_wear.c */
const weaponKind = (def: ObjectDef): Msg => ({
  key:
    def.weapon && SWORD_SKILLS.includes(def.weapon.skill)
      ? 'kind.sword'
      : def.id === 'nh:battle_axe'
        ? 'kind.axe'
        : 'kind.weapon',
});

// ---------------------------------------------------------------------------------------------
// looking at the floor

const FEATURES: ReadonlySet<DefId> = new Set([T.fountain, T.throne, T.sink, T.grave, T.tree]);

/**
 * The dungeon feature worth mentioning at x,y as a message param, or null: doors and doorways,
 * fountains, thrones ("opulent throne"), sinks and trees by their terrain name, an altar as "altar
 * to Odin (neutral)", a high altar as "high altar to Moloch (unaligned)", and stairs and ladders
 * as stairs_description() says them ("staircase down to level 4"). ref: src/invent.c
 * dfeature_at()
 */
export function dfeatureAt(ctx: Ctx, x: number, y: number): string | Msg | null {
  const level = getLevel(ctx.state);
  const id = level.palette[level.cells[cellIndex(level, x, y)] ?? -1];
  if (id === undefined) return null;
  const align = altarAlign(id);
  if (align !== null)
    return {
      key: isHighAltar(ctx, level, x, y) ? 'look.high_altar' : 'look.altar',
      params: { god: alignGname(ctx.state, align), align: alignStr(align) },
    };
  const stairs = stairsDescription(ctx, level, x, y, true);
  if (stairs) return stairs;
  const t = ctx.defs.terrain(id);
  return t.door !== undefined || FEATURES.has(id) ? `@${id}` : null;
}

/** One line for 2..4 objects (DEVIATIONS.md "Item piles"), else a header and a line each. */
function listObjects(ctx: Ctx, objs: readonly Entity[], header: Msg): void {
  const ct = objs.length;
  if (ct <= 4) {
    // ref: src/invent.c look_here(): 2..4 objects are a "Things that are here:" popup; the
    // player chose one message-log line instead (DEVIATIONS.md): "There are a dagger and a
    // scroll here."
    ctx.emit({
      type: 'msg',
      key: `look.list${ct}`,
      params: Object.fromEntries(objs.map((e, i) => ['abcd'[i] ?? 'd', nameQty(ctx, e)])),
    });
    return;
  }
  ctx.emit({ type: 'msg', ...header });
  for (const e of objs)
    ctx.emit({ type: 'msg', key: 'look.item', params: { item: nameQty(ctx, e) } });
}

/** look_here()'s flags: LOOKHERE_PICKED_SOME, LOOKHERE_SKIP_DFEATURE. */
interface LookFlags {
  pickedSome?: boolean;
  skipFeature?: boolean;
}

/** "There is an object here.", "There are a few more objects here." ref: look_here() */
function skippedObjectsKey(objCnt: number, quantity: number, pickedSome: boolean): string {
  if (objCnt === 1 && quantity === 1) return pickedSome ? 'look.another_object' : 'look.an_object';
  const n = objCnt === 2 ? 'two' : objCnt < 5 ? 'few' : objCnt < 10 ? 'several' : 'many';
  return `look.${n}${pickedSome ? '_more' : ''}`;
}

/**
 * Looks at what is here: in an engulfer, its stomach; else a seen trap, the dungeon feature
 * ("There is a fountain here."), the engraving and the objects: "You see here X.", a list, or
 * with `objCnt` at `pile_limit` or more "There are several objects here." (a count of 0, the
 * `:` command, never skips). Blind, she feels ("You try to feel what is lying here on the
 * floor.") unless she cannot reach the floor. After autopickup took something the lines say
 * "another" or "more" ("Other things that are here:"); the feature is left out when
 * describe_decor() has dealt with it. Returns the time taken: a move when blind.
 * ref: src/invent.c look_here(). Not ported: the thickness of ice (ice_descr()), feeling a
 * cockatrice corpse, the air and water levels.
 */
function lookHereAt(ctx: Ctx, objCnt: number, flags: LookFlags = {}): number {
  const pos = hero(ctx).c.pos;
  if (!pos) return 0;
  const blind = hasProp(hero(ctx), P.BLINDED);
  const time = blind ? NORMAL_SPEED : 0;
  const pickedSome = flags.pickedSome === true;
  // default pile_limit is 5; a value of 0 means "never skip" (and 1 effectively forces "always
  // skip")
  const pileLimit = ctx.option(OPT.pileLimit);
  const skipObjects = typeof pileLimit === 'number' && pileLimit > 0 && objCnt >= pileLimit;
  const engulfer = engulferOf(ctx.state);
  if (engulfer !== null) {
    const mon = ctx.state.entities[String(engulfer)];
    if (!mon) return time;
    ctx.emit({
      type: 'msg',
      key: blind ? 'look.stomach_feel' : 'look.stomach',
      params: { mon: monNam(ctx, mon) },
    });
    const inv = inventoryOf(ctx.state, engulfer);
    if (inv.length === 0) ctx.emit({ type: 'msg', key: blind ? 'look.none_feel' : 'look.none' });
    else if (inv.length === 1 && inv[0])
      ctx.emit({
        type: 'msg',
        key: blind ? 'look.one_feel' : 'look.one',
        params: { item: nameQty(ctx, inv[0]) },
      });
    else listObjects(ctx, inv, { key: blind ? 'look.things_feel' : 'look.things' });
    return time;
  }
  const level = getLevel(ctx.state, pos.level);
  const here = itemsAt(ctx.defs, ctx.state, pos.level, pos.x, pos.y);
  const trap = trapAt(level, pos.x, pos.y);
  // a gas cloud first: "There is a poison gas cloud and a bear trap here."
  const reg = skipObjects ? null : visibleRegionAt(ctx.state, pos.level, pos.x, pos.y);
  const region = reg ? (regDamg(reg) ? '@gascloud.look.poison' : '@gascloud.look.vapor') : null;
  if (!skipObjects && trap?.seen)
    ctx.emit({
      type: 'msg',
      key: region ? 'look.region_trap' : 'look.trap',
      params: { trap: `@${trap.def}`, ...(region ? { region } : {}) },
    });
  else if (region) ctx.emit({ type: 'msg', key: 'look.region', params: { region } });
  const feature = dfeatureAt(ctx, pos.x, pos.y);
  let skipFeature = flags.skipFeature === true;
  if (blind) {
    if (feature !== null && typeof feature === 'object') {
      // an altar: don't say "altar" twice, dfeature has more info
      ctx.emit({ type: 'msg', key: 'look.feel_here' });
    } else if (isIce(ctx, level, pos.x, pos.y)) {
      // "There is ice here.  You try to feel what is on it." (force_decor())
      ctx.emit({ type: 'msg', key: 'look.ice_here' });
      ctx.emit({ type: 'msg', key: 'look.feel_on_ice' });
      skipFeature = true;
    } else {
      const cantReach = !canReachFloor(ctx, true);
      ctx.emit({
        type: 'msg',
        key: cantReach ? 'look.feel_beneath' : 'look.feel_on',
        params: { surface: surfaceKey(ctx, level, pos.x, pos.y) },
      });
    }
    if (!canReachFloor(ctx, !!trap && isPit(trap.def))) {
      ctx.emit({ type: 'msg', key: 'look.cant_reach_it' });
      return 0;
    }
  }
  const sayFeature = (): void => {
    if (feature !== null && !skipFeature)
      ctx.emit({ type: 'msg', key: 'look.feature', params: { feature } });
  };
  if (here.length === 0 || bottomHidden(ctx)) {
    sayFeature();
    readEngrAt(ctx, pos.x, pos.y); // Eric Backus
    if (!skipObjects && (blind || feature === null))
      ctx.emit({ type: 'msg', key: blind ? 'look.none_feel' : 'look.none' });
    return time;
  }
  // we know there is something here
  if (skipObjects) {
    sayFeature();
    readEngrAt(ctx, pos.x, pos.y);
    ctx.emit({
      type: 'msg',
      key: skippedObjectsKey(objCnt, here[0]?.c.item?.quantity ?? 1, pickedSome),
    });
  } else if (here.length === 1) {
    sayFeature();
    readEngrAt(ctx, pos.x, pos.y);
    const only = here[0];
    if (only)
      ctx.emit({
        type: 'msg',
        key: blind ? 'look.one_feel' : 'look.one',
        params: { item: nameQty(ctx, only) },
      });
  } else {
    // the feature and the list are one window, then the engraving
    sayFeature();
    const things = pickedSome ? 'look.other_things' : 'look.things';
    listObjects(ctx, here, { key: blind ? `${things}_feel` : things });
    readEngrAt(ctx, pos.x, pos.y);
  }
  return time;
}

/** `context.run`: 0, 1..3 running (shift, rush, run), 8 travelling. */
function contextRun(ctx: Ctx): number {
  const occ = ctx.state.occupation?.action;
  if (occ?.type !== 'mod') return 0;
  if (occ.action === 'nh:travel') return 8;
  return occ.action === 'nh:run' ? 1 : 0;
}

/** The furniture: stairs, ladders, fountains, thrones, sinks, graves and altars. ref: IS_FURNITURE() */
function isFurniture(ctx: Ctx, id: DefId): boolean {
  const t = ctx.defs.terrain(id);
  return (
    t.stairs !== undefined ||
    altarAlign(id) !== null ||
    id === T.fountain ||
    id === T.throne ||
    id === T.sink ||
    id === T.grave
  );
}

const POOLS: ReadonlySet<DefId> = new Set([T.pool, T.moat, T.water]);

type BackOnGround = (ctx: Ctx, rescued: boolean) => void;
let backOnGroundFn: BackOnGround | null = null;
/** drown.ts hands down back_on_ground() (it imports this module). */
export function setBackOnGround(fn: BackOnGround): void {
  backOnGroundFn = fn;
}

/**
 * mention_decor: walking onto a dungeon feature describes it even when no object covers it
 * ("There is a fountain here."), once per kind of terrain (furniture every time); an open door or
 * a doorway is not mentioned, nor anything under water; walking off water, lava or ice onto
 * other ground says "You are back on solid ground.". Also run without the option when she
 * cannot reach the floor (then nothing is remembered). True unless it was the same terrain as
 * before. ref: src/pickup.c describe_decor(). Not ported: the deferral while fumbling
 * (deferred_decor()), pools, lava and ice as features (the port's dfeature_at() subset), Norep.
 */
function describeDecor(ctx: Ctx): boolean {
  const pos = hero(ctx).c.pos;
  if (!pos) return false;
  const level = getLevel(ctx.state, pos.level);
  const ltyp = terrainIdAt(level, pos.x, pos.y);
  const prev = prevDecor(ctx.state);
  let feature = dfeatureAt(ctx, pos.x, pos.y);
  const door = ltyp === undefined ? undefined : ctx.defs.terrain(ltyp).door;
  // we don't mention "ordinary" doors but do mention broken ones (and closed ones, which will
  // only happen for Passes_walls)
  if (
    door === 'open' ||
    door === 'doorway' ||
    uinwater(ctx) ||
    (ltyp === T.ice && prev !== null && POOLS.has(prev))
  )
    feature = null;
  let res = true;
  if (ltyp !== undefined && ltyp === prev && !isFurniture(ctx, ltyp)) res = false;
  else if (feature !== null) ctx.emit({ type: 'msg', key: 'look.feature', params: { feature } });
  else if (
    !uinwater(ctx) &&
    prev !== null &&
    (POOLS.has(prev) || prev === T.lava || prev === T.ice)
  )
    backOnGroundFn?.(ctx, false);
  // only adapt the next describe_decor() by what has just occurred in this one when it's On
  setPrevDecor(ctx, optBool(ctx, OPT.mentionDecor) ? (ltyp ?? null) : null);
  return res;
}

/**
 * Looks at the objects here after arriving (unless there are too many: `pile_limit`): the
 * feature first with mention_decor, the run stops, look_here(). With no objects only the
 * engraving is read. ref: src/pickup.c check_here()
 */
function checkHere(ctx: Ctx, pickedSome: boolean): void {
  const pos = hero(ctx).c.pos;
  if (!pos) return;
  const flags: LookFlags = { pickedSome };
  if (optBool(ctx, OPT.mentionDecor) && describeDecor(ctx)) flags.skipFeature = true;
  // count the objects here (not the attached chain)
  const ct = itemsAt(ctx.defs, ctx.state, pos.level, pos.x, pos.y).filter(
    (o) => !isUchain(ctx.state, o.id),
  ).length;
  if (ct > 0) {
    // `if (svc.context.run) nomul(0)`: a counted walk (multi, no run) goes on over objects
    if (ctx.multi() === 0 || contextRun(ctx) !== 0) ctx.interrupt();
    lookHereAt(ctx, ct, flags);
  } else readEngrAt(ctx, pos.x, pos.y);
}

/**
 * Whether autopickup takes `obj`: never unpaid goods in a shop (`costly`: the spot is a shop's,
 * by default its own spot's),
 * always what she threw or had stolen (pickup_thrown, pickup_stolen), never what she dropped
 * (dropped_nopick) or what is exploding, else by its class (pickup_types; none chosen is all).
 * ref: src/pickup.c autopick_testobj() (no autopickup exceptions: DEVIATIONS "Options")
 */
export function autopickTestobj(
  ctx: Ctx,
  obj: Entity,
  costly = !!obj.c.pos && costlySpot(ctx, obj.c.pos.x, obj.c.pos.y),
): boolean {
  // first check: reject if an unpaid item in a shop
  if (costly && !obj.c.item?.noCharge) return false;
  // pickup_thrown/pickup_stolen/nopick_dropped override pickup_types and exceptions
  const how = howLost(ctx.state, obj.id);
  if (
    (optBool(ctx, OPT.pickupThrown) && how === 'thrown') ||
    (optBool(ctx, OPT.pickupStolen) && how === 'stolen')
  )
    return true;
  if (optBool(ctx, OPT.droppedNopick) && how === 'dropped') return false;
  if (how === 'exploding') return false;
  const types = ctx.option(OPT.pickupTypes);
  return (
    !Array.isArray(types) || types.length === 0 || types.includes(OC_SYM[defOf(ctx, obj).class])
  );
}

/**
 * What happens to the objects here after arriving on a square: pickup(1). `nopick` is C's
 * `context.nopick` (the `m` prefix; travel always sets it): no autopickup and no look, only the
 * engraving. Out of reach (floating) the engraving is read only when autopickup is off or she
 * teeters at a seen pit or the edge of a seen hole. Helpless, with autopickup off or in a form
 * that can't take things she only looks (check_here(); that form: "You are physically incapable
 * of picking anything up."). Else running stops (not travel) and autopickup takes what
 * autopick_testobj() accepts, in the pile's order and with no extra time (C's spoteffects()),
 * then she looks at what is left. Nothing while she is swallowed.
 * ref: src/pickup.c pickup(1), autopick(), check_here(); src/invent.c look_here(). Not ported:
 * the skip while fainted or asleep (no unconscious()), autopickup from an engulfer's stomach,
 * hideunder() after picking up; the burden question is not asked during autopickup (an object
 * that would ask it stays: DEVIATIONS "Pick up").
 */
export function lookHere(ctx: Ctx, nopick = false): void {
  const pos = hero(ctx).c.pos;
  if (!pos || isSwallowed(ctx)) return;
  const level = getLevel(ctx.state, pos.level);
  const here = itemsAt(ctx.defs, ctx.state, pos.level, pos.x, pos.y);
  const run = contextRun(ctx);
  // no auto-pick if no-pick move, nothing there, or in a pool (or lava)
  if (nopick || run === 8 || here.length === 0 || bottomHidden(ctx)) {
    if (optBool(ctx, OPT.mentionDecor)) describeDecor(ctx);
    readEngrAt(ctx, pos.x, pos.y);
    return;
  }
  const autopickup = optBool(ctx, OPT.autopickup);
  // `gm.multi && !svc.context.run`: in the middle of something else (helpless, or a counted
  // walk before its last step) she does not pick up what she lands on
  const busy = (hero(ctx).c.helpless !== undefined || ctx.multi() > 0) && run === 0;
  // no pickup if levitating & not on air or water level
  const t = trapAt(level, pos.x, pos.y);
  if (!canReachFloor(ctx, !!t && isPit(t.def))) {
    describeDecor(ctx); // even when !flags.mention_decor
    const teetering =
      !!t && t.seen && ((isPit(t.def) && utrap(ctx)?.type !== 'pit') || isHole(t.def));
    if (busy || !autopickup || teetering) readEngrAt(ctx, pos.x, pos.y);
    return;
  }
  if (busy || !autopickup || formNotake(ctx)) {
    checkHere(ctx, false);
    if (formNotake(ctx)) ctx.emit({ type: 'msg', key: 'pickup.incapable' });
    return;
  }
  // if there's anything here, stop running
  if (run !== 0) ctx.interrupt();
  // calculate 'costly' just once for a given autopickup operation
  const costly = costlySpot(ctx, pos.x, pos.y);
  // (pickup_object() leaves the attached chain silently)
  const ids = here
    .filter((o) => !isUchain(ctx.state, o.id) && autopickTestobj(ctx, o, costly))
    .map((o) => o.id);
  let picked = 0;
  if (ids.length > 0) {
    const data: PickData = { stage: 'menu', ids, enc: 0, picked: 0, auto: true };
    pickupLoop(ctx, data);
    picked = data.picked;
  }
  if (ctx.state.gameOver) return;
  // check if there's anything else here after auto-pickup is done
  checkHere(ctx, picked > 0);
}

/**
 * The `:` command: look_here() with no pile limit; a move when blind, else no time.
 * ref: src/invent.c dolook()
 */
export const dolook = (ctx: Ctx): number => lookHereAt(ctx, 0);

// ---------------------------------------------------------------------------------------------
// pick up

/** Serializable state of a pickup in progress. */
interface PickData {
  stage: 'menu' | 'confirm';
  /** Objects still to take, in order; the first is the current one. */
  ids: number[];
  /** Highest load level announced so far (ref: pickup_encumbrance). */
  enc: number;
  picked: number;
  /** For a pending confirmation: how many of the first object to lift. */
  qq?: number;
  /** The answer to the confirmation, once given. */
  ok?: boolean;
  /** Counts chosen in the menu, by object id (absent = the whole stack). */
  counts?: Record<string, number>;
  /** An artifact refused to be touched: the try still takes the move (pickup()'s n_tried). */
  tried?: true;
  /** Autopickup: the burden question is not asked (the object stays). */
  auto?: true;
}

/**
 * A multi-select answer: whole stacks as plain ids, partial ones as `{ value, count }`.
 * Returns the chosen ids in answer order and the counts given.
 */
function parseChosen(value: unknown): { ids: number[]; counts: Record<string, number> } {
  const ids: number[] = [];
  const counts: Record<string, number> = {};
  if (!Array.isArray(value)) return { ids, counts };
  for (const v of value) {
    if (typeof v === 'number') ids.push(v);
    else if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      const { value: id, count } = v as { value?: unknown; count?: unknown };
      if (typeof id !== 'number') continue;
      ids.push(id);
      if (typeof count === 'number' && count >= 1) counts[String(id)] = Math.trunc(count);
    }
  }
  return { ids, counts };
}

const GOLD_WT = (n: number): number => Math.trunc((n + 50) / 100);

/**
 * How many of `count` objects the hero can lift, printing why not. ref: src/pickup.c carry_count()
 * (floor objects only). Returns the count and the weight it adds.
 */
export function carryCount(ctx: Ctx, obj: Entity, count: number): { qq: number; xtra: number } {
  const it = obj.c.item;
  const state = ctx.state;
  const id = state.playerId;
  const isGold = defOf(ctx, obj).class === 'coin';
  const umoney = moneyCount(state, ctx.defs, id);
  const iw0 = invWeight(state, ctx.defs, id) - 2 * weightCap(state, ctx.defs, id); // max_capacity()
  const owtOf = (n: number): number =>
    isGold
      ? GOLD_WT(n)
      : weight(
          ctx.defs,
          { ...obj, c: { ...obj.c, item: { ...(it as NonNullable<typeof it>), quantity: n } } },
          state,
        );
  let wt = iw0 + owtOf(count);
  if (isGold) wt -= GOLD_WT(umoney) + GOLD_WT(count) - GOLD_WT(umoney + count);
  const delta = (n: number): number => (isGold ? GOLD_WT(umoney + n) - GOLD_WT(umoney) : owtOf(n));
  if (wt < 0) return { qq: count, xtra: delta(count) };

  let qq: number;
  let iw = iw0;
  if (isGold) {
    iw -= GOLD_WT(umoney);
    qq = -iw * 100 - (umoney + 50) - 1; // GOLD_CAPACITY
    if (qq < 0) qq = 0;
    else if (qq > count) qq = count;
  } else if (count > 1) {
    for (qq = 1; qq <= count; qq++) if (iw + owtOf(qq) >= 0) break;
    --qq;
  } else qq = 0;

  const item = ctx.defs.itemName(state, obj);
  if (qq > 0) {
    if (qq < count) {
      ctx.emit({
        type: 'msg',
        key: qq === 1 ? 'pickup.only_one' : 'pickup.only_some',
        params: { item },
      });
    }
    return { qq, xtra: delta(qq) };
  }
  const carrying = inventoryOf(state, id).length > 0 || umoney > 0;
  const plural = (it?.quantity ?? 1) !== 1;
  ctx.emit({
    type: 'msg',
    key: carrying
      ? plural
        ? 'pickup.no_more_pl'
        : 'pickup.no_more'
      : plural
        ? 'pickup.heavy_pl'
        : 'pickup.heavy',
    params: { item },
  });
  return { qq: 0, xtra: 0 };
}

/**
 * A boulder on a level with Sokoban's rules is refused ("You cannot get your hand around this
 * boulder."). A loadstone, and a boulder for a giant form, is lifted whatever it weighs, unless
 * the hero is out of letters and already has one that it would not merge with: 'lift', 'refuse'
 * (with the message), or null for any other object. ref: src/pickup.c lift_object()
 */
export function liftRegardless(ctx: Ctx, obj: Entity): 'lift' | 'refuse' | null {
  const state = ctx.state;
  if (obj.def === BOULDER && isSokoban(getLevel(state))) {
    ctx.emit({
      type: 'msg',
      key: 'pickup.cannot_get_hand_around',
      params: { item: xnameOf(state, ctx.defs, obj) },
    });
    return 'refuse';
  }
  // override weight consideration for loadstone picked up by anybody and for boulder picked up
  // by hero poly'd into a giant; override availability of open inventory slot iff not already
  // carrying one
  if (obj.def !== 'nh:loadstone' && !(obj.def === BOULDER && uThrowsRocks(ctx))) return null;
  const inv = inventoryOf(state, state.playerId);
  if (
    invCount(ctx, state.playerId) < 52 ||
    !inv.some((o) => o.def === obj.def) ||
    inv.some((o) => mergable(ctx.defs, o, obj, state))
  )
    return 'lift';
  ctx.emit({
    type: 'msg',
    key: (obj.c.item?.quantity ?? 1) === 1 ? 'pickup.too_much_another' : 'pickup.too_much_more',
    params: { item: xnameOf(state, ctx.defs, obj) },
  });
  return 'refuse';
}

/** A multi menu's count limit for a stack (src/pickup.c menu counts); none for a single item. */
const stackMax = (e: Entity): { max?: number } =>
  (e.c.item?.quantity ?? 1) > 1 ? { max: e.c.item?.quantity ?? 1 } : {};

type PickResult = 'picked' | 'none' | 'abort' | 'ask';

/** ref: src/pickup.c pickup_object() / lift_object() for a floor object. */
function pickupObject(ctx: Ctx, obj: Entity, data: PickData): PickResult {
  const it = obj.c.item;
  if (!it) return 'none';
  const state = ctx.state;
  const id = state.playerId;
  const def = defOf(ctx, obj);

  // ref: pickup_object(): "do not pick up attached chain"
  if (isUchain(state, obj.id)) return 'none';
  let qq = data.qq;
  if (qq === undefined) {
    // ref: pickup_object(): an artifact that will not be touched stays (maybe blasting her)
    if (it.artifact !== undefined && !touchArtifact(ctx, obj, id)) {
      data.tried = true;
      return ctx.state.gameOver ? 'abort' : 'none';
    }
    // ref: pickup_object(): touching a cockatrice corpse bare-handed, or a Rider's
    if (fatalCorpseMistake(ctx, obj) || riderCorpseRevival(ctx, obj, false)) return 'abort';
    // ref: pickup.c pickup_object(obj, count): a count from the menu caps what is lifted
    const want = Math.min(data.counts?.[String(obj.id)] ?? it.quantity, it.quantity);
    const lift = liftRegardless(ctx, obj);
    if (lift === 'refuse') return 'abort';
    if (lift === 'lift')
      qq = want; // lift regardless of current situation
    else {
      const cc = carryCount(ctx, obj, want);
      if (cc.qq < 1) return 'abort';
      qq = cc.qq;
      // the knapsack holds 52 letters; gold needs none
      const mergeChoice = inventoryOf(state, id).some((o) => mergable(ctx.defs, o, obj, state));
      if (def.class !== 'coin' && invCount(ctx, id) >= 52 && !mergeChoice) {
        const gold = itemsAt(
          ctx.defs,
          state,
          obj.c.pos?.level ?? '',
          obj.c.pos?.x ?? 0,
          obj.c.pos?.y ?? 0,
        ).some((o) => o.id !== obj.id && ctx.defs.object(o.def).class === 'coin');
        ctx.emit({ type: 'msg', key: gold ? 'pickup.full_gold' : 'pickup.full' });
        return 'abort';
      }
      // "You have a little trouble lifting X.  Continue?" once the load passes the greater of
      // her current one and pickup_burden (Stressed by default). ref: lift_object()
      const prev = Math.max(nearCapacity(state, ctx.defs, id), pickupBurden(ctx));
      const next = calcCapacity(state, ctx.defs, id, cc.xtra);
      if (next > prev && data.auto) {
        // autopickup leaves it (DEVIATIONS "Pick up"); as lift_object()'s "don't lift"
        if (obj.def === SCR_SCARE_MONSTER) it.spe = 0;
        return 'none';
      }
      if (next > prev) {
        const load = loadPrefix(next);
        data.qq = qq;
        data.stage = 'confirm';
        ctx.ask(
          {
            id: 'pickup-confirm',
            kind: 'yn',
            key: 'pickup.confirm',
            cancellable: true,
            params: { load: load ?? '', item: nameQty(ctx, obj, qq) },
          },
          'nh:pickup',
          data as unknown as Json,
        );
        return 'ask';
      }
    }
  } else {
    // resuming after the confirmation
    const ok = data.ok;
    delete data.qq;
    delete data.ok;
    if (!ok) {
      // ref: lift_object(): `if (obj->otyp == SCR_SCARE_MONSTER && result <= 0) obj->spe = 0`
      if (obj.def === SCR_SCARE_MONSTER) it.spe = 0;
      return 'none';
    }
  }

  // ref: src/pickup.c pick_obj(): shop goods go on the bill of the shop they lay in before
  // addinv() (so that merging sees the unpaid flag)
  const op = obj.c.pos;
  const part = qq < it.quantity ? splitStack(ctx, obj.id, qq) : obj.id;
  const partObj = state.entities[String(part)];
  // ref: pickup_object() SCR_SCARE_MONSTER (here after the burden question): a blessed scroll
  // is unblessed, an uncursed one that was never picked up is marked (spe 1), any other turns to
  // dust (no shop charge for it)
  const pit = partObj?.c.item;
  if (partObj && pit && partObj.def === SCR_SCARE_MONSTER) {
    if (pit.buc === 'blessed') pit.buc = 'uncursed';
    else if (!pit.spe && pit.buc !== 'cursed') pit.spe = 1;
    else {
      ctx.emit({
        type: 'msg',
        key: pit.quantity === 1 ? 'scroll.scare.dust' : 'scroll.scare.dust_pl',
      });
      trycall(ctx, partObj);
      ctx.remove(partObj.id); // useupf(obj, obj->quan)
      return 'none';
    }
  }
  // robshop: `!u.uswallow && otmp != uball && costly_spot(ox, oy)`; taken from outside the shop
  // (a grappling hook) it is a robbery once unpaid
  let robshop: number | undefined;
  if (op && partObj && !isUball(state, partObj.id) && costlySpot(ctx, op.x, op.y)) {
    delete partObj.c.pos;
    const level = getLevel(state);
    const room = inRooms(level, op.x, op.y).find((r) => isShopType(level.rooms[r]?.type));
    addtobill(ctx, partObj, true, false, false, room); // sets obj->unpaid if necessary
    if (room !== undefined && partObj.c.item?.unpaid && !uShops(ctx).includes(room)) robshop = room;
  }
  const merged = addToInventory(ctx, id, part);
  // if you're taking a shop item from outside the shop, make shk notice
  if (robshop !== undefined && op) remoteBurglary(ctx, op.x, op.y);
  const stack = state.entities[String(merged)];
  if (!stack) return 'none';
  const near = nearCapacity(state, ctx.defs, id);
  let prefix: Msg | null = null;
  if (near !== data.enc) {
    prefix = loadPrefix(near);
    data.enc = near;
  }
  prinv(ctx, stack, qq, prefix ? { key: 'pickup.lifting', params: { load: prefix } } : null);
  fixGhostlyObj(ctx, stack);
  if (part !== merged) clearGhostly(ctx, part); // merged away (C frees it)
  return 'picked';
}

/**
 * A grappling hook snags one of the floor object `obj` (at a distance): pickup_object(obj, 1)
 * without the "You have a little trouble lifting" question (too heavy to lift without more burden,
 * it stays, as for autopickup); a shop object taken from outside its shop is a robbery
 * (remote_burglary()). ref: src/apply.c use_grapple(), src/pickup.c pickup_object(), pick_obj()
 */
export function snagObject(ctx: Ctx, obj: Entity): void {
  const data: PickData = {
    stage: 'menu',
    ids: [obj.id],
    enc: 0,
    picked: 0,
    counts: { [String(obj.id)]: 1 },
    auto: true,
  };
  pickupObject(ctx, obj, data);
  encumberMsg(ctx);
}

/** The bows and the boomerang: made for one hand. */
const ASYMMETRICAL: ReadonlySet<DefId> = new Set<DefId>([
  'nh:bow',
  'nh:elven_bow',
  'nh:orcish_bow',
  'nh:yumi',
  'nh:boomerang',
]);

/**
 * An object from a bones file has just been picked up: an asymmetrical weapon is adjusted to her
 * hand ("You make adjustments to the bow to suit your right hand.", "left" when she is
 * left-handed), and the mark is cleared either way. ref: src/bones.c fix_ghostly_obj();
 * src/pickup.c pickup_object()
 */
export function fixGhostlyObj(ctx: Ctx, obj: Entity): void {
  if (!isGhostly(ctx.state, obj.id)) return;
  if (ASYMMETRICAL.has(obj.def))
    ctx.emit({
      type: 'msg',
      key: uLefty(ctx.state) ? 'bones.adjust_left' : 'bones.adjust',
      params: { item: xnameOf(ctx.state, ctx.defs, obj) },
    });
  clearGhostly(ctx, obj.id);
}

/** Takes the queued objects one by one. Returns the energy used (ask() pauses it). */
function pickupLoop(ctx: Ctx, data: PickData): number {
  while (data.ids.length > 0) {
    const id = data.ids[0];
    const e = id === undefined ? undefined : ctx.state.entities[String(id)];
    const pos = hero(ctx).c.pos;
    if (!e || !pos || e.c.pos?.x !== pos.x || e.c.pos.y !== pos.y || e.c.pos.level !== pos.level) {
      data.ids.shift();
      continue;
    }
    const r = pickupObject(ctx, e, data);
    if (r === 'ask') return 0;
    data.ids.shift();
    if (r === 'abort') break;
    if (r === 'picked') data.picked++;
  }
  encumberMsg(ctx);
  return data.picked > 0 || data.tried ? NORMAL_SPEED : 0;
}

/** The objects she could pick up here: all but the attached chain (pickup.c all_but_uchain()). */
function floorHere(ctx: Ctx): Entity[] {
  const pos = hero(ctx).c.pos;
  return pos
    ? itemsAt(ctx.defs, ctx.state, pos.level, pos.x, pos.y).filter(
        (o) => !isUchain(ctx.state, o.id),
      )
    : [];
}

/**
 * Why she cannot pick up what is here: the bottom of a seen pit she is not in, an unskilled rider
 * (rider_cant_reach()), nothing when blind, else the floor (the edge of a hole, a trap door).
 * ref: src/hack.c pickup_checks() !can_reach_floor()
 */
function cantReachPickup(ctx: Ctx): void {
  const pos = hero(ctx).c.pos;
  if (!pos) return;
  const level = getLevel(ctx.state, pos.level);
  const t = trapAt(level, pos.x, pos.y);
  let key = 'pickup.cant_reach';
  let surface: string = surfaceKey(ctx, level, pos.x, pos.y);
  // uteetering_at_seen_pit()
  if (t && isPit(t.def) && t.seen && utrap(ctx)?.type !== 'pit') key = 'pickup.cant_reach_pit';
  else if (unskilledRider(ctx.state)) {
    riderCantReach(ctx);
    return;
  } else if (hasProp(hero(ctx), P.BLINDED)) key = 'pickup.cant_reach_anything';
  else if (t && isHole(t.def))
    surface = t.def === 'nh:hole' ? '@pickup.edge_of_hole' : '@nh:trap_door';
  ctx.emit({ type: 'msg', key, params: { surface } });
}

/**
 * Water or lava between her and what lies on the bottom: on water walking on it, floating,
 * clinging or flying (and breathing) "You cannot dive into the water to pick things up.", else
 * unless she is in it "You can't even see the bottom, let alone pick up something."; on lava
 * "You can't reach the bottom to pick things up." or (unless she likes lava) "You would burn to
 * a crisp trying to pick things up.". Under water she reaches the bottom.
 * ref: src/hack.c pickup_checks()
 */
function cantReachBottom(ctx: Ctx): boolean {
  const pos = hero(ctx).c.pos;
  if (!pos) return false;
  const level = getLevel(ctx.state, pos.level);
  const pool = isPool(ctx, level, pos.x, pos.y);
  const lava = isLava(ctx, level, pos.x, pos.y);
  if (!pool && !lava) return false;
  const form = heroForm(ctx);
  const above =
    wwalking(ctx) ||
    (form !== null && (isFloater(form) || isClinger(form))) ||
    (flying(ctx) && !breathless(ctx));
  let key: string | null = null;
  if (pool) {
    if (above) key = 'pickup.cannot_dive';
    else if (!uinwater(ctx)) key = 'pickup.cant_see_bottom';
  } else if (above) key = 'pickup.cant_reach_bottom';
  else if (!likesLavaId(form?.id)) key = 'pickup.burn_to_crisp';
  if (key === null) return false;
  ctx.emit({ type: 'msg', key });
  return true;
}

/** Objects at her feet she can see and reach: not under water she is not in, nor in lava. */
function bottomHidden(ctx: Ctx): boolean {
  const pos = hero(ctx).c.pos;
  if (!pos) return false;
  const level = getLevel(ctx.state, pos.level);
  return (isPool(ctx, level, pos.x, pos.y) && !uinwater(ctx)) || isLava(ctx, level, pos.x, pos.y);
}

/** The polymorphed form cannot pick anything up. ref: include/mondata.h notake() */
const formNotake = (ctx: Ctx): boolean => {
  const form = heroForm(ctx);
  return !!form && notake(form);
};

const pickup: ActionDef = {
  id: 'nh:pickup',
  labelKey: 'action.nh:pickup',
  handles: 'mod',
  // a lone boulder is not offered: it is far too heavy to lift (pickup.c carry_count()), but to
  // a giant form that could take it (lift_object()'s exception: not in Sokoban, a free letter or
  // none carried yet); nor in a form that can't take things (notake())
  offer: (ctx, target) =>
    target.kind === 'self' &&
    !isSwallowed(ctx) &&
    !formNotake(ctx) &&
    !bottomHidden(ctx) &&
    floorHere(ctx).some(
      (e) => e.def !== BOULDER || (uThrowsRocks(ctx) && boulderSlotFree(ctx, getLevel(ctx.state))),
    )
      ? [
          {
            action: { type: 'mod', action: 'nh:pickup' },
            labelKey: 'action.nh:pickup',
            priority: HERE,
          },
        ]
      : [],
  // ref: src/pickup.c pickup(what = 0): one object is taken directly, several are chosen from a menu
  perform(ctx) {
    // ref: src/hack.c pickup_checks(): "uswallow case added by GAN 01/29/87" (taking things back
    // out of the engulfer, loot_mon(), is not ported: DEVIATIONS "Engulfing")
    const sw = uswallow(ctx);
    const engulfer = sw ? ctx.state.entities[String(sw.mon)] : undefined;
    if (engulfer) {
      if (
        digests(ctx.defs.monster(engulfer.def)) &&
        inventoryOf(ctx.state, engulfer.id).length === 0
      ) {
        ctx.emit({ type: 'msg', key: 'pickup.tongue', params: { mon: monNam(ctx, engulfer) } });
        ctx.emit({ type: 'msg', key: 'pickup.tongue_slimy' });
      } else
        ctx.emit({
          type: 'msg',
          key: hasProp(hero(ctx), P.BLINDED) ? 'pickup.swallowed_feel' : 'pickup.swallowed_see',
        });
      return NORMAL_SPEED;
    }
    if (cantReachBottom(ctx)) return 0;
    const here = floorHere(ctx);
    if (here.length === 0) {
      ctx.emit({ type: 'msg', key: 'pickup.nothing' });
      return 0;
    }
    // !can_reach_floor(): floating, or an unskilled rider
    if (levitating(ctx) || unskilledRider(ctx.state)) {
      cantReachPickup(ctx);
      return 0;
    }
    // a notake() form only looks: "You are physically incapable of picking anything up." with
    // the autopickup option on
    if (formNotake(ctx)) {
      checkHere(ctx, false);
      if (optBool(ctx, OPT.autopickup)) ctx.emit({ type: 'msg', key: 'pickup.incapable' });
      return 0;
    }
    const data: PickData = { stage: 'menu', ids: here.map((e) => e.id), enc: 0, picked: 0 };
    if (here.length === 1) return pickupLoop(ctx, data);
    const options: PromptOption[] = here.map((e) => {
      return {
        value: e.id,
        key: 'pickup.item',
        params: { item: ctx.defs.itemName(ctx.state, e) },
        glyph: shownId(ctx.state, e.def),
        ...stackMax(e),
      };
    });
    ctx.ask(
      { id: 'pickup-menu', kind: 'menu', key: 'pickup.menu', options, multi: true },
      'nh:pickup',
      data as unknown as Json,
    );
    return 0;
  },
  answer(ctx, value, raw) {
    const data = raw as unknown as PickData;
    if (data.stage === 'confirm') {
      data.ok = value === true;
      return pickupLoop(ctx, data);
    }
    const { ids, counts } = parseChosen(value);
    data.ids = data.ids.filter((id) => ids.includes(id));
    data.counts = counts;
    return pickupLoop(ctx, data);
  },
};

/**
 * `@`: autopickup on or off, offered on herself with the current state as its label
 * ("Autopickup: off"): "Autopickup: ON, for all objects." (or "for $?! objects", pickup_types in
 * the class order), "Autopickup: OFF.". No time. ref: src/options.c dotogglepickup() (no
 * autopickup exceptions)
 */
const togglePickup: ActionDef = {
  id: 'nh:togglepickup',
  labelKey: 'action.nh:togglepickup',
  handles: 'mod',
  offer: (ctx, target) =>
    target.kind === 'self'
      ? [
          {
            action: { type: 'mod', action: 'nh:togglepickup' },
            labelKey: optBool(ctx, OPT.autopickup)
              ? 'action.nh:togglepickup.on'
              : 'action.nh:togglepickup.off',
          },
        ]
      : [],
  perform(ctx) {
    const on = !optBool(ctx, OPT.autopickup);
    ctx.setOption(OPT.autopickup, on);
    if (!on) {
      ctx.emit({ type: 'msg', key: 'pickup.toggle_off' });
      return 0;
    }
    const types = ctx.option(OPT.pickupTypes);
    const chosen = Array.isArray(types) ? types : [];
    const order = (ctx.defs.option(OPT.pickupTypes).choices ?? []).map((c) => c.value);
    const classes = order.filter((v) => chosen.includes(v)).join('');
    ctx.emit({
      type: 'msg',
      key: 'pickup.toggle_on',
      params: { classes: classes || '@pickup.toggle_all' },
    });
    return 0;
  },
};

// ---------------------------------------------------------------------------------------------
// drop

/** Cursed weapons weld to the hand. ref: src/wield.c welded(), will_weld() */
export function welded(ctx: Ctx, e: Entity): boolean {
  const it = e.c.item;
  if (!it || it.equipped !== 'weapon' || it.buc !== 'cursed') return false;
  it.known.buc = true; // welded() sets bknown
  return true;
}

/** "The X is welded to your hand!" ref: src/wield.c weldmsg() */
function weldMsg(ctx: Ctx, e: Entity): void {
  const bi = defOf(ctx, e).weapon?.bimanual === true;
  const pl = (e.c.item?.quantity ?? 1) !== 1;
  ctx.emit({
    type: 'msg',
    key: `wield.welded${pl ? '_pl' : ''}${bi ? '_hands' : ''}`,
    params: { item: xnameOf(ctx.state, ctx.defs, e) },
  });
}

type DigestsFood = (ctx: Ctx, engulfer: Entity, obj: Entity) => boolean;
let digestsFood: DigestsFood | null = null;

/**
 * Binds engulfer_digests_food() (digestfood.ts, above stoning.ts and mhitm.ts) at registration.
 * ref: src/do.c dropz()
 */
export function setEngulferDigestsFood(fn: DigestsFood): void {
  digestsFood = fn;
}

type SinkRing = (ctx: Ctx, ring: Entity) => void;
let sinkRing: SinkRing | null = null;

/** Binds dosinkring() (sink.ts, which sits above this module) at registration. */
export function setSinkRing(fn: SinkRing): void {
  sinkRing = fn;
}

/**
 * Drops one carried stack (not an attached leash). ref: src/do.c drop(), canletgo(), dropx(),
 * doaltarobj(), dropz().
 * Returns whether it was dropped, or the shopkeeper's offer to ask about (the object then lies
 * unmerged until the answer: stackobj() comes after sellobj()).
 */
function dropItem(ctx: Ctx, e: Entity, sell: SellState | null): boolean | SellOffer {
  const it = e.c.item;
  const pos = hero(ctx).c.pos;
  if (!it || !pos) return false;
  // canletgo(): worn armor and a welded weapon stay
  if (it.equipped !== null && it.equipped !== 'weapon') {
    ctx.emit({ type: 'msg', key: 'drop.worn' });
    return false;
  }
  if (welded(ctx, e)) {
    const bi = defOf(ctx, e).weapon?.bimanual === true;
    ctx.emit({ type: 'msg', key: bi ? 'drop.welded_hands' : 'drop.welded' });
    return false;
  }
  if (e.def === 'nh:loadstone' && it.buc === 'cursed') {
    ctx.emit({ type: 'msg', key: it.quantity !== 1 ? 'drop.loadstone.plural' : 'drop.loadstone' });
    it.known.buc = true; // set_bknown()
    return false;
  }
  if (leashMon(ctx, e.id) !== null) {
    ctx.emit({ type: 'msg', key: 'leash.tied' });
    return false;
  }
  if (it.equipped === 'weapon') it.equipped = null; // setuwep(NULL)
  if (isQuiver(ctx.state, e)) setuqwep(ctx, null); // setuqwep(NULL), before the message
  if (swapWep(ctx)?.id === e.id) setSwapWep(ctx, null); // setuswapwep(NULL), before the message
  // drop(): swallowed, a barrier between her and the floor: "You drop the dagger into the purple
  // worm's stomach." and dropz() puts it in the engulfer's inventory unless it eats it at once
  // (engulfer_digests_food(), digestfood.ts; no shop theft)
  const sw = uswallow(ctx);
  const engulfer = sw ? ctx.state.entities[String(sw.mon)] : undefined;
  if (engulfer) {
    ctx.emit({
      type: 'msg',
      key: digests(ctx.defs.monster(engulfer.def)) ? 'drop.into_stomach' : 'drop.into',
      params: { item: ctx.defs.itemName(ctx.state, e), mon: monNam(ctx, engulfer) },
    });
    removeFromInventory(ctx, e.id);
    // dropz(): mon doesn't pick up ball (it stays off the map with the chain)
    if (isUball(ctx.state, e.id)) return true;
    if (digestsFood?.(ctx, engulfer, e)) return true;
    delete it.noCharge; // mpickobj()
    addToInventory(ctx, engulfer.id, e.id);
    return true;
  }
  // drop(): a ring over a kitchen sink goes down the drain (sink.ts dosinkring())
  if (
    sinkRing &&
    (defOf(ctx, e).class === 'ring' || e.def === 'nh:meat_ring') &&
    terrainIdAt(getLevel(ctx.state, pos.level), pos.x, pos.y) === T.sink
  ) {
    sinkRing(ctx, e);
    return true;
  }
  // drop(): `obj->how_lost = LOST_DROPPED` before dropx() (dropped_nopick)
  setHowLost(ctx, e.id, 'dropped');
  // drop(): no "You drop" on an altar; dropx(): doaltarobj() names it instead and sets bknown
  const altar = aAlign(ctx, pos.x, pos.y) !== null;
  if (!altar)
    ctx.emit({
      type: 'msg',
      key: 'drop.you_drop',
      params: { item: ctx.defs.itemName(ctx.state, e) },
    });
  removeFromInventory(ctx, e.id);
  // dropx(): down the stairs or a seen hole (ship_object() says so)
  if (shipObjectLate(ctx, e, pos.x, pos.y)) return true;
  if (altar) doaltarobj(ctx, e);
  // ref: src/do.c dropx(): flooreffects() (into water or lava)
  if (floorEffectsLate(ctx, e, pos.x, pos.y, 'drop')) return true;
  impactDisturbsZombies(ctx, e, pos.x, pos.y, false); // ref: dropz() (no impact)
  // ref: src/do.c dropz(): place_object(), sellobj(), stackobj()
  const offer = sell ? sellobj(ctx, e, pos.x, pos.y, sell) : null;
  if (offer) {
    placeObject(ctx, e.id, pos.level, pos.x, pos.y);
    return offer;
  }
  placeOnFloor(ctx, e.id, pos.level, pos.x, pos.y);
  return true;
}

/**
 * Drops a carried object without a message: out of the inventory (unwielded), into the
 * engulfer's stomach when she is swallowed (food may be digested at once), else onto the floor
 * (an altar names it and shows its curse status; water and lava take it: flooreffects()).
 * Down the stairs or a seen hole it may fall to the level below (ship_object()).
 * ref: src/do.c dropx(), dropy(), dropz() (no shop selling)
 */
export function dropx(ctx: Ctx, e: Entity): void {
  const pos = hero(ctx).c.pos;
  if (!e.c.item || !pos) return;
  removeFromInventory(ctx, e.id);
  const sw = uswallow(ctx);
  const engulfer = sw ? ctx.state.entities[String(sw.mon)] : undefined;
  if (engulfer) {
    if (isUball(ctx.state, e.id)) return; // mon doesn't pick up ball
    if (digestsFood?.(ctx, engulfer, e)) return;
    addToInventory(ctx, engulfer.id, e.id);
    return;
  }
  if (shipObjectLate(ctx, e, pos.x, pos.y)) return; // ship_object()
  if (aAlign(ctx, pos.x, pos.y) !== null) doaltarobj(ctx, e);
  if (floorEffectsLate(ctx, e, pos.x, pos.y, 'drop')) return;
  impactDisturbsZombies(ctx, e, pos.x, pos.y, false); // ref: dropz() (no impact)
  placeOnFloor(ctx, e.id, pos.level, pos.x, pos.y);
}

/** A drop command's selling state while the hero is in a shop. ref: dodrop() sellobj_state() */
const dropSellState = (ctx: Ctx): SellState | null =>
  uShops(ctx).length > 0 ? sellobjState('deliberate') : null;

/** Her answer to the offer for a dropped object; then it joins the pile. */
function sellDropped(ctx: Ctx, offer: SellOffer, value: Json, sell: SellState): void {
  sellAnswer(ctx, offer, sellReply(value), sell);
  if (ctx.state.entities[String(offer.obj)]) stackobj(ctx, offer.obj);
}

/** Serializable progress of a drop command through the sell questions. */
interface DropData {
  sell: SellState | null;
  offer?: SellOffer;
  /** nh:drop_many: the objects still to drop, with the counts asked. */
  queue?: { id: EntityId; count?: number }[];
  n?: number;
}

const drop: ActionDef = {
  id: 'nh:drop',
  labelKey: 'action.nh:drop',
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'item' ? [itemOffer('nh:drop', target.id, 'action.nh:drop')] : [],
  perform(ctx, action) {
    const e = heroItem(ctx, itemArg(action));
    if (!e) return 0;
    const sell = dropSellState(ctx);
    const r = dropItem(ctx, e, sell);
    if (!r) return 0;
    if (r !== true && sell) {
      const data: DropData = { sell, offer: r };
      ctx.ask(sellPrompt(r, false), 'nh:drop', data as unknown as Json);
      return 0;
    }
    encumberMsg(ctx);
    return NORMAL_SPEED;
  },
  answer(ctx, value, raw) {
    const data = raw as unknown as DropData;
    if (data.offer && data.sell) sellDropped(ctx, data.offer, value, data.sell);
    encumberMsg(ctx);
    return NORMAL_SPEED;
  },
};

/**
 * Drops the queued objects one by one; a sell question pauses it (the answer resumes it).
 * Returns the energy used. ref: src/do.c menu_drop()
 */
function dropLoop(ctx: Ctx, data: DropData): number {
  const queue = data.queue ?? [];
  while (queue.length > 0) {
    const next = queue.shift();
    if (!next) break;
    const e = heroItem(ctx, next.id);
    if (!e) continue;
    // ref: src/do.c menu_drop(): a count smaller than the stack splits it (splitobj) and drops
    // the new part, which is not worn; the rest stays
    const q = e.c.item?.quantity ?? 1;
    let obj = e;
    if (next.count !== undefined && next.count < q) {
      const part = ctx.state.entities[String(splitStack(ctx, e.id, next.count))];
      if (!part) continue;
      obj = part;
    }
    const r = dropItem(ctx, obj, data.sell);
    if (!r) {
      // could not drop it: put the part back
      if (obj.id !== e.id) addToInventory(ctx, ctx.state.playerId, obj.id);
      continue;
    }
    data.n = (data.n ?? 0) + 1;
    if (r !== true) {
      data.offer = r;
      data.queue = queue;
      ctx.ask(sellPrompt(r, true), 'nh:drop_many', data as unknown as Json);
      return 0;
    }
  }
  encumberMsg(ctx);
  return (data.n ?? 0) > 0 ? NORMAL_SPEED : 0;
}

/** The menu entry for an inventory item: "a - a +1 spear (weapon in right hand)". */
export function invOption(ctx: Ctx, e: Entity): PromptOption {
  return {
    value: e.id,
    key: 'inv.menu_item',
    ...(e.c.item?.letter ? { letter: e.c.item.letter } : {}),
    params: { letter: e.c.item?.letter ?? NOINVSYM, item: ctx.defs.itemName(ctx.state, e) },
    glyph: shownId(ctx.state, e.def),
    ...stackMax(e),
  };
}

const dropMany: ActionDef = {
  id: 'nh:drop_many',
  labelKey: 'action.nh:drop_many',
  handles: 'mod',
  offer: (ctx, target) =>
    target.kind === 'self' && inventoryOf(ctx.state, ctx.state.playerId).length > 0
      ? selfOffer('nh:drop_many', 'action.nh:drop_many')
      : [],
  // ref: src/do.c doddrop() -> menu_drop(): choose several items, drop each
  perform(ctx) {
    const inv = inventoryOf(ctx.state, ctx.state.playerId);
    if (inv.length === 0) {
      ctx.emit({ type: 'msg', key: 'drop.nothing' });
      return 0;
    }
    ctx.ask(
      {
        id: 'drop-menu',
        kind: 'menu',
        key: 'drop.menu',
        options: inv.map((e) => invOption(ctx, e)),
        multi: true,
      },
      'nh:drop_many',
      null,
    );
    return 0;
  },
  answer(ctx, value, raw) {
    const data = raw as unknown as DropData | null;
    if (data?.offer && data.sell) {
      // the answer to a sell question; then the rest of the drops
      const { offer, ...rest } = data;
      sellDropped(ctx, offer, value, data.sell);
      return dropLoop(ctx, rest);
    }
    const { ids, counts } = parseChosen(value);
    const queue = ids.map((id) => {
      const count = counts[String(id)];
      return count === undefined ? { id } : { id, count };
    });
    return dropLoop(ctx, { sell: dropSellState(ctx), queue, n: 0 });
  },
};

// ---------------------------------------------------------------------------------------------
// wield

/** "You are empty handed." wording. ref: src/wield.c empty_handed() */
const handsKey = (ctx: Ctx): string =>
  wornIn(ctx, 'gloves') ? 'wield.empty_handed' : 'wield.bare_handed';

/** A polymorphed form without hands, or very small, can't wield. ref: include/mondata.h cantwield() */
const formCantWield = (ctx: Ctx): boolean => {
  const form = heroForm(ctx);
  return !!form && cantwield(form);
};

/** dowield()/doswapweapon(): "Don't be ridiculous!" in a form that can't wield (no time). */
function ridiculous(ctx: Ctx): boolean {
  if (!formCantWield(ctx)) return false;
  ctx.emit({ type: 'msg', key: 'wield.ridiculous' });
  return true;
}

const wield: ActionDef = {
  id: 'nh:wield',
  labelKey: 'action.nh:wield',
  handles: 'mod',
  offer(ctx, target) {
    if (target.kind !== 'item') return [];
    const e = heroItem(ctx, target.id);
    const it = e?.c.item;
    if (!e || !it || formCantWield(ctx)) return [];
    // ref: dowield() takes any object; weapons, weapon-tools and corpses (a cockatrice's is a
    // weapon) are offered
    return (isWeaponOrWeptool(defOf(ctx, e)) || e.def === 'nh:corpse') && it.equipped === null
      ? [itemOffer('nh:wield', e.id, 'action.nh:wield')]
      : [];
  },
  // ref: src/wield.c dowield(), ready_weapon()
  perform(ctx, action) {
    const arg = itemArg(action);
    if (arg === undefined) return 0;
    if (ridiculous(ctx)) return 0;
    const cur = wielded(ctx);
    if (arg === null) {
      // wield nothing
      if (!cur) {
        ctx.emit({
          type: 'msg',
          key: 'wield.already_nothing',
          params: { how: { key: handsKey(ctx) } },
        });
        return 0;
      }
      if (welded(ctx, cur)) {
        weldMsg(ctx, cur);
        return 0;
      }
      return unwield(ctx, cur);
    }
    const wep = heroItem(ctx, arg);
    const wit = wep?.c.item;
    if (!wep || !wit) return 0;
    if (wep.id === cur?.id) {
      ctx.emit({ type: 'msg', key: 'wield.already' });
      return 0;
    }
    if (cur && welded(ctx, cur)) {
      weldMsg(ctx, cur);
      return 0;
    }
    // ref: dowield(): `else if (wep == uswapwep) return doswapweapon();`
    if (swapWep(ctx)?.id === wep.id) return swapWeapons(ctx);
    // ref: dowield(): `else if (wep == uquiver)`: "offer to split stack if multiple are
    // quivered", then "require confirmation to wield the quivered weapon"
    if (isQuiver(ctx.state, wep)) {
      if (
        wit.quantity > 1 &&
        invCount(ctx, ctx.state.playerId) < INVLET_BASIC &&
        splittable(ctx, wep)
      )
        askYnq(ctx, 'wield-quiver', 'wield.readied_split', 'nh:wield', wep, {
          n: wit.quantity,
          item: xnameOf(ctx.state, ctx.defs, wep),
        });
      else
        askYnq(
          ctx,
          'wield-quiver',
          `wield.readied_${wit.quantity !== 1 ? 'pl' : 'one'}`,
          'nh:wield',
          wep,
        );
      return 0;
    }
    if (wit.equipped !== null) {
      ctx.emit({ type: 'msg', key: 'wield.cannot' });
      return 0;
    }
    return wielding(ctx, wep);
  },
  // the quivered stack's questions ("You have 20 arrows readied.  Wield one?")
  answer(ctx, value, data) {
    const d = data as { step?: unknown; item?: unknown } | null;
    const wep = heroItem(ctx, d?.item);
    const wit = wep?.c.item;
    if (!wep || !wit || !isQuiver(ctx.state, wep)) return 0;
    if (d?.step === 'wield.readied_split') {
      if (value === null) return 0; // 'q'
      // leave N-1 quivered, split off 1 to wield
      if (value === true) return wielding(ctx, finishSplitting(ctx, wep, 1));
      askYnq(ctx, 'wield-quiver', 'wield.all_instead', 'nh:wield', wep);
      return 0;
    }
    if (value !== true) {
      ctx.emit({
        type: 'msg',
        key: `wield.remain_readied${wit.quantity !== 1 ? '_pl' : ''}`,
        params: { whose: shkYour(ctx, wep, true), item: xnameOf(ctx.state, ctx.defs, wep) },
      });
      return 0;
    }
    // wielding whole readied stack, so no longer quivered
    setuqwep(ctx, null);
    return wielding(ctx, wep);
  },
};

/**
 * dowield()'s end (`wielding:`): ready the weapon, push the old one to the alternate slot with
 * pushweapon. ref: src/wield.c dowield()
 */
function wielding(ctx: Ctx, wep: Entity): number {
  const cur = wielded(ctx);
  const result = readyWeapon(ctx, wep);
  // ref: dowield(): `if (flags.pushweapon && oldwep && uwep != oldwep) setuswapwep(oldwep)`
  if (optBool(ctx, OPT.pushweapon) && cur && wielded(ctx)?.id !== cur.id) setSwapWep(ctx, cur.id);
  return result;
}

/** dowield() on the carried item `id` (fire assist's queued `w`). ref: src/wield.c dowield() */
export const dowield = (ctx: Ctx, id: EntityId): number =>
  wield.perform(ctx, { type: 'mod', action: 'nh:wield', args: { item: id } });

/** ref: src/invent.c invlet_basic */
const INVLET_BASIC = 52;

/** ref: src/invent.c splittable(): not a cursed loadstone nor a welded weapon. */
function splittable(ctx: Ctx, obj: Entity): boolean {
  const it = obj.c.item;
  if (!it) return false;
  if (obj.def === 'nh:loadstone' && it.buc === 'cursed') return false;
  return !(it.equipped === 'weapon' && it.buc === 'cursed');
}

/**
 * Splits `n` off the carried stack `obj` into a stack of its own, with its own letter.
 * ref: src/invent.c splitobj(); src/wield.c finish_splitting() (freeinv() + addinv_nomerge())
 */
function finishSplitting(ctx: Ctx, obj: Entity, n: number): Entity {
  const id = splitStack(ctx, obj.id, n);
  const child =
    ctx.state.entities[String(addToInventory(ctx, ctx.state.playerId, id, { nomerge: true }))];
  if (!child) throw new Error('finishSplitting: lost the split stack');
  return child;
}

/** A y/n/q question about `obj` (C's ynq()), answered by `handler` with `{ step: key, item }`. */
function askYnq(
  ctx: Ctx,
  id: string,
  key: string,
  handler: DefId,
  obj: Entity,
  params?: Record<string, Msg | string | number>,
): void {
  ctx.ask({ id, kind: 'yn', key, ...(params ? { params } : {}), cancellable: true }, handler, {
    step: key,
    item: obj.id,
  });
}

/**
 * Makes `wep` the wielded weapon (null = empty hands); returns the energy used. The part of
 * dowield() after its checks. ref: src/wield.c ready_weapon()
 */
function readyWeapon(ctx: Ctx, wep: Entity | null): number {
  const cur = wielded(ctx);
  if (wep === null) {
    if (!cur) {
      ctx.emit({
        type: 'msg',
        key: 'wield.already_nothing',
        params: { how: { key: handsKey(ctx) } },
      });
      return 0;
    }
    return unwield(ctx, cur);
  }
  const wit = wep.c.item;
  if (!wit) return 0;
  const def = defOf(ctx, wep);
  // hero must have been life-saved to get past cant_wield_corpse(); use a turn
  if (cantWieldCorpse(ctx, wep)) return NORMAL_SPEED;
  if (wornIn(ctx, 'shield') && def.weapon?.bimanual) {
    ctx.emit({ type: 'msg', key: 'wield.two_handed_shield', params: { kind: weaponKind(def) } });
    return 0;
  }
  // takes a turn even though it doesn't get wielded
  if (!retouchObject(ctx, wep, false)) return NORMAL_SPEED;
  // a weapon is wielded from here on
  const wasTwoweap = uTwoweap(ctx.state);
  if (cur?.c.item) cur.c.item.equipped = null;
  wit.equipped = 'weapon';
  setTwoweap(ctx, null); // setuwep() -> setworn() clears u.twoweap
  if (wit.buc === 'cursed') {
    const bi = def.weapon?.bimanual === true;
    const pl = wit.quantity !== 1;
    ctx.emit({
      type: 'msg',
      // "dominant right " or "dominant left " (none for both hands)
      key: `wield.weld${pl ? '_pl' : ''}${bi ? '_hands' : uLefty(ctx.state) ? '_left' : ''}`,
      params: { item: xnameOf(ctx.state, ctx.defs, wep) },
    });
    wit.known.buc = true;
  } else prinv(ctx, wep);
  if (wasTwoweap) {
    ctx.emit({
      type: 'msg',
      key:
        twoweaponOk(def) && !def.weapon?.bimanual
          ? 'twoweap.are_no_longer'
          : 'twoweap.can_no_longer',
    });
  }
  // KMH -- Talking artifacts are finally implemented (it takes the wield's turn)
  artiSpeak(ctx, wep);
  return NORMAL_SPEED;
}

/**
 * Swaps the wielded and alternate weapons. ref: src/wield.c doswapweapon(): the alternate slot
 * is emptied, the old alternate is readied, and if that worked the old weapon becomes the
 * alternate and is shown ("You have no secondary weapon readied." when there was none).
 * A welded weapon blocks it. Emptying the alternate slot ends two-weapon combat silently
 * (setuswapwep() -> setworn()), so 5.0's closing `if (u.twoweap && !can_twoweapon())` never
 * applies.
 */
export function swapWeapons(ctx: Ctx): number {
  const oldwep = wielded(ctx);
  if (oldwep && welded(ctx, oldwep)) {
    weldMsg(ctx, oldwep);
    return 0;
  }
  const oldswap = swapWep(ctx);
  setSwapWep(ctx, null);
  const result = readyWeapon(ctx, oldswap);
  if (wielded(ctx)?.id === oldwep?.id) {
    setSwapWep(ctx, oldswap?.id ?? null); // the wield failed for some reason
  } else {
    setSwapWep(ctx, oldwep?.id ?? null);
    if (oldwep) prinv(ctx, oldwep);
    else ctx.emit({ type: 'msg', key: 'wield.no_secondary' });
  }
  return result;
}

/**
 * Wields a tool in order to use it ("swing" a pick-axe): nothing to do when it already is; refused
 * while the wielded weapon is welded or for a two-handed tool with a shield; the alternate weapon
 * is swapped in; a cursed one welds (ready_weapon()), else "You now wield a pick-axe.". True when
 * it is wielded now (the move is used). A form that can't wield can't hold it. Wielding it ends
 * two-weapon combat (silently, as setuwep() does; ready_weapon()'s line for a cursed one); a
 * quivered one leaves the quiver. Not ported: worn objects (a tool is never worn here).
 * ref: src/wield.c wield_tool()
 */
export function wieldTool(ctx: Ctx, obj: Entity, verb: 'swing' | 'rub' | 'use' | 'cast'): boolean {
  const cur = wielded(ctx);
  if (cur?.id === obj.id) return true; // nothing to do if already wielding it
  const def = defOf(ctx, obj);
  if (cur && welded(ctx, cur)) {
    const bi = defOf(ctx, cur).weapon?.bimanual === true;
    ctx.emit({
      type: 'msg',
      key: bi ? 'wield.tool_welded_hands' : 'wield.tool_welded',
      params: { verb: { key: `wield.verb.${verb}` }, item: xnameOf(ctx.state, ctx.defs, obj) },
    });
    return false;
  }
  if (formCantWield(ctx)) {
    ctx.emit({
      type: 'msg',
      key: (obj.c.item?.quantity ?? 1) > 1 ? 'wield.cant_hold_them' : 'wield.cant_hold',
    });
    return false;
  }
  if (wornIn(ctx, 'shield') && def.weapon?.bimanual) {
    ctx.emit({
      type: 'msg',
      key: 'wield.two_handed_tool_shield',
      params: {
        verb: { key: `wield.verb.${verb}` },
        kind: { key: def.class === 'weapon' ? 'kind.weapon' : 'kind.tool' },
      },
    });
    return false;
  }
  if (isQuiver(ctx.state, obj)) setuqwep(ctx, null);
  if (swapWep(ctx)?.id === obj.id) {
    swapWeapons(ctx);
    if (swapWep(ctx)?.id === obj.id) return false; // doswapweapon might fail
  } else {
    if (obj.c.item?.buc === 'cursed') {
      readyWeapon(ctx, obj); // will_weld(): "welds itself to your hand!"
    } else {
      const it = obj.c.item;
      if (!it) return false;
      ctx.emit({
        type: 'msg',
        key: 'wield.now_wield',
        params: { item: ctx.defs.itemName(ctx.state, obj) },
      });
      if (cur?.c.item) cur.c.item.equipped = null;
      it.equipped = 'weapon'; // setuwep()
    }
    // ref: wield_tool(): `if (flags.pushweapon && oldwep && uwep != oldwep) setuswapwep(oldwep)`
    if (optBool(ctx, OPT.pushweapon) && cur && wielded(ctx)?.id !== cur.id) setSwapWep(ctx, cur.id);
  }
  if (wielded(ctx)?.id !== obj.id) return false;
  // applying weapon or tool that gets wielded ends two-weapon combat
  untwoweapon(ctx);
  setTwoweap(ctx, null);
  return true;
}

const swapWeapon: ActionDef = {
  id: 'nh:swap_weapon',
  labelKey: 'action.nh:swap_weapon',
  handles: 'mod',
  // `x` always does something in NetHack; here it is offered when a weapon is wielded or alternate
  offer: (ctx, target) =>
    target.kind === 'self' &&
    (wielded(ctx) !== null || swapWep(ctx) !== null) &&
    !formCantWield(ctx)
      ? selfOffer('nh:swap_weapon', 'action.nh:swap_weapon')
      : [],
  // ref: src/wield.c doswapweapon()
  perform: (ctx) => (ridiculous(ctx) ? 0 : swapWeapons(ctx)),
};

function unwield(ctx: Ctx, cur: Entity): number {
  if (cur.c.item) cur.c.item.equipped = null;
  setTwoweap(ctx, null); // setuwep(NULL) -> setworn()
  ctx.emit({ type: 'msg', key: 'wield.you_are', params: { how: { key: handsKey(ctx) } } });
  return NORMAL_SPEED;
}

/**
 * "Wield nothing" (w-) as its own action, offered on the wielded item, so pickers for `w`
 * list only things you could wield. Not offered once the weapon is known to be cursed.
 */
const unwieldAction: ActionDef = {
  id: 'nh:unwield',
  labelKey: 'action.nh:wield_nothing',
  handles: 'mod',
  offer(ctx, target) {
    if (target.kind !== 'item') return [];
    const e = heroItem(ctx, target.id);
    const it = e?.c.item;
    if (!e || !it || it.equipped !== 'weapon' || formCantWield(ctx)) return [];
    return bknownOf(ctx.state, ctx.defs, e) && it.buc === 'cursed'
      ? []
      : [itemOffer('nh:unwield', e.id, 'action.nh:wield_nothing', null)];
  },
  perform: (ctx) => wield.perform(ctx, { type: 'mod', action: 'nh:wield', args: { item: null } }),
};

// ---------------------------------------------------------------------------------------------
// the quiver: Q (#quiver)

/**
 * What the ready offers and the Q menu list: C's item-action menu's Q row (weapons, gems and
 * stones) and ready_ok()'s other suggestion (coins). C's getobj() lets anything be typed (a
 * ring "in quiver pouch"); the port lists only these.
 */
export function readyCandidate(ctx: Ctx, e: Entity): boolean {
  const cls = defOf(ctx, e).class;
  return cls === 'weapon' || cls === 'gem' || cls === 'coin';
}

/** "You now have no ammunition readied." ref: src/wield.c doquiver_core() `newquiver == &hands_obj` */
function readyNothing(ctx: Ctx): number {
  if (uquiver(ctx)) {
    ctx.emit({ type: 'msg', key: 'ready.now_none' });
    setuqwep(ctx, null);
  } else ctx.emit({ type: 'msg', key: 'ready.already_none' });
  return 0;
}

/**
 * doquiver_core()'s `quivering:`: the stack goes into the quiver and is shown ("q - 20 arrows (in
 * quiver)."). Readying takes no time, unless it emptied her hands ("You are now empty handed.")
 * or ended two-weapon combat. ref: src/wield.c doquiver_core()
 */
function quivering(ctx: Ctx, obj: Entity, wasUwep: boolean, wasTwoweap: boolean): number {
  setuqwep(ctx, obj.id);
  prinv(ctx, obj);
  if (wasUwep) {
    ctx.emit({ type: 'msg', key: 'ready.now_empty', params: { how: { key: handsKey(ctx) } } });
    return NORMAL_SPEED;
  }
  if (wasTwoweap && !uTwoweap(ctx.state)) {
    ctx.emit({ type: 'msg', key: 'twoweap.are_no_longer' });
    return NORMAL_SPEED;
  }
  return 0;
}

/** Whether a split question can be asked about `obj` (C's `quan > 1 && inv_cnt(FALSE) < invlet_basic && splittable()`). */
const canSplit = (ctx: Ctx, obj: Entity): boolean =>
  (obj.c.item?.quantity ?? 1) > 1 &&
  invCount(ctx, ctx.state.playerId) < INVLET_BASIC &&
  splittable(ctx, obj);

/**
 * Readies `obj`: the quivered stack is "already readied"; worn things cannot be; the wielded
 * weapon and the alternate one ask first (splitting off all but one, or all of them), the
 * questions answered by `handler` (`nh:ready`, or `nh:fire` for dofire()'s "fire" verb, which
 * goes on to fire) through readyAnswer(). Without C's getobj() count, a part of another stack
 * cannot be readied. ref: src/wield.c doquiver_core()
 */
export function readyItem(ctx: Ctx, obj: Entity, handler: DefId = 'nh:ready'): number {
  const it = obj.c.item;
  if (!it) return 0;
  if (isQuiver(ctx.state, obj)) {
    ctx.emit({ type: 'msg', key: 'ready.already' });
    return 0;
  }
  if (it.equipped !== null && it.equipped !== 'weapon') {
    // "You cannot {ready|fire} that!"
    ctx.emit({ type: 'msg', key: handler === 'nh:ready' ? 'ready.cannot' : 'dofire.cannot' });
    return 0;
  }
  const item = xnameOf(ctx.state, ctx.defs, obj);
  const pl = it.quantity !== 1 ? 'pl' : 'one';
  if (it.equipped === 'weapon') {
    const weldRes = !bknownOf(ctx.state, ctx.defs, obj);
    if (welded(ctx, obj)) {
      weldMsg(ctx, obj);
      return weldRes ? NORMAL_SPEED : 0;
    }
    // offer to split stack if wielding more than 1
    if (canSplit(ctx, obj))
      askYnq(ctx, 'ready-split', 'ready.wielding_split', handler, obj, {
        n: it.quantity,
        item,
        m: it.quantity - 1,
      });
    else askYnq(ctx, 'ready-all', `ready.wielding_${pl}`, handler, obj);
    return 0;
  }
  if (swapWep(ctx)?.id === obj.id) {
    const two = uTwoweap(ctx.state);
    if (canSplit(ctx, obj))
      askYnq(ctx, 'ready-split', two ? 'ready.dual_split' : 'ready.alt_split', handler, obj, {
        n: it.quantity,
        item,
        m: it.quantity - 1,
      });
    else askYnq(ctx, 'ready-all', `ready.${two ? 'second' : 'alt'}_${pl}`, handler, obj);
    return 0;
  }
  return quivering(ctx, obj, false, false);
}

/** The answers to readyItem()'s questions about the wielded or alternate weapon. */
export function readyAnswer(
  ctx: Ctx,
  value: Json,
  step: string,
  obj: Entity,
  handler: DefId = 'nh:ready',
): number {
  const it = obj.c.item;
  if (!it) return 0;
  const wasTwoweap = uTwoweap(ctx.state);
  const isUwep = it.equipped === 'weapon';
  if (!isUwep && swapWep(ctx)?.id !== obj.id) return 0; // it changed slots meanwhile
  if (step.endsWith('_split')) {
    if (value === null) return 0; // 'q'
    // leave 1 (alt-)wielded, split rest off and put into quiver
    if (value === true)
      return quivering(ctx, finishSplitting(ctx, obj, it.quantity - 1), false, wasTwoweap);
    askYnq(ctx, 'ready-all', 'ready.all_instead', handler, obj);
    return 0;
  }
  if (value !== true) {
    const how = isUwep ? 'wielded' : uTwoweap(ctx.state) ? 'wielded' : 'secondary';
    ctx.emit({
      type: 'msg',
      key: `ready.remain_${how}${it.quantity !== 1 ? '_pl' : ''}`,
      params: { whose: shkYour(ctx, obj, true), item: xnameOf(ctx.state, ctx.defs, obj) },
    });
    return 0;
  }
  if (isUwep) {
    // quivering main weapon, so no longer wielding it (setuwep(NULL) ends two-weapon combat)
    it.equipped = null;
    setTwoweap(ctx, null);
    return quivering(ctx, obj, true, wasTwoweap);
  }
  // quivering alternate weapon, so no more uswapwep (setuswapwep(NULL) ends two-weapon combat)
  setSwapWep(ctx, null);
  return quivering(ctx, obj, false, wasTwoweap);
}

/**
 * Q (#quiver): "Ready" on a weapon, gem or coin stack (not the quivered one), and on herself
 * "Ready (quiver)" asking what to ready, with "no ammunition" to empty the quiver. Readying is
 * a convenience: no time unless it unwields a weapon. Not checked: cantwield() and friends ("the
 * quiver isn't in your hands"). ref: src/wield.c dowieldquiver(), doquiver_core(), ready_ok()
 */
const ready: ActionDef = {
  id: 'nh:ready',
  labelKey: 'action.nh:ready',
  handles: 'mod',
  offer(ctx, target) {
    const inv = inventoryOf(ctx.state, ctx.state.playerId);
    if (target.kind === 'self')
      return inv.some((e) => readyCandidate(ctx, e)) || uquiver(ctx)
        ? selfOffer('nh:ready', 'action.nh:ready')
        : [];
    if (target.kind !== 'item') return [];
    const e = heroItem(ctx, target.id);
    if (!e || !readyCandidate(ctx, e) || isQuiver(ctx.state, e)) return [];
    return [itemOffer('nh:ready', e.id, 'action.nh:ready.item')];
  },
  perform(ctx, action) {
    const arg = itemArg(action);
    if (arg === null) return readyNothing(ctx);
    if (arg === undefined) {
      const inv = inventoryOf(ctx.state, ctx.state.playerId);
      if (inv.length === 0) {
        ctx.emit({ type: 'msg', key: 'ready.nothing' });
        return 0;
      }
      const options: PromptOption[] = inv
        .filter((e) => readyCandidate(ctx, e))
        .map((e) => invOption(ctx, e));
      // '-': "will empty quiver slot if chosen" (ready_ok(NULL) suggests it only with a quiver)
      if (uquiver(ctx)) options.unshift({ value: '-', key: 'ready.option.none', letter: '-' });
      ctx.ask(
        { id: 'ready', kind: 'menu', key: 'ready.what', options, cancellable: true },
        'nh:ready',
        { step: 'pick' },
      );
      return 0;
    }
    const obj = heroItem(ctx, arg);
    return obj ? readyItem(ctx, obj) : 0;
  },
  answer(ctx, value, data) {
    const d = data as { step?: unknown; item?: unknown } | null;
    if (d?.step === 'pick') {
      if (value === '-') return readyNothing(ctx);
      const obj = heroItem(ctx, value);
      return obj ? readyItem(ctx, obj) : 0; // cancelled
    }
    const obj = heroItem(ctx, d?.item);
    return obj && typeof d?.step === 'string' ? readyAnswer(ctx, value, d.step, obj) : 0;
  },
};

/** "Un-ready" on the quivered stack: Q then '-' (C's item-action menu row). */
const unready: ActionDef = {
  id: 'nh:unready',
  labelKey: 'action.nh:unready',
  handles: 'mod',
  offer(ctx, target) {
    if (target.kind !== 'item') return [];
    const e = heroItem(ctx, target.id);
    return e && isQuiver(ctx.state, e)
      ? [itemOffer('nh:unready', e.id, 'action.nh:unready', null)]
      : [];
  },
  perform: (ctx) => readyNothing(ctx),
};

// ---------------------------------------------------------------------------------------------
// wear / take off

const finishDressing: Msg = { key: 'wear.finish' };

/** Armor slots by name for messages. ref: src/do_wear.c c_cloak etc. */
const SLOT_NOUN: Record<ArmorSlot, string> = {
  body: 'suit',
  cloak: 'cloak',
  shirt: 'shirt',
  helm: 'helm',
  gloves: 'gloves',
  boots: 'boots',
  shield: 'shield',
};

/** True for the armor slots, as opposed to weapon and accessory slots. */
const isArmorSlot = (slot: EquipSlot): slot is ArmorSlot => Object.hasOwn(SLOT_NOUN, slot);

/**
 * Whether the armor can be put on; says why not when `noisy`. A polymorphed form without hands
 * or very small can't wear any; one that can't wear body armor (cantweararm()) can't put on a
 * suit, shirt or cloak (a small form still a cloak, a form WrappingAllowed() a mummy wrapping);
 * horns keep a hard helmet off, a slithy form or a centaur boots, a bear trap, the floor, lava or
 * the buried ball boots. ref: src/do_wear.c canwearobj(); slippery fingers keep gloves off.
 */
function canWear(ctx: Ctx, obj: Entity, noisy: boolean): boolean {
  const it = obj.c.item;
  const odef = defOf(ctx, obj);
  const armor = odef.armor;
  if (!it || !armor) return false;
  const say = (key: string, params?: Record<string, Msg | string | number>): false => {
    if (noisy) ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });
    return false;
  };
  const form = heroForm(ctx);
  if (form && (verysmall(form) || nohands(form))) return say('wear.cant_form');
  const which =
    armor.slot === 'cloak' || armor.slot === 'shirt' || armor.slot === 'body' ? armor.slot : null;
  if (
    form &&
    which &&
    cantweararm(form) &&
    // same exception for cloaks as used in m_dowear()
    (which !== 'cloak' ||
      (obj.def !== 'nh:mummy_wrapping' ? form.size !== 'small' : !wrappingAllowed(form))) &&
    !(form.id === 'nh:hobbit' && obj.def === 'nh:elven_mithril_coat') // racial_exception()
  )
    return say('wear.wont_fit', { what: { key: `kind.${SLOT_NOUN[which]}` } });
  if (it.equipped !== null) return say('wear.already_that');
  const uwep = wielded(ctx);
  const uwepDef = uwep ? defOf(ctx, uwep) : null;
  const weldedBi =
    uwep !== null && uwep.c.item?.buc === 'cursed' && uwepDef?.weapon?.bimanual === true;
  const weldedUwep = uwep !== null && uwep.c.item?.buc === 'cursed';
  const wk = (): Msg => (uwepDef ? weaponKind(uwepDef) : { key: 'kind.weapon' });
  const slot = armor.slot;
  if (weldedBi && (slot === 'body' || slot === 'shirt')) {
    if (noisy && uwep) welded(ctx, uwep);
    return say('wear.while_holding', { kind: wk() });
  }
  const suit = wornIn(ctx, 'body');
  const cloak = wornIn(ctx, 'cloak');
  const shirt = wornIn(ctx, 'shirt');
  switch (slot) {
    case 'helm':
      if (wornIn(ctx, 'helm')) return say('wear.already.helm');
      // (flimsy exception matches polyself handling)
      if (form && hasHorns(form) && !isFlimsy(odef))
        return say(numHorns(form) === 1 ? 'wear.horn' : 'wear.horns', {
          helm: { key: hardHelmet(odef) ? 'polyarm.helm' : 'polyarm.hat' },
        });
      return true;
    case 'shield':
      if (wornIn(ctx, 'shield')) return say('wear.already.shield');
      if (uwepDef?.weapon?.bimanual) return say('wear.shield_two_handed', { kind: wk() });
      if (uTwoweap(ctx.state)) return say('twoweap.wear_shield');
      return true;
    case 'boots':
      if (wornIn(ctx, 'boots')) return say('wear.already.boots');
      if (form && slithy(form)) return say('wear.no_feet');
      // break_armor() pushes boots off for centaurs, so don't let dowear() put them back on
      if (form?.glyph.ch === 'C') return say('wear.hooves');
      {
        const ut = utrap(ctx);
        if (ut?.type === 'beartrap') return say('wear.foot_trapped');
        if (ut?.type === 'infloor' || ut?.type === 'lava') {
          const p = hero(ctx).c.pos;
          const level = p ? ctx.state.levels[p.level] : undefined;
          return say('wear.feet_stuck', {
            surface: p && level ? surfaceKey(ctx, level, p.x, p.y) : '@surface.floor',
          });
        }
        if (ut?.type === 'buriedball') return say('ball.wear_boots');
      }
      return true;
    case 'gloves':
      if (wornIn(ctx, 'gloves')) return say('wear.already.gloves');
      if (weldedUwep) {
        if (noisy && uwep) welded(ctx, uwep);
        return say('wear.gloves_weapon', { kind: wk() });
      }
      // prevent slippery bare fingers from transferring to gloved fingers
      if (isGlib(ctx.state))
        return say('glib.cant_wear_gloves', {
          fingers: fingersOrGloves(ctx, false),
          gloves: glovesSimpleName(ctx, obj),
        });
      return true;
    case 'shirt':
      if (suit || cloak || shirt) {
        if (shirt) return say('wear.already.shirt');
        return say('wear.over', { what: { key: suit && !cloak ? 'kind.armor' : 'kind.cloak' } });
      }
      return true;
    case 'cloak':
      return cloak ? say('wear.already.cloak') : true;
    case 'body':
      if (cloak) return say('wear.armor_over_cloak');
      if (suit) return say('wear.already.suit');
      return true;
  }
}

const wear: ActionDef = {
  id: 'nh:wear',
  labelKey: 'action.nh:wear',
  handles: 'mod',
  offer(ctx, target) {
    if (target.kind !== 'item') return [];
    const e = heroItem(ctx, target.id);
    return e && defOf(ctx, e).armor && canWear(ctx, e, false)
      ? [itemOffer('nh:wear', e.id, 'action.nh:wear')]
      : [];
  },
  // ref: src/do_wear.c dowear() -> accessory_or_armor_on(): the armor counts at once (a
  // simplification: NetHack applies it when the delay ends), then the hero is busy for oc_delay turns.
  perform(ctx, action) {
    const obj = heroItem(ctx, itemArg(action));
    const it = obj?.c.item;
    if (!obj || !it) return 0;
    const def = defOf(ctx, obj);
    if (!def.armor) {
      ctx.emit({ type: 'msg', key: 'wear.cant' });
      return 0;
    }
    if (!canWear(ctx, obj, true)) return 0;
    // m24: the helm of opposite alignment in the Quest (ref: accessory_or_armor_on())
    if (obj.def === 'nh:helm_of_opposite_alignment' && inQuest(ctx.state)) {
      ctx.emit({
        type: 'msg',
        key:
          ualignCur(ctx.state) === ualignBase(ctx.state)
            ? 'wear.helm_quest_avoid'
            : 'wear.helm_quest_shame', // converted
      });
      setU(ctx, { ublessed: 0 }); // lose your god's protection
      discover(ctx, obj.def);
      return NORMAL_SPEED;
    }
    // costs a turn even though it didn't get worn
    if (!retouchObject(ctx, obj, false)) return NORMAL_SPEED;
    it.equipped = def.armor.slot;
    it.known.spe = true; // Armor_on() etc.: "+/- evident because of status line AC"
    armorOn(ctx, obj);
    if (def.delay > 0) {
      return NORMAL_SPEED + nomul(ctx, def.delay, 'helpless.dressing', finishDressing);
    }
    ctx.emit({ type: 'msg', key: 'wear.now', params: { item: xnameOf(ctx.state, ctx.defs, obj) } });
    return NORMAL_SPEED;
  },
};

/** Whether `obj` is worn armor that can be reached (not under another layer). ref: equip_ok() */
function takeoffOk(ctx: Ctx, obj: Entity): boolean {
  const slot = obj.c.item?.equipped;
  if (!slot || !isArmorSlot(slot)) return false;
  if (slot === 'body' && wornIn(ctx, 'cloak')) return false;
  if (slot === 'shirt' && (wornIn(ctx, 'cloak') || wornIn(ctx, 'body'))) return false;
  return true;
}

/** "You can't.  It is cursed." ref: src/do_wear.c cursed() */
function cursedWorn(ctx: Ctx, obj: Entity): boolean {
  const it = obj.c.item;
  if (!it || it.buc !== 'cursed') return false;
  const slot = it.equipped;
  const pl = slot === 'boots' || slot === 'gloves' || it.quantity > 1;
  ctx.emit({ type: 'msg', key: pl ? 'takeoff.cursed_pl' : 'takeoff.cursed' });
  it.known.buc = true;
  return true;
}

const takeoff: ActionDef = {
  id: 'nh:takeoff',
  labelKey: 'action.nh:takeoff',
  handles: 'mod',
  offer(ctx, target) {
    if (target.kind !== 'item') return [];
    const e = heroItem(ctx, target.id);
    return e && takeoffOk(ctx, e) ? [itemOffer('nh:takeoff', e.id, 'action.nh:takeoff')] : [];
  },
  // ref: src/do_wear.c dotakeoff() -> armor_or_accessory_off(), select_off(), armoroff()
  perform(ctx, action) {
    const obj = heroItem(ctx, itemArg(action));
    const it = obj?.c.item;
    if (!obj || !it) return 0;
    const slot = it.equipped;
    if (!slot || !isArmorSlot(slot)) {
      ctx.emit({ type: 'msg', key: 'takeoff.not_wearing' });
      return 0;
    }
    const cloak = wornIn(ctx, 'cloak');
    const suit = wornIn(ctx, 'body');
    if ((slot === 'body' && cloak) || (slot === 'shirt' && (cloak || suit))) {
      const what = cloak && slot === 'shirt' && suit ? 'cloak_suit' : cloak ? 'cloak' : 'suit';
      ctx.emit({ type: 'msg', key: `takeoff.cant_without.${what}` });
      return 0;
    }
    // select_off() special cases
    const uwep = wielded(ctx);
    const weldedUwep = uwep !== null && uwep.c.item?.buc === 'cursed';
    const wdef = uwep ? defOf(ctx, uwep) : null;
    const kind: Msg = wdef ? weaponKind(wdef) : { key: 'kind.weapon' };
    if (slot === 'gloves' && weldedUwep && uwep) {
      welded(ctx, uwep);
      ctx.emit({ type: 'msg', key: 'takeoff.gloves_weapon', params: { kind } });
      return 0;
    }
    if (slot === 'gloves' && isGlib(ctx.state)) {
      ctx.emit({
        type: 'msg',
        key: 'glib.cant_take_off',
        params: {
          whose: it.unpaid ? '@towel.the' : '@towel.your', // simplified Shk_Your()
          gloves: glovesSimpleName(ctx, obj),
        },
      });
      return 0;
    }
    if (slot === 'body' || slot === 'shirt') {
      let why: { key: string; entity: Entity } | null = null;
      if (cloak?.c.item?.buc === 'cursed') why = { key: 'takeoff.why.cloak', entity: cloak };
      else if (slot === 'shirt' && suit?.c.item?.buc === 'cursed')
        why = { key: 'takeoff.why.suit', entity: suit };
      else if (weldedUwep && wdef?.weapon?.bimanual && uwep)
        why = { key: 'takeoff.why.weapon', entity: uwep };
      if (why) {
        if (why.entity.c.item) why.entity.c.item.known.buc = true;
        ctx.emit({
          type: 'msg',
          key: 'takeoff.cannot_to',
          params: {
            why: { key: why.key, params: { kind } },
            item: xnameOf(ctx.state, ctx.defs, obj),
          },
        });
        return 0;
      }
    }
    if (cursedWorn(ctx, obj)) return 0;
    it.equipped = null;
    armorOff(ctx, obj, slot);
    const delay = defOf(ctx, obj).delay;
    if (delay > 0) {
      return (
        NORMAL_SPEED +
        nomul(ctx, delay, 'helpless.disrobing', {
          key: 'takeoff.finish',
          params: { what: { key: `kind.${SLOT_NOUN[slot]}` } },
        })
      );
    }
    ctx.emit({
      type: 'msg',
      key: 'takeoff.were_wearing',
      params: { item: ctx.defs.itemName(ctx.state, obj) },
    });
    return NORMAL_SPEED;
  },
};

// ---------------------------------------------------------------------------------------------
// discoveries

/** The order classes are listed in. ref: src/invent.c def_inv_order */
const DISCO_ORDER = [
  'amulet',
  'weapon',
  'armor',
  'food',
  'scroll',
  'spellbook',
  'potion',
  'ring',
  'wand',
  'tool',
  'gem',
] as const;

/** Classes whose called-but-unknown types read "potion called X (bubbly)". ref: obj_typename() */
const GENERIC_CALLED: readonly string[] = [
  'potion',
  'scroll',
  'spellbook',
  'ring',
  'wand',
  'amulet',
];

/**
 * A discovered or called type's name: "potion of healing (bubbly)", "potion called fizzy
 * (bubbly)", "potion of healing called fizzy (bubbly)", "runed dagger called X".
 * ref: src/objnam.c obj_typename()
 */
function discoTypename(
  ctx: Ctx,
  def: ObjectDef,
  desc: string | undefined,
  un: string | undefined,
): Msg {
  const called = (pre: Msg): Msg =>
    un === undefined ? pre : { key: 'obj.called', params: { pre, name: un } };
  if (isKnown(ctx.state, ctx.defs, def)) {
    const name = called({ key: actualNameKey(ctx.state, def) });
    return desc === undefined
      ? { key: 'disco.entry.bare', params: { name } }
      : { key: 'disco.entry', params: { name, desc: { key: desc } } };
  }
  if (GENERIC_CALLED.includes(def.class))
    return {
      key: 'disco.entry',
      params: {
        name: called({ key: `obj.generic.${def.class}` }),
        desc: { key: desc ?? def.nameKey },
      },
    };
  return { key: 'disco.entry.bare', params: { name: called({ key: desc ?? def.nameKey }) } };
}

/**
 * The type's plain name: its real name when known, else its description ("runed dagger"), an
 * unknown amulet just "amulet"; no name she called it. ref: src/objnam.c simple_typename()
 */
function simpleTypename(ctx: Ctx, def: ObjectDef): Msg {
  if (isKnown(ctx.state, ctx.defs, def)) return { key: actualNameKey(ctx.state, def) };
  if (def.class === 'amulet') return { key: 'obj.generic.amulet' };
  const app = ctx.state.appearances[def.id];
  const desc = app !== undefined ? ctx.defs.appearance(app).nameKey : descNameKey(ctx.state, def);
  return { key: desc ?? actualNameKey(ctx.state, def) };
}

/**
 * The "Artifacts" part of the discoveries, in discovery order: "  Excalibur [lawful long
 * sword]", "non-aligned" for an unaligned one. ref: src/artifact.c disp_artifact_discoveries()
 */
function artifactDiscoveries(ctx: Ctx): Msg[] {
  const out: Msg[] = [];
  for (const id of discoveredArtifacts(ctx.state)) {
    const a = artifactRowOrNull(id);
    if (!a) continue;
    if (out.length === 0) out.push({ key: 'disco.class.artifacts' });
    const al = artiAlign(ctx.state, a);
    out.push({
      key: 'disco.arti.entry',
      params: {
        name: `=${a.name}`,
        align: al === A_NONE ? '@disco.arti.nonaligned' : alignStr(al),
        type: simpleTypename(ctx, ctx.defs.object(a.base)),
      },
    });
  }
  return out;
}

const discoveries: ActionDef = {
  id: 'nh:discoveries',
  labelKey: 'action.nh:discoveries',
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self' ? selfOffer('nh:discoveries', 'action.nh:discoveries') : [],
  // ref: src/o_init.c dodiscovered(): the discovered artifacts first, then identified types that
  // have a description ("name (description)") and types she called something
  // (interesting_to_discover()), listed in object-list order, not discovery order.
  perform(ctx) {
    const items: Msg[] = artifactDiscoveries(ctx);
    const samurai = roleIs(ctx.state, 'samurai');
    const calledNames =
      (ctx.state.modData['nh'] as { called?: Record<string, string> } | undefined)?.called ?? {};
    for (const cls of DISCO_ORDER) {
      let head = false;
      for (const def of ctx.defs.objects) {
        if (def.class !== cls) continue;
        // a Samurai always has her Japanese-named types listed, with the English name in
        // brackets (u_init's knows_object() put them in disco[], all but the magic koto);
        // ref: src/o_init.c interesting_to_discover(), disco_typename()
        const japanese = samurai && JAPANESE_ITEMS.includes(def.id);
        const app = ctx.state.appearances[def.id];
        const desc =
          app !== undefined ? ctx.defs.appearance(app).nameKey : descNameKey(ctx.state, def);
        const un = calledNames[def.id] || undefined;
        const listed =
          (ctx.state.discovered.includes(def.id) && desc !== undefined) || un !== undefined;
        if (!listed && !(japanese && !def.magic)) continue;
        if (!head) {
          items.push({ key: `disco.class.${cls}` });
          head = true;
        }
        const name = { key: actualNameKey(ctx.state, def) };
        items.push(
          !japanese
            ? discoTypename(ctx, def, desc, un)
            : {
                key: desc === undefined ? 'disco.entry.j_bare' : 'disco.entry.j',
                params: { name, real: { key: `${def.nameKey}.j.real` }, desc: { key: desc ?? '' } },
              },
        );
      }
    }
    if (items.length === 0) ctx.emit({ type: 'msg', key: 'disco.none' });
    else ctx.emit({ type: 'list', titleKey: 'disco.title', items });
    return 0;
  },
};

export const ITEM_ACTIONS: readonly ActionDef[] = [
  pickup,
  togglePickup,
  drop,
  dropMany,
  wield,
  unwieldAction,
  swapWeapon,
  ready,
  unready,
  wear,
  takeoff,
  discoveries,
];
