// Attacking peaceful monsters: the confirmation, waking monsters and making them angry.
// ref: src/uhitm.c attack_checks(), src/mon.c wakeup(), setmangry(), peacefuls_respond()
import { isQuestGuardian, isQuestLeader, questRole } from './questmon';
import { uWieldArt } from './artistate';
import { isPool } from './liquid';
import { isEel } from './mondata';
import { uinwater } from './uwater';
import { mApType, seemimic } from './mimicstate';
import { stickIfSticky, stumbleOntoMimic } from './mimic';
import { engulfingU } from './engulfstate';
import {
  cellIndex,
  getPlayer,
  inRooms,
  itemsAt,
  sortedIds,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type Msg,
} from '@nh/core';
import { monflee } from './monflee';
import { heroSees } from './mongear';
import { P, hasProp, heroHas } from './props';
import { canSpotMon, monNam, sensemon, telepathSenses, warningShown } from './perception';
import { hidesUnder, isUndetected, setUndetected } from './hidestate';
import { doname } from './objnam';
import { canseemon, mapInvisible, markedUnseen } from './invis';
import { invisTo } from './apparxy';
import { clearWaitMask, mcansee } from './mstate';
import { adjalign, setAngerQuestGuardians, uState } from './luck';
import { delEngrAt, sengrAt } from './engr';
import { onscary } from './scary';
import { growl } from './dog';
import { deaf } from './deafstate';
import { angryGuards, isWatch } from './watch';
import { dropEpri, epriOf, findpriest, pCoaligned, templeOccupied } from './epri';
import { setEmin } from './emin';
import { altarAlign } from './aligntyp';
import { uRooms } from './urooms';
import { ghodHitsu } from './priest';
import { eshkOf, uShops } from './eshk';
import { hotPursuit } from './shk';
import { OPT, optBool, paranoid } from './opt';
import { paranoidQuery } from './paranoid';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/**
 * The confirmation's condition: `flags.confirm && mtmp->mpeaceful && !Confusion && ...` (with
 * confirm off, Stormbringer's override is not needed either).
 */
function peacefulToConfirm(ctx: Ctx, id: EntityId): Entity | null {
  if (!optBool(ctx, OPT.confirm)) return null;
  const mon = ctx.state.entities[String(id)];
  if (!mon?.c.monster?.peaceful || !mon.c.pos) return null;
  if (engulfingU(ctx, id)) return null; // attack_checks(): `if (engulfing_u(mtmp)) return FALSE`
  const hero = getPlayer(ctx.state);
  if (hasProp(hero, P.STUNNED) || hasProp(hero, P.CONFUSION) || hasProp(hero, P.HALLUC))
    return null;
  return mon;
}

/**
 * Intelligent chaotic weapons (Stormbringer) want blood: wielding it, the hero attacks a
 * peaceful monster without being asked ("Your bloodthirsty blade attacks!").
 * ref: src/uhitm.c attack_checks() override_confirmation
 */
export function bloodthirsty(ctx: Ctx, id: EntityId): boolean {
  return peacefulToConfirm(ctx, id) !== null && uWieldArt(ctx.state, 'nh:stormbringer');
}

/**
 * Whether the hero must confirm before attacking monster `id` ("Really attack the dwarf?"): it is
 * peaceful, she can see it, she is not confused, hallucinating or stunned, and she does not
 * wield Stormbringer (bloodthirsty()). ref: src/uhitm.c attack_checks() `flags.confirm &&
 * mtmp->mpeaceful && !Confusion && !Hallucination && !Stunned` and `canspotmon(mtmp)`. Not
 * ported: hidden and invisible monsters, mimics.
 */
export function needsAttackConfirm(ctx: Ctx, id: EntityId): boolean {
  const mon = peacefulToConfirm(ctx, id);
  if (!mon || uWieldArt(ctx.state, 'nh:stormbringer')) return false;
  return canSpotMon(ctx, mon);
}

