// What happens to the world when a monster dies by the hero's hand, and the amulet of life saving
// that can stop it. ref: src/mon.c xkilled(), mondead(), m_detach() (shkgone()),
// lifesaved_monster(), mlifesaver(), set_mon_min_mhpmax()
//
// A dying monster is removed from the game; one its amulet saved is not, so every caller checks
// the entity afterwards where C checks DEADMONSTER().
import { endBurn } from './burnstate';
import { bumpConduct } from './conduct';
import { restoreWereForm, setMonData } from './werestate';
import { chamOf, isVampshifter, setCham } from './chamstate';
import {
  getLevel,
  getPlayer,
  inventoryOf,
  itemsAt,
  type Ctx,
  type Entity,
  type EntityId,
  type MonsterDef,
  type Msg,
  reindex,
} from '@nh/core';
import { isPool } from './liquid';
import { terrainIdAt } from './terrain';
import { isRider, nonliving } from './mondata';
import { isQuestArtifact, oname } from './artistate';
import { mgivenname } from './mname';
import { isUniqueRelic } from './uhave';
import { completelyburns, completelyrots, completelyrusts } from './golem';
import { canSpotMon, monNam } from './perception';
import { undeadToCorpse, xkilledCorpse, type DeadMon } from './corpses';
import { mtraitsOf, saveMtraits, seducer } from './omonst';
import { eshkOf } from './eshk';
import { questStatus } from './queststate';
import { levelSpecificNocorpse } from './graveyard';
import { engulfingU } from './engulfstate';
import { mksobj, placeOnFloor, removeFromInventory, weight } from './items';
import { mkobj } from './mkobj';
import { forgetMonster, heroSees, minvent, relobj, setMonFlag } from './mongear';
import { forgetMState, isMrevived, unfreezeMonst } from './mstate';
import { monObjGender } from './gender';
import { xkilledPenalties } from './luck';
import { epriOf, pCoaligned } from './epri';
import { emin } from './emin';
import { shkgone } from './shk';
import { setHistoric } from './statuestate';
import { canseemon, monInvisible, unmapInvisible } from './invis';
import { BOULDER } from './boulder';
import { buriedLoc } from './buriedstate';
import { mtrappedInPit } from './trapstate';
import { heroForm } from './upoly';
import { zombieForm, zombieMakerDef } from './zombify';
import { countKill, isGenocided, unmakeBirth } from './vanquished';
import { discover } from './o_init';
import { dismountSteed, isSteed, monPos } from './steedstate';

const AMULET_OF_LIFE_SAVING = 'nh:amulet_of_life_saving';

/** The worn amulet of life saving that will save the monster. ref: src/mon.c mlifesaver() */
export function mlifesaver(ctx: Ctx, mon: Entity): Entity | null {
  if (nonliving(ctx.defs.monster(mon.def)) && !isVampshifter(ctx, mon)) return null;
  const amu = minvent(ctx, mon.id).find((o) => o.c.item?.equipped === 'amulet');
  return amu?.def === AMULET_OF_LIFE_SAVING ? amu : null;
}

type KopReturns = (ctx: Ctx, mon: Entity) => void;
let kopReturnsFn: KopReturns | null = null;

/** kops.ts hands down mondead()'s "Dead Kops may come back." (it sits above this module). */
export function setKopReturns(fn: KopReturns): void {
  kopReturnsFn = fn;
}

/** vamprises(): null when it did not rise, else whether its rising was told (gv.vamp_rise_msg) */
type VampRises = (ctx: Ctx, mon: Entity) => { msg: boolean } | null;
let vampRisesFn: VampRises | null = null;

/** shapeshift.ts hands down vamprises() (it sits above this module). */
export function setVampRises(fn: VampRises): void {
  vampRisesFn = fn;
}

type DeathCloud = (ctx: Ctx, mon: Entity, byHero: boolean) => void;
let deathCloudFn: DeathCloud | null = null;

/**
 * gascloud.ts hands down mondead()'s steam vortex cloud (it sits above this module).
 * ref: src/mon.c mondead()
 */
