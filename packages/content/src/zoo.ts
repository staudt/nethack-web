// Zoo-like special rooms: their fill (fill_zoo()) and the hero's first entry into one.
// A typed room (`Room.type` one of the kinds below) is filled when its level is made: by
// makelevel()'s special-room chain (mkroom.ts types it, this fills it) or a LevelDef region
// (`type: 'nh:zoo', filled: true`, Sokoban's zoo; its prize is in sokoprize.ts).
// ref: src/mkroom.c fill_zoo(), mk_zoo_thronemon(); src/mkobj.c mk_tt_object();
// src/sp_lev.c fill_special_room(); src/hack.c check_special_room()
//
// Not ported (DEVIATIONS.md "Special rooms"): `level.flags.has_*` (no level sounds) and the
// irregular room shape: a LevelDef zoo is the rectangle of its region, filled on its open squares
// and treated as irregular (the squares next to its first door stay empty), which is what
// Sokoban's zoo is.
import {
  cellIndex,
  getLevel,
  inBounds,
  inRooms,
  putIn,
  roomHas,
  sortedIds,
  type Ctx,
  type DefId,
  type EntityId,
  type Level,
  type ModApi,
  type MonsterDef,
  type Pos,
  type Room,
  reindex,
} from '@nh/core';
import { levelDifficulty } from './levdiff';
import { makemon } from './generation';
import { makeGrave } from './grave';
import { setGraveyard } from './graveyard';
import { MPLAYERS } from './mondata';
import { mkgold, mksobj } from './items';
import { setCorpsenm } from './corpses';
import { mkobj, mkobjAt, mksobjCorpse, mksobjFull, mksobjStatue } from './mkobj';
import { heroSees, mongets } from './mongear';
import { monNam } from './perception';
import { P, heroHas } from './props';
import { antholemon, courtmon, morguemon, squadmon } from './roommon';
import { cellsEdgeWhere, isIrregular, somexyspaceTry } from './somexy';
import { T, setTerrain, terrainIdAt } from './terrain';

/** ref: include/mkroom.h ZOO */
export const ZOO: DefId = 'nh:zoo';
/** ref: include/mkroom.h COURT (a throne room) */
export const COURT: DefId = 'nh:court';
/** ref: include/mkroom.h LEPREHALL */
export const LEPREHALL: DefId = 'nh:leprechaun_hall';
/** ref: include/mkroom.h BEEHIVE */
export const BEEHIVE: DefId = 'nh:beehive';
/** ref: include/mkroom.h MORGUE */
export const MORGUE: DefId = 'nh:morgue';
/** ref: include/mkroom.h BARRACKS */
export const BARRACKS: DefId = 'nh:barracks';
/** ref: include/mkroom.h SWAMP */
export const SWAMP: DefId = 'nh:swamp';
/** ref: include/mkroom.h COCKNEST */
export const COCKNEST: DefId = 'nh:cockatrice_nest';
/** ref: include/mkroom.h ANTHOLE */
export const ANTHOLE: DefId = 'nh:anthole';

/** The kinds fill_special_room() hands to fill_zoo(). */
const ZOO_KINDS: readonly DefId[] = [
  COURT,
  ZOO,
  BEEHIVE,
  ANTHOLE,
  COCKNEST,
  LEPREHALL,
  MORGUE,
  BARRACKS,
];

/** The kinds fill_zoo() can fill so far (the others arrive with their monsters). */
export const FILLED_ZOO_KINDS: readonly DefId[] = [
  COURT,
  ZOO,
  LEPREHALL,
  BEEHIVE,
  COCKNEST,
  ANTHOLE,
  MORGUE,
  BARRACKS,
];

/** ref: src/sp_lev.c fill_special_room() (the fill_zoo() cases) */
export function isZooKind(type: DefId | undefined): boolean {
  return type !== undefined && ZOO_KINDS.includes(type);
}

const SDOORS: ReadonlySet<DefId> = new Set([
  T.sdoor_v,
  T.sdoor_h,
  T.sdoor_locked_v,
  T.sdoor_locked_h,
  T.sdoor_tree_v,
  T.sdoor_tree_h,
  T.sdoor_tree_locked_v,
  T.sdoor_tree_locked_h,
]);