/**
 * The hero goes to attack a monster she can't spot, on a square that shows neither a warning
 * digit nor the remembered `I`: "Wait!  There's something there you can't see!", the `I` is
 * mapped there and the monster is woken (and angered: an attack attempt). A monster hiding under
 * an object (she is not blind) comes out instead: "Wait!  There's a garter snake hiding under a
 * dagger!" (or "a hidden monster" blind; a hallucinated wild or tame one), unless she senses it by
 * telepathy or remembered an `I` there (then she attacks it). A hidden monster she senses comes
 * out and wakes. True when the attack is called off (the move is still spent). Not for a forced
 * fight (the `F` prefix, a kick at an unseen monster) or an engulfer. A disguised mimic she does
 * not sense is stumbled onto ("Wait!  That's a giant mimic!": called off), or attacked when she
 * remembered an `I` there; an unseen one sticks to her. ref: src/uhitm.c attack_checks() (no
 * eels or Detect_monsters)
 */
export function attackChecksUnseen(ctx: Ctx, mon: Entity, x: number, y: number): boolean {
  if (engulfingU(ctx, mon.id)) return false; // `if (engulfing_u(mtmp)) return FALSE`
  const blind = hasProp(getPlayer(ctx.state), P.BLINDED);
  const def = ctx.defs.monster(mon.def);
  const warned = warningShown(ctx.state, ctx.defs, mon) !== null;
  if (
    !canSpotMon(ctx, mon) &&
    !warned &&
    !markedUnseen(ctx, x, y) &&
    !(!blind && isUndetected(ctx, mon.id) && hidesUnder(def))
  ) {
    say(ctx, 'attack.wait_unseen');
    mapInvisible(ctx, x, y);
    // if it was an invisible mimic, treat it as if we stumbled onto a visible mimic
    if (mApType(ctx, mon.id) !== null) stickIfSticky(ctx, mon);
    wakeup(ctx, mon.id); // wakeup(mtmp, TRUE): "always necessary; also un-mimics mimics"
    return true;
  }
  if (mApType(ctx, mon.id) !== null && !sensemon(ctx, mon) && !warned) {
    // if a hidden mimic was in a square where she remembers some (probably different) unseen
    // monster, she is in luck: she attacks it even though it's hidden
    if (markedUnseen(ctx, x, y)) {
      seemimic(ctx, mon.id);
      return false;
    }
    stumbleOntoMimic(ctx, mon);
    return true;
  }
  if (
    isUndetected(ctx, mon.id) &&
    !canseemon(ctx, mon) &&
    !warned &&
    (hidesUnder(def) || isEel(def))
  ) {
    setUndetected(ctx, mon.id, false);
    if (mon.c.monster) mon.c.monster.asleep = false;
    if (markedUnseen(ctx, x, y)) return false; // she attacks it
    if (!telepathSenses(ctx.state, ctx.defs, mon)) {
      const notseen = !canSpotMon(ctx, mon);
      const obj = mon.c.pos ? itemsAt(ctx.defs, ctx.state, mon.c.pos.level, x, y)[0] : undefined;
      if (!blind && hasProp(getPlayer(ctx.state), P.HALLUC)) {
        const tame = (mon.c.monster?.tame ?? 0) > 0 ? 'tame' : 'wild';
        say(ctx, `hide.halluc.${tame}${notseen ? '_unseen' : ''}`, { mon: monNam(ctx, mon) });
      } else if (blind || (inWater(ctx, mon) && !uinwater(ctx)))
        say(ctx, 'hide.wait_hidden_monster');
      else if (obj) {
        const item = doname(ctx.state, ctx.defs, obj);
        if (notseen) say(ctx, 'hide.wait_something_hiding_under', { item });
        else say(ctx, 'hide.wait_hiding_under', { mon: monNam(ctx, mon), item });
      }
      return true;
    }
  }
  // make sure to wake up a monster from the above cases if the hero can sense that it is there
  if ((isUndetected(ctx, mon.id) || mApType(ctx, mon.id) !== null) && sensemon(ctx, mon)) {
    setUndetected(ctx, mon.id, false);
    wakeup(ctx, mon.id);
  }
  return false;
}

