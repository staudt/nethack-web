// Kitchen sinks: quaffing from one, dipping into one, rings dropped down the drain, falling onto
// one while levitating, and the ring that backs up. The kick is dokick.ts's (kick_nondoor()'s
// sink branch); the looted bits are sinkstate.ts's.
// ref: src/fountain.c drinksink(), dipsink(), sink_backs_up(); src/do.c dosinkring(),
// polymorph_sink(), teleport_sink(); src/hack.c dosinkfall()
//
// Module graph: potion.ts and dip.ts offer the sink and call in here, so drinksink() takes the
// quaff of case 4's random potion as an argument; the drop path (itemactions.ts) and the
// levitation checks (levitation.ts) sit below this module and get dosinkring() and dosinkfall()
// at registration (`setSinkRing()`, `setSinkFall()`).
// A ring's line (or a poured potion's) asks her to name its type (trycall.ts). Not ported:
// selftouch() and stop_donning() (no multi-turn donning). The ring the sink keeps 1 time in 5
// lies buried under it (m30).
import { fruitname } from './fruit';
import { isBallOrChain } from './ballstate';
import { deaf } from './deaf';
import { youHear } from './hear';
import {
  cellIndex,
  getLevel,
  getPlayer,
  isVisible,
  itemsAt,
  trapAt,
  type Ctx,
  type Entity,
  type ModApi,
  type Msg,
} from '@nh/core';
import { A_NONE, altarOf, type Aligntyp } from './aligntyp';
import { armorOff } from './dowear';
import { addToBuried } from './buriedstate';
import { engrAt } from './engr';
import { exercise } from './exercise';
import { createGasCloud } from './gascloud';
import { FTN_LOOTED, breaksink, setFountainBits, washHands } from './fountain';
import { makemon } from './generation';
import { fingersOrGloves, isGlib } from './glib';
import { makeGrave } from './grave';
import { hcolor, potionDescr } from './hcolor';
import { gainExperience } from './hero';
import { losehp } from './hp';
import { morehungry, vomit } from './hunger';
import { dropx, setSinkRing } from './itemactions';
import { ringOffQuiet } from './jewelry';
import { setFeatureTerrain } from './levelfeat';
import { inHell } from './levelflags';
import { setSinkFall } from './levitation';
import { useup } from './magic';
import { removeFromInventory } from './items';
import { isWeptool, objResists } from './material';
import { mkobj, mkobjAt } from './mkobj';
import { M_SEEN, monstseesu, monstunseesu } from './musestate';
import { xnameOf } from './objnam';
import { trycall } from './trycall';
import { canSpotMon, monNam, rndmonnam } from './perception';
import { polyself } from './polyself';
import { potionbreathe } from './potionhit';
import {
  P,
  hasFromForm,
  hasIntrinsic,
  hasProp,
  maybeHalfPhys,
  setIntrinsic,
  setInvoked,
  setItimeout,
  wornIn,
} from './props';
import { SINK_LOOT, heroOnSink, setSinkBits, sinkBits } from './sinkstate';
import { T, terrainIdAt } from './terrain';
import { setThroneLooted } from './thronestate';
import { setLevAtWill } from './trapstate';
import { yname } from './twoweapon';
import { heroForm } from './upoly';
import { isGone } from './vanquished';
import { POT_ACID, POT_WATER, waterDamage } from './water';
import { POT_OIL } from './dilute';

export { SINK_LOOT, heroOnSink, setSinkBits, sinkBits };

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

const hero = (ctx: Pick<Ctx, 'state'>): Entity => getPlayer(ctx.state);
const blind = (ctx: Ctx): boolean => hasProp(hero(ctx), P.BLINDED);
const halluc = (ctx: Ctx): boolean => hasProp(hero(ctx), P.HALLUC);

const SEWER_RAT = 'nh:sewer_rat';
const WATER_ELEMENTAL = 'nh:water_elemental';
const MEAT_RING = 'nh:meat_ring';

/**
 * Finds a ring in a sink: "Flupp!  Muddy waste pops up from the drain." ("You hear a sloshing
 * sound." blind); once per sink a random ring comes up with it ("You see a ring shining in its
 * midst."). ref: src/fountain.c sink_backs_up()
 */
