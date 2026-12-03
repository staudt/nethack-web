// Firing: `f` throws or shoots the quivered stack (the #fire command), with autoquiver and
// fire assist; the per-item "Fire" readies that stack first.
// ref: src/dothrow.c dofire(), autoquiver(), find_launcher(), ok_to_throw(), throw_obj()
import {
  DIR_LIST,
  inventoryOf,
  type ActionDef,
  type Ctx,
  type DefId,
  type Entity,
  type Json,
  type Offer,
  type PlayerAction,
} from '@nh/core';
import { isArt } from './artistate';
import { DIRECTION_OPTIONS, heroItem, okToThrow, throwObj } from './dothrow';
import { getdirImpaired } from './hackmove';
import {
  dowield,
  invOption,
  prinv,
  readyAnswer,
  readyCandidate,
  readyItem,
  swapWeapons,
} from './itemactions';
import { bknownOf } from './items';
import { checkCapacity, heroEntity } from './magic';
import { ammoAndLauncher, isAmmo, isMissile } from './mthrowu';
import { isKnown } from './o_init';
import { OPT, optBool } from './opt';
import { couldPoleMon, usePole, wieldedPole } from './pole';
import { setuqwep, throwingWeapon, uquiver } from './quiver';
import { isPole } from './skills';
import { roleIs } from './urole';
import { swapWep } from './wield';
import { xnameOf } from './objnam';

export const FIRE_ID: DefId = 'nh:fire';

interface FireArgs {
  item?: unknown;
  /**
   * A step fire assist queued (C's cmdq_add_ec()): 'fire' runs dofire() again, 'wield' wields
   * `launcher` and then queues 'fire' (the swap, the wield and the shot each take their move).
   */
  again?: unknown;
  launcher?: unknown;
}

const fireArgs = (action: PlayerAction): FireArgs | undefined =>
  action.type === 'mod' ? (action.args as FireArgs | undefined) : undefined;

/** The prompts' data: the ready menu, readyItem()'s questions, the direction. */
interface FireData {
  step?: unknown;
  item?: unknown;
  /** the quivered stack before readying (the shot goes on only once the quiver changed) */
  prev?: unknown;
  /** time readying already took (dofire()'s `res`): the shot then takes no more */
  paid?: unknown;
}

const uwepOf = (ctx: Ctx): Entity | null =>
  inventoryOf(ctx.state, ctx.state.playerId).find((o) => o.c.item?.equipped === 'weapon') ?? null;

const defOf = (ctx: Ctx, e: Entity) => ctx.defs.object(e.def);

/** ammo_and_launcher(ammo, launcher) on entities (null: no launcher). */
const ammoFor = (ctx: Ctx, ammo: Entity, launcher: Entity | null): boolean =>
  launcher !== null && ammoAndLauncher(defOf(ctx, ammo), defOf(ctx, launcher));

/** Known to be cursed: `cursed && bknown`. */
const knownCursed = (ctx: Ctx, e: Entity): boolean =>
  e.c.item?.buc === 'cursed' && bknownOf(ctx.state, ctx.defs, e);

/** Whether the item is something the per-item "Fire" shoots: ammo with its launcher wielded, or a missile. */
function firable(ctx: Ctx, e: Entity): boolean {
  const def = defOf(ctx, e);
  return isMissile(def) || ammoFor(ctx, e, uwepOf(ctx));
}

/**
 * AutoReturn() for the wielded weapon, with dofire()'s strength check for Mjollnir. Only a
 * Valkyrie's Mjollnir comes back here (no aklys tether or boomerang return; see DEVIATIONS), so
 * only it is thrown from the hand. ref: src/dothrow.c AutoReturn(), dofire()
 */
const throwAndReturn = (ctx: Ctx, uw: Entity | null): boolean =>
  uw !== null &&
  isArt(uw, 'nh:mjollnir') &&
  roleIs(ctx.state, 'valkyrie') &&
  (heroEntity(ctx).c.attributes?.str ?? 10) >= 125; // STR19(25)

/** ref: include/hack.h uslinging(): she wields a sling. */
const uslinging = (ctx: Ctx): boolean => {
  const uw = uwepOf(ctx);
  return uw !== null && defOf(ctx, uw).weapon?.skill === 'sling';
};