/**
 * Asks "Really attack the X?"; the answer goes to the action `handler` with `data`.
 * ref: src/uhitm.c attack_checks() paranoid_query(ParanoidHit, "Really attack %s?")
 */
export function askReallyAttack(ctx: Ctx, id: EntityId, handler: DefId, data: Json): void {
  const mon = ctx.state.entities[String(id)];
  paranoidQuery(
    ctx,
    paranoid(ctx, 'attack'),
    {
      id: 'attack-peaceful',
      key: 'attack.confirm',
      params: { mon: mon ? monNam(ctx, mon) : '@pronoun.it' },
    },
    handler,
    data,
  );
}

/** ref: include/mondata.h humanoid() */
const humanoid = (ctx: Ctx, id: EntityId): boolean => {
  const mon = ctx.state.entities[String(id)];
  return mon !== undefined && ctx.defs.monster(mon.def).flags.includes('humanoid');
};

/**
 * Other peaceful monsters that see the attack react: humanoids may turn to flee, and always turn
 * hostile; a watchman arrests the hero, which angers the whole Watch. ref: src/mon.c
 * peacefuls_respond(); temple priests never turn hostile here. Not ported: the gasp / exclaim lines
 * (and their random draw), shopkeepers, and the same-letter big-little match for non-humanoids
 * (growling and fleeing). Her quest leader only gets angry when she attacks his guardians, and
 * the guardians do not turn to flee.
 */
function peacefulsRespond(ctx: Ctx, victim: EntityId): void {
  const vdef = ctx.state.entities[String(victim)]?.def;
  for (const id of sortedIds(ctx.state)) {
    const mon = ctx.state.entities[String(id)];
    const m = mon?.c.monster;
    if (!mon || !m || id === victim || !mon.c.pos) continue;
    const def = ctx.defs.monster(mon.def);
    // couldsee() && mcansee && m_canseeu(): the line of sight approximated by the hero seeing
    // its square
    if (
      def.flags.includes('mindless') ||
      !m.peaceful ||
      m.tame ||
      m.asleep ||
      !heroSees(ctx, mon.c.pos) ||
      !mcansee(ctx, id) ||
      invisTo(ctx, mon)
    )
      continue;
    const priest = epriOf(ctx, id) !== null;
    if (!humanoid(ctx, id) && !priest) continue;
    if (isWatch(mon.def)) {
      // verbalize()
      say(ctx, 'watch.halt_arrest');
      angryGuards(ctx, deaf(ctx.state));
      continue;
    }
    // temple priests might gasp in surprise, but they won't become angry here; quest leader will
    // only get angry if hero attacks own quest guardians
    if (
      priest ||
      (isQuestLeader(ctx.state, mon.def) &&
        (vdef === undefined || !isQuestGuardian(ctx.state, vdef)))
    )
      continue;
    // the monster is scared when its level is below a d10 roll (not her quest guardians)
    if (def.level < ctx.rng.rn2(10) && !isQuestGuardian(ctx.state, mon.def))
      monflee(ctx, id, ctx.rng.rn2(50) + 25, true, true);
    m.peaceful = false;
    say(ctx, 'mon.gets_angry', { mon: monNam(ctx, mon) });
  }
}

/**
 * The monster turns hostile (costing a point of alignment), with "gets angry!" when the hero sees
 * a humanoid do so, or a growl. A temple priest costs 5 points of alignment when he is the hero's
 * own, and earns 2 otherwise. Before that, an attack (`viaAttack`) from her own Elbereth on a
 * monster it scares, or on a peaceful one, is hypocritical: "You feel like a hypocrite.", 5
 * points of alignment (1d5 when her record is 5 or less) and the engraving is gone, whatever its
 * type. Attacking her own quest leader angers his guardians. ref: src/mon.c setmangry(). Not
 * ported: shopkeepers, guards.
 */