export function sinkBacksUp(ctx: Ctx, x: number, y: number): void {
  // "Flupp!  " only when heard (Deaf-aware)
  const hears = !deaf(ctx.state);
  say(
    ctx,
    !blind(ctx)
      ? hears
        ? 'sink.flupp'
        : 'sink.flupp_deaf'
      : hears
        ? 'sink.flupp_blind'
        : 'sink.splashes_face',
  );
  const level = getLevel(ctx.state);
  const bits = sinkBits(ctx.state, level.id, x, y);
  if (!(bits & SINK_LOOT.S_LRING)) {
    // once per sink
    if (!blind(ctx)) say(ctx, 'sink.ring_shining');
    mkobjAt(ctx, 'ring', { level: level.id, x, y });
    exercise(ctx, 'dex', true);
    exercise(ctx, 'wis', true); // a discovery!
    setSinkBits(ctx, level.id, x, y, bits | SINK_LOOT.S_LRING);
  }
}

/** The quaff of drinksink()'s random potion (potion.ts's dopotion() with `fromsink`). */
export type SinkQuaff = (ctx: Ctx, potion: Entity) => void;

/**
 * Quaffs from the sink the hero stands on: one of rn2(20) outcomes (cold, warm or scalding hot
 * water, a sewer rat, a random potion from the faucet, the ring found once, the pipes breaking,
 * a water elemental, experience, sewage, toxic wastes, sounds, a stench). Floating, she is
 * "floating high above the sink". ref: src/fountain.c drinksink()
 */
export function drinksink(ctx: Ctx, quaff: SinkQuaff): void {
  const at = heroOnSink(ctx);
  if (!at) return;
  if (hasProp(hero(ctx), P.LEVITATION)) {
    say(ctx, 'lev.floating_above', { what: '@terrain.sink' }); // floating_above()
    return;
  }
  const level = getLevel(ctx.state);
  const pos = { level: level.id, x: at.x, y: at.y };
  const fate = ctx.rng.rn2(20);
  switch (fate) {
    case 0:
      say(ctx, 'sink.sip_very_cold');
      break;
    case 1:
      say(ctx, 'sink.sip_very_warm');
      break;
    case 2:
      say(ctx, 'sink.sip_scalding');
      if (hasProp(hero(ctx), P.FIRE_RES)) {
        say(ctx, 'sink.quite_tasty');
        monstseesu(ctx, M_SEEN.fire);
      } else {
        losehp(ctx, ctx.rng.rnd(6), '@killer.sink.boiling');
        monstunseesu(ctx, M_SEEN.fire);
      }
      // boiling water burns considered fire damage
      break;
    case 3:
      if (isGone(ctx.state, SEWER_RAT)) say(ctx, 'sink.quite_dirty');
      else {
        const id = makemon(ctx, ctx.defs.monster(SEWER_RAT), pos, { adjacentOk: true });
        const mon = id === null ? undefined : ctx.state.entities[String(id)];
        if (mon) {
          if (blind(ctx) || !canSpotMon(ctx, mon)) say(ctx, 'sink.eek_squirmy');
          else say(ctx, 'sink.eek', { mon: monNam(ctx, mon) });
        }
      }
      break;
    case 4: {
      let id: number | null;
      for (;;) {
        id = mkobj(ctx, 'potion', { artif: false });
        if (id === null) return; // no potion class (never in vanilla)
        if (ctx.state.entities[String(id)]?.def !== POT_WATER) break;
        // reject water and try again
        ctx.remove(id);
      }
      const otmp = ctx.state.entities[String(id)];
      const it = otmp?.c.item;
      if (!otmp || !it) return;
      it.buc = 'uncursed';
      say(ctx, 'sink.liquid_flows', {
        color: blind(ctx) ? { key: 'sink.odd' } : potionDescr(ctx, otmp.def),
      });
      // (observe_object(): objects are always dknown here; the quaff is told whether she saw it)
      it.quantity++; // Avoid panic upon useup()
      quaff(ctx, otmp);
      if (ctx.state.entities[String(otmp.id)]) ctx.remove(otmp.id); // obfree()
      break;
    }
    case 5: {
      const bits = sinkBits(ctx.state, level.id, at.x, at.y);
      if (!(bits & SINK_LOOT.S_LRING)) {
        say(ctx, 'sink.find_ring');
        mkobjAt(ctx, 'ring', pos);
        setSinkBits(ctx, level.id, at.x, at.y, bits | SINK_LOOT.S_LRING);
        exercise(ctx, 'wis', true);
      } else say(ctx, 'sink.dirty_water');
      break;
    }
    case 6:
      breaksink(ctx, at.x, at.y);
      break;
    case 7:
      say(ctx, 'sink.water_moves');
      if (
        isGone(ctx.state, WATER_ELEMENTAL) ||
        makemon(ctx, ctx.defs.monster(WATER_ELEMENTAL), pos, { adjacentOk: true }) === null
      )
        say(ctx, 'sink.quiets_down');
      break;
    case 8:
      say(ctx, 'sink.tastes_awful');
      gainExperience(ctx, ctx.state.playerId, 1); // more_experienced(1, 0), newexplevel()
      break;
    case 9: {
      say(ctx, 'sink.sewage');
      const con = hero(ctx).c.attributes?.con ?? 10;
      morehungry(ctx, ctx.rng.rn2(30 - con) + 11); // rn1(30 - ACURR(A_CON), 11)
      vomit(ctx);
      break;
    }
    case 10:
      say(ctx, 'sink.toxic');
      if (!hasProp(hero(ctx), P.UNCHANGING)) {
        say(ctx, 'sink.metamorphosis');
        polyself(ctx);
      }
      break;
    // more odd messages --JJB
    case 11:
      youHear(ctx, 'sink.clanking');
      break;
    case 12:
      youHear(ctx, 'sink.song');
      break;
    case 13:
      say(ctx, 'sink.stench');
      {
        const u = getPlayer(ctx.state).c.pos;
        if (u) createGasCloud(ctx, u.x, u.y, 1, 4, { byHero: true });
      }
      break;
    default:
      // case 19 falls through to the default unless she hallucinates
      if (fate === 19 && halluc(ctx)) {
        say(ctx, 'sink.hand_oops');
        break;
      }
      say(ctx, `sink.sip_${ctx.rng.rn2(3) ? (ctx.rng.rn2(2) ? 'cold' : 'warm') : 'hot'}`);
  }
}