export function setDeathCloud(fn: DeathCloud): void {
  deathCloudFn = fn;
}

type QuestDeath = (ctx: Ctx, mon: Entity) => void;
let questDeathFn: QuestDeath | null = null;

/**
 * quest.ts hands down mondead()'s quest part (the leader's death by entity, m_detach()'s
 * nemdead() and leaddead()); it sits above this module.
 */
export function setQuestDeath(fn: QuestDeath): void {
  questDeathFn = fn;
}

/**
 * mondead(): "vampire in bat/fog/wolf form reverts to vampire instead of dying" (true: it rose;
 * the caller stops, as for life saving).
 */
const vampRises = (ctx: Ctx, mon: Entity): { msg: boolean } | null =>
  isVampshifter(ctx, mon) && vampRisesFn !== null ? vampRisesFn(ctx, mon) : null;

/**
 * mondead(): "restore chameleon, lycanthropes to true form at death": a shapeshifter becomes its
 * own kind (and is no longer one), a lycanthrope in beast form its human form.
 */
function restoreTrueForm(ctx: Ctx, mon: Entity): void {
  const cham = chamOf(ctx, mon.id);
  if (cham !== null) {
    if (ctx.defs.isMonster(cham)) setMonData(mon, ctx.defs.monster(cham));
    setCham(ctx, mon.id, null);
  } else restoreWereForm(ctx, mon);
}

/** The kind a monster dies as (its true form, see restoreTrueForm()), for its corpse. */
function trueFormDef(ctx: Ctx, mon: Entity): MonsterDef {
  const cham = chamOf(ctx, mon.id);
  return ctx.defs.monster(cham !== null && ctx.defs.isMonster(cham) ? cham : mon.def);
}

type WaryDog = (ctx: Ctx, mon: Entity, wasDead: boolean) => void;
let waryDogFn: WaryDog | null = null;

/** dog.ts hands down wary_dog() (it sits above this module). */
export function setWaryDog(fn: WaryDog): void {
  waryDogFn = fn;
}

/** wary_dog(mtmp, was_dead) (revive.ts, statue.ts: a pet back from its traits). */
export function waryDog(ctx: Ctx, mon: Entity, wasDead: boolean): void {
  waryDogFn?.(ctx, mon, wasDead);
}

/**
 * The dying monster's amulet of life saving saves it: where the hero sees its square "But
 * wait...", "The hill orc's medallion begins to glow!" (the amulet learned), "The hill orc
 * looks much better!" ("reconstitutes!" for an exploding monster) when she sees it, "The
 * medallion crumbles to dust!". The amulet is used up (another may be put on next move), the
 * monster can move again, a pet turns wary (wary_dog()), and its hit points are its maximum, at
 * least `max(m_lev + 1, 10)`. A genocided monster dies anyway ("Unfortunately, the hill orc is
 * still genocided..."). Returns whether it lives. ref: src/mon.c lifesaved_monster()
 */
export function lifesavedMonster(ctx: Ctx, mon: Entity): boolean {
  const lifesave = mlifesaver(ctx, mon);
  if (!lifesave) return false;
  const p = monPos(ctx.state, mon);
  // not canseemon: amulets are on the head, and glowing amulets are always visible
  const seen = p !== undefined && heroSees(ctx, p);
  if (seen) {
    say(ctx, 'lifesave.mon.wait');
    say(ctx, 'lifesave.mon.glow', { mon: monNam(ctx, mon) });
    discover(ctx, AMULET_OF_LIFE_SAVING);
    // amulet is visible, but monster might not be
    if (canseemon(ctx, mon)) {
      const boom = ctx.defs
        .monster(mon.def)
        .attacks.some((a) => a.at === 'explode' || a.at === 'boom');
      say(ctx, boom ? 'lifesave.mon.reconstitutes' : 'lifesave.mon.better', {
        mon: monNam(ctx, mon),
      });
    }
    say(ctx, 'lifesave.mon.crumbles');
  }
  removeFromInventory(ctx, lifesave.id); // m_useup()
  ctx.remove(lifesave.id);
  // equip replacement amulet, if any, on next move
  setMonFlag(ctx, 'gearchk', mon.id, true); // check_gear_next_turn()
  const surviver = !isGenocided(ctx.state, mon.def);
  unfreezeMonst(ctx, mon.id); // mcanmove = 1, mfrozen = 0
  if ((mon.c.monster?.tame ?? 0) > 0) waryDogFn?.(ctx, mon, !surviver);
  const hp = mon.c.hp;
  if (hp) {
    // set_mon_min_mhpmax(mtmp, 10)
    const lev = mon.c.monster?.level ?? 0;
    hp.max = Math.max(hp.max, lev + 1, 10);
    hp.cur = hp.max;
  }
  if (!surviver) {
    // genocided monster can't be life-saved
    if (seen) say(ctx, 'lifesave.mon.still_genocided', { mon: monNam(ctx, mon) });
    if (hp) hp.cur = 0;
    return false;
  }
  return true;
}