/**
 * Fills an empty quiver: ammo for the wielded launcher first, then a missile (or a dagger),
 * then ammo for the alternate launcher, then anything else throwable (rocks, known flint or
 * glass, other ammo, spears...). Worn or wielded things and artifacts are skipped, so are gems
 * other than rocks. The last match of each kind wins, as C's scan. ref: src/dothrow.c
 * autoquiver() (no dknown: the port shows every object's appearance)
 */
export function autoquiver(ctx: Ctx): void {
  if (uquiver(ctx)) return;
  let oammo: Entity | null = null;
  let omissile: Entity | null = null;
  let omisc: Entity | null = null;
  let altammo: Entity | null = null;
  const uw = uwepOf(ctx);
  const sw = swapWep(ctx);
  for (const o of inventoryOf(ctx.state, ctx.state.playerId)) {
    const it = o.c.item;
    const def = defOf(ctx, o);
    if (!it || it.equipped !== null || o.id === sw?.id || it.artifact !== undefined) continue;
    if (
      o.def === 'nh:rock' ||
      // seen rocks or known flint or known glass
      (o.def === 'nh:flint_stone' && isKnown(ctx.state, ctx.defs, def)) ||
      (def.class === 'gem' && def.material === 'glass' && isKnown(ctx.state, ctx.defs, def))
    ) {
      if (uslinging(ctx)) oammo = o;
      else if (ammoFor(ctx, o, sw)) altammo = o;
      else if (!omisc) omisc = o;
    } else if (def.class === 'gem') {
      // skip non-rock gems--they're ammo but player has to select them explicitly
    } else if (isAmmo(def)) {
      if (ammoFor(ctx, o, uw))
        oammo = o; // ammo matched with launcher (bow+arrow, crossbow+bolt)
      else if (ammoFor(ctx, o, sw)) altammo = o;
      else omisc = o; // mismatched ammo (no better than an ordinary weapon)
    } else if (isMissile(def)) {
      omissile = o; // missile (dart, shuriken, etc.)
    } else if (def.class === 'weapon' && throwingWeapon(def)) {
      // ordinary weapon
      if (def.weapon?.skill === 'dagger' && !omissile) omissile = o;
      else if (o.def === 'nh:aklys') continue;
      else omisc = o;
    }
  }
  const pick = oammo ?? omissile ?? altammo ?? omisc;
  if (pick) setuqwep(ctx, pick.id);
}

/**
 * The hero's launcher for `ammo`, skipping known cursed ones: a known blessed or uncursed one,
 * else the first of unknown curse status. ref: src/dothrow.c find_launcher()
 */
export function findLauncher(ctx: Ctx, ammo: Entity): Entity | null {
  let unknown: Entity | null = null;
  for (const o of inventoryOf(ctx.state, ctx.state.playerId)) {
    if (knownCursed(ctx, o)) continue; // known to be cursed, so skip
    if (ammoFor(ctx, ammo, o)) {
      if (bknownOf(ctx.state, ctx.defs, o)) return o; // known-B or known-U
      unknown ??= o; // unknown-BUC; used if no known-BU item found
    }
  }
  return unknown;
}

/** Queues the next move of fire assist (C's cmdq_add_ec(CQ_CANNED, ...)). */
function queue(ctx: Ctx, args: FireArgs): void {
  ctx.state.occupation = {
    action: { type: 'mod', action: FIRE_ID, args: args as Json },
    data: null,
  };
}

/** "In what direction?" for `obj`; `paid` is the time readying already took. */
function askDirection(ctx: Ctx, obj: Entity, paid: number): number {
  ctx.ask(
    { id: 'fire-direction', kind: 'direction', key: 'throw.direction', options: DIRECTION_OPTIONS },
    FIRE_ID,
    { step: 'dir', item: obj.id, paid } satisfies FireData as unknown as Json,
  );
  return paid;
}

/**
 * dofire() once the quiver holds something (`obj`: the quiver, or the returning wielded
 * weapon): fire assist applies a wielded polearm with a target in reach, swaps to the alternate
 * launcher or wields one from the pack (after swapping the wielded weapon away unless
 * pushweapon does that), each a move of its own before the shot is tried again; otherwise asks
 * the direction. `paid`: the time readying took. ref: src/dothrow.c dofire()
 */
