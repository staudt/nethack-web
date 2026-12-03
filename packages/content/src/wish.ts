// Wishing: making the wished-for object and handing it to the hero.
// ref: src/zap.c makewish(), src/objnam.c readobjnam() (the creation half), src/invent.c
// hold_another_object(). The parse is objnam_read.ts readobjnam().
import { NOVEL, lookupNovel, novelIdx, setNovelIdx } from './noveltitle';
import { SLIME_MOLD, currentFruit } from './fruit';
import { OPT, optBool, pickupBurden } from './opt';
import { ammoAndLauncher, isMissile, setuqwep, uquiver } from './quiver';
import { swapWep } from './wield';
import { bumpConduct } from './conduct';
import { GUARDIAN_GENUS } from './questtab';
import { AMULET_OF_YENDOR, BELL_OF_OPENING, uHave } from './uhave';
import { EGG, canBeHatched, deadSpecies, setEggCorpsenm } from './eggstate';
import { POT_OIL, setDiluted } from './dilute';
import { beginBurn } from './light';
import { TIN, setTinVariety } from './tins';
import { setBoxTrapped } from './btrapstate';
import { isPoisonable, setPoisoned } from './poisonstate';
import { setGreased } from './greasestate';
import {
  contents,
  getLevel,
  getPlayer,
  inventoryOf,
  isPlainFloor,
  type ActionDef,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type ModApi,
  type Msg,
} from '@nh/core';
import { onameObj } from './artiname';
import { touchArtifact } from './artitouch';
import { upolyd } from './upoly';
import { artifactName, nartifactExist, questArtifactId, uncreateArtifact } from './artistate';
import { gemLedger, gemProb, rndClass } from './gem';
import { encumberMsg, prinv } from './itemactions';
import { addToInventory, invCount, isCandle, placeOnFloor, splitStack } from './items';
import { luckOf, setU, uState } from './luck';
import {
  erosionMatters,
  isCorrodeable,
  isCrackable,
  isDamageable,
  isFlammable,
  isRottable,
  isRustprone,
  isWeaponOrWeptool,
} from './material';
import { messagesEn } from './messages.en';
import { mkobj, mksobjCorpse, mksobjFull } from './mkobj';
import { xnameOf } from './objnam';
import { CHARGED_RINGS } from './objects';
import { WRPSYM, mungspaces, readobjnam, wishNames, type WishSpec } from './objnam_read';
import { nearCapacity } from './stats';
import { STATUE, setHistoric } from './statuestate';
import { counterWere, isWere } from './werestate';
import { TRAP, canFallThru, isHole, maketrap } from './trap';
import { isFurnitureId, terrainIdAt } from './terrain';
import { P, heroHas } from './props';
import { singleLevelBranch } from './levelflags';
import { ZOMBIFY_MON } from './zombify';
import { setObjGender } from './gender';
import { globOf, globOwt, isGlob, setGlobOwt } from './globstate';

/** ref: include/hack.h MAXWISHTRY */
export const MAXWISHTRY = 5;
/** ref: include/global.h BUFSZ: getlin() reads at most BUFSZ - 1 characters */
export const WISH_MAXLEN = 255;
/** ref: include/hack.h invlet_basic */
const INVLET_BASIC = 52;

/** The wish in progress, carried by the prompt. */
export interface WishData {
  tries: number;
  /** Wizard mode: no limits on count, enchantment, BUC or gold. */
  wizard: boolean;
}

/** Options of mkWished(): `wizard` lifts the limits of a normal wish (readobjnam's `wizard`). */
export interface WishOpts {
  wizard: boolean;
}