/**
 * Whether the corpse carries the monster's traits: a shopkeeper, a pet, a unique monster, a
 * troll or a Rider, her quest leader (in case he was polymorphed), a seducer (its cancellation
 * stays). ref: src/mon.c KEEPTRAITS()
 */
function keepTraits(ctx: Ctx, mon: Entity, def: MonsterDef): boolean {
  return (
    eshkOf(ctx, mon.id) !== null ||
    (mon.c.monster?.tame ?? 0) > 0 ||
    def.genFlags.includes('uniq') ||
    isRider(def) ||
    def.glyph.ch === 'T' || // is_reviver()
    mon.id === questStatus(ctx.state).leaderId ||
    seducer(def)
  );
}

/**
 * What make_corpse() needs of the monster once it is gone (mrevived, canseemon(), its traits
 * when the corpse keeps them: KEEPTRAITS(), or always for a zombie, mummy or vampire, whose
 * mkcorpstat() call passes it). `def` is the kind it dies as (its true form).
 */
function deadMon(ctx: Ctx, mon: Entity, def: MonsterDef): DeadMon {
  const revived = isMrevived(ctx, mon.id);
  // (named only when it can matter: the crumbling horn of a revived unicorn)
  // m32: a typed name is the corpse's (a name kept as a message, a player monster's or a ghost's,
  // has no object form)
  const given = mgivenname(ctx.state, mon.id);
  return {
    revived,
    seen: revived && canseemon(ctx, mon) ? monNam(ctx, mon) : null,
    gender: monObjGender(ctx, mon),
    ...(typeof given === 'string' && given !== '' ? { name: given } : {}),
    ...(keepTraits(ctx, mon, def) || undeadToCorpse(def.id) !== def.id
      ? { traits: mtraitsOf(ctx, mon, def.id) }
      : {}),
  };
}

/**
 * The monster dies and is removed. Its possessions fall where it stood (mondead() ->
 * m_detach() -> relobj(), before anything else is made), then, for a kill by the hero, the
 * 1 in 6 "treasure drop" and the corpse are made on top of them.
 * Neither is made where it cannot lie (not ACCESSIBLE() and not a pool: rock, a wall, lava).
 * ref: src/mon.c xkilled(): `!rn2(6) && !(G_NOCORPSE) && not on the hero && not a Kop` makes
 * mkobj(RANDOM_CLASS, TRUE). Food is deleted unless the monster collects things (M2_COLLECT);
 * small monsters (smaller than MZ_HUMAN) do not leave heavy (owt > 30) or bulky (oc_big =
 * bimanual here) objects, figurines excepted. Then corpse_chance() and make_corpse().
 * Her kill breaks the pacifist conduct, even when the monster is life-saved, unless
 * `noconduct` (XKILL_NOCONDUCT: a monster she made kill itself).
 */
