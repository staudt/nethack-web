// The things of the themed fills (dat/themerms.lua's themeroom_fills[]): the fill was drawn in
// core while the rooms were made (themerms.ts themeroomFill(), recorded in `Level.themeFills`);
// this newLevel hook, registered before mklev's, makes each fill's monsters, objects, traps and
// terrain in its room, in the order the rooms were made, through sp_lev.ts as des.* would.
// ref: dat/themerms.lua themeroom_fills[]; src/sp_lev.c lspo_object(), create_object(),
// lspo_monster(), lspo_trap(), create_trap(), get_free_room_loc(), lspo_altar(), create_altar();
// src/nhlsel.c l_selection_iterate(), l_selection_rndcoord(); dat/nhlib.lua d(), shuffle(), align
import type { Ctx, DefId, Entity, Level, LevelContent, LevelDef, ModApi, Pos } from '@nh/core';
import { roomSomexy, VANILLA_TERRAIN } from '@nh/core';
import { A_CHAOTIC, A_LAWFUL, A_NEUTRAL, altarOf, type Aligntyp } from './aligntyp';
import { stackobj } from './items';
import { levelDifficulty } from './levdiff';
import { beginBurn } from './light';
import { mktrap } from './mklev';
import { eachSelRows, percent, selPercentage, selRndcoord, selRoom, setTer } from './selection';
import { createMonster, createObject, dry, getLocation, shuffle } from './sp_lev';
import { terrainIdAt } from './terrain';
import { TRAP } from './trap';
import { THEMERMS_ID } from './themetable';

/** The LevelDef the fills' des.* calls run under (only their room matters). */
const THEME_LDEF: LevelDef = { id: THEMERMS_ID, init: { style: 'rooms' } };

/** ref: dat/nhlib.lua math.random(n) = 1 + rn2(n) */
const random1 = (ctx: Ctx, n: number): number => 1 + ctx.rng.rn2(n);

/** ref: dat/nhlib.lua d(dice, faces): the sum of `dice` rolls of math.random(1, faces) */
function d(ctx: Ctx, dice: number, faces: number): number {
  let sum = 0;
  for (let i = 0; i < dice; i++) sum += random1(ctx, faces);
  return sum;
}

/** A fill's work in room `room` of the new level. */
type Fill = (ctx: Ctx, level: Level, room: number) => void;

/** des.monster(c) in the room. */
const desMonster = (ctx: Ctx, level: Level, room: number, c: Omit<LevelContent, 'kind'>) =>
  createMonster(ctx, level, { kind: 'monster', ...c }, THEME_LDEF, room);

/** des.object(c) in the room; `at` a Level cell (des.* takes it relative to the room). */
function desObject(
  ctx: Ctx,
  level: Level,
  room: number,
  c: Omit<LevelContent, 'kind'>,
  at?: Pos,
): Entity | undefined {
  const r = level.rooms[room];
  const spot = at && r ? { x: at.x - r.lx, y: at.y - r.ly } : {};
  const id = createObject(ctx, level, { kind: 'object', ...c, ...spot }, THEME_LDEF, room);
  return id === null ? undefined : ctx.state.entities[String(id)];
}

/** Plain room floor (C's `levl[x][y].typ == ROOM`). */
const isRoomFloor = (level: Level, p: Pos): boolean =>
  terrainIdAt(level, p.x, p.y) === VANILLA_TERRAIN.floor;

/**
 * A spot of plain floor in the room: `at` (or a random dry one) when it is floor, else random
 * room cells until one is (101 tries; C panics after them). ref: src/sp_lev.c
 * get_free_room_loc()
 */
function freeRoomLoc(ctx: Ctx, level: Level, room: number, at?: Pos): Pos | null {
  const p = at ?? getLocation(ctx, level, THEME_LDEF, (q) => dry(ctx, level, q), room);
  if (p && isRoomFloor(level, p)) return p;
  for (let trycnt = 0; trycnt <= 100; trycnt++) {
    const q = roomSomexy(ctx.rng, level, room);
    if (q && isRoomFloor(level, q)) return q;
  }
  return null;
}

/**
 * des.trap(kind[, x, y]) in the room: at plain floor (`at`, or random), with a giant spider on
 * a web unless `spiderOnWeb` is false. ref: src/sp_lev.c create_trap() (with croom)
 */