/**
 * The room's doors, in the order NetHack links them (link_doors_rooms(): y outer, x inner, each
 * new door inserted at `fdoor`), so the last one found is `doors[sroom->fdoor]`. A door is on
 * the room's boundary, orthogonally next to one of its squares (shared_with_room()). `secret`:
 * secret doors count too (add_door() keeps them, so a random room's doorct does).
 * ref: src/sp_lev.c link_doors_rooms(), maybe_add_door(); src/mklev.c add_door()
 */
export function roomDoors(
  ctx: Pick<Ctx, 'defs'>,
  level: Level,
  roomIndex: number,
  secret = false,
): Pos[] {
  const r = level.rooms[roomIndex];
  if (!r) return [];
  const isDoor = (x: number, y: number): boolean => {
    const id = level.palette[level.cells[cellIndex(level, x, y)] ?? 0];
    return (
      id !== undefined && (ctx.defs.terrain(id).door !== undefined || (secret && SDOORS.has(id)))
    );
  };
  // a map-shaped room (m27): the doors on its edge (`roomno == rmno`)
  if (r.cells) return cellsEdgeWhere(level, roomIndex, isDoor);
  const out: Pos[] = [];
  for (let y = r.ly - 1; y <= r.hy + 1; y++)
    for (let x = r.lx - 1; x <= r.hx + 1; x++) {
      const edgeX = x === r.lx - 1 || x === r.hx + 1;
      const edgeY = y === r.ly - 1 || y === r.hy + 1;
      if (edgeX === edgeY || !inBounds(level, x, y)) continue; // inside, or a corner
      if (isDoor(x, y)) out.push({ x, y });
    }
  return out;
}

/** ref: src/hack.c distmin() */
const distmin = (x1: number, y1: number, x2: number, y2: number): number =>
  Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2));

/**
 * The ruler of a throne room on his throne square: an ogre king (`rnd(level_difficulty())` above
 * 9), an Elvenking (above 5), a dwarf king (above 2) or a gnome king, asleep, hostile, with a
 * mace "to pound in judgment". ref: src/mkroom.c mk_zoo_thronemon()
 */
function mkZooThronemon(
  ctx: Ctx,
  level: Level,
  pos: Pos,
  difficulty: number,
  inMklev: boolean,
): void {
  const i = ctx.rng.rnd(difficulty);
  const pm =
    i > 9 ? 'nh:ogre_king' : i > 5 ? 'nh:elvenking' : i > 2 ? 'nh:dwarf_king' : 'nh:gnome_king';
  const id = makemon(ctx, ctx.defs.monster(pm), pos, { level: level.id, inMklev });
  const m = id === null ? undefined : ctx.state.entities[String(id)]?.c.monster;
  if (id === null || !m) return;
  m.asleep = true;
  m.peaceful = false; // set_malign(): computed from peacefulness here
  mongets(ctx, id, 'nh:mace');
}

/**
 * Fills a zoo-like room: on each of its squares a sleeping monster of the room's kind (alone),
 * and for zoos and leprechaun halls a pile of gold that grows with the distance from the room's
 * door (`doors[fdoor]`), out of `500 * level_difficulty()` in all (then `5 * level_difficulty()`
 * a square). A beehive's queen is on its centre square (a LevelDef region's free square when the
 * centre is not one) among killer bees, with royal jelly; a cockatrice nest has statues, an
 * anthole food, barracks squadmon()'s soldiers and boxes (fillSquareExtras()).
 * A throne room gets its ruler on a free square first, courtiers made hostile, then
 * the throne under the ruler and the royal coffers: a chest holding `rn1(50 *
 * level_difficulty(), 10)` gold. A regular room (one level generation made) leaves out the
 * squares on the side of its door; a LevelDef region is irregular: the squares within one of that
 * door are left out. `inMklev`: made with the level (false for the wizard's mkroom).
 * ref: src/mkroom.c fill_zoo()
 */