/**
 * Makes the object a spec describes and returns its id (detached: the caller places it).
 * ref: src/objnam.c readobjnam() from `any:` on: the type among the candidates
 * (rnd_otyp_by_namedesc()'s pick), mksobj(otyp, TRUE, FALSE) or mkobj(oclass, FALSE), then the
 * count, enchantment, corpse type, BUC, erosion, recharge count and lock state asked for.
 * Without `wizard`, a normal wish's limits apply (count, enchantment, Luck, 5000 gold).
 * A name is given with oname() (an artifact's canonical capitalisation on its own type; an
 * artifact or an artifact name is one object); her quest artifact, or an artifact with chance
 * (n - 2)/n when n artifacts exist with it, is refused outside wizard mode: it stops existing,
 * "For a moment, you feel something in your hands, but it disappears!", and null is returned
 * (the wish is spent). "poisoned" poisons a poisonable weapon (Luck >= 0) or makes food old.
 * "greased" greases it; a novel named for a Discworld title gets that title (lookup_novel()).
 * Not ported: partly eaten food.
 */
export function mkWished(ctx: Ctx, spec: WishSpec, opts: WishOpts): EntityId | null {
  const { wizard } = opts;
  const luck = luckOf(ctx.state);
  const what = spec.what;
  // readobjnam_preparse() draws a towel's wetness as it reads the word: "wet" 3..5, "moist" 1..2
  const wetness =
    spec.wetness === 'wet' ? 3 + ctx.rng.rn2(3) : spec.wetness === 'moist' ? ctx.rng.rnd(2) : 0;
  if (what.kind === 'gold') {
    let cnt = spec.cnt;
    if (cnt > 5000 && !wizard) cnt = 5000;
    else if (cnt < 1) cnt = 1;
    return mksobjFull(ctx, ctx.defs.object('nh:gold_piece'), { init: false, quantity: cnt });
  }

  let typ: DefId | null = null;
  let oclass = what.kind === 'class' ? what.cls : null;
  if (what.kind === 'type') typ = what.type;
  else if (what.kind === 'types') {
    // ref: rnd_otyp_by_namedesc(): prob = rn2(maxprob), then walk the candidates; oc_prob of
    // the real gems is setgemprobs()'s for the hero's level
    const ledger = gemLedger(ctx.state, ctx.state.currentLevel);
    const w = (id: DefId): number => gemProb(ctx.defs.object(id), ledger) + what.xtra;
    const maxprob = what.types.reduce((a, id) => a + w(id), 0);
    let prob = ctx.rng.rn2(maxprob);
    let k = 0;
    for (; k < what.types.length - 1; k++) if ((prob -= w(what.types[k] as DefId)) < 0) break;
    typ = what.types[k] ?? null;
  } else if (what.kind === 'random') oclass = WRPSYM[ctx.rng.rn2(WRPSYM.length)] ?? 'weapon';
  // handle some objects that are only allowed in wizard mode
  if (typ === AMULET_OF_YENDOR && !wizard) typ = 'nh:fake_amulet_of_yendor';
  if (typ === 'nh:candelabrum_of_invocation' && !wizard)
    typ = rndClass(ctx.rng, ctx.defs, ['nh:tallow_candle', 'nh:wax_candle'], 0);
  if (typ === BELL_OF_OPENING && !wizard) typ = 'nh:bell';
  if (typ === 'nh:book_of_the_dead' && !wizard) typ = 'nh:spellbook_of_blank_paper';
  if (typ === MAGIC_LAMP && !wizard) typ = 'nh:oil_lamp';
  // if asking for the corpse of a monster which leaves behind a glob, give the glob instead of
  // rejecting the monster type to create a random corpse
  let specMon = spec.mon;
  if (typ === 'nh:corpse' && specMon !== null && globOf(specMon) !== null) {
    typ = globOf(specMon);
    specMon = null; // not used for globs
  }

  // create the object, then fine-tune it
  let id: EntityId | null;
  if (typ !== null) {
    const def = ctx.defs.object(typ);
    id =
      def.id === 'nh:corpse'
        ? mksobjCorpse(ctx, def, { artif: false })
        : mksobjFull(ctx, def, { artif: false });
  } else {
    id = mkobj(ctx, oclass ?? 'weapon', { artif: false });
  }
  if (id === null) return null; // a class with no objects (see DEVIATIONS.md)
  const e = ctx.state.entities[String(id)];
  const it = e?.c.item;
  if (!e || !it) return null;
  const def = ctx.defs.object(e.def);

  let cnt = spec.cnt;
  if (isGlob(def.id)) {
    // for globs, the weight comes from the size asked for, then times the count: asking for 2
    // globs or 2 small globs makes 1 small glob weighing 40 instead of 20; 5 medium globs might
    // make 1 very large glob weighing 600. Size 2 is the weight of 6 fresh globs, 3 of 16, 4 of 26
    it.quantity = 1; // always 1 for globs
    let owt = globOwt(ctx.state, e, def.weight);
    if (spec.gsize > 1) owt += (5 + (spec.gsize - 2) * 10) * owt;
    // the overall weight limit limits the shrink-away time (C asks a wizard "Override glob
    // weight limit?"; the port has no prompt there and keeps the limit)
    if (cnt > 1) {
      let rn1cnt = ctx.rng.rn2(5) + 2; // rn1(5, 2): 2..6
      if (rn1cnt > 6 - spec.gsize) rn1cnt = 6 - spec.gsize;
      if (cnt > rn1cnt) cnt = rn1cnt;
      owt *= cnt;
    }
    setGlobOwt(ctx, id, owt);
    cnt = 0;
  }
  // the count: unrestricted in wizard mode for mergeable objects
  if (cnt > 0 && def.merge) {
    // the WEAPON_CLASS test excludes gems and gray stones (sling ammo too)
    const missileOrAmmo =
      def.weapon?.role === 'missile' || (def.class === 'weapon' && def.weapon?.role === 'ammo');
    if (
      wizard ||
      cnt < ctx.rng.rnd(6) ||
      (cnt <= 20 && (def.id === 'nh:rock' || def.id === 'nh:flint_stone' || missileOrAmmo))
    )
      it.quantity = cnt;
  }

  // a burning lamp, candle or potion of oil
  if (
    spec.islit &&
    (def.id === 'nh:oil_lamp' ||
      def.id === MAGIC_LAMP ||
      def.id === 'nh:brass_lantern' ||
      isCandle(def.id) ||
      def.id === POT_OIL)
  )
    beginBurn(ctx, e);

  // the enchantment or charges
  let spe = spec.spe;
  let spesgn = spec.spesgn;
  if (spesgn === 0) {
    spe = it.spe; // not specified: keep the random one
  } else if (wizard) {
    // no restrictions except SPE_LIM
  } else if (
    def.class === 'armor' ||
    isWeaponOrWeptool(def) ||
    (def.class === 'ring' && CHARGED_RINGS.has(def.id))
  ) {
    if (spe > ctx.rng.rnd(5) && spe > it.spe) spe = 0;
    if (spe > 2 && luck < 0) spesgn = -1;
  } else {
    // crystal ball cancels like a wand, to (n:-1)
    if (def.class === 'wand' || def.id === 'nh:crystal_ball') {
      if (spe > 1 && spesgn === -1) spe = 1;
    } else if (spe > 0 && spesgn === -1) spe = 0;
    if (spe > it.spe) spe = it.spe;
  }
  if (spesgn === -1) spe = -spe;
  // corpses and statues keep spe for their gender (and historic flag); boxes and keys use it
  // for nothing settable; a tin is not spinach unless asked, a towel as wet as asked
  if (def.id === TIN) {
    it.spe = 0; // default: not spinach
    if (spec.contents === 'empty') delete it.corpseOf;
    else if (spec.contents === 'spinach') {
      delete it.corpseOf;
      it.spe = 1; // spinach after all
    }
  } else if (def.id === TOWEL) {
    if (wetness) it.spe = wetness;
  } else if (def.id === SLIME_MOLD) {
    // the fruit wished for by name, else the current fruit (d.ftype)
    it.spe = spec.ftype ?? currentFruit(ctx.state);
  } else if (
    !['nh:corpse', STATUE, 'nh:figurine', 'nh:chest', 'nh:large_box', 'nh:skeleton_key'].includes(
      def.id,
    )
  )
    it.spe = spe;
  // a statue's, figurine's or corpse's gender: a neuter kind's none, the one asked for unless
  // the kind forbids it, else the kind's own or a random one (`rn2(2)`: male when nonzero); none
  // without a monster
  if (def.id === STATUE || def.id === 'nh:figurine' || def.id === 'nh:corpse') {
    const pm = specMon !== null && ctx.defs.isMonster(specMon) ? ctx.defs.monster(specMon) : null;
    const male = pm?.flags.includes('male') === true;
    const female = pm?.flags.includes('female') === true;
    let g: 0 | 1 | 2 =
      !pm || pm.flags.includes('neuter')
        ? 2
        : spec.mgend === 'female' && !male
          ? 1
          : spec.mgend === 'male' && !female
            ? 0
            : 2;
    if (pm && !pm.flags.includes('neuter') && g === 2)
      g = male ? 0 : female ? 1 : ctx.rng.rn2(2) ? 0 : 1;
    setObjGender(ctx, id, g);
  }
  // a historic statue
  if (spec.historic && def.id === STATUE) setHistoric(ctx, id, true);

  // the corpse or statue type
  if (specMon !== null && ctx.defs.isMonster(specMon)) {
    let mon = ctx.defs.monster(specMon);
    // werecreatures in beast form are all flagged no-corpse so for corpses and statues, switch
    // to their corresponding human form
    const human = counterWere(mon.id);
    if (
      def.id !== 'nh:figurine' &&
      isWere(mon) &&
      mon.genFlags.includes('nocorpse') &&
      human &&
      ctx.defs.isMonster(human)
    )
      mon = ctx.defs.monster(human);
    if (def.id === TIN) {
      if (deadSpecies(ctx.state, ctx.defs, mon.id, false))
        delete it.corpseOf; // it's empty
      else if (
        (!mon.genFlags.includes('uniq') || wizard) &&
        !mon.genFlags.includes('nocorpse') &&
        mon.nutrition !== 0
      )
        it.corpseOf = mon.id;
    } else if (def.id === 'nh:corpse') {
      // a quest guardian's corpse is its role's player monster's (genus(mntmp, 1))
      if ((!mon.genFlags.includes('uniq') || wizard) && !mon.genFlags.includes('nocorpse'))
        it.corpseOf = (mon.sound === 'guardian' ? GUARDIAN_GENUS[mon.id] : undefined) ?? mon.id;
      // "zombifying": `if (d.zombify && zombie_form(&mons[d.mntmp]))` starts the timer for any
      // kind (zombie_form()'s NON_PM is -1, true), so another kind's corpse rots when it fires
      if (spec.zombify) ctx.schedule(10 + ctx.rng.rn2(5), ZOMBIFY_MON, { id }); // rn1(5, 10)
    } else if (def.id === EGG) {
      // ref: readobjnam() EGG: can_be_hatched(); set_corpsenm() also sets the hatch timer
      setEggCorpsenm(ctx, id, canBeHatched(ctx, mon.id));
    } else if (def.id === 'nh:figurine') {
      // not a unique, nor a human unless a werecreature (no mail daemon exists)
      if (!mon.genFlags.includes('uniq') && (!mon.flags.includes('human') || isWere(mon)))
        it.corpseOf = mon.id;
    } else if (def.id === STATUE) {
      it.corpseOf = mon.id;
      // no spellbook in a statue of a very small monster
      if (mon.size === 'tiny') for (const o of contents(ctx.state, id)) ctx.remove(o.id);
    }
  }

  // BUC: setting the fields directly is safe
  if (spec.iscursed) it.buc = 'cursed';
  else if (spec.uncursed) it.buc = luck < 0 && !wizard ? 'cursed' : 'uncursed';
  else if (spec.blessed) it.buc = luck >= 0 || wizard ? 'blessed' : 'cursed';
  else if (spesgn < 0) it.buc = 'cursed';

  // erosion: a wished-for item is not eroded unless asked for
  if (erosionMatters(def)) {
    let e1 = 0;
    let e2 = 0;
    if (spec.eroded && (isFlammable(def) || isRustprone(def) || isCrackable(def)))
      e1 = Math.min(spec.eroded, 3);
    if (spec.eroded2 && (isCorrodeable(def) || isRottable(def))) e2 = Math.min(spec.eroded2, 3);
    if (e1 || e2) it.erosion = { e1: e1 as 0 | 1 | 2 | 3, e2: e2 as 0 | 1 | 2 | 3 };
    else delete it.erosion;
    if (spec.erodeproof && isDamageable(def)) {
      if (luck >= 0 || wizard) it.erodeproof = true;
      else delete it.erodeproof;
    }
  }

  // the recharge count of a wand
  if (def.class === 'wand') {
    if (spec.rechrg > 0) it.recharged = spec.rechrg;
    else delete it.recharged;
  }

  // set poisoned: a poisonable weapon only with Luck >= 0 (else not even the mksobj() roll's
  // poison); food is tainted by making it as old as possible
  if (spec.poisoned) {
    if (isPoisonable(def)) setPoisoned(ctx, id, luck >= 0);
    else if (def.class === 'food') it.age = 1;
  }

  if (spec.greased) setGreased(ctx, id, true);

  // the lock state of a box
  if (def.container?.box) {
    if (spec.locked) {
      it.locked = true;
      delete it.broken;
    } else if (spec.unlocked) {
      delete it.locked;
      delete it.broken;
    } else if (spec.broken) {
      delete it.locked;
      it.broken = true;
    }
    // "trapped" / "untrapped" (not tknown)
    if (spec.trapped) setBoxTrapped(ctx, id, spec.trapped === 1);
  }
  // empty for containers rather than for tins
  if (spec.contents === 'empty') {
    if (def.id === 'nh:bag_of_tricks' || def.id === HORN_OF_PLENTY) {
      if (it.spe > 0) it.spe = 0;
    } else for (const o of contents(ctx.state, id)) ctx.remove(o.id);
  }
  if (spec.diluted && def.class === 'potion') setDiluted(it, def.id !== 'nh:potion_of_water');
  // set tin variety
  if (def.id === TIN && spec.tvariety !== null && (ctx.rng.rn2(4) || wizard))
    setTinVariety(ctx.rng, ctx.defs, it, spec.tvariety);

  if (spec.name !== null) {
    // an artifact name might need capitalization fixing
    const a = artifactName(spec.name, true);
    const aname = a !== null && a.base === def.id ? a.name : null;
    let name = aname ?? spec.name;
    // 3.6 tribute - fix up novel
    if (def.id === NOVEL) {
      const novel = lookupNovel(name, novelIdx(ctx.state, id));
      if (novel) {
        name = novel.title;
        setNovelIdx(ctx, id, novel.idx);
      }
    }
    // makewish()'s artifact_origin(otmp, ONAME_WISH | ONAME_KNOW_ARTI) folded in
    onameObj(ctx, e, name, 'wish', true);
    // name==aname => wished for artifact (otmp->oartifact => got it)
    if (it.artifact !== undefined || aname !== null) {
      it.quantity = 1;
      bumpConduct(ctx, 'wisharti'); // KMH, conduct (even when the artifact is then denied)
    }
  }

  // more wishing abuse: don't allow wishing for certain artifacts, and make them pay; charge
  // them for the wish anyway!
  if (
    (it.artifact === questArtifactId(ctx.state) ||
      (it.artifact !== undefined && ctx.rng.rn2(nartifactExist(ctx.state)) > 1)) &&
    !wizard
  ) {
    uncreateArtifact(ctx, e);
    ctx.remove(id);
    ctx.emit({ type: 'msg', key: 'wish.artifact_disappears' });
    return null; // readobjnam()'s &hands_obj
  }
  return id;
}

