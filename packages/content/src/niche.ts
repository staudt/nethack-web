// Niches: closets dug into the rock above or below an ordinary room, behind a door, a secret door
// or no door at all, some with a trap door (and "Vlad was here" in front of it), a level
// teleporter, iron bars, a corpse, a scroll of teleportation or a random object.
// ref: src/mklev.c make_niches(), makeniche(), place_niche(), finddpos(), dosdoor(), bydoor()
// Content makes them at the start of mklev's fill, right after the corridors' trapped doors and
// before the vault's draws (core has made the vault's geometry and its teleporter's niche by
// then: DEVIATIONS.md "Level generation").
import type { Ctx, DefId, Level, LevelId, ModApi, Pos, Room } from '@nh/core';
import { cellIndex, inBounds, isPlainFloor, roomHas, trapAt } from '@nh/core';
import { setDoorTrapped } from './btrapstate';
import { makeEngrAt, wipeEngrAt } from './engr';
import { makemon, mkclass } from './generation';
import { levelDifficulty } from './levdiff';
import { levelFlags } from './levelflags';
import { setMimicSym } from './mimicstate';
import { mkobj, mksobjCorpse, mksobjFull } from './mkobj';
import { setObjGender } from './gender';
import { setCorpsenm } from './corpses';
import { isRider } from './mondata';
import {
  T,
  isFurnitureId,
  isObstructedId,
  isSdoorId,
  isWallId,
  setTerrain,
  terrainIdAt,
} from './terrain';
import { TRAP, canFallThru, isHole, maketrap } from './trap';
import { isGone } from './vanquished';

/** ref: src/mklev.c dosdoor(): `svm.mvitals[PM_*_MIMIC].mvflags & G_GONE` for all three */
const MIMICS: readonly DefId[] = ['nh:small_mimic', 'nh:large_mimic', 'nh:giant_mimic'];

/** A door (any state, doorways included) or a secret door. ref: IS_DOOR() || typ == SDOOR */
function isDoorOrSdoor(ctx: Pick<Ctx, 'defs'>, id: DefId | undefined): boolean {
  return id !== undefined && (ctx.defs.terrain(id).door !== undefined || isSdoorId(id));
}

/** A door or secret door orthogonally next to x,y. ref: src/mklev.c bydoor() */
export function bydoor(ctx: Pick<Ctx, 'defs'>, level: Level, x: number, y: number): boolean {
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inBounds(level, nx, ny)) continue;
    if (isDoorOrSdoor(ctx, terrainIdAt(level, nx, ny))) return true;
  }
  return false;
}

/**
 * From difficulty 9 a trapped (not secret) door is, one time in 5 unless all three mimics are
 * genocided or extinct, a doorway with a mimic posing as the door instead. True when the mimic
 * was made. ref: src/mklev.c dosdoor() ("make a mimic instead")
 */
export function doorMimic(ctx: Ctx, level: Level, p: Pos): boolean {
  if (
    levelDifficulty(ctx, level) < 9 ||
    ctx.rng.rn2(5) ||
    MIMICS.every((id) => isGone(ctx.state, id))
  )
    return false;
  setTerrain(level, p.x, p.y, T.doorway);
  const id = makemon(ctx, mkclass(ctx, 'm', levelDifficulty(ctx, level)), p, {
    level: level.id,
    inMklev: true,
  });
  if (id !== null) setMimicSym(ctx, id, true);
  return true;
}

/**
 * A door on a niche's (horizontal) wall square: a secret one when asked and the square is still a
 * wall (locked 1 time in 5, trapped 1 in 20 from difficulty 4), else a doorway 2 times in 3 or an
 * open (1 in 5), locked (1 in 6 of the rest) or closed door, trapped 1 in 25 from difficulty 5
 * unless open (then maybe a mimic: {@link doorMimic}). No shop exists yet, so no shop door.
 * ref: src/mklev.c dosdoor() (add_door(): doors are found by scanning the walls here)
 */