export function fillZoo(ctx: Ctx, level: Level, roomIndex: number, inMklev = true): void {
  const room = level.rooms[roomIndex];
  const type = room?.type;
  if (!room || type === undefined) return;
  const difficulty = levelDifficulty(ctx, level);
  // a LevelDef region (Sokoban's zoo) is irregular, and so are a map-shaped room and a room with
  // subrooms (m27's themed rooms: lspo_region(), and lspo_room() makes the parent irregular);
  // other rooms made by level generation or a RoomDef are not
  const sub = isIrregular(level, roomIndex);
  const irregular = (level.def !== undefined && room.defPath === undefined) || sub;
  const doors = roomDoors(ctx, level, roomIndex, !irregular || sub);
  const door = doors[doors.length - 1]; // svd.doors[sroom->fdoor]
  let goldlim = 0;
  let throne: Pos = { x: 0, y: 0 };
  if (type === COURT) {
    const placed = findThrone(level, room);
    if (placed) throne = placed;
    else {
      // don't place throne on top of stairs
      let i = 100;
      let tried: { pos: Pos; ok: boolean };
      do tried = somexyspaceTry(ctx, level, room);
      while (!tried.ok && --i > 0); // occupied(tx, ty): somexyspace() already checked it
      throne = tried.pos;
    }
    mkZooThronemon(ctx, level, throne, difficulty, inMklev);
  } else if (type === BEEHIVE) {
    throne = {
      x: room.lx + Math.trunc((room.hx - room.lx + 1) / 2),
      y: room.ly + Math.trunc((room.hy - room.ly + 1) / 2),
    };
    // (a shaped room or one with subrooms: C's `roomno != rmno || edge`)
    if (
      irregular &&
      (sub
        ? !roomHas(level, roomIndex, throne.x, throne.y)
        : !spacePos(ctx, level, throne.x, throne.y))
    ) {
      // center might not be valid, so put queen elsewhere
      throne = somexyspaceTry(ctx, level, room).pos;
    }
  } else if (type === ZOO || type === LEPREHALL) goldlim = 500 * difficulty;

  for (let sx = room.lx; sx <= room.hx; sx++)
    for (let sy = room.ly; sy <= room.hy; sy++) {
      const id = terrainIdAt(level, sx, sy);
      const t = id === undefined ? undefined : ctx.defs.terrain(id);
      if (!t?.passable || t.door !== undefined) continue; // !SPACE_POS(), not a room square
      if (sub && !roomHas(level, roomIndex, sx, sy)) continue; // roomno != rmno || edge
      if (door) {
        if (irregular) {
          if (distmin(sx, sy, door.x, door.y) <= 1) continue;
        } else if (
          (sx === room.lx && door.x === sx - 1) ||
          (sx === room.hx && door.x === sx + 1) ||
          (sy === room.ly && door.y === sy - 1) ||
          (sy === room.hy && door.y === sy + 1)
        )
          continue;
      }
      // don't place monster on explicitly placed throne
      if (type === COURT && id === T.throne) continue;
      const mdef =
        type === BEEHIVE
          ? ctx.defs.monster(sx === throne.x && sy === throne.y ? 'nh:queen_bee' : 'nh:killer_bee')
          : zooMonster(ctx, type, difficulty, level);
      const mon = makemon(
        ctx,
        mdef,
        { x: sx, y: sy },
        { level: level.id, asleep: true, nogroup: true, inMklev },
      );
      const m = mon === null ? undefined : ctx.state.entities[String(mon)]?.c.monster;
      if (m) {
        m.asleep = true;
        if (type === COURT && m.peaceful) m.peaceful = false; // set_malign() follows it
      }
      if (type === ZOO || type === LEPREHALL) {
        let i: number;
        if (door) {
          const distval = (sx - door.x) ** 2 + (sy - door.y) ** 2; // dist2()
          i = distval * distval; // sq(distval)
        } else i = goldlim;
        if (i >= goldlim) i = 5 * difficulty;
        goldlim -= i;
        mkgold(ctx, ctx.rng.rn2(i) + 10, { level: level.id, x: sx, y: sy }); // rn1(i, 10)
      } else fillSquareExtras(ctx, level, type, { x: sx, y: sy }, inMklev);
    }
  if (type === COURT) {
    setTerrain(level, throne.x, throne.y, T.throne);
    const mm = somexyspaceTry(ctx, level, room).pos;
    const quan = ctx.rng.rn2(50 * difficulty) + 10; // rn1(50 * level_difficulty(), 10)
    // the royal coffers
    const chest = mksobjFull(
      ctx,
      ctx.defs.object('nh:chest'),
      { at: { level: level.id, x: mm.x, y: mm.y } },
      { level: level.id, inMklev },
    );
    addGold(ctx, chest, quan);
    const it = ctx.state.entities[String(chest)]?.c.item;
    if (it) it.spe = 2; // so it can be found later
  }
}

