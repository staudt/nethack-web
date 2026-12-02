// A monster's resistance to an element: its own (the kind's mresists, and the intrinsics a dead
// hero passed to the undead she rose as: `modData.nh.mintrinsics`), the artifact it wields,
// the items it wears or wields that confer the resistance, the alchemy smock's pair, and the
// artifacts it carries. A leaf (core, artidef, props' names): the monster attack code, passive
// responses and the artifact attacks share it. ref: src/mondata.c Resists_Elem() for a monster
// (include/monst.h resists_fire() ... resists_ston()); the hero's side is her properties
import {
  inventoryOf,
  type Ctx,
  type Entity,
  type EntityId,
  type GameState,
  type Json,
} from '@nh/core';
import { defended, defends, defendsWhenCarried } from './artidef';
import { isVampshifter } from './chamstate';
import { P } from './props';

/** A kind's resistance name (MonsterDef.resists) with its property and damage type. */
const ELEM: Readonly<Record<string, { prop: string; ad: string }>> = {
  fire: { prop: P.FIRE_RES, ad: 'fire' },
  cold: { prop: P.COLD_RES, ad: 'cold' },
  sleep: { prop: P.SLEEP_RES, ad: 'slee' },
  disint: { prop: P.DISINT_RES, ad: 'disn' },
  elec: { prop: P.SHOCK_RES, ad: 'elec' },
  poison: { prop: P.POISON_RES, ad: 'drst' },
  acid: { prop: P.ACID_RES, ad: 'acid' },
  ston: { prop: P.STONE_RES, ad: 'ston' },
};

/**
 * The monster resists `mr` (a MonsterDef.resists name: 'fire', 'cold', 'sleep', 'disint',
 * 'elec', 'poison', 'acid', 'ston'): its kind does, or the artifact it wields defends against
 * it, or something it wears or wields (W_ARMOR | W_ACCESSORY | W_WEP) confers it, or a worn
 * alchemy smock (poison and acid), or an artifact it carries defends against it.
 * ref: src/mondata.c Resists_Elem() (its mintrinsics: only those of a dead hero, as no monster
 * gains intrinsics from eating here)
 */
export function resists(ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity, mr: string): boolean {
  if (ctx.defs.monster(mon.def).resists.includes(mr)) return true;
  if (mintrinsics(ctx.state, mon.id).includes(mr)) return true;
  const el = ELEM[mr];
  if (!el) return false;
  const inv = inventoryOf(ctx.state, mon.id);
  // check for resistance granted by wielded weapon
  const wep = inv.find((o) => o.c.item?.equipped === 'weapon');
  if (wep?.c.item?.artifact !== undefined && defends(el.ad, wep)) return true;
  // check for resistance granted by worn or carried items
  return inv.some((o) => {
    const slot = o.c.item?.equipped;
    return (
      (!!slot && ctx.defs.object(o.def).prop === el.prop) ||
      // worn apron confers a pair of resistances
      (slot === 'cloak' && o.def === 'nh:alchemy_smock' && (mr === 'poison' || mr === 'acid')) ||
      (o.c.item?.artifact !== undefined && defendsWhenCarried(el.ad, o))
    );
  });
}

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The monster's own resistances beyond its kind's (mintrinsics), as resistance names. */
export function mintrinsics(state: Readonly<GameState>, id: EntityId): readonly string[] {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['mintrinsics'] : undefined;
  const v = isObj(t) ? t[String(id)] : undefined;
  return Array.isArray(v) ? (v as string[]) : [];
}

/** Resistance names by the hero's property that confers each (FIRE_RES .. STONE_RES). */
const BY_PROP: readonly (readonly [string, string])[] = Object.entries(ELEM).map(
  ([mr, el]) => [el.prop, mr] as const,
);

/**
 * The hero's intrinsic resistances (FIRE_RES .. STONE_RES, not from items) become the monster's:
 * the undead she rises as. ref: src/mondata.c give_u_to_m_resistances(), include/prop.h
 * res_to_mr()
 */
export function giveUToMResistances(ctx: Pick<Ctx, 'state'>, hero: Entity, monId: EntityId): void {
  const have = new Set(mintrinsics(ctx.state, monId));
  for (const [prop, mr] of BY_PROP) if (hero.c.props?.[prop]?.intrinsic === true) have.add(mr);
  if (have.size === 0) return;
  let nh = ctx.state.modData['nh'];
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  let t = nh['mintrinsics'];
  if (!isObj(t)) {
    t = {};
    nh['mintrinsics'] = t;
  }
  t[String(monId)] = [...have].sort();
}

/**
 * Whether a monster resists level drain: undead, demons, were creatures, Death and vampire
 * shapeshifters, or one protected against it (defended(): a wielded Excalibur or Stormbringer,
 * black dragon scales). ref: src/mondata.c resists_drli() (the hero's side is exper.ts
 * resistsDrliHero())
 */
export function resistsDrli(ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity): boolean {
  const def = ctx.defs.monster(mon.def);
  const flags = def.flags;
  if (
    flags.includes('undead') ||
    flags.includes('demon') ||
    flags.includes('were') ||
    def.id === 'nh:death' ||
    isVampshifter(ctx, mon)
  )
    return true;
  return defended(ctx, mon.id, 'drli');
}