export function monsterDied(
  ctx: Ctx,
  monId: EntityId,
  byHero: boolean,
  stoned = false,
  nocorpse = false,
  noconduct = false,
  thrown = false,
): EntityId | null {
  const e = ctx.state.entities[String(monId)];
  if (!e?.c.monster) return null;
  if (byHero && !noconduct) bumpConduct(ctx, 'killer'); // ref: xkilled(): KMH, conduct
  // ref: xkilled() -> mondead()/monstone(): life saving; unseen, "Maybe not..."
  if (lifesavedMonster(ctx, e)) {
    const lp = monPos(ctx.state, e);
    if (!lp || !heroSees(ctx, lp)) say(ctx, 'lifesave.mon.maybe_not');
    return null;
  }
  // a vampire in another form rises instead ("Maybe not..." unless its rising was seen)
  if (!stoned) {
    const p = monPos(ctx.state, e);
    const rose = vampRises(ctx, e);
    if (rose) {
      if ((!p || !heroSees(ctx, p)) && !rose.msg) say(ctx, 'lifesave.mon.maybe_not');
      return null;
    }
    deathCloudFn?.(ctx, e, byHero); // ref: mondead(): a steam vortex's vapor (not monstone())
  }
  restoreTrueForm(ctx, e); // ref: mondead(): shapeshifters and lycanthropes die in their true form
  const def = ctx.defs.monster(e.def);
  // (the steed, off the map, dies on her square: its mx,my are hers)
  const ep = monPos(ctx.state, e);
  const at = ep ? { ...ep } : undefined;
  const wasinside = engulfingU(ctx, monId);
  const dead = deadMon(ctx, e, def);
  // ref: xkilled(): a monster trapped in a pit: no corpse or treasure "on top" of a boulder that
  // is about to fall in; one carrying a boulder (it falls out into the pit) leaves its corpse
  // buried ("The gnome's corpse ends up buried." when she sees it)
  let buryMsg: string | null = null;
  if (at && mtrappedInPit(ctx, monId)) {
    if (itemsAt(ctx.defs, ctx.state, at.level, at.x, at.y).some((o) => o.def === BOULDER))
      nocorpse = true;
    if (minvent(ctx, monId).some((o) => o.def === BOULDER)) {
      dead.bury = true;
      buryMsg = heroSees(ctx, at) && !monInvisible(ctx, e) ? monNam(ctx, e) : null;
    }
  }
  if (byHero) {
    // ref: xkilled(): punish bad behavior, alignment (with the mtmp->ispriest branch)
    const epri = epriOf(ctx, monId);
    xkilledPenalties(
      ctx,
      e,
      epri ? { shralign: epri.shralign, coaligned: pCoaligned(ctx, epri) } : null,
      emin(ctx.state, monId),
    );
  }
  // ref: xkilled(): `if (gs.stoned) monstone(mtmp)`: a statue holding its things, no corpse
  const statue = stoned && at ? makeStatue(ctx, e, at) : null;
  questDeathFn?.(ctx, e); // ref: mondead(), m_detach() (due_to_death)
  relobj(ctx, monId, at);
  forgetUnseenAt(ctx, at);
  shkgone(ctx, monId); // ref: m_detach()
  countKill(ctx, e.def); // ref: mondead(): mvitals[].died++
  kopReturnsFn?.(ctx, e); // ref: mondead(): S_KOP
  forgetMonster(ctx, monId);
  forgetMState(ctx, monId);
  const steed = isSteed(ctx.state, monId);
  ctx.remove(monId);
  // ref: m_detach(): "hero is thrown from his steed when it dies or gets genocided"
  if (steed) dismountSteed(ctx, 'generic');
  // XKILL_NOCORPSE (system shock): no treasure and no corpse
  if (!byHero || !at || stoned || nocorpse) return statue;
  // LEVEL_SPECIFIC_NOCORPSE: no treasure and no corpse (corpse_chance() asks again)
  if (levelSpecificNocorpse(ctx, def, at.level)) return null;
  // `if (accessible(x, y) || is_pool(x, y))`: nothing is left inside rock, a wall or lava (a
  // wall-walker killed in the wall)
  const lvl = getLevel(ctx.state, at.level);
  const tid = terrainIdAt(lvl, at.x, at.y);
  const td = tid === undefined ? undefined : ctx.defs.terrain(tid);
  const accessible =
    td !== undefined && (td.door !== undefined || (td.passable && td.liquid === undefined));
  if (!accessible && !isPool(ctx, lvl, at.x, at.y)) return null;

  const hero = getPlayer(ctx.state).c.pos;
  const onHero = hero?.level === at.level && hero.x === at.x && hero.y === at.y;
  if (
    ctx.rng.rn2(6) === 0 &&
    !def.genFlags.includes('nocorpse') &&
    !onHero &&
    def.glyph.ch !== 'K'
  ) {
    const id = mkobj(ctx, 'random', { level: at.level });
    const item = id === null ? undefined : ctx.state.entities[String(id)];
    if (id !== null && item) {
      const od = ctx.defs.object(item.def);
      const small = def.size === 'tiny' || def.size === 'small';
      if (od.class === 'food' && !def.flags.includes('collect')) ctx.remove(id);
      else if (
        small &&
        item.def !== 'nh:figurine' &&
        (weight(ctx.defs, item, ctx.state) > 30 || od.weapon?.bimanual === true)
      )
        ctx.remove(id);
      else placeOnFloor(ctx, id, at.level, at.x, at.y);
    }
  }
  // corpse--none if hero was inside the monster
  if (!wasinside) {
    // her zombie form's bare-handed kill (not a missile's or petrification's) rises as a zombie
    const form = heroForm(ctx);
    dead.zombify =
      !thrown &&
      !stoned &&
      !inventoryOf(ctx.state, ctx.state.playerId).some((o) => o.c.item?.equipped === 'weapon') &&
      form !== null &&
      zombieMakerDef(form, false) &&
      zombieForm(ctx, def) !== null;
    const cadaver = xkilledCorpse(ctx, def, at, true, dead);
    if (dead.bury && buryMsg !== null && cadaver !== null && buriedLoc(ctx.state, cadaver))
      say(ctx, 'mon.corpse_buried', { mon: buryMsg });
  }
  return null;
}