/** ref: include/display.h defsyms[S_fountain/S_throne/S_altar/S_grave].explanation, an() */
type SinkInto = 'fountain' | 'throne' | 'altar' | 'grave';

/**
 * The sink under her becomes a fountain, a throne, an altar (of a random alignment; in
 * Gehennom 2 times in 3 unaligned) or a grave (or plain floor where a grave cannot go): "The
 * sink transforms into a fountain!" / "The sink vanishes.". A looted sink makes a looted
 * fountain or throne. ref: src/do.c polymorph_sink()
 */
export function polymorphSink(ctx: Ctx): void {
  const at = heroOnSink(ctx);
  if (!at) return;
  const level = getLevel(ctx.state);
  const { x, y } = at;
  const sinklooted = sinkBits(ctx.state, level.id, x, y) !== 0;
  setSinkBits(ctx, level.id, x, y, 0); // levl[][].flags = 0
  let sym: SinkInto | null;
  switch (ctx.rng.rn2(4)) {
    default:
    case 0:
      sym = 'fountain';
      setFeatureTerrain(ctx, level, x, y, T.fountain);
      setFountainBits(ctx, level.id, x, y, sinklooted ? FTN_LOOTED : 0);
      break;
    case 1:
      sym = 'throne';
      setFeatureTerrain(ctx, level, x, y, T.throne);
      setThroneLooted(ctx, level.id, x, y, sinklooted);
      break;
    case 2: {
      sym = 'altar';
      const algn = (ctx.rng.rn2(3) - 1) as Aligntyp; // -1 (A_Cha) or 0 (A_Neu) or +1 (A_Law)
      const none = inHell(ctx.state, level) && ctx.rng.rn2(3) !== 0;
      setFeatureTerrain(ctx, level, x, y, altarOf(none ? A_NONE : algn));
      break;
    }
    case 3:
      setFeatureTerrain(ctx, level, x, y, T.floor);
      sym = makeGrave(ctx, level, x, y, null) ? 'grave' : null;
      break;
  }
  // give message even if blind; we know we're not levitating, so can feel the outcome even if
  // we can't directly see it
  if (sym) say(ctx, 'sink.transforms', { what: `@sink.into.${sym}` });
  else say(ctx, 'sink.vanishes');
}

