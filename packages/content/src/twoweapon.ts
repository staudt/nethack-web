// Two-weapon combat: `#twoweapon` (X), its refusals, and the alternate weapon slipping from her
// left hand. The state is wield.ts's (`modData.nh.twoweap`, uTwoweap(), untwoweapon()); combat.ts
// makes the second blow. Its texts name her left hand whatever her handedness (C's wield.c
// hardcodes "left" there; only doname's "(wielded in left hand)" follows u.uhandedness).
// ref: src/wield.c can_twoweapon(), drop_uswapwep(), dotwoweapon(); include/mondata.h
// could_twoweap(); src/iactions.c itemactions() IA_TWOWEAPON
import {
  NORMAL_SPEED,
  getPlayer,
  type ActionDef,
  type Ctx,
  type Entity,
  type ModApi,
  type MonsterDef,
  type Msg,
  type Offer,
} from '@nh/core';
import { isGlib } from './glib';
import { dropx } from './itemactions';
import { objIsPname, xnameOf } from './objnam';
import { anyQuestArtifact } from './artistate';
import { wornIn } from './props';
import { roleMonId, roleNameKey } from './roletab';
import { heroFemale } from './gender';
import { heroForm } from './upoly';
import { urole } from './urole';
import { setSwapCursed, setTwoweap, swapWep, twoweaponOk, uTwoweap } from './wield';

export const TWOWEAPON_ID = 'nh:twoweapon';

/**
 * Whether a form can fight with two weapons: two or more weapon attacks among its first three.
 * ref: include/mondata.h could_twoweap()
 */
export function couldTwoweap(def: MonsterDef): boolean {
  let n = 0;
  for (let i = 0; i < 3; i++) if (def.attacks[i]?.at === 'weapon') n++;
  return n > 1;
}

/** youmonst.data: her form, or her role's monster (urole.mnum) in her own form. */
function youmonstData(ctx: Ctx): MonsterDef {
  return heroForm(ctx) ?? ctx.defs.monster(roleMonId(urole(ctx.state)));
}

/** could_twoweap(youmonst.data) */
export const heroCouldTwoweap = (ctx: Ctx): boolean => couldTwoweap(youmonstData(ctx));

const uwepOf = (ctx: Ctx): Entity | null => wornIn(ctx.state, ctx.state.playerId, 'weapon');

/**
 * "your dagger", or an identified artifact's name alone ("Sting"; a quest artifact keeps "your").
 * ref: src/objnam.c yname()
 */
export function yname(ctx: Ctx, obj: Entity): Msg {
  const name = xnameOf(ctx.state, ctx.defs, obj);
  return objIsPname(ctx.state, ctx.defs, obj) && !anyQuestArtifact(obj)
    ? name
    : { key: 'twoweap.your', params: { item: name } };
}

const plural = (obj: Entity): boolean => (obj.c.item?.quantity ?? 1) !== 1;

/**
 * Whether she may fight with both weapons, saying why not: her form ("Valkyries aren't able to
 * use two weapons at once." in her own form, else "You can't use two weapons in your current
 * form."), an empty hand ("Your left hand is empty."), a weapon unfit for it (a launcher, ammo,
 * a missile or a non-weapon: "Your bow isn't a suitable primary weapon."), a two-handed one, a
 * shield, an artifact as the second ("Stormbringer resists being held second to another
 * weapon!"); a cursed alternate weapon or slippery fingers drop it (dropUswapwep()).
 * ref: src/wield.c can_twoweapon()
 */
export function canTwoweapon(ctx: Ctx): boolean {
  const uwep = uwepOf(ctx);
  const uswapwep = swapWep(ctx);
  const say = (key: string, params?: Msg['params']): false => {
    ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });
    return false;
  };
  if (!heroCouldTwoweap(ctx)) {
    if (heroForm(ctx)) return say('twoweap.cant_form');
    return say('twoweap.cant_role', {
      role: `@${roleNameKey(urole(ctx.state), heroFemale(ctx.state))}`,
    });
  }
  if (!uwep || !uswapwep) {
    // "your hands are empty" or "your {left|right} hand is empty"
    return say(uwep ? 'twoweap.left_empty' : uswapwep ? 'twoweap.right_empty' : 'twoweap.empty');
  }
  const wdef = ctx.defs.object(uwep.def);
  const sdef = ctx.defs.object(uswapwep.def);
  if (!twoweaponOk(wdef) || !twoweaponOk(sdef)) {
    const otmp = !twoweaponOk(wdef) ? uwep : uswapwep;
    return say(plural(otmp) ? 'twoweap.unsuitable_pl' : 'twoweap.unsuitable', {
      item: yname(ctx, otmp),
      which: otmp === uwep ? '@twoweap.primary' : '@twoweap.secondary',
    });
  }
  if (wdef.weapon?.bimanual || sdef.weapon?.bimanual) {
    const otmp = wdef.weapon?.bimanual ? uwep : uswapwep;
    return say('twoweap.not_one_handed', { item: yname(ctx, otmp) });
  }
  if (wornIn(ctx.state, ctx.state.playerId, 'shield')) return say('twoweap.shield');
  const sit = uswapwep.c.item;
  if (sit?.artifact !== undefined) {
    return say(plural(uswapwep) ? 'twoweap.resists_pl' : 'twoweap.resists', {
      item: yname(ctx, uswapwep),
    });
  }
  // (a cockatrice corpse is never TWOWEAPOK(): cant_wield_corpse() cannot be reached)
  if (isGlib(ctx.state) || sit?.buc === 'cursed') {
    if (!isGlib(ctx.state) && sit) sit.known.buc = true; // set_bknown(uswapwep, 1)
    dropUswapwep(ctx);
    return false;
  }
  return true;
}

