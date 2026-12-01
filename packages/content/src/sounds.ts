// The level's sounds, once a turn: its fountains and sinks, a throne room's court, a swamp, the
// vault (its guard's footsteps, someone counting gold or searching), a beehive, a morgue, a
// barracks, a zoo, a tended shop (whose keeper's noise wakes those near him), a temple's priest
// and the Oracle, each with its hallucinatory line.
// ref: src/sounds.c dosounds(), mon_in_room(), throne_mon_sound(), beehive_mon_sound(),
// morgue_mon_sound(), zoo_mon_sound(), temple_priest_sound(), oracle_sound(); src/vault.c
// gd_sound(); src/shk.c tended_shop(), noisy_shop(); src/mon.c get_iter_mons()
//
// The level flags (has_court, has_vault, ...) come from the level's typed rooms (a filled room of
// the kind: fill_special_room() sets them, check_special_room() clears them by retyping the room
// ordinary, which rooms.ts does here); the fountain and sink counts from levelfeat.ts.
// get_iter_mons() walks C's fmon list (newest first); here the monsters are walked in id order,
// as every other monster walk of the port. Not ported: `flags.acoustics`, Soundeffect(),
// body_part() of other forms (the
// morgue's hair, neck and head are a human's), mon_offmap() (monsters off the hero's level are
// skipped).
import {
  getLevel,
  getPlayer,
  inRooms,
  itemsAt,
  sortedIds,
  type Ctx,
  type DefId,
  type Entity,
  type Level,
  type ModApi,
  type Room,
} from '@nh/core';
import { isVampshifter } from './chamstate';
import { deaf } from './deaf';
import { isSwallowed } from './engulfstate';
import { youHear } from './hear';
import { TEMPLE, epriOf, inhistemple, templeOccupied } from './epri';
import { inhishop, isShopType, shopKeeper, uShops } from './eshk';
import { uhimKey } from './gender';
import { haluGname } from './gods';
import { canseemon } from './invis';
import { levelFeat } from './levelfeat';
import { isAstral, isSanctum } from './levelflags';
import { isFlyer, isLord, isPrince } from './mondata';
import { wakeNearto } from './noise';
import { ORACLE, ORACLE_LEVEL } from './oracle';
import { P, hasProp, wornIn } from './props';
import { animalSound } from './questmon';
import { helpless } from './shk';
import { isAnimal } from './steal';
import { cansee } from './trap';
import { uRooms } from './urooms';
import { uinwater } from './uwater';
import { VAULT, findgd, vaultOccupied, vaultRoom } from './vaultstate';
import { BARRACKS, BEEHIVE, COURT, MORGUE, SWAMP, ZOO } from './zoo';

const GOLD_PIECE: DefId = 'nh:gold_piece';

/** You_hear1(): the level's sounds are heard as "You hear ..." (dreamt while Unaware). */
const hear = (ctx: Ctx, key: string, params?: Record<string, string>): void =>
  youHear(ctx, key, params);
/** pline() and You1(): the lines that are not You_hear()'s. */
const say = (ctx: Ctx, key: string): void => ctx.emit({ type: 'msg', key });

/**
 * A filled room of this kind is on the level (the room kind's level flag).
 * ref: src/sp_lev.c fill_special_room(); src/hack.c check_special_room()
 */
const hasRoom = (level: Readonly<Level>, kind: (t: DefId | undefined) => boolean): boolean =>
  level.rooms.some((r) => r.filled !== false && kind(r.type));

/**
 * The first room of this kind, top-level rooms before subrooms (C's rooms[] then subrooms[]).
 * ref: src/mkroom.c search_special()
 */
function searchSpecial(level: Readonly<Level>, kind: (t: DefId | undefined) => boolean): number {
  const top = level.rooms.findIndex((r) => r.parent === undefined && kind(r.type));
  if (top !== -1) return top;
  return level.rooms.findIndex((r) => r.parent !== undefined && kind(r.type));
}

const isKind =
  (k: DefId) =>
  (t: DefId | undefined): boolean =>
    t === k;

/**
 * The monster's square belongs to a room of kind `rmtyp` alone (not a wall shared with another
 * room, C's SHARED roomno). ref: src/sounds.c mon_in_room()
 */
function monInRoom(level: Readonly<Level>, mon: Entity, rmtyp: DefId): boolean {
  const p = mon.c.pos;
  if (!p) return false;
  const rs = inRooms(level as Level, p.x, p.y);
  const r: Room | undefined = rs.length === 1 ? level.rooms[rs[0] ?? -1] : undefined;
  return r?.type === rmtyp;
}

/**
 * The living monsters on the hero's level, until `fn` says it is done with one.
 * ref: src/mon.c get_iter_mons()
 */
function getIterMons(ctx: Ctx, fn: (mon: Entity) => boolean): boolean {
  for (const id of sortedIds(ctx.state)) {
    const e = ctx.state.entities[String(id)];
    if (!e?.c.monster || e.c.pos?.level !== ctx.state.currentLevel) continue;
    if (fn(e)) return true;
  }
  return false;
}