/**
 * The sink under her moves to a random floor square without a trap or engraving that she
 * cannot see or that is more than 3 squares away (200 tries); its looted state goes with it
 * (as S_LPUDDING, as C's `looted = alreadylooted ? 1 : 0`). True when it moved.
 * ref: src/do.c teleport_sink()
 */
function teleportSink(ctx: Ctx): boolean {
  const at = heroOnSink(ctx);
  if (!at) return false;
  const level = getLevel(ctx.state);
  let trycnt = 0;
  do {
    const cx = 1 + ctx.rng.rnd(level.width - 1 - 2); // 2..COLNO-2
    const cy = 1 + ctx.rng.rn2(level.height - 2); // 1..ROWNO-2
    const dist = (cx - at.x) * (cx - at.x) + (cy - at.y) * (cy - at.y);
    if (
      terrainIdAt(level, cx, cy) === T.floor &&
      !trapAt(level, cx, cy) &&
      !engrAt(ctx, level, cx, cy) &&
      (!isVisible(ctx.state, cellIndex(level, cx, cy)) || dist > 3 * 3)
    ) {
      const alreadylooted = sinkBits(ctx.state, level.id, at.x, at.y);
      // remove old sink
      setFeatureTerrain(ctx, level, at.x, at.y, T.floor);
      setSinkBits(ctx, level.id, at.x, at.y, 0);
      // create sink at new position
      setFeatureTerrain(ctx, level, cx, cy, T.sink);
      setSinkBits(ctx, level.id, cx, cy, alreadylooted ? 1 : 0);
      return true;
    }
  } while (++trycnt < 200);
  return false;
}

/** ref: dosinkring()'s "effects that need eyes" */
const SEEN_RING_KEYS: Readonly<Record<string, string>> = {
  'nh:ring_of_adornment': 'sink.ring.adornment',
  'nh:ring_of_regeneration': 'sink.ring.regeneration',
  'nh:ring_of_invisibility': 'sink.ring.invisibility',
  'nh:ring_of_free_action': 'sink.ring.free_action',
  'nh:ring_of_stealth': 'sink.ring.stealth',
  'nh:ring_of_fire_resistance': 'sink.ring.fire_resistance',
  'nh:ring_of_cold_resistance': 'sink.ring.cold_resistance',
  'nh:ring_of_protection_from_shape_changers': 'sink.ring.protection_from_shape_changers',
  'nh:ring_of_teleport_control': 'sink.ring.teleport_control',
  'nh:ring_of_polymorph_control': 'sink.ring.polymorph_control',
};

/**
 * A ring (or meat ring) dropped while she stands on a sink goes down the drain: "You drop a
 * ring of searching down the drain." and its line, the ones that need eyes only when she sees
 * (searching and slow digestion come back at once; hunger eats what lies on the sink;
 * teleportation moves the sink, polymorph changes it); a ring that gave no line is heard
 * "bouncing down the drainpipe". Then 1 time in 20 the sink backs up and gives it back (not
 * when the sink went), else 1 time in 5 it lies buried under the sink, else it is gone.
 * ref: src/do.c dosinkring()
 */
