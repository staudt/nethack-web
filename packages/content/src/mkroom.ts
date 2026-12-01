// makelevel()'s special room: up to one shop, throne room, leprechaun hall, zoo... per ordinary
// level, by depth. The chain only types the room (`Room.type`); shknam.ts stocks shops and zoo.ts
// fills the others with the rest of the level, as fill_special_room() does; a temple gets its
// shrine and priest at once, as mktemple() does.
// ref: src/mklev.c makelevel(); src/mkroom.c do_mkroom(), pick_room(), mkzoo(), mktemple(),
// shrine_pos(), has_upstairs(), has_dnstairs(); src/dungeon.c induced_align()
//
// Swamps (mkswamp()) are made at once: pools in a checkerboard with eels and piranhas, and fungi.
// Not ported (DEVIATIONS.md "Special rooms"): the wizard-mode SHOPTYPE and pick_room()'s
// `|| wizard`, the swamp's level sounds (has_swamp).
import { levelDifficulty } from './levdiff';
import { medusaDepth } from './levelflags';
import type { Ctx, DefId, Level, Pos, Room } from '@nh/core';
import { cellIndex, insideRoom, isPlainFloor, itemsAt, roomHas, trapAt } from '@nh/core';
import { monsterIdAt } from './combat';
import { makemon, mkclass } from './generation';
import { altarOf, type Aligntyp } from './aligntyp';
import { TEMPLE } from './epri';
import { priestini } from './priest';
import { antholemon } from './roommon';
import { mkshop } from './shknam';
import { somexyspaceTry } from './somexy';
import { T, nexttodoor, setTerrain } from './terrain';
import { isGone } from './vanquished';
import { vaultRoom } from './vaultstate';
import {
  ANTHOLE,
  BARRACKS,
  BEEHIVE,
  COCKNEST,
  COURT,
  FILLED_ZOO_KINDS,
  LEPREHALL,
  MORGUE,
  SWAMP,
  ZOO,
  roomDoors,
} from './zoo';
import { delEngrAt } from './engr';

/**
 * Stairs in the room: its rectangle (stairs are never in its walls), a map-shaped room's cells
 * (m27: C's inside_room() of an irregular room). ref: src/mkroom.c inside_room()
 */
const inside = (level: Level, r: Room, x: number, y: number): boolean =>
  r.cells ? insideRoom(r, x, y, level) : x >= r.lx && x <= r.hx && y >= r.ly && y <= r.hy;

/**
 * Up stairs (or a ladder) inside the room. The branch stairs count as up stairs: C places them
 * after the special room, outside it (place_branch() avoids typed rooms), and here they already
 * exist. ref: src/mkroom.c has_upstairs()
 */
export function hasUpstairs(level: Level, room: Room): boolean {
  const b = level.branch?.pos;
  return (
    (level.up !== null && inside(level, room, level.up.x, level.up.y)) ||
    (b !== undefined && inside(level, room, b.x, b.y))
  );
}

/** Down stairs inside the room. ref: src/mkroom.c has_dnstairs() */
export function hasDnstairs(level: Level, room: Room): boolean {
  return level.down !== null && inside(level, room, level.down.x, level.down.y);
}

/** The indexes of NetHack's `svr.rooms[]`: the rooms that are not subrooms. */
const topRooms = (level: Level): number[] =>
  level.rooms.flatMap((r, i) => (r.parent === undefined ? [i] : []));

/**
 * An unused room, preferably with only one door: starting at a random room and wrapping round,
 * the first ordinary room with no up stairs (not strict: down stairs only 1 time in 3; strict:
 * none) that has one door, or else passes a 1 in 5 roll; the vault is a typed room, passed
 * over, and so are themed rooms (m27); a map-shaped ordinary room may be picked (its doors are
 * those on its edge). ref: src/mkroom.c pick_room() (no wizard shortcut)
 */
export function pickRoom(ctx: Ctx, level: Level, strict: boolean): number | null {
  const rooms = topRooms(level);
  const nroom = rooms.length;
  if (nroom === 0) return null;
  let k = ctx.rng.rn2(nroom);
  for (let i = nroom; i-- > 0; k++) {
    if (k === nroom) k = 0;
    const idx = rooms[k] as number;
    const sroom = level.rooms[idx] as Room;
    if (sroom.type !== undefined || sroom.themed) continue; // rtype != OROOM (a shaped room may)
    if (!strict) {
      if (hasUpstairs(level, sroom) || (hasDnstairs(level, sroom) && ctx.rng.rn2(3))) continue;
    } else if (hasUpstairs(level, sroom) || hasDnstairs(level, sroom)) continue;
    if (roomDoors(ctx, level, idx, true).length === 1 || !ctx.rng.rn2(5)) return idx;
  }
  return null;
}