const MAGIC_LAMP = 'nh:magic_lamp';
const TOWEL = 'nh:towel';
const HORN_OF_PLENTY = 'nh:horn_of_plenty';

/**
 * Puts a new object into the hero's inventory, or drops it at her feet with `dropMsg` when it
 * would take her past her encumbrance limit (her current one, pickup_burden or `minBurden`, whichever
 * is more: hold_potion() raises the limit to her burden before the potion left her pack)
 * or past 52 letters; `holdMsg` prefixes the inventory line ("You steal: "). Returns the
 * inventory stack, or null when it was dropped.
 * A fumbling hero drops it. ref: src/invent.c hold_another_object() (no artifacts, cockatrice
 * corpses or loadstones; the hero always reaches the floor)
 */
export function holdAnotherObject(
  ctx: Ctx,
  id: EntityId,
  dropMsg: Msg | null,
  holdMsg: Msg | null = null,
  minBurden = 0,
): EntityId | null {
  const obj = ctx.state.entities[String(id)];
  const oquan = obj?.c.item?.quantity ?? 1;
  const hero = ctx.state.playerId;
  if (obj?.c.item?.artifact !== undefined) {
    // in case touching this object turns out to be fatal
    const pos = getPlayer(ctx.state).c.pos;
    if (pos) placeOnFloor(ctx, id, pos.level, pos.x, pos.y);
    const wasUpolyd = upolyd(ctx.state);
    // it refuses to be held (and stays on the floor)
    if (!touchArtifact(ctx, obj, hero) || ctx.state.gameOver) return null;
    if (wasUpolyd && !upolyd(ctx.state)) {
      // lose your grip if you revert your form
      if (dropMsg) ctx.emit({ type: 'msg', ...dropMsg });
      return null;
    }
    // (addToInventory() below takes it up from the floor again)
  }
  if (heroHas(ctx.state, P.FUMBLING)) {
    // a fumbling hero drops it at once (goto drop_it)
    if (dropMsg) ctx.emit({ type: 'msg', ...dropMsg });
    const pos = getPlayer(ctx.state).c.pos;
    if (pos) placeOnFloor(ctx, id, pos.level, pos.x, pos.y);
    return null;
  }
  const prev = Math.max(nearCapacity(ctx.state, ctx.defs, hero), pickupBurden(ctx), minBurden);
  const stack = addToInventory(ctx, hero, id);
  const st = ctx.state.entities[String(stack)];
  if (!st?.c.item) return null;
  if (invCount(ctx, hero) > INVLET_BASIC || nearCapacity(ctx.state, ctx.defs, hero) > prev) {
    // undo any merge which took place
    const drop = st.c.item.quantity > oquan ? splitStack(ctx, stack, oquan) : stack;
    if (dropMsg) ctx.emit({ type: 'msg', ...dropMsg });
    const pos = getPlayer(ctx.state).c.pos;
    if (pos) placeOnFloor(ctx, drop, pos.level, pos.x, pos.y);
    return null;
  }
  // autoquiver: a missile, or ammo for the wielded or alternate launcher, fills an empty quiver
  // (ref: hold_another_object() `flags.autoquiver && !uquiver && !obj->owornmask`)
  if (
    optBool(ctx, OPT.autoquiver) &&
    !uquiver(ctx) &&
    st.c.item.equipped === null &&
    swapWep(ctx)?.id !== st.id
  ) {
    const odef = ctx.defs.object(st.def);
    const launcher = (e: Entity | null): boolean =>
      e !== null && ammoAndLauncher(odef, ctx.defs.object(e.def));
    const uw = inventoryOf(ctx.state, hero).find((o) => o.c.item?.equipped === 'weapon') ?? null;
    if (isMissile(odef) || launcher(uw) || launcher(swapWep(ctx))) setuqwep(ctx, st.id);
  }
  prinv(ctx, st, oquan, holdMsg);
  encumberMsg(ctx);
  return stack;
}