/**
 * The statue (or, for a small monster, sometimes a pile of rocks) a monster turning to stone
 * leaves where it stands, with its possessions inside; a boulder it carries falls out. Call it
 * before the monster is removed. Returns the statue's (or the rocks') id.
 * A unique monster's statue is historic; a named monster's keeps its name (m32). ref:
 * src/mon.c monstone() (the object part; no vampires or life saving), src/mkobj.c
 * mkcorpstat(STATUE)
 */
export function makeStatue(
  ctx: Ctx,
  mon: Entity,
  at: { level: string; x: number; y: number },
): EntityId {
  const def = ctx.defs.monster(mon.def);
  if (def.size !== 'tiny' || ctx.rng.rn2(2 + (def.frequency > 2 ? 1 : 0)) === 0) {
    const inside: Entity[] = [];
    // some objects may end up outside the statue
    for (const o of minvent(ctx, mon.id)) {
      if (o.def === 'nh:boulder') placeOnFloor(ctx, o.id, at.level, at.x, at.y);
      else inside.push(o);
    }
    // CORPSTAT_FEMALE or CORPSTAT_MALE from the monster (monstone())
    const statue = mksobj(ctx, ctx.defs.object('nh:statue'), {
      init: false,
      corpseOf: def.id,
      gender: monObjGender(ctx, mon),
    });
    // add_to_container()
    for (const o of inside) {
      const it = o.c.item;
      if (!it) continue;
      removeFromInventory(ctx, o.id);
      // a lit object goes out (m32 step 8: a Mines gnome's candle in a Statuary statue)
      if (it.lit) endBurn(ctx, o, true);
      it.containedIn = statue;
      it.placed = ctx.state.seq++;
      reindex(ctx.state, o);
    }
    // mkcorpstat(STATUE, mdef, ...): "defer statue creation until after inventory removal so
    // that saved monster traits won't retain any stale item-conferred attributes"
    saveMtraits(ctx, statue, mtraitsOf(ctx, mon));
    // Archeologists should not break unique statues
    if (def.genFlags.includes('uniq')) setHistoric(ctx, statue, true);
    // m32: a named monster's statue keeps its name (`oname(otmp, MGIVENNAME(mdef))`)
    const given = mgivenname(ctx.state, mon.id);
    const st = ctx.state.entities[String(statue)];
    if (typeof given === 'string' && given !== '' && st) oname(ctx, st, given);
    placeOnFloor(ctx, statue, at.level, at.x, at.y);
    return statue;
  }
  return mksobj(ctx, ctx.defs.object('nh:rock'), { at });
}