function dosdoor(ctx: Ctx, level: Level, x: number, y: number, sdoor: boolean): void {
  // avoid S.doors on already made doors
  if (!isWallId(terrainIdAt(level, x, y))) sdoor = false;
  const diff = levelDifficulty(ctx, level);
  if (!sdoor) {
    let id: DefId = T.doorway;
    let trapped = false;
    // is it a locked door, closed, or a doorway?
    if (!ctx.rng.rn2(3)) {
      id = !ctx.rng.rn2(5) ? T.door_open_h : !ctx.rng.rn2(6) ? T.door_locked : T.door_closed;
      if (id !== T.door_open_h && diff >= 5 && !ctx.rng.rn2(25)) trapped = true;
    }
    setTerrain(level, x, y, id);
    if (trapped && !doorMimic(ctx, level, { x, y })) setDoorTrapped(ctx, level.id, x, y, true);
    return;
  }
  setTerrain(level, x, y, !ctx.rng.rn2(5) ? T.sdoor_locked_h : T.sdoor_h);
  if (diff >= 4 && !ctx.rng.rn2(20)) setDoorTrapped(ctx, level.id, x, y, true);
}

/** The room's own floor square (C's `roomno`): in its rectangle, not in a subroom (m27). */
const inRoom = (level: Level, r: Readonly<Room>, x: number, y: number): boolean =>
  roomHas(level, level.rooms.indexOf(r as Room), x, y);

/**
 * A good door spot on the room's wall: none on an unjoined room (`needjoining`), else a wall,
 * door or secret door square not next to another door, with the room's own unobstructed floor
 * one step inwards. ref: src/mklev.c good_rm_wall_doorpos()
 */
function goodRmWallDoorpos(
  ctx: Pick<Ctx, 'defs'>,
  level: Level,
  x: number,
  y: number,
  inward: number,
  room: Readonly<Room>,
): boolean {
  if (!inBounds(level, x, y) || room.joined === false) return false;
  const id = terrainIdAt(level, x, y);
  if (!(isWallId(id) || isDoorOrSdoor(ctx, id))) return false;
  if (bydoor(ctx, level, x, y)) return false;
  const ty = y + inward;
  if (!inBounds(level, x, ty) || isObstructedId(terrainIdAt(level, x, ty))) return false;
  return inRoom(level, room, x, ty);
}

/**
 * x,y when it is a good door spot, else (m27: an irregular room, whose wall may lie inside its
 * rectangle) the first good one met walking inwards over stone and corridor while still in the
 * rectangle; null when none. ref: src/mklev.c finddpos_shift()
 */
function finddposShift(
  ctx: Pick<Ctx, 'defs'>,
  level: Level,
  x: number,
  y: number,
  inward: number,
  room: Readonly<Room>,
): Pos | null {
  if (goodRmWallDoorpos(ctx, level, x, y, inward, room)) return { x, y };
  if (!room.cells) return null;
  const open = (py: number): boolean => {
    if (!inBounds(level, x, py)) return false;
    const id = terrainIdAt(level, x, py);
    return id === T.stone || id === T.corr;
  };
  let ry = y;
  let fail = false;
  while (!fail && open(ry)) {
    ry += inward;
    if (goodRmWallDoorpos(ctx, level, x, ry, inward, room)) return { x, y: ry };
    if (!open(ry)) fail = true;
    if (x < room.lx || x > room.hx || ry < room.ly || ry > room.hy) fail = true;
  }
  return null;
}

/**
 * A door spot on the room's top (`dy` -1) or bottom (`dy` 1) wall: 20 random tries, then every
 * square in order; null when none is good. ref: src/mklev.c finddpos() (DIR_N, DIR_S)
 */
function finddpos(ctx: Ctx, level: Level, dy: 1 | -1, room: Readonly<Room>): Pos | null {
  const x1 = room.lx;
  const x2 = room.hx;
  const y = dy === 1 ? room.hy + 1 : room.ly - 1;
  // try random points
  for (let tryct = 0; tryct < 20; tryct++) {
    const x = x2 - x1 ? ctx.rng.rn2(x2 - x1 + 1) + x1 : x1;
    const p = finddposShift(ctx, level, x, y, -dy, room);
    if (p) return p;
  }
  // try all the points
  for (let x = x1; x <= x2; x++) {
    const p = finddposShift(ctx, level, x, y, -dy, room);
    if (p) return p;
  }
  return null;
}