/**
 * Types a room for a zoo-like kind (it is filled with the rest of the level). ref: src/mkroom.c
 * mkzoo()
 */
export function mkzoo(ctx: Ctx, level: Level, type: DefId): void {
  const sroom = pickRoom(ctx, level, false);
  const r = sroom === null ? undefined : level.rooms[sroom];
  if (r) r.type = type; // needfill = FILL_NORMAL: `filled` absent
}

/**
 * An altar's alignment where a random level makes one: the level's alignment, then the
 * dungeon's, each `pct` per cent of the time, else a random one. Random levels (the only callers)
 * are in the Dungeons of Doom, which with its ordinary levels has no alignment, so only the last
 * roll is drawn. ref: src/dungeon.c induced_align()
 */
export function inducedAlign(ctx: Pick<Ctx, 'rng'>): Aligntyp {
  return (ctx.rng.rn2(3) - 1) as Aligntyp;
}

/**
 * The room's centre (with even sizes one of the squares round the middle, by `rn2(2)` on each
 * axis), or, when that is not the room's own square (in a subroom: m27's themed rooms) or not
 * floor, ice or a cloud, the last square somexyspace() tried. ref: src/mkroom.c shrine_pos()
 */
export function shrinePos(ctx: Pick<Ctx, 'rng'>, level: Level, room: Room): Pos {
  let delta = room.hx - room.lx;
  let x = room.lx + Math.trunc(delta / 2);
  if (delta % 2 && ctx.rng.rn2(2)) x++;
  delta = room.hy - room.ly;
  let y = room.ly + Math.trunc(delta / 2);
  if (delta % 2 && ctx.rng.rn2(2)) y++;
  const t = level.palette[level.cells[cellIndex(level, x, y)] ?? -1];
  const idx = level.rooms.indexOf(room);
  if (
    (idx >= 0 && !roomHas(level, idx, x, y)) ||
    (t !== 'nh:floor' && t !== 'nh:ice' && t !== 'nh:cloud')
  )
    return somexyspaceTry(ctx, level, room).pos;
  return { x, y };
}

/**
 * Makes room `idx` a temple: its shrine (an altar of induced_align(80)) at shrine_pos() and the
 * priest beside it, at once. The wizard's `wiz:mkroom` uses it too. ref: src/mkroom.c mktemple()
 * after pick_room() (has_temple is not kept: the sanctuary asks the room)
 */
export function makeTemple(ctx: Ctx, level: Level, idx: number): void {
  const sroom = level.rooms[idx];
  if (!sroom) return;
  sroom.type = TEMPLE;
  // in temples, shrines are blessed altars located in the center of the room
  const spot = shrinePos(ctx, level, sroom);
  setTerrain(level, spot.x, spot.y, altarOf(inducedAlign(ctx)));
  priestini(ctx, level, idx, spot);
  // altarmask |= AM_SHRINE
  if (!level.shrines?.some((p) => p.x === spot.x && p.y === spot.y))
    (level.shrines ??= []).push({ x: spot.x, y: spot.y });
}

/** A temple in a room with no stairs. ref: src/mkroom.c mktemple() */
export function mktemple(ctx: Ctx, level: Level): void {
  const sroom = pickRoom(ctx, level, true);
  if (sroom !== null) makeTemple(ctx, level, sroom);
}

/**
 * Up to five tries at turning a random ordinary room without stairs into a swamp: every other
 * free square (no object, monster or trap, not next to a door) becomes a pool, the first with an
 * eel and then 1 in 4 of them (a giant eel 4 times in 5, else a piranha or an electric eel, as
 * mkclass() might make a kraken), and 1 in 4 of the squares between get a fungus.
 * ref: src/mkroom.c mkswamp() (Michiel Huisjes & Fred de Wilde)
 */