/** "Oops!  The 2 daggers drop to the floor!" ref: makewish() oops_msg, aobjnam(otmp, "drop") */
function oopsMsg(ctx: Ctx, id: EntityId): Msg {
  const e = ctx.state.entities[String(id)];
  if (!e) return { key: 'wish.oops', params: { item: '' } };
  const n = e.c.item?.quantity ?? 1;
  const name = xnameOf(ctx.state, ctx.defs, e);
  const item: Msg = {
    key: 'wish.aobjnam',
    params: { count: n !== 1 ? { key: 'obj.count', params: { n } } : '', name },
  };
  return { key: n !== 1 ? 'wish.oops.plural' : 'wish.oops', params: { item } };
}

/** Asks "For what do you wish?"; the answer comes to `action`'s answer(), see answerWish(). */
export function askWish(ctx: Ctx, action: DefId, data: WishData): void {
  ctx.ask(
    { id: 'wish', kind: 'text', key: 'wish.prompt', maxLength: WISH_MAXLEN },
    action,
    data as unknown as Json,
  );
}

/**
 * Wizard mode: a wish whose words start with a trap's name ("teleportation trap", "level
 * teleporter", "pit"...) makes that trap at the hero's feet, unseen and not set off: "A
 * teleportation trap.", "A magic portal to nowhere." ("Creation of a pit failed." on stairs,
 * furniture or a doorway, and for a level teleporter on Fort Ludios); a hole or
 * trap door where one cannot fall through is a falling rock trap. True when a trap name matched.
 * ref: src/objnam.c wizterrainwish() (the trap part; the wizard mod's terrainwish.ts has the
 * terrain), src/trap.c maketrap() (no trap on furniture)
 */