/** SPACE_POS(): a passable room square, not a door. */
function spacePos(ctx: Ctx, level: Level, x: number, y: number): boolean {
  const id = terrainIdAt(level, x, y);
  const t = id === undefined ? undefined : ctx.defs.terrain(id);
  return t?.passable === true && t.door === undefined;
}

/**
 * fill_zoo()'s objects on a square after its monster: a beehive's lump of royal jelly (1 in 3), a
 * barracks' payroll, a large box or a chest (1 in 20), a cockatrice nest's statue of a would-be
 * adventurer holding `rn2(5)` random objects (1 in 3), an anthole's random food (1 in 3), a
 * morgue's would-be adventurer's corpse (1 in 5), "lots of treasure buried with dead" (a large
 * box or a chest, 1 in 10) and a grave with an epitaph (1 in 5, on a floor square without a trap).
 * ref: src/mkroom.c fill_zoo()
 */
function fillSquareExtras(ctx: Ctx, level: Level, type: DefId, p: Pos, inMklev: boolean): void {
  const at = { level: level.id, x: p.x, y: p.y };
  const gen = { level: level.id, inMklev };
  if (type === BEEHIVE) {
    if (!ctx.rng.rn2(3)) mksobjFull(ctx, ctx.defs.object('nh:lump_of_royal_jelly'), { at }, gen);
  } else if (type === BARRACKS) {
    // the payroll and some loot
    if (!ctx.rng.rn2(20)) {
      const box = ctx.rng.rn2(3) ? 'nh:large_box' : 'nh:chest';
      mksobjFull(ctx, ctx.defs.object(box), { at }, gen);
    }
  } else if (type === COCKNEST) {
    if (!ctx.rng.rn2(3)) {
      const sobj = mkTtObject(ctx, 'nh:statue', at, inMklev);
      for (let i = ctx.rng.rn2(5); i; i--) {
        // add_to_container(sobj, mkobj(RANDOM_CLASS, FALSE)); a statue is not a core container
        const o = mkobj(ctx, 'random', { level: level.id, inMklev, artif: false });
        const it = o === null ? undefined : ctx.state.entities[String(o)]?.c.item;
        if (it) {
          it.containedIn = sobj;
          it.placed = ctx.state.seq++;
          reindex(ctx.state, ctx.state.entities[String(o)]);
        }
      }
    }
  } else if (type === ANTHOLE) {
    if (!ctx.rng.rn2(3)) mkobjAt(ctx, 'food', at, inMklev);
  } else if (type === MORGUE) {
    if (!ctx.rng.rn2(5)) mkTtObject(ctx, 'nh:corpse', at, inMklev);
    // lots of treasure buried with dead
    if (!ctx.rng.rn2(10)) {
      const box = ctx.rng.rn2(3) ? 'nh:large_box' : 'nh:chest';
      mksobjFull(ctx, ctx.defs.object(box), { at }, gen);
    }
    if (!ctx.rng.rn2(5)) makeGrave(ctx, level, p.x, p.y, null);
  }
}

/**
 * A corpse or statue "named after someone listed in the scoreboard file". There is no record
 * file: get_rnd_toptenentry()'s `rnd(10)` rank roll finds no entry (as with an empty record), so
 * the object is of a random player monster, `rn1(13, PM_ARCHEOLOGIST)`, unnamed. A statue is made uninitialized
 * (player statues never contain books). ref: src/mkobj.c mk_tt_object(), src/topten.c
 * tt_oname(), get_rnd_toptenentry()
 */