/**
 * A dying monster's square loses its remembered-unseen `I` (on her level).
 * ref: src/mon.c mondead(), monstone(): `if (glyph_is_invisible(...)) unmap_object(x, y)`
 */
function forgetUnseenAt(ctx: Ctx, at: { level: string; x: number; y: number } | undefined): void {
  if (at && at.level === ctx.state.currentLevel) unmapInvisible(ctx, at.x, at.y);
}

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const ent = (ctx: Ctx, id: EntityId): Entity | undefined => ctx.state.entities[String(id)];

/**
 * The monster dies by another monster's hand (or a monster's missile): "The X is killed!" when
 * the hero sees its square ("... killed by the <by>!" with a cause key), a sad feeling for an unseen pet; its things drop and a corpse may
 * be left (no treasure drop, no experience; none when digested, `how` 'dgst', or a paper or straw
 * golem burnt up, 'fire', or disintegrated by a monster's breath, 'rbre'). A pet golem burnt,
 * rusted or rotted away: "May the paper golem roast in peace." ref: src/mon.c monkilled() ->
 * mondied() (mondead() for AD_DGST and -AD_RBRE)
 */
export function monkilled(
  ctx: Ctx,
  id: EntityId,
  fltxt: boolean,
  by?: string,
  how?: 'dgst' | 'fire' | 'rust' | 'dcay' | 'rbre',
  zombify = false,
): void {
  const mon = ent(ctx, id);
  if (!mon?.c.monster) return;
  const def = ctx.defs.monster(mon.def);
  if (fltxt && canSpotMon(ctx, mon)) {
    const key = nonliving(def) ? 'mhitm.is_destroyed' : 'mhitm.is_killed';
    // "%s is %s%s%s!": " by the <fltxt>" when the caller names the cause
    say(ctx, by ? `${key}_by` : key, { mon: monNam(ctx, mon), ...(by ? { by } : {}) });
  } else if ((mon.c.monster.tame ?? 0) > 0) say(ctx, 'mhitm.sad_feeling');
  const tame = (mon.c.monster.tame ?? 0) > 0;
  const name = tame ? monNam(ctx, mon) : '';
  // no corpse if digested or flammable golem burnt up (gd.disintegested)
  if (how === 'dgst' || how === 'rbre' || (how === 'fire' && completelyburns(mon.def)))
    mondead(ctx, id);
  else mondied(ctx, id, zombify);
  if (ent(ctx, id)?.c.monster) return; // life-saved
  // extra message if pet golem is completely destroyed
  const rxt =
    how === 'fire' && completelyburns(mon.def)
      ? 'roast'
      : how === 'rust' && completelyrusts(mon.def)
        ? 'rust'
        : how === 'dcay' && completelyrots(mon.def)
          ? 'rot'
          : null;
  if (tame && rxt) say(ctx, `golem.rest_in_peace.${rxt}`, { mon: name });
}

/**
 * ref: src/mon.c mondied(): mondead() and maybe a corpse (`zombify`: C's `gz.zombify`, a zombie
 * maker's bare-handed kill, rising as a zombie)
 */
export function mondied(ctx: Ctx, id: EntityId, zombify = false): void {
  const mon = ent(ctx, id);
  if (!mon?.c.monster) return;
  restoreWereForm(ctx, mon); // the corpse is the human form's
  const def = trueFormDef(ctx, mon); // (a risen vampshifter leaves none: it lives on)
  const mp = monPos(ctx.state, mon);
  const at = mp ? { ...mp } : undefined;
  const dead = deadMon(ctx, mon, def);
  if (zombify) dead.zombify = true;
  mondead(ctx, id);
  if (ent(ctx, id)?.c.monster) return; // lifesaved
  if (at) xkilledCorpse(ctx, def, at, false, dead);
}