function wizTrapWish(ctx: Ctx, buf: string): boolean {
  const bp = buf.toLowerCase().replace(/^(an?|the) /, ''); // readobjnam_preparse()
  for (const t of ctx.defs.traps) {
    const tname = messagesEn[t.nameKey];
    if (tname === undefined || !bp.startsWith(tname.toLowerCase())) continue;
    const p = getPlayer(ctx.state).c.pos;
    if (!p) return true;
    const level = getLevel(ctx.state, p.level);
    // found it; avoid stupid mistakes
    const kind = isHole(t.id) && !canFallThru(ctx.state, level) ? TRAP.rock : t.id;
    if (
      isPlainFloor(ctx.defs, level, p.x, p.y) &&
      !isFurnitureId(ctx.defs, terrainIdAt(level, p.x, p.y)) &&
      // maketrap(): no level teleporter in a branch of one level (Fort Ludios)
      !(kind === TRAP.levelTele && singleLevelBranch(level))
    ) {
      maketrap(ctx, p.level, p.x, p.y, kind);
      // a wished-for magic portal leads nowhere (no destination): "A magic portal to nowhere."
      const key = kind === TRAP.portal ? 'wish.wiz_portal' : 'wish.wiz_trap';
      ctx.emit({ type: 'msg', key, params: { trap: `@${kind}` } });
    } else ctx.emit({ type: 'msg', key: 'wish.wiz_trap_failed', params: { trap: `@${kind}` } });
    return true;
  }
  return false;
}