export function dosinkring(ctx: Ctx, obj: Entity): void {
  const spe = obj.c.item?.spe ?? 0;
  let ideed = true;
  let nosink = false;
  say(ctx, 'sink.drop_ring', { item: ctx.defs.itemName(ctx.state, obj) });
  // effects that can be noticed without eyes
  switch (obj.def) {
    case 'nh:ring_of_searching':
    case 'nh:ring_of_slow_digestion':
      if (obj.def === 'nh:ring_of_searching')
        say(ctx, 'sink.ring.searching', { item: yname(ctx, obj) });
      else say(ctx, 'sink.ring.slow_digestion');
      // giveback:
      dropx(ctx, obj);
      trycall(ctx, obj);
      return;
    case 'nh:ring_of_levitation':
      say(ctx, 'sink.ring.levitation');
      break;
    case 'nh:ring_of_poison_resistance':
      say(ctx, 'sink.ring.poison_resistance', { fruit: fruitname(ctx) });
      break;
    case 'nh:ring_of_aggravate_monster':
      if (halluc(ctx))
        say(ctx, 'sink.ring.aggravate_monster_halluc', { mon: `@${rndmonnam(ctx)}` });
      else say(ctx, 'sink.ring.aggravate_monster');
      break;
    case 'nh:ring_of_shock_resistance':
      say(ctx, 'sink.ring.shock_resistance');
      break;
    case 'nh:ring_of_conflict':
      youHear(ctx, 'sink.ring.conflict');
      break;
    case 'nh:ring_of_sustain_ability': // KMH
      say(ctx, 'sink.ring.sustain_ability');
      break;
    case 'nh:ring_of_gain_strength':
      say(ctx, spe < 0 ? 'sink.ring.gain_strength.weak' : 'sink.ring.gain_strength.strong');
      break;
    case 'nh:ring_of_gain_constitution':
      say(ctx, spe < 0 ? 'sink.ring.gain_constitution.less' : 'sink.ring.gain_constitution.great');
      break;
    case 'nh:ring_of_increase_accuracy': // KMH
      say(ctx, spe < 0 ? 'sink.ring.increase_accuracy.misses' : 'sink.ring.increase_accuracy.hits');
      break;
    case 'nh:ring_of_increase_damage':
      say(ctx, spe < 0 ? 'sink.ring.increase_damage.small' : 'sink.ring.increase_damage.great');
      break;
    case 'nh:ring_of_hunger': {
      ideed = false;
      const p = hero(ctx).c.pos;
      const here = p ? itemsAt(ctx.defs, ctx.state, p.level, p.x, p.y) : [];
      for (const otmp of here) {
        if (ctx.state.entities[String(otmp.id)] === undefined) continue;
        if (!isBallOrChain(ctx.state, otmp.id) && !objResists(ctx, otmp, 1, 99)) {
          if (!blind(ctx)) {
            const plural = (otmp.c.item?.quantity ?? 1) !== 1;
            say(ctx, plural ? 'sink.ring.hunger_pl' : 'sink.ring.hunger', {
              item: ctx.defs.itemName(ctx.state, otmp),
            });
            ideed = true;
          }
          ctx.remove(otmp.id); // delobj()
        }
      }
      break;
    }
    case MEAT_RING:
      // Not the same as aggravate monster; besides, it's obvious.
      say(ctx, 'sink.ring.meat_ring');
      break;
    case 'nh:ring_of_teleportation':
      nosink = teleportSink(ctx);
      // give message even if blind; we know we're not levitating, so can feel the outcome even
      // if we can't directly see it
      say(ctx, nosink ? 'sink.vanishes' : 'sink.vanishes_momentarily');
      ideed = false;
      break;
    case 'nh:ring_of_polymorph': {
      polymorphSink(ctx);
      nosink = true;
      // for S_room case, same message as for teleportation is given
      const p = hero(ctx).c.pos;
      ideed = !!p && terrainIdAt(getLevel(ctx.state), p.x, p.y) !== T.floor;
      break;
    }
    default:
      ideed = false;
      break;
  }
  if (!blind(ctx) && !ideed) {
    ideed = true;
    // effects that need eyes
    const key = SEEN_RING_KEYS[obj.def];
    if (key) say(ctx, key);
    else if (obj.def === 'nh:ring_of_see_invisible')
      say(ctx, 'sink.ring.see_invisible', {
        what: halluc(ctx) ? '@sink.oxygen_molecules' : '@sink.air',
      });
    else if (obj.def === 'nh:ring_of_protection')
      say(ctx, 'sink.ring.glows', { color: hcolor(ctx, spe < 0 ? 'black' : 'silver') });
    else if (obj.def === 'nh:ring_of_warning')
      say(ctx, 'sink.ring.glows', { color: hcolor(ctx, 'white') });
  }
  if (ideed) trycall(ctx, obj);
  else if (!nosink) youHear(ctx, 'sink.ring_bouncing');
  if (!ctx.rng.rn2(20) && !nosink) {
    say(ctx, 'sink.backs_up', { item: ctx.defs.itemName(ctx.state, obj) });
    dropx(ctx, obj);
  } else if (!ctx.rng.rn2(5)) {
    // the sink keeps it, buried under the sink (add_to_buried(): nothing else is done to it)
    const p = getPlayer(ctx.state).c.pos;
    if (p && ctx.state.entities[String(obj.id)]) {
      removeFromInventory(ctx, obj.id); // freeinv()
      addToBuried(ctx, obj, p.level, p.x, p.y);
    }
  } else useup(ctx, obj.id);
}