/**
 * The monster dies with no corpse (an exploding light or sphere): its things drop and it is
 * removed, unless its amulet of life saving saves it. ref: src/mon.c mondead() -> m_detach()
 */
export function mondead(ctx: Ctx, id: EntityId): void {
  const mon = ent(ctx, id);
  if (!mon?.c.monster) return;
  if (lifesavedMonster(ctx, mon)) return;
  // vampire in bat/fog/wolf form reverts to vampire instead of dying
  if (vampRises(ctx, mon)) return;
  deathCloudFn?.(ctx, mon, false); // a steam vortex's vapor (called only while monsters move)
  // restore chameleon, lycanthropes to true form at death
  restoreTrueForm(ctx, mon);
  const mp = monPos(ctx.state, mon);
  const at = mp ? { ...mp } : undefined;
  questDeathFn?.(ctx, mon); // ref: mondead(), m_detach() (due_to_death)
  relobj(ctx, id, at, true); // called only while monsters move
  forgetUnseenAt(ctx, at);
  shkgone(ctx, id); // ref: m_detach()
  countKill(ctx, mon.def); // ref: mondead(): mvitals[].died++
  kopReturnsFn?.(ctx, mon); // ref: mondead(): S_KOP
  forgetMonster(ctx, id);
  forgetMState(ctx, id);
  const steed = isSteed(ctx.state, id);
  ctx.remove(id);
  if (steed) dismountSteed(ctx, 'generic'); // ref: m_detach()
}

/**
 * The monster leaves the game for good with everything it carries (no kill is counted): one that
 * escaped the dungeon. Only the Amulet, the invocation tools, a Rider's corpse and her own quest
 * artifact stay behind, dropped where it stood (mdrop_special_objs(); C's rloco() for a monster
 * off the map is not ported: they leave with it). ref: src/mon.c mongone() (discard_minvent(), m_detach()); src/steal.c
 * mdrop_special_objs() (no flooreffects() for them)
 */
export function mongone(ctx: Ctx, id: EntityId): void {
  const mon = ent(ctx, id);
  if (!mon?.c.monster) return;
  const mp = monPos(ctx.state, mon);
  const at = mp ? { ...mp } : undefined;
  mdropSpecialObjs(ctx, id, at);
  for (const o of minvent(ctx, id)) ctx.remove(o.id);
  forgetUnseenAt(ctx, at);
  shkgone(ctx, id);
  forgetMonster(ctx, id);
  forgetMState(ctx, id);
  const steed = isSteed(ctx.state, id);
  ctx.remove(id);
  if (steed) dismountSteed(ctx, 'generic'); // ref: m_detach()
}

/**
 * The Amulet, the invocation tools, a Rider's corpse and her own quest artifact that the monster
 * carries drop at `at` (none off the map: C's rloco() of a migrating monster's is not ported).
 * ref: src/steal.c mdrop_special_objs() (obj_resists(obj, 0, 0) || is_quest_artifact(obj); no
 * flooreffects())
 */
export function mdropSpecialObjs(
  ctx: Ctx,
  id: EntityId,
  at: { level: string; x: number; y: number } | undefined,
): void {
  if (!at) return;
  for (const o of minvent(ctx, id)) {
    const special =
      isUniqueRelic(o.def) ||
      (o.def === 'nh:corpse' && isRider(o.c.item?.corpseOf)) ||
      isQuestArtifact(ctx.state, o);
    if (!special) continue;
    removeFromInventory(ctx, o.id);
    placeOnFloor(ctx, o.id, at.level, at.x, at.y);
  }
}

/**
 * The caller rejects the monster makemon() just made: its birth is undone (one fewer born unless
 * `noCountBirth`, as it was made; a unique is no longer extinct) and it leaves with what it
 * carries. ref: src/makemon.c unmakemon()
 */
export function unmakemon(ctx: Ctx, id: EntityId, noCountBirth = false): void {
  const mon = ent(ctx, id);
  if (!mon?.c.monster) return;
  unmakeBirth(ctx, ctx.defs.monster(mon.def), !noCountBirth);
  mongone(ctx, id);
}