function fireObj(ctx: Ctx, obj: Entity, paid: number, skipFireassist: boolean): number {
  const q = uquiver(ctx);
  if (q && isAmmo(defOf(ctx, q)) && optBool(ctx, OPT.fireassist) && !skipFireassist) {
    const uw = uwepOf(ctx);
    if (uw && isPole(defOf(ctx, uw)) && couldPoleMon(ctx)) return usePole(ctx, uw, true);
    // try to find a launcher
    if (!ammoFor(ctx, q, uw)) {
      if (ammoFor(ctx, q, swapWep(ctx))) {
        // swap weapons and retry fire
        const t = swapWeapons(ctx);
        if (t > 0 && ammoFor(ctx, q, uwepOf(ctx))) queue(ctx, { again: 'fire' });
        return t + paid;
      }
      const launcher = findLauncher(ctx, q);
      if (launcher) {
        // wield launcher, retry fire (an `x` first unless pushweapon keeps the old weapon)
        if (uw && !optBool(ctx, OPT.pushweapon)) {
          const t = swapWeapons(ctx);
          if (t > 0) queue(ctx, { again: 'wield', launcher: launcher.id });
          return t + paid;
        }
        return wieldThenFire(ctx, launcher, paid);
      }
    }
  }
  return askDirection(ctx, obj, paid);
}

/** Fire assist's queued `w`: wield the launcher, then the queued `f`. */
function wieldThenFire(ctx: Ctx, launcher: Entity, paid: number): number {
  const t = dowield(ctx, launcher.id);
  if (t > 0 && uwepOf(ctx)?.id === launcher.id && !ctx.state.pendingPrompt)
    queue(ctx, { again: 'fire' });
  return t + paid;
}

/** "What do you want to fire?": doquiver_core("fire")'s prompt, answered by `step: 'pick'`. */
function askWhatToFire(ctx: Ctx): number {
  const inv = inventoryOf(ctx.state, ctx.state.playerId);
  const options = inv.filter((e) => readyCandidate(ctx, e)).map((e) => invOption(ctx, e));
  if (options.length === 0) {
    ctx.emit({ type: 'msg', key: 'ready.nothing' }); // "You have nothing to ready for firing."
    return 0;
  }
  ctx.ask(
    { id: 'fire-what', kind: 'menu', key: 'dofire.what', options, cancellable: true },
    FIRE_ID,
    { step: 'pick' } satisfies FireData as unknown as Json,
  );
  return 0;
}

/**
 * The #fire command: a returning wielded Mjollnir is thrown when the quiver is empty or holds
 * ammo; an empty quiver applies a wielded polearm, or (fire assist) swaps to an alternate
 * polearm, or says "You have no ammunition readied." (with autoquiver on: fills it, "You ready:
 * ..."), then asks what to fire and readies it; then fireObj(). Not ported: the bullwhip
 * (applying a whip is not ported), the count prefix's shot limit. ref: src/dothrow.c dofire()
 */
function dofire(ctx: Ctx): number {
  if (!okToThrow(ctx, true) || checkCapacity(ctx)) return 0;
  let obj = uquiver(ctx);
  const uw = uwepOf(ctx);
  // if wielding a throw-and-return weapon, throw it if quiver is empty or has ammo
  if (throwAndReturn(ctx, uw) && uw && (!obj || isAmmo(defOf(ctx, obj))))
    return fireObj(ctx, uw, 0, true);
  if (!obj) {
    if (!optBool(ctx, OPT.autoquiver)) {
      const sw = swapWep(ctx);
      // if we're wielding a polearm, apply it
      if (uw && isPole(defOf(ctx, uw))) return usePole(ctx, uw, true);
      if (optBool(ctx, OPT.fireassist) && sw && isPole(defOf(ctx, sw)) && !knownCursed(ctx, sw)) {
        // we have a known not-cursed polearm as swap weapon: swap to it and retry
        const t = swapWeapons(ctx);
        if (t > 0 && uwepOf(ctx)?.id === sw.id) queue(ctx, { again: 'fire' });
        return t;
      }
      ctx.emit({ type: 'msg', key: 'dofire.no_ammo' });
    } else {
      // give feedback if quiver has now been filled (shown without its "(in quiver)")
      autoquiver(ctx);
      obj = uquiver(ctx);
      if (obj) {
        setuqwep(ctx, null);
        prinv(ctx, obj, 0, { key: 'dofire.you_ready' });
        setuqwep(ctx, obj.id);
      } else ctx.emit({ type: 'msg', key: 'dofire.nothing_appropriate' });
    }
  }
  // if autoquiver is disabled or has failed, prompt for missile
  if (!obj) return askWhatToFire(ctx);
  return fireObj(ctx, obj, 0, false);
}