/**
 * Dips something into the sink she stands on: 1 time in 25 (15 once its ring is found) the
 * pipes break into a fountain; her hands (or gloves) are washed; anything but a potion is held
 * under the tap (water damage, "Nothing seems to happen."); a potion is poured down the drain
 * ("You pour the potion down the drain."): polymorph changes the sink, oil leaves a film, acid
 * unclogs the drain, levitation backs the sink up, object detection senses its ring, a few do
 * nothing, the rest rise as vapor (potionbreathe()). ref: src/fountain.c dipsink()
 */
export function dipsink(ctx: Ctx, obj: Entity | 'hands'): void {
  const at = heroOnSink(ctx);
  if (!at) return;
  const level = getLevel(ctx.state);
  const notLootedYet = (sinkBits(ctx.state, level.id, at.x, at.y) & SINK_LOOT.S_LRING) === 0;
  const isHands =
    obj === 'hands' ||
    (obj.c.item?.equipped === 'gloves' && obj.c.item.carriedBy === ctx.state.playerId);

  if (!ctx.rng.rn2(notLootedYet ? 25 : 15)) {
    // can't rely on using sink for unlimited scroll blanking; however, since sink will be
    // converted into a fountain, hero can dip again
    breaksink(ctx, at.x, at.y); // "The pipes break!  Water spurts out!"
    if (isGlib(ctx.state) && isHands)
      say(ctx, 'sink.still_slippery', { fingers: fingersOrGloves(ctx, true) });
    return;
  } else if (isHands) {
    washHands(ctx);
    return;
  }
  if (ctx.defs.object(obj.def).class !== 'potion') {
    say(ctx, 'sink.under_tap', { item: xnameOf(ctx.state, ctx.defs, obj) });
    if (waterDamage(ctx, obj, null, true) === 'nothing') say(ctx, 'fountain.nothing_happens');
    return;
  }

  // at this point the object must be a potion
  say(ctx, (obj.c.item?.quantity ?? 1) > 1 ? 'sink.pour_one_of' : 'sink.pour', {
    item: xnameOf(ctx.state, ctx.defs, obj),
  });
  let tryCall = false;
  switch (obj.def) {
    case 'nh:potion_of_polymorph':
      polymorphSink(ctx);
      tryCall = true;
      break;
    case POT_OIL:
      say(ctx, blind(ctx) ? 'fountain.nothing_happens' : 'sink.oily_film');
      tryCall = !blind(ctx);
      break;
    case POT_ACID:
      // acts like a drain cleaner product
      tryCall = true;
      if (!blind(ctx)) say(ctx, 'sink.less_clogged');
      else if (!deaf(ctx.state)) youHear(ctx, 'sink.sucking_sound');
      else {
        say(ctx, 'fountain.nothing_happens');
        tryCall = false;
      }
      break;
    case 'nh:potion_of_levitation':
      sinkBacksUp(ctx, at.x, at.y);
      tryCall = true;
      break;
    case 'nh:potion_of_object_detection':
      if (notLootedYet) {
        say(ctx, 'sink.sense_ring');
        tryCall = true;
        break;
      }
      say(ctx, 'fountain.nothing_happens');
      break;
    case 'nh:potion_of_gain_level':
    case 'nh:potion_of_gain_energy':
    case 'nh:potion_of_monster_detection':
    case 'nh:potion_of_fruit_juice':
    case POT_WATER:
      // potions with no potionbreathe() effects, plus water
      say(ctx, 'fountain.nothing_happens');
      break;
    default: {
      // hero can feel the vapor on her skin, so no need to check Blind or breathless for this
      // message
      say(ctx, 'sink.wisp');
      // NB: potionbreathe identifies as appropriate
      const form = heroForm(ctx);
      const breathless = form?.flags.includes('breathless') === true;
      const haseyes = form?.flags.includes('noeyes') !== true;
      if (!breathless || haseyes) potionbreathe(ctx, obj);
      break;
    }
  }
  if (tryCall) trycall(ctx, obj);
  if (ctx.state.entities[String(obj.id)]) useup(ctx, obj.id);
}