export function mkTtObject(
  ctx: Ctx,
  kind: 'nh:corpse' | 'nh:statue',
  at: { level: Level['id']; x: number; y: number },
  inMklev = true,
): EntityId {
  const gen = { level: at.level, inMklev };
  const def = ctx.defs.object(kind);
  const id =
    kind === 'nh:statue'
      ? mksobjStatue(ctx, def, { at, init: false, artif: false }, gen)
      : mksobjCorpse(ctx, def, { at, artif: false }, gen);
  ctx.rng.rnd(10); // rnd(sysopt.tt_oname_maxrank): the record is empty
  // rn1(PM_WIZARD - PM_ARCHEOLOGIST + 1, PM_ARCHEOLOGIST)
  const pm = MPLAYERS[ctx.rng.rn2(MPLAYERS.length)] ?? 'nh:human';
  if (kind === 'nh:corpse') setCorpsenm(ctx, id, pm, inMklev);
  else {
    const it = ctx.state.entities[String(id)]?.c.item;
    if (it) it.corpseOf = pm;
  }
  return id;
}

/** A throne already in the room (one a LevelDef or a wish put there). ref: fill_zoo() COURT */
function findThrone(level: Level, room: Room): Pos | null {
  for (let tx = room.lx; tx <= room.hx; tx++)
    for (let ty = room.ly; ty <= room.hy; ty++)
      if (terrainIdAt(level, tx, ty) === T.throne) return { x: tx, y: ty };
  return null;
}

/** add_to_container() of a new gold stack: merged with gold the chest already holds. */
function addGold(ctx: Ctx, chest: number, quan: number): void {
  for (const id of sortedIds(ctx.state)) {
    const it = ctx.state.entities[String(id)];
    if (it?.def === 'nh:gold_piece' && it.c.item?.containedIn === chest) {
      it.c.item.quantity += quan;
      return;
    }
  }
  const gold = mksobj(ctx, ctx.defs.object('nh:gold_piece'), { init: false, quantity: quan });
  putIn(ctx.defs, ctx.state, chest, gold);
}

/** The monster fill_zoo() makes on a square of a room of `type`; null: a random one. */
function zooMonster(
  ctx: Ctx,
  type: DefId,
  difficulty: number,
  level: Readonly<Level>,
): MonsterDef | null {
  if (type === COURT) return courtmon(ctx, difficulty);
  if (type === BARRACKS) return squadmon(ctx, difficulty);
  if (type === MORGUE) return morguemon(ctx, difficulty, level);
  if (type === LEPREHALL) return ctx.defs.monster('nh:leprechaun');
  if (type === COCKNEST) return ctx.defs.monster('nh:cockatrice');
  if (type === ANTHOLE) return antholemon(ctx.state, ctx.defs, difficulty);
  return null;
}

/**
 * Fills the zoo-like rooms of a new level that are not marked unfilled, in room order, after the
 * ordinary rooms and the shops. ref: src/sp_lev.c fill_special_room(), src/mklev.c makelevel()
 */
export function registerZoo(api: ModApi): void {
  api.on('newLevel', (ctx, level) => {
    for (let i = 0; i < level.rooms.length; i++) {
      const r = level.rooms[i];
      if (isZooKind(r?.type) && r?.filled !== false) fillZoo(ctx, level, i);
    }
    // ref: src/mklev.c mklev(): a level made with a morgue (has_morgue, filled or not) is a
    // graveyard
    if (level.rooms.some((r) => r.type === MORGUE)) setGraveyard(ctx, level.id);
  });
}