/**
 * C's `doorct`: the doors and secret doors on the room's walls (corners excluded); an irregular
 * room's (m27) next to its cells.
 */
function doorct(ctx: Pick<Ctx, 'defs'>, level: Level, r: Readonly<Room>): number {
  let n = 0;
  const at = (x: number, y: number): void => {
    if (inBounds(level, x, y) && isDoorOrSdoor(ctx, terrainIdAt(level, x, y))) n++;
  };
  if (r.cells) {
    const index = level.rooms.indexOf(r as Room);
    for (let x = r.lx - 1; x <= r.hx + 1; x++)
      for (let y = r.ly - 1; y <= r.hy + 1; y++) {
        if (roomHas(level, index, x, y)) continue;
        let near = false;
        for (let dx = -1; dx <= 1 && !near; dx++)
          for (let dy = -1; dy <= 1 && !near; dy++) near = roomHas(level, index, x + dx, y + dy);
        if (near) at(x, y);
      }
    return n;
  }
  for (let x = r.lx; x <= r.hx; x++) {
    at(x, r.ly - 1);
    at(x, r.hy + 1);
  }
  for (let y = r.ly; y <= r.hy; y++) {
    at(r.lx - 1, y);
    at(r.hx + 1, y);
  }
  return n;
}

/**
 * A niche spot for the room: a door spot on its bottom (`rn2(2)`) or top wall with stone behind
 * it and, in front, room floor that is neither water nor furniture (the stairs, at this point).
 * ref: src/mklev.c place_niche(), cardinal_nextto_room()
 */
function placeNiche(
  ctx: Ctx,
  level: Level,
  room: Readonly<Room>,
): { x: number; y: number; dy: 1 | -1 } | null {
  const dy: 1 | -1 = ctx.rng.rn2(2) ? 1 : -1;
  const dd = finddpos(ctx, level, dy, room);
  if (!dd) return null;
  const { x, y } = dd;
  const behind = inBounds(level, x, y + dy) ? terrainIdAt(level, x, y + dy) : undefined;
  const front = inBounds(level, x, y - dy) ? terrainIdAt(level, x, y - dy) : undefined;
  if (behind !== T.stone || front === undefined) return null;
  if (ctx.defs.terrain(front).liquid !== undefined || isFurnitureId(ctx.defs, front)) return null;
  // cardinal_nextto_room(): a square of the room orthogonally next to the door spot
  if (!(
    inRoom(level, room, x - 1, y) ||
    inRoom(level, room, x + 1, y) ||
    inRoom(level, room, x, y - 1) ||
    inRoom(level, room, x, y + 1)
  ))
    return null;
  return { x, y, dy };
}

/**
 * The words in the dust in front of a trapped niche. ref: src/mklev.c trap_engravings[]
 * (TELEP_TRAP's "ad aerarium" is the vault's: vault.ts)
 */
const TRAP_ENGRAVINGS: Readonly<Record<DefId, string>> = {
  [TRAP.trapdoor]: 'Vlad was here',
  [TRAP.levelTele]: 'ad aerarium',
};

/** C's `special_corpse()`: lizards, lichens, Riders and trolls (their timers differ). */
const specialCorpse = (ctx: Pick<Ctx, 'defs'>, mon: DefId | undefined): boolean =>
  mon === 'nh:lizard' ||
  mon === 'nh:lichen' ||
  isRider(mon) ||
  (mon !== undefined && ctx.defs.isMonster(mon) && ctx.defs.monster(mon).glyph.ch === 'T');