/**
 * Levitating onto a sink (or starting to levitate on one): without innate levitation or
 * flying she crashes to the floor (rn1(8, 25 - Con) damage, rnd(3) more for each weapon or
 * weapon-tool lying there); otherwise "You wobble unsteadily for a moment." or "You gain
 * control of your flight.". Either way, her worn rings and boots of levitation come off, an
 * invoked artifact's and the potion's levitation end. ref: src/hack.c dosinkfall()
 */
export function dosinkfall(ctx: Ctx): void {
  const h = hero(ctx);
  const boots = wornIn(ctx.state, h.id, 'boots');
  const levBoots = boots?.def === 'nh:levitation_boots';
  const innateLev = hasIntrinsic(h, P.LEVITATION) || hasFromForm(h, P.LEVITATION);
  // (BLevitation == I_SPECIAL: a buried ball and chain, not ported)
  const ufall = !innateLev && !hasProp(h, P.FLYING);

  if (!ufall) {
    say(ctx, innateLev ? 'sink.wobble' : 'sink.gain_control');
  } else {
    say(ctx, 'sink.crash');
    const con = h.c.attributes?.con ?? 10;
    const dmg = ctx.rng.rn2(8) + 25 - con; // rn1(8, 25 - ACURR(A_CON))
    losehp(ctx, maybeHalfPhys(ctx.state, dmg), '@killer.sink.fell');
    exercise(ctx, 'dex', false);
    // (selftouch("Falling, you"): not ported)
    const p = h.c.pos;
    const here = p ? itemsAt(ctx.defs, ctx.state, p.level, p.x, p.y) : [];
    for (const obj of here) {
      if (ctx.state.gameOver) return;
      const def = ctx.defs.object(obj.def);
      if (def.class === 'weapon' || isWeptool(def)) {
        say(ctx, 'sink.fell_on', { item: ctx.defs.itemName(ctx.state, obj) });
        losehp(ctx, maybeHalfPhys(ctx.state, ctx.rng.rnd(3)), '@killer.sink.fell');
        exercise(ctx, 'con', false);
      }
    }
    if (ctx.state.gameOver) return;
  }

  // (stop_donning(): wearing and taking off take effect at once here)
  // remove worn levitation items
  setInvoked(h, P.LEVITATION, false); // ELevitation &= ~W_ARTI
  setItimeout(ctx.state, h, P.LEVITATION, 0); // HLevitation &= ~(I_SPECIAL | TIMEOUT)
  setLevAtWill(ctx, false);
  // HLevitation++: Ring_off() and Boots_off() must not float her down
  const hadIntrinsic = hasIntrinsic(h, P.LEVITATION);
  setIntrinsic(h, P.LEVITATION, true);
  for (const slot of ['ringL', 'ringR'] as const) {
    const ring = wornIn(ctx.state, h.id, slot);
    if (ring?.def === 'nh:ring_of_levitation') {
      ringOffQuiet(ctx, ring);
      say(ctx, 'takeoff.were_wearing', { item: ctx.defs.itemName(ctx.state, ring) }); // off_msg()
    }
  }
  if (levBoots && boots?.c.item) {
    boots.c.item.equipped = null;
    armorOff(ctx, boots, 'boots'); // Boots_off()
    say(ctx, 'takeoff.were_wearing', { item: ctx.defs.itemName(ctx.state, boots) }); // off_msg()
  }
  if (!hadIntrinsic) setIntrinsic(h, P.LEVITATION, false); // HLevitation--
  // (float_vs_flight(): flying is derived here)
}

/** Binds the sink's hooks into the drop path and the levitation checks. */
export function registerSinks(_api: ModApi): void {
  setSinkRing(dosinkring);
  setSinkFall(dosinkfall);
}