/**
 * The hero enters a zoo-like room for the first time: its entry message ("Welcome to David's
 * treasure zoo!", "You enter an opulent throne room!" (no throne: "an opulent room!"), "You enter
 * a leprechaun hall!", "a giant beehive!", "a disgusting nest!", "an anthole!", "a military
 * barracks!" while a soldier, sergeant, lieutenant or captain is in it, else "an abandoned
 * barracks.", "You have an uncanny feeling..." in a morgue: no clock, so never midnight's "Run
 * away!  Run away!"), then it becomes an ordinary room and, for zoos, throne rooms and morgues,
 * each monster in it wakes one time in three unless she is stealthy. ref: src/hack.c check_special_room(),
 * monstinroom(), wake_msg()
 */
export function enterZoo(ctx: Ctx, roomno: number): void {
  const level = getLevel(ctx.state);
  const room = level.rooms[roomno];
  const rt = room?.type;
  if (!room || rt === undefined) return;
  if (rt === ZOO) ctx.emit({ type: 'msg', key: 'zoo.welcome' });
  else if (rt === COURT)
    ctx.emit({
      type: 'msg',
      key: furniturePresent(level, roomno, T.throne) ? 'mkroom.court' : 'mkroom.court_no_throne',
    });
  else if (rt === LEPREHALL) ctx.emit({ type: 'msg', key: 'mkroom.leprehall' });
  else if (rt === BEEHIVE) ctx.emit({ type: 'msg', key: 'mkroom.beehive' });
  else if (rt === COCKNEST) ctx.emit({ type: 'msg', key: 'mkroom.cocknest' });
  else if (rt === ANTHOLE) ctx.emit({ type: 'msg', key: 'mkroom.anthole' });
  else if (rt === MORGUE)
    ctx.emit({ type: 'msg', key: 'mkroom.morgue' }); // never midnight()
  else if (rt === BARRACKS)
    ctx.emit({
      type: 'msg',
      key: SOLDIERS.some((pm) => monstinroom(ctx, level, roomno, pm))
        ? 'mkroom.barracks'
        : 'mkroom.barracks_abandoned',
    });
  delete room.type; // rtype = OROOM (before the room's monsters may wake)
  if (rt !== COURT && rt !== ZOO && rt !== SWAMP && rt !== MORGUE) return;
  for (const id of sortedIds(ctx.state)) {
    const e = ctx.state.entities[String(id)];
    const m = e?.c.monster;
    const p = e?.c.pos;
    if (!e || !m || id === ctx.state.playerId || p?.level !== level.id) continue;
    // C's `roomno == levl[mx][my].roomno`: its own squares, walls and doors (an irregular room's
    // edge), not a subroom's
    if (!inRooms(level, p.x, p.y).includes(roomno)) continue;
    if (heroHas(ctx.state, P.STEALTH) || ctx.rng.rn2(3) !== 0) continue;
    if (m.asleep && heroSees(ctx, p))
      ctx.emit({ type: 'msg', key: 'mon.wakes_up_calm', params: { mon: monNam(ctx, e) } });
    m.asleep = false;
  }
}

/** ref: src/hack.c check_special_room() BARRACKS */
const SOLDIERS: readonly DefId[] = ['nh:soldier', 'nh:sergeant', 'nh:lieutenant', 'nh:captain'];

/** A monster of type `pm` stands in the room (`in_rooms()`). ref: src/hack.c monstinroom() */
function monstinroom(ctx: Ctx, level: Level, roomno: number, pm: DefId): boolean {
  for (const id of sortedIds(ctx.state)) {
    const e = ctx.state.entities[String(id)];
    const p = e?.c.pos;
    if (
      e?.def === pm &&
      e.c.monster &&
      p?.level === level.id &&
      inRooms(level, p.x, p.y).includes(roomno)
    )
      return true;
  }
  return false;
}

/**
 * Some square of the room holds terrain `id` ("the inside_room() check handles irregularly
 * shaped rooms": a shaped room's cells, not a subroom's squares). ref: src/hack.c
 * furniture_present()
 */
function furniturePresent(level: Level, roomno: number, id: DefId): boolean {
  const room = level.rooms[roomno];
  if (!room) return false;
  for (let y = room.ly; y <= room.hy; y++)
    for (let x = room.lx; x <= room.hx; x++)
      if (terrainIdAt(level, x, y) === id && roomHas(level, roomno, x, y)) return true;
  return false;
}