/**
 * One niche: up to 8 tries at a random room (not one of the special kinds, and one with a single
 * door only 1 time in 5) with a niche spot. A trapped niche, or 1 time in 4 an untrapped one, is
 * a secret corridor square behind a secret door. Its trap is once-only but for the rocks: a trap
 * door (maketrap() turns the secret corridor into a corridor for it) or, where she cannot fall
 * through, a falling rock trap or a level teleporter, which wait in {@link nicheTraps} until the
 * corridor is found (traps live only on plain floor: DEVIATIONS.md "Level generation"); the
 * trap's words are written in the dust in front of the door and aged by `wipe_engr_at(5)`.
 * Otherwise the niche is a corridor square behind a door (6 times in 7: secret 4 in 5) or a
 * closed-off closet: iron bars for its wall 1 time in 5 (with a human corpse inside 2 in 3 of
 * those), a scroll of teleportation unless the level forbids teleporting, and a random object 1
 * time in 3. ref: src/mklev.c makeniche()
 */
export function makeniche(ctx: Ctx, level: Level, trapType: DefId | null): void {
  const rooms = level.rooms.filter((r) => r.parent === undefined);
  for (let vct = 8; vct-- > 0;) {
    const aroom = rooms[ctx.rng.rn2(rooms.length)];
    if (!aroom || aroom.type !== undefined || aroom.themed) continue; // not an ordinary room
    if (doorct(ctx, level, aroom) === 1 && ctx.rng.rn2(5)) continue;
    const spot = placeNiche(ctx, level, aroom);
    if (!spot) continue;
    const { x: xx, y: yy, dy } = spot;
    if (trapType !== null || !ctx.rng.rn2(4)) {
      setTerrain(level, xx, yy + dy, T.scorr);
      if (trapType !== null) {
        let kind: DefId = trapType;
        if (isHole(kind) && !canFallThru(ctx.state, level)) kind = TRAP.rock;
        if (isHole(kind)) {
          // maketrap(): a hole in a secret corridor makes it a corridor
          setTerrain(level, xx, yy + dy, T.corr);
          maketrap(ctx, level.id, xx, yy + dy, kind, { inMklev: true }).once = true;
        } else addNicheTrap(ctx, level, xx, yy + dy, kind);
        const words = Object.hasOwn(TRAP_ENGRAVINGS, kind) ? TRAP_ENGRAVINGS[kind] : undefined;
        if (words !== undefined) {
          makeEngrAt(ctx, level, xx, yy - dy, words, null, 0, 'dust', { inMklev: true });
          wipeEngrAt(ctx, level, xx, yy - dy, 5, false); // age it a little
        }
      }
      dosdoor(ctx, level, xx, yy, true);
    } else {
      setTerrain(level, xx, yy + dy, T.corr);
      if (ctx.rng.rn2(7)) dosdoor(ctx, level, xx, yy, ctx.rng.rn2(5) !== 0);
      else {
        const at = { level: level.id, x: xx, y: yy + dy };
        // inaccessible niches occasionally have iron bars
        if (!ctx.rng.rn2(5) && isWallId(terrainIdAt(level, xx, yy))) {
          setTerrain(level, xx, yy, T.iron_bars);
          if (ctx.rng.rn2(3)) {
            // mkcorpstat(CORPSE, NULL, mkclass(S_HUMAN, 0), ..., CORPSTAT_INIT)
            const human = mkclass(ctx, '@', levelDifficulty(ctx, level), [], { level });
            const id = mksobjCorpse(
              ctx,
              ctx.defs.object('nh:corpse'),
              { at, artif: false },
              {
                level: level.id,
                inMklev: true,
              },
            );
            // `otmp->spe = corpstatflags & CORPSTAT_SPE_VAL`: no gender (mksobj()'s is overwritten)
            setObjGender(ctx, id, 2);
            const it = ctx.state.entities[String(id)]?.c.item;
            if (human && it) {
              if (specialCorpse(ctx, it.corpseOf) || specialCorpse(ctx, human.id))
                setCorpsenm(ctx, id, human.id, true);
              else it.corpseOf = human.id;
            }
          }
        }
        if (levelFlags(ctx, level).noteleport !== true)
          mksobjFull(
            ctx,
            ctx.defs.object(SCR_TELEPORTATION),
            { at, artif: false },
            { level: level.id, inMklev: true },
          );
        if (!ctx.rng.rn2(3)) mkobj(ctx, 'random', { at, inMklev: true });
      }
    }
    return;
  }
}