/**
 * Wizard mode's terrain wish: true when `buf` named terrain (made, or refused with a message).
 * ref: src/objnam.c wizterrainwish()
 */
export type TerrainWish = (ctx: Ctx, buf: string) => boolean;

/**
 * The answer to the wish prompt. ref: src/zap.c makewish(): an unknown name says so and asks
 * again, up to MAXWISHTRY times, then "That's enough tries!" and a random object; "nothing"
 * declines; an empty answer or Escape is a random object (readobjnam("") goes to `any:`).
 * The object is held (or dropped: "Oops!"), and the prayer timeout grows by rn1(100, 50).
 * In wizard mode a name that is no object may be a trap, then (`terrain`) terrain.
 * No "help" (wishcmdassist) and no wish history.
 */
export function answerWish(
  ctx: Ctx,
  action: DefId,
  value: Json,
  data: WishData,
  terrain?: TerrainWish,
): void {
  const buf = typeof value === 'string' ? mungspaces(value) : '';
  const names = wishNames(ctx.state, ctx.defs, messagesEn);
  let spec = readobjnam(buf, names, { wizard: data.wizard === true });
  // wizard mode: "trapped land mine", "bear trap trap" (readobjnam()'s `goto wiztrap`)
  if (spec !== null && spec !== 'nothing' && spec.what.kind === 'wiztrap') {
    wizTrapWish(ctx, spec.what.trap);
    return;
  }
  // wizard mode: traps, after the objects (so "bear trap" is still the object)
  if (spec === null && data.wizard && wizTrapWish(ctx, buf)) return;
  if (spec === null && data.wizard && terrain?.(ctx, buf)) return;
  if (spec === null) {
    ctx.emit({ type: 'msg', key: 'wish.nothing_fitting' });
    if (data.tries + 1 < MAXWISHTRY) {
      askWish(ctx, action, { ...data, tries: data.tries + 1 });
      return;
    }
    ctx.emit({ type: 'msg', key: 'wish.enough_tries' });
    spec = readobjnam('', names);
  }
  if (spec === 'nothing' || spec === null) return;
  const id = mkWished(ctx, spec, { wizard: data.wizard });
  if (id === null) return;
  bumpConduct(ctx, 'wishes'); // KMH, conduct
  holdAnotherObject(ctx, id, oopsMsg(ctx, id));
  // the gods take notice
  setU(ctx, { ublesscnt: uState(ctx.state).ublesscnt + ctx.rng.rn2(100) + 50 });
}