/** After readying `obj` for the fire verb: go on with the shot if the quiver changed. */
function afterReady(ctx: Ctx, res: number, prev: number | null): number {
  if (ctx.state.pendingPrompt) return res; // readyItem() asked about the wielded stack
  const q = uquiver(ctx);
  if (!q || q.id === prev) return res; // not readied: nothing is fired
  return fireObj(ctx, q, res, false);
}

/**
 * `nh:fire`. On herself, "Fire" (the quivered stack's name in the label): dofire(), bound to
 * `f`. On an item, "Fire" where the old command offered it, so a phone player never needs the
 * quiver first: ammo whose launcher is wielded, darts and other missiles, and the wielded
 * polearm or lance; it readies that stack (C's "What do you want to fire?" path) and fires it.
 */
const fireAction: ActionDef = {
  id: FIRE_ID,
  labelKey: 'action.nh:fire',
  handles: 'mod',
  offer(ctx, target): Offer[] {
    if (!okToThrow(ctx, false)) return [];
    if (target.kind === 'self') {
      const q = uquiver(ctx);
      if (q)
        return [
          {
            action: { type: 'mod', action: FIRE_ID, args: {} },
            labelKey: 'action.nh:fire_quiver',
            params: { item: xnameOf(ctx.state, ctx.defs, q) },
          },
        ];
      const inv = inventoryOf(ctx.state, ctx.state.playerId);
      return inv.some((e) => readyCandidate(ctx, e))
        ? [{ action: { type: 'mod', action: FIRE_ID, args: {} }, labelKey: 'action.nh:fire' }]
        : [];
    }
    if (target.kind !== 'item') return [];
    const e = heroItem(ctx, target.id);
    // dofire() with nothing quivered: a wielded polearm or lance is applied (use_pole(uwep, TRUE))
    const pole = e !== null && wieldedPole(ctx, e);
    if (!e?.c.item || (!pole && (e.c.item.equipped !== null || !firable(ctx, e)))) return [];
    return [
      {
        action: { type: 'mod', action: FIRE_ID, args: { item: e.id } },
        labelKey: 'action.nh:fire',
      },
    ];
  },
  perform(ctx, action) {
    const args = fireArgs(action);
    if (args?.again === 'wield') {
      const launcher = heroItem(ctx, args.launcher);
      return launcher ? wieldThenFire(ctx, launcher, 0) : 0;
    }
    if (args?.item === undefined) return dofire(ctx);
    const e = heroItem(ctx, args.item);
    if (!e) return 0;
    if (wieldedPole(ctx, e)) return usePole(ctx, e, true);
    if (!okToThrow(ctx, true) || checkCapacity(ctx)) return 0;
    const q = uquiver(ctx);
    if (q?.id === e.id) return fireObj(ctx, e, 0, false);
    return afterReady(ctx, readyItem(ctx, e, FIRE_ID), q?.id ?? null);
  },
  answer(ctx, value: Json, raw: Json) {
    const d = raw as FireData | null;
    if (d?.step === 'pick') {
      const obj = heroItem(ctx, value);
      return obj ? afterReady(ctx, readyItem(ctx, obj, FIRE_ID), null) : 0; // cancelled
    }
    if (d?.step === 'dir') {
      const paid = typeof d.paid === 'number' ? d.paid : 0;
      const e = heroItem(ctx, d.item);
      const dir = DIR_LIST.find((x) => x === value);
      if (!e || !dir) return paid; // cancelled: readying may still have taken time
      const t = throwObj(ctx, e, getdirImpaired(ctx, dir));
      return paid > 0 ? 0 : t; // (res == ECMD_TIME) ? res : altres; `paid` is spent already
    }
    // readyItem()'s questions about the wielded or alternate stack
    const obj = heroItem(ctx, d?.item);
    if (!obj || typeof d?.step !== 'string') return 0;
    const prev = uquiver(ctx)?.id ?? null;
    return afterReady(ctx, readyAnswer(ctx, value, d.step, obj, FIRE_ID), prev);
  },
  // fire assist's queued moves (the swap or wield, then the shot) run as an occupation
  continues: (ctx, act) => {
    const occ = ctx.state.occupation;
    return (
      occ !== null &&
      occ.action !== act &&
      occ.action.type === 'mod' &&
      occ.action.action === FIRE_ID &&
      fireArgs(occ.action)?.again !== undefined
    );
  },
};

export const FIRE_ACTIONS: readonly ActionDef[] = [fireAction];