export function setmangry(ctx: Ctx, id: EntityId, viaAttack: boolean): void {
  const mon = ctx.state.entities[String(id)];
  const m = mon?.c.monster;
  if (!mon || !m) return;
  const up = getPlayer(ctx.state).c.pos;
  const ulevel = up ? ctx.state.levels[up.level] : undefined;
  if (
    viaAttack &&
    up &&
    ulevel &&
    sengrAt(ctx, 'Elbereth', ulevel, up.x, up.y, true) &&
    // only hypocritical if monster is vulnerable to Elbereth (or peaceful--not vulnerable but
    // attacking it is hypocritical)
    (onscary(ctx, up.x, up.y, mon) || m.peaceful)
  ) {
    say(ctx, 'engr.hypocrite');
    // reduce to 3 (average) when alignment is already very low
    adjalign(ctx, uState(ctx.state).alignRecord > 5 ? -5 : -ctx.rng.rnd(5));
    if (!hasProp(getPlayer(ctx.state), P.BLINDED)) say(ctx, 'engr.fades');
    delEngrAt(ctx, ulevel, up.x, up.y);
  }
  clearWaitMask(ctx, id); // `mtmp->mstrategy &= ~STRAT_WAITMASK`
  if (!m.peaceful) return;
  if (m.tame) return; // pets stay peaceful (abuse_dog has lowered tameness)
  m.peaceful = false;
  const epri = epriOf(ctx, id);
  if (epri)
    adjalign(ctx, pCoaligned(ctx, epri) ? -5 : 2); // very bad / attacking an infidel's
  else adjalign(ctx, -1); // attacking peaceful monsters is bad
  if (mon.c.pos && heroSees(ctx, mon.c.pos)) {
    if (humanoid(ctx, id)) say(ctx, 'mon.gets_angry', { mon: monNam(ctx, mon) });
    else growl(ctx, mon);
  }
  // attacking your own quest leader will anger his or her guardians
  if (isQuestLeader(ctx.state, mon.def)) qstGuardiansRespond(ctx);
  peacefulsRespond(ctx, id);
}

/**
 * Her quest guardians sense an attack on her leader even when they cannot see it: the peaceful
 * ones turn hostile, "The warriors appear to be angry too..." when she sees any (none while
 * hallucinating). ref: src/mon.c qst_guardians_respond()
 */
function qstGuardiansRespond(ctx: Ctx): void {
  const guardian = questRole(ctx.state).guardian;
  let gotMad = 0;
  for (const id of sortedIds(ctx.state)) {
    const mon = ctx.state.entities[String(id)];
    const m = mon?.c.monster;
    if (!mon || !m || mon.def !== guardian || !m.peaceful) continue;
    m.peaceful = false;
    if (canseemon(ctx, mon)) ++gotMad;
  }
  if (gotMad && !heroHas(ctx.state, P.HALLUC))
    say(ctx, gotMad > 1 ? 'quest.guardians_angry' : 'quest.guardian_angry', {
      mon: `@${guardian}`,
    });
}

/**
 * Wakes a monster that the hero attacked, which also angers it; a peaceful temple priest
 * attacked in a temple brings down his god's anger (ghod_hitsu()), and a peaceful shopkeeper
 * attacked while she is in no shop goes after her (hot_pursuit()).
 * ref: src/mon.c wakeup(mtmp, TRUE): wake_msg(), `msleeping = 0`, seemimic(), setmangry()
 */