function desTrap(
  ctx: Ctx,
  level: Level,
  room: number,
  kind: DefId,
  at?: Pos,
  spiderOnWeb = true,
): void {
  const p = freeRoomLoc(ctx, level, room, at);
  if (p) mktrap(ctx, level, p, kind, !spiderOnWeb);
}

/** des.object's `buc = "not-blessed"`, then stackobj(). ref: src/sp_lev.c create_object() */
function notBlessed(ctx: Ctx, obj: Entity | undefined): void {
  const it = obj?.c.item;
  if (!obj || !it) return;
  if (it.buc === 'blessed') it.buc = 'uncursed'; // unbless()
  stackobj(ctx, obj.id);
}

/** ref: dat/themerms.lua "Trap room" */
const trapRoom: Fill = (ctx, level, room) => {
  const traps: DefId[] = [
    TRAP.arrow,
    TRAP.dart,
    TRAP.rock,
    TRAP.bear,
    TRAP.landmine,
    TRAP.sleepGas,
    TRAP.rust,
    TRAP.antiMagic,
  ];
  shuffle(ctx, traps);
  const locs = selPercentage(ctx.rng, level, selRoom(level, room), 30);
  eachSelRows(level, locs, (x, y) => desTrap(ctx, level, room, traps[0] as DefId, { x, y }));
};

/** ref: dat/themerms.lua "Boulder room" */
const boulderRoom: Fill = (ctx, level, room) => {
  const locs = selPercentage(ctx.rng, level, selRoom(level, room), 30);
  eachSelRows(level, locs, (x, y) => {
    if (percent(ctx, 50)) desObject(ctx, level, room, { id: 'nh:boulder' }, { x, y });
    else desTrap(ctx, level, room, TRAP.rolling, { x, y });
  });
};

/** ref: dat/themerms.lua "Spider nest" */
const spiderNest: Fill = (ctx, level, room) => {
  const spooders = levelDifficulty(ctx, level) > 8;
  const locs = selPercentage(ctx.rng, level, selRoom(level, room), 30);
  eachSelRows(level, locs, (x, y) => {
    // `spooders and percent(80)`: no draw when false
    desTrap(ctx, level, room, TRAP.web, { x, y }, spooders && percent(ctx, 80));
  });
};

/** ref: dat/themerms.lua "Massacre" (name_to_mon(): "priest"/"priestess" are aligned clerics) */
const MASSACRE: readonly DefId[] = [
  'nh:apprentice',
  'nh:warrior',
  'nh:ninja',
  'nh:thug',
  'nh:hunter',
  'nh:acolyte',
  'nh:abbot',
  'nh:page',
  'nh:attendant',
  'nh:neanderthal',
  'nh:chieftain',
  'nh:student',
  'nh:wizard',
  'nh:valkyrie',
  'nh:tourist',
  'nh:samurai',
  'nh:rogue',
  'nh:ranger',
  'nh:aligned_cleric', // "priestess"
  'nh:aligned_cleric', // "priest"
  'nh:monk',
  'nh:knight',
  'nh:healer',
  'nh:caveman', // "cavewoman"
  'nh:caveman',
  'nh:barbarian',
  'nh:archeologist',
];

const massacre: Fill = (ctx, level, room) => {
  let idx = ctx.rng.rn2(MASSACRE.length);
  for (let i = 0, n = d(ctx, 5, 5); i < n; i++) {
    if (percent(ctx, 10)) idx = ctx.rng.rn2(MASSACRE.length);
    desObject(ctx, level, room, { id: 'nh:corpse', montype: MASSACRE[idx] as DefId });
  }
};

/** ref: dat/themerms.lua "Statuary" */
const statuary: Fill = (ctx, level, room) => {
  for (let i = 0, n = d(ctx, 5, 5); i < n; i++) desObject(ctx, level, room, { id: 'nh:statue' });
  for (let i = 0, n = random1(ctx, 3); i < n; i++) desTrap(ctx, level, room, TRAP.statue);
};

/** ref: dat/themerms.lua "Light source" (only in unlit rooms: themetable.ts) */
const lightSource: Fill = (ctx, level, room) => {
  const lamp = desObject(ctx, level, room, { id: 'nh:oil_lamp' });
  if (lamp) beginBurn(ctx, lamp, false); // `lit = true`
};

/** nhlib.lua's `align` values. */
const ALIGNS: readonly Aligntyp[] = [A_LAWFUL, A_NEUTRAL, A_CHAOTIC];