const SCR_TELEPORTATION: DefId = 'nh:scroll_of_teleportation';

/**
 * The level's niches: `rnd(nroom / 2 + 1)` of them; deeper than 15 on a level that allows
 * teleporting, one may hold a level teleporter, and between depths 6 and 24 one may hold a trap
 * door ("Vlad was here"), each 1 time in 6 and only once. Random levels only (not the Rogue
 * level). ref: src/mklev.c make_niches()
 */
export function makeNiches(ctx: Ctx, level: Level): void {
  const nroom = level.rooms.filter((r) => r.parent === undefined).length;
  let ct = ctx.rng.rnd((nroom >> 1) + 1);
  const dep = level.depth;
  let ltptr = levelFlags(ctx, level).noteleport !== true && dep > 15;
  let vamp = dep > 5 && dep < 25;
  while (ct--) {
    if (ltptr && !ctx.rng.rn2(6)) {
      ltptr = false;
      makeniche(ctx, level, TRAP.levelTele);
    } else if (vamp && !ctx.rng.rn2(6)) {
      vamp = false;
      makeniche(ctx, level, TRAP.trapdoor);
    } else makeniche(ctx, level, null);
  }
}

// ---------------------------------------------------------------------------------------------
// the traps waiting in secret corridors

type NicheTable = Record<LevelId, Record<string, DefId>>;

function nicheTable(state: Ctx['state'], create: boolean): NicheTable | null {
  const nh = state.modData['nh'] as { nicheTraps?: NicheTable } | undefined;
  if (nh?.nicheTraps) return nh.nicheTraps;
  if (!create) return null;
  const d = (state.modData['nh'] ??= {}) as { nicheTraps?: NicheTable };
  d.nicheTraps = {};
  return d.nicheTraps;
}

function addNicheTrap(
  ctx: Pick<Ctx, 'state'>,
  level: Level,
  x: number,
  y: number,
  def: DefId,
): void {
  const t = nicheTable(ctx.state, true) as NicheTable;
  (t[level.id] ??= {})[String(cellIndex(level, x, y))] = def;
}

/**
 * The traps still hidden in the level's niches (`modData.nh.nicheTraps[levelId]`, cell index to
 * trap kind), or an empty record.
 */
export function nicheTraps(
  state: Readonly<Ctx['state']>,
  levelId: LevelId,
): Readonly<Record<string, DefId>> {
  return nicheTable(state as Ctx['state'], false)?.[levelId] ?? {};
}

/**
 * Makes each niche trap whose secret corridor is no longer secret: unseen, once-only (but the
 * falling rock trap). A square that became anything but a corridor drops its trap.
 * ref: src/mklev.c makeniche() maketrap(), `ttmp->once = 1`
 */
export function revealNicheTraps(ctx: Ctx): void {
  const t = nicheTable(ctx.state, false);
  if (!t) return;
  for (const lid of Object.keys(t).sort()) {
    const cells = t[lid];
    const level = ctx.state.levels[lid];
    if (!cells || !level) {
      delete t[lid];
      continue;
    }
    for (const key of Object.keys(cells).sort((a, b) => Number(a) - Number(b))) {
      const cell = Number(key);
      const x = cell % level.width;
      const y = Math.trunc(cell / level.width);
      const id = terrainIdAt(level, x, y);
      if (id === T.scorr) continue;
      const def = cells[key];
      delete cells[key];
      if (
        def !== undefined &&
        id === T.corr &&
        isPlainFloor(ctx.defs, level, x, y) &&
        !trapAt(level, x, y)
      ) {
        const trap = maketrap(ctx, lid, x, y, def);
        if (def !== TRAP.rock) trap.once = true;
      }
    }
    if (Object.keys(cells).length === 0) delete t[lid];
  }
  if (Object.keys(t).length === 0)
    delete (ctx.state.modData['nh'] as { nicheTraps?: NicheTable }).nicheTraps;
}

/** Registers the niche traps' reveal, after each action and turn as the vault teleporter's. */
export function registerNiches(api: ModApi): void {
  api.on('afterAction', revealNicheTraps);
  api.on('endOfTurn', revealNicheTraps);
}