/** ref: src/sounds.c throne_mon_sound() */
function throneMonSound(ctx: Ctx, level: Level, mon: Entity, hallu: number): boolean {
  const def = ctx.defs.monster(mon.def);
  if (
    (mon.c.monster?.asleep === true || isLord(def) || isPrince(def)) &&
    !isAnimal(def) &&
    monInRoom(level, mon, COURT)
  ) {
    const which = ctx.rng.rn2(3) + hallu;
    // "Someone shouts \"Off with %s head!\"", uhis()
    if (which === 2) say(ctx, uhimKey(ctx.state, 'sound.court.2'));
    else hear(ctx, `sound.court.${which}`);
    return true;
  }
  return false;
}

/** ref: src/sounds.c beehive_mon_sound() */
function beehiveMonSound(ctx: Ctx, level: Level, mon: Entity, hallu: number): boolean {
  const def = ctx.defs.monster(mon.def);
  if (def.glyph.ch === 'a' && isFlyer(def) && monInRoom(level, mon, BEEHIVE)) {
    const n = ctx.rng.rn2(2) + hallu;
    if (n === 2 && wornIn(ctx.state, ctx.state.playerId, 'helm')) hear(ctx, 'sound.beehive.2.helm');
    else hear(ctx, `sound.beehive.${n}`);
    return true;
  }
  return false;
}

/** ref: src/sounds.c morgue_mon_sound() (a human's hair, neck and head) */
function morgueMonSound(ctx: Ctx, level: Level, mon: Entity, hallu: number): boolean {
  const def = ctx.defs.monster(mon.def);
  if ((def.flags.includes('undead') || isVampshifter(ctx, mon)) && monInRoom(level, mon, MORGUE)) {
    say(ctx, `sound.morgue.${ctx.rng.rn2(2) + hallu}`);
    return true;
  }
  return false;
}

/** ref: src/sounds.c zoo_mon_sound() */
function zooMonSound(ctx: Ctx, level: Level, mon: Entity, hallu: number): boolean {
  const def = ctx.defs.monster(mon.def);
  if ((mon.c.monster?.asleep === true || isAnimal(def)) && monInRoom(level, mon, ZOO)) {
    hear(ctx, `sound.zoo.${ctx.rng.rn2(2) + hallu}`);
    return true;
  }
  return false;
}

/**
 * The generic temple lines (no attempt to match the pantheon): "*" ones need a priest who can
 * speak, "#" ones a priest and altar out of sight. ref: src/sounds.c temple_msg[]
 */
const TEMPLE_MSG: readonly { speech?: true; unseen?: true }[] = [
  { speech: true }, // someone praising %s.
  { speech: true }, // someone beseeching %s.
  { unseen: true }, // an animal carcass being offered in sacrifice.
  { speech: true }, // a strident plea for donations.
];

/**
 * An active priest in his temple, which she is not in, is heard at it.
 * ref: src/sounds.c temple_priest_sound()
 */
function templePriestSound(ctx: Ctx, level: Level, mon: Entity, hallu: number): boolean {
  const epri = epriOf(ctx, mon.id);
  if (
    !epri ||
    !inhistemple(ctx, mon.id) ||
    helpless(ctx, mon.id) || // priest must be active
    templeOccupied(level, uRooms(ctx)) === epri.shroom // hero must be outside this temple
  )
    return false;
  const speechless = animalSound(ctx.defs.monster(mon.def).sound ?? 'silent');
  const inSight = canseemon(ctx, mon) || cansee(ctx, level.id, epri.shrpos.x, epri.shrpos.y);
  let which: number;
  let trycount = 0;
  do {
    which = ctx.rng.rn2(TEMPLE_MSG.length - 1 + hallu);
    const m = TEMPLE_MSG[which];
    if (m?.speech && speechless) continue;
    if (m?.unseen && inSight) continue;
    break; // msg is acceptable
  } while (++trycount < 50);
  if (which < 2)
    hear(ctx, `sound.temple.${which}`, { god: haluGname(ctx, epri.shralign, hallu === 1) });
  else hear(ctx, `sound.temple.${which}`);
  return true;
}

/**
 * The Oracle, unless she is clearly visible (and not hallucinated about).
 * ref: src/sounds.c oracle_sound()
 */
function oracleSound(ctx: Ctx, mon: Entity, hallu: number): boolean {
  if (mon.def !== ORACLE) return false;
  // and don't produce silly effects when she's clearly visible
  if (hallu === 1 || !canseemon(ctx, mon)) hear(ctx, `sound.oracle.${ctx.rng.rn2(3) + hallu * 2}`);
  return true;
}

/** The vault is heard unless she is in it or its guard is about. ref: src/vault.c gd_sound() */
const gdSound = (ctx: Ctx, level: Level): boolean =>
  !(vaultOccupied(level, uRooms(ctx)) !== null || findgd(ctx.state) !== null);

/**
 * The shop's keeper is in it. ref: src/shk.c tended_shop() (`sroom->resident`: its living
 * shopkeeper)
 */