/**
 * ref: dat/themerms.lua "Temple of the gods"; dat/nhlib.lua `align` (shuffled here for each
 * temple, not once per Lua state: DEVIATIONS.md "Themed rooms (m27)"); src/sp_lev.c
 * create_altar() (a plain altar: no shrine, no priest)
 */
const templeOfTheGods: Fill = (ctx, level, room) => {
  const align = [...ALIGNS];
  shuffle(ctx, align);
  for (const al of align) {
    const p = freeRoomLoc(ctx, level, room);
    if (p) setTer(level, p.x, p.y, altarOf(al));
  }
};

/** ref: dat/themerms.lua "Ghost of an Adventurer" */
const ghost: Fill = (ctx, level, room) => {
  const loc = selRndcoord(ctx.rng, level, selRoom(level, room));
  if (!loc) return;
  const r = level.rooms[room];
  if (!r) return;
  const rel = { x: loc.x - r.lx, y: loc.y - r.ly };
  desMonster(ctx, level, room, { id: 'nh:ghost', asleep: true, waiting: true, ...rel });
  const obj = (c: Omit<LevelContent, 'kind'>): void =>
    notBlessed(ctx, desObject(ctx, level, room, c, loc));
  if (percent(ctx, 65)) obj({ id: 'nh:dagger' });
  if (percent(ctx, 55)) obj({ class: 'weapon' });
  if (percent(ctx, 45)) {
    obj({ id: 'nh:bow' });
    obj({ id: 'nh:arrow' });
  }
  if (percent(ctx, 65)) obj({ class: 'armor' });
  if (percent(ctx, 20)) obj({ class: 'ring' });
  if (percent(ctx, 20)) obj({ class: 'scroll' });
};

/** ref: dat/themerms.lua "Storeroom" (each chest or mimic at a random spot of the room) */
const storeroom: Fill = (ctx, level, room) => {
  const locs = selPercentage(ctx.rng, level, selRoom(level, room), 30);
  eachSelRows(level, locs, () => {
    if (percent(ctx, 25)) desObject(ctx, level, room, { id: 'nh:chest' });
    else
      desMonster(ctx, level, room, {
        class: 'm',
        appearAs: { kind: 'object', id: 'nh:chest' },
      });
  });
};

/** ref: dat/themerms.lua "Meat" */
const MEATS: readonly DefId[] = [
  'nh:meatball',
  'nh:meatball',
  'nh:meat_ring',
  'nh:meat_stick',
  'nh:enormous_meatball',
];

const meat: Fill = (ctx, level, room) => {
  let i = d(ctx, 5, 5);
  while (i > 0) {
    const meatidx = random1(ctx, MEATS.length);
    desObject(ctx, level, room, { id: MEATS[meatidx - 1] as DefId });
    i -= meatidx;
  }
  if (levelDifficulty(ctx, level) > 8 && percent(ctx, 75))
    desMonster(ctx, level, room, { id: 'nh:flesh_golem', waiting: true });
};

/** The fills this module makes, by fill id (themetable.ts). */
const FILLS: Readonly<Record<string, Fill>> = {
  'nh:boulder_room': boulderRoom,
  'nh:spider_nest': spiderNest,
  'nh:trap_room': trapRoom,
  'nh:massacre': massacre,
  'nh:statuary': statuary,
  'nh:light_source': lightSource,
  'nh:temple_of_the_gods': templeOfTheGods,
  'nh:ghost_of_an_adventurer': ghost,
  'nh:storeroom': storeroom,
  'nh:meat': meat,
};

/**
 * Makes the themed fills of a new level in the order they were drawn (C makes each while its
 * room is made, before the corridors: DEVIATIONS.md "Themed rooms (m27)"). Fills of other mods
 * are left to them; mklev.ts's hook deletes the list after.
 */
export function makeThemeFills(ctx: Ctx, level: Level): void {
  for (const f of level.themeFills ?? []) {
    const fn = Object.hasOwn(FILLS, f.fill) ? FILLS[f.fill] : undefined;
    if (fn && level.rooms[f.room]) fn(ctx, level, f.room);
  }
}

/** Registers the fills' newLevel hook; before registerMklev() (which deletes the list). */
export function registerThemeFills(api: ModApi): void {
  api.on('newLevel', makeThemeFills);
}