/** The handler of the Amulet's wish prompt. */
export const AMULET_WISH_ID: DefId = 'nh:amulet_wish';

/**
 * "The Amulet is bestowing a wish upon you!": the first time she has the real Amulet, after the
 * action that gave it to her (C's once-per-input block; here the afterAction point, so an
 * Amulet picked from a menu grants it after her next action). The wish is an ordinary one.
 * ref: src/allmain.c moveloop_core() `u.uevent.amulet_wish`
 */
function amuletWish(ctx: Ctx): void {
  if (ctx.state.gameOver || ctx.state.pendingPrompt) return;
  if (uState(ctx.state).amuletWish || !uHave(ctx.state, 'amulet')) return;
  setU(ctx, { amuletWish: true });
  ctx.emit({ type: 'msg', key: 'wish.amulet_bestows' });
  askWish(ctx, AMULET_WISH_ID, { tries: 0, wizard: false });
}

const amuletWishAction: ActionDef = {
  id: AMULET_WISH_ID,
  labelKey: 'wish.prompt',
  handles: 'mod',
  offer: () => [],
  perform: () => 0,
  answer(ctx, value, data) {
    answerWish(ctx, AMULET_WISH_ID, value, data as unknown as WishData);
    return 0; // the wish takes no time of its own
  },
};

/** The Amulet's wish. */
export function registerAmuletWish(api: ModApi): void {
  api.defineAction(amuletWishAction);
  api.on('afterAction', (ctx) => amuletWish(ctx));
}