function tendedShop(ctx: Ctx, level: Level, room: number): number | null {
  const shk = shopKeeper(ctx, level.id, room);
  return shk !== null && inhishop(ctx, shk) ? shk : null;
}

/** One turn's sounds of the hero's level. ref: src/sounds.c dosounds() */
export function dosounds(ctx: Ctx): void {
  if (deaf(ctx.state) || isSwallowed(ctx) || uinwater(ctx)) return; // (no !flags.acoustics)
  const rn2 = (n: number): number => ctx.rng.rn2(n);
  const hallu = hasProp(getPlayer(ctx.state), P.HALLUC) ? 1 : 0;
  const level = getLevel(ctx.state);
  const feat = levelFeat(ctx, level);
  if (feat.f && !rn2(400)) hear(ctx, `sound.fountain.${rn2(3) + hallu}`);
  if (feat.s && !rn2(300)) hear(ctx, `sound.sink.${rn2(2) + hallu}`);
  if (hasRoom(level, isKind(COURT)) && !rn2(200)) {
    if (getIterMons(ctx, (m) => throneMonSound(ctx, level, m, hallu))) return;
  }
  if (hasRoom(level, isKind(SWAMP)) && !rn2(200)) {
    // You1(): "You hear mosquitoes!", "You smell marsh gas!"
    say(ctx, `sound.swamp.${rn2(2) + hallu}`);
    return;
  }
  if (hasRoom(level, isKind(VAULT)) && !rn2(200)) {
    const vr = vaultRoom(level);
    const sroom = vr === null ? undefined : level.rooms[vr];
    if (!sroom) return; // strange ...
    if (gdSound(ctx, level)) {
      const n = rn2(2) + hallu;
      if (n === 2) hear(ctx, 'sound.vault.scrooge');
      else if (n === 1 && vaultOccupied(level, uRooms(ctx)) !== vr) {
        let goldInVault = false;
        // (a vault is always a rectangle)
        for (let vx = sroom.lx; vx <= sroom.hx; vx++)
          for (let vy = sroom.ly; vy <= sroom.hy; vy++)
            if (itemsAt(ctx.defs, ctx.state, level.id, vx, vy).some((o) => o.def === GOLD_PIECE))
              goldInVault = true;
        if (goldInVault) hear(ctx, hallu ? 'sound.vault.quarterback' : 'sound.vault.counting');
        else hear(ctx, 'sound.vault.searching');
      } else hear(ctx, 'sound.vault.footsteps');
    }
    return;
  }
  if (hasRoom(level, isKind(BEEHIVE)) && !rn2(200)) {
    if (getIterMons(ctx, (m) => beehiveMonSound(ctx, level, m, hallu))) return;
  }
  if (hasRoom(level, isKind(MORGUE)) && !rn2(200)) {
    if (getIterMons(ctx, (m) => morgueMonSound(ctx, level, m, hallu))) return;
  }
  if (hasRoom(level, isKind(BARRACKS)) && !rn2(200)) {
    let count = 0;
    const heard = getIterMons(ctx, (m) => {
      if (
        ctx.defs.monster(m.def).flags.includes('merc') &&
        monInRoom(level, m, BARRACKS) &&
        // sleeping implies not-yet-disturbed (usually)
        (m.c.monster?.asleep === true || ++count > 5)
      ) {
        hear(ctx, `sound.barracks.${rn2(3) + hallu}`);
        return true;
      }
      return false;
    });
    if (heard) return;
  }
  if (hasRoom(level, isKind(ZOO)) && !rn2(200)) {
    if (getIterMons(ctx, (m) => zooMonSound(ctx, level, m, hallu))) return;
  }
  if (hasRoom(level, isShopType) && !rn2(200)) {
    const sroom = searchSpecial(level, isShopType);
    if (sroom === -1) return; // strange...
    const shk = tendedShop(ctx, level, sroom);
    if (shk !== null && !uShops(ctx).includes(sroom)) {
      hear(ctx, `sound.shop.${rn2(2) + hallu}`);
      // noisy_shop()
      const p = ctx.state.entities[String(shk)]?.c.pos;
      if (p) wakeNearto(ctx, p.x, p.y, 11 * 11);
    }
    return;
  }
  if (
    hasRoom(level, isKind(TEMPLE)) &&
    !rn2(200) &&
    !(isAstral(ctx.state, level) || isSanctum(ctx.state, level))
  ) {
    if (getIterMons(ctx, (m) => templePriestSound(ctx, level, m, hallu))) return;
  }
  if (level.def === ORACLE_LEVEL.id && !rn2(400)) {
    if (getIterMons(ctx, (m) => oracleSound(ctx, m, hallu))) return;
  }
}

/** The level's sounds once a turn, ahead of the storms (moveloop_core(): dosounds(), do_storms()). */
export function registerSounds(api: ModApi): void {
  api.on('endOfTurn', (ctx) => {
    if (ctx.state.gameOver === null) dosounds(ctx);
  });
}