/**
 * The alternate weapon falls from her left hand: slippery fingers ("Your dagger slips from your
 * left hand!"), a cursed one she tries to fight with ("Your dagger evades your grasp and drops
 * from your left hand!"), or one cursed while she fights with both ("Your left hand spasms and
 * drops your dagger!"). ref: src/wield.c drop_uswapwep()
 */
export function dropUswapwep(ctx: Ctx): void {
  const obj = swapWep(ctx);
  if (!obj) return;
  const item = yname(ctx, obj);
  const pl = plural(obj) ? '_pl' : '';
  // attempting to two-weapon while Glib, or with a cursed alternate weapon; else it became
  // cursed while she was two-weaponing
  const key =
    obj.c.item?.buc !== 'cursed'
      ? `twoweap.slip${pl}`
      : !uTwoweap(ctx.state)
        ? `twoweap.evade${pl}`
        : 'twoweap.spasms';
  ctx.emit({ type: 'msg', key, params: { item } });
  dropx(ctx, obj);
}

/**
 * The item menu's test (C's MAYBETWOWEAPON(): TWOWEAPOK() and one-handed), so that most refusals
 * are screened out before the offer. ref: src/iactions.c itemactions()
 */
function maybeTwoweapon(ctx: Ctx, obj: Entity | null): boolean {
  if (!obj) return false;
  const def = ctx.defs.object(obj.def);
  return twoweaponOk(def) && !def.weapon?.bimanual;
}

/**
 * Two-weapon combat toggles: off at once ("You switch to your primary weapon.", no time), or on
 * when can_twoweapon() allows ("You begin two-weapon combat."), taking a move only when
 * `rnd(20) > ACURR(A_DEX)`. Offered on herself while it is on, or while her form could and she
 * holds a weapon and an alternate one; and on either weapon in the item menu (iactions.c's
 * filter: no shield, both weapons fit and one-handed). ref: src/wield.c dotwoweapon()
 */
const twoweaponAction: ActionDef = {
  id: TWOWEAPON_ID,
  labelKey: `action.${TWOWEAPON_ID}`,
  handles: 'mod',
  offer(ctx, target) {
    const on = uTwoweap(ctx.state);
    const offer = (args?: { item: number }): Offer[] => [
      {
        action: { type: 'mod', action: TWOWEAPON_ID, ...(args ? { args } : {}) },
        labelKey: `action.${TWOWEAPON_ID}${on ? '.off' : ''}`,
      },
    ];
    if (target.kind === 'self') {
      return on || (heroCouldTwoweap(ctx) && uwepOf(ctx) !== null && swapWep(ctx) !== null)
        ? offer()
        : [];
    }
    if (target.kind !== 'item') return [];
    const uwep = uwepOf(ctx);
    const uswapwep = swapWep(ctx);
    if (target.id !== uwep?.id && target.id !== uswapwep?.id) return [];
    const may =
      on ||
      (heroCouldTwoweap(ctx) &&
        !wornIn(ctx.state, ctx.state.playerId, 'shield') &&
        maybeTwoweapon(ctx, uwep) &&
        maybeTwoweapon(ctx, uswapwep));
    return may ? offer({ item: target.id }) : [];
  },
  perform(ctx) {
    // you can always toggle it off
    if (uTwoweap(ctx.state)) {
      ctx.emit({ type: 'msg', key: 'twoweap.switch_primary' });
      setTwoweap(ctx, null);
      return 0;
    }
    // may we use two weapons?
    if (!canTwoweapon(ctx)) return 0;
    const uwep = uwepOf(ctx);
    if (!uwep) return 0;
    ctx.emit({ type: 'msg', key: 'twoweap.begin' });
    setTwoweap(ctx, uwep.id);
    const dex = getPlayer(ctx.state).c.attributes?.dex ?? 10;
    return ctx.rng.rnd(20) > dex ? NORMAL_SPEED : 0;
  },
};

export function registerTwoweapon(api: ModApi): void {
  api.defineAction(twoweaponAction);
  setSwapCursed(dropUswapwep);
}