export function mkswamp(ctx: Ctx, level: Level): void {
  const rooms = topRooms(level);
  const nroom = rooms.length;
  if (nroom === 0) return;
  let eelct = 0;
  for (let i = 0; i < 5; i++) {
    // turn up to 5 rooms swampy
    const idx = rooms[ctx.rng.rn2(nroom)] as number;
    const sroom = level.rooms[idx] as Room;
    if (
      sroom.type !== undefined || // rtype != OROOM
      sroom.themed ||
      hasUpstairs(level, sroom) ||
      hasDnstairs(level, sroom)
    )
      continue;
    // satisfied; make a swamp
    sroom.type = SWAMP;
    for (let sx = sroom.lx; sx <= sroom.hx; sx++)
      for (let sy = sroom.ly; sy <= sroom.hy; sy++) {
        // IS_ROOM(), and this room's own square (not a subroom's; a shaped room's cell)
        if (!isPlainFloor(ctx.defs, level, sx, sy) || !roomHas(level, idx, sx, sy)) continue;
        if (
          itemsAt(ctx.defs, ctx.state, level.id, sx, sy).length > 0 ||
          monsterIdAt(ctx, { x: sx, y: sy }, level.id) !== null ||
          trapAt(level, sx, sy) ||
          nexttodoor(ctx, level, sx, sy)
        )
          continue;
        if ((sx + sy) % 2) {
          delEngrAt(ctx, level, sx, sy);
          setTerrain(level, sx, sy, T.pool);
          if (!eelct || !ctx.rng.rn2(4)) {
            // mkclass() won't do, as we might get kraken
            const pm = ctx.rng.rn2(5)
              ? 'nh:giant_eel'
              : ctx.rng.rn2(2)
                ? 'nh:piranha'
                : 'nh:electric_eel';
            makemon(
              ctx,
              ctx.defs.monster(pm),
              { x: sx, y: sy },
              { level: level.id, inMklev: true },
            );
            eelct++;
          }
        } else if (!ctx.rng.rn2(4)) {
          // swamps tend to be moldy
          const def = mkclass(ctx, 'F', levelDifficulty(ctx, level));
          makemon(ctx, def, { x: sx, y: sy }, { level: level.id, inMklev: true });
        }
      }
  }
}

/**
 * Makes a special room of `type`: a shop for any shop type, a temple, a swamp, else a zoo-like
 * room. ref: src/mkroom.c do_mkroom()
 */
export function doMkroom(ctx: Ctx, level: Level, type: DefId | 'shop'): void {
  if (type === 'shop') mkshop(ctx, level);
  else if (type === TEMPLE) mktemple(ctx, level);
  else if (type === SWAMP) mkswamp(ctx, level);
  else if (FILLED_ZOO_KINDS.includes(type)) mkzoo(ctx, level, type);
}

/**
 * Makes up to one special room on an ordinary level, by depth: a shop below the first level and
 * above Medusa's (no bound in an old game without her) when there are at least 3 rooms (4 on a
 * branch level) `rn2(depth) < 3` of the time, else below DL4 a throne room 1 time in 6, below DL5 a
 * leprechaun hall 1 in 8, below DL6 a zoo 1 in 7, below DL8 a temple 1 in 5, below DL9 a
 * beehive 1 in 5, below DL11 a morgue 1 in 6, below DL12 an anthole 1 in 8, below DL14 barracks
 * 1 in 4, below DL15 a swamp 1 in 6, below DL16 a cockatrice nest 1 in 8; the leprechaun hall,
 * beehive, barracks and nest only while their monster is not genocided or extinct, the anthole
 * while an ant is left. A vault raises the shop's room threshold by one. ref: src/mklev.c makelevel()
 */
export function mkSpecialRoom(ctx: Ctx, level: Level): void {
  const nroom = topRooms(level).length;
  // minimum number of rooms for a special room, one more with a vault (which nroom counts)
  const roomThreshold = (level.branch ? 4 : 3) + (vaultRoom(level) !== null ? 1 : 0);
  const uDepth = level.depth;
  const rn2 = (n: number): number => ctx.rng.rn2(n);
  const gone = (id: DefId): boolean => isGone(ctx.state, id); // G_GONE
  if (uDepth > 1 && uDepth < medusaDepth(ctx.state) && nroom >= roomThreshold && rn2(uDepth) < 3)
    doMkroom(ctx, level, 'shop');
  else if (uDepth > 4 && !rn2(6)) doMkroom(ctx, level, COURT);
  else if (uDepth > 5 && !rn2(8) && !gone('nh:leprechaun')) doMkroom(ctx, level, LEPREHALL);
  else if (uDepth > 6 && !rn2(7)) doMkroom(ctx, level, ZOO);
  else if (uDepth > 8 && !rn2(5)) doMkroom(ctx, level, TEMPLE);
  else if (uDepth > 9 && !rn2(5) && !gone('nh:killer_bee')) doMkroom(ctx, level, BEEHIVE);
  else if (uDepth > 11 && !rn2(6)) doMkroom(ctx, level, MORGUE);
  else if (uDepth > 12 && !rn2(8) && antholemon(ctx.state, ctx.defs, levelDifficulty(ctx, level)))
    doMkroom(ctx, level, ANTHOLE);
  else if (uDepth > 14 && !rn2(4) && !gone('nh:soldier')) doMkroom(ctx, level, BARRACKS);
  else if (uDepth > 15 && !rn2(6)) doMkroom(ctx, level, SWAMP);
  else if (uDepth > 16 && !rn2(8) && !gone('nh:cockatrice')) doMkroom(ctx, level, COCKNEST);
}