export function wakeup(ctx: Ctx, id: EntityId): void {
  const mon = ctx.state.entities[String(id)];
  const m = mon?.c.monster;
  if (!mon || !m) return;
  if (m.asleep && mon.c.pos && heroSees(ctx, mon.c.pos))
    say(ctx, 'mon.wakes_up', { mon: monNam(ctx, mon) });
  m.asleep = false;
  // mimics come out of hiding (one posing as a monster keeps its disguise)
  const ap = mApType(ctx, id);
  if (ap !== null && ap !== 'monster') seemimic(ctx, id);
  const wasPeaceful = m.peaceful;
  setmangry(ctx, id, true);
  // a peaceful priest attacked in a temple: his god strikes at the hero
  const epri = epriOf(ctx, id);
  const p = mon.c.pos;
  if (wasPeaceful && epri && p && p.level === ctx.state.currentLevel) {
    const level = ctx.state.levels[p.level];
    if (level && templeOccupied(level, inRooms(level, p.x, p.y)) !== null) ghodHitsu(ctx, epri);
  }
  // a peaceful shopkeeper attacked while she is in no shop goes after her
  if (wasPeaceful && eshkOf(ctx, id) && uShops(ctx).length === 0) hotPursuit(ctx, id);
}

/**
 * The priest of the temple she stands in wakes up and turns hostile (her offense on his altar),
 * without the god's bolt an attack brings. ref: src/priest.c angry_priest() (wakeup(priest,
 * FALSE), setmangry(priest, FALSE)); a priest whose altar is gone or converted runs loose: a
 * roaming minion of his shrine's god, his shrine forgotten.
 */
export function angryPriest(ctx: Ctx): void {
  const level = ctx.state.levels[ctx.state.currentLevel];
  if (!level) return;
  const room = templeOccupied(level, uRooms(ctx));
  const id = room === null ? null : findpriest(ctx, room);
  const mon = id === null ? undefined : ctx.state.entities[String(id)];
  const m = mon?.c.monster;
  if (id === null || !mon || !m) return;
  // wake_msg(priest, FALSE)
  if (m.asleep && canseemon(ctx, mon)) say(ctx, 'mon.wakes_up_calm', { mon: monNam(ctx, mon) });
  m.asleep = false;
  const ap = mApType(ctx, id);
  if (ap !== null && ap !== 'monster') seemimic(ctx, id);
  setmangry(ctx, id, false);
  // If the altar has been destroyed or converted, let the priest run loose. (When it's just a
  // conversion and there happens to be a fresh corpse nearby, the priest ought to have an
  // opportunity to try converting it back; maybe someday...)
  const epri = epriOf(ctx, id);
  const shrLevel = epri ? ctx.state.levels[epri.shrlevel] : undefined;
  if (!epri || !shrLevel) return;
  const { x, y } = epri.shrpos;
  const terrain = shrLevel.palette[shrLevel.cells[cellIndex(shrLevel, x, y)] ?? -1];
  if (terrain === undefined || altarAlign(terrain) !== epri.shralign) {
    // now a roaming minion; discard priest's memory of his former shrine
    setEmin(ctx, id, { minAlign: epri.shralign, renegade: false });
    dropEpri(ctx, id);
  }
}

/** The monster is on a water square (is_pool(mtmp->mx, mtmp->my)). */
function inWater(ctx: Ctx, mon: Entity): boolean {
  const p = mon.c.pos;
  const lv = p ? ctx.state.levels[p.level] : undefined;
  return !!p && !!lv && isPool(ctx, lv, p.x, p.y);
}

// ref: src/mon.c xkilled() `iter_mons(anger_quest_guardians)`: once she killed her leader, his
// guardians on the level turn on her (setmangry(mtmp, TRUE) each)
setAngerQuestGuardians((ctx) => {
  const guardian = questRole(ctx.state).guardian;
  for (const id of sortedIds(ctx.state)) {
    const mon = ctx.state.entities[String(id)];
    if (!mon?.c.monster || mon.def !== guardian) continue;
    if (mon.c.pos?.level !== ctx.state.currentLevel) continue;
    setmangry(ctx, id, true);
  }
});
