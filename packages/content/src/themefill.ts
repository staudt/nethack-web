// The things of the themed fills (dat/themerms.lua's themeroom_fills[]): the fill was drawn in
// core while the rooms were made (themerms.ts themeroomFill(), recorded in `Level.themeFills`);
// this newLevel hook, registered before mklev's, makes each fill's monsters, objects, traps and
// terrain in its room, in the order the rooms were made, through sp_lev.ts as des.* would.
// The fills whose work needs the finished level push it to themepost.ts's list (C's
// `postprocess`): the garden's walls, the buried treasure's engraving, the hub's traps.
// ref: dat/themerms.lua themeroom_fills[]; src/sp_lev.c lspo_object(), create_object(),
// lspo_monster(), lspo_trap(), create_trap(), get_free_room_loc(), lspo_altar(), create_altar(),
// lspo_feature(), lspo_gas_cloud(), lspo_terrain(); src/dig.c bury_an_obj();
// src/nhlsel.c l_selection_iterate(), l_selection_rndcoord(); dat/nhlib.lua d(), shuffle(), align
import type {
  Ctx,
  DefId,
  Entity,
  Json,
  Level,
  LevelContent,
  LevelDef,
  ModApi,
  Pos,
} from '@nh/core';
import { putIn, reindex, roomSomexy, VANILLA_TERRAIN } from '@nh/core';
import { A_CHAOTIC, A_LAWFUL, A_NEUTRAL, altarOf, type Aligntyp } from './aligntyp';
import { stackobj } from './items';
import { levelDifficulty } from './levdiff';
import { createGasCloudSelection } from './gascloud';
import { startMeltTimerAt } from './icestate';
import { beginBurn } from './light';
import { buryAnObj } from './bury';
import { isOrganic, objResists } from './material';
import { mktrap } from './mklev';
import {
  eachSelRows,
  percent,
  selCount,
  selFilterMapchar,
  selPercentage,
  selRndcoord,
  selRoom,
  setSel,
  setTer,
} from './selection';
import { createMonster, createObject, deleteContents, dry, getLocation, shuffle } from './sp_lev';
import { isFurnitureId, T, terrainIdAt } from './terrain';
import { TRAP } from './trap';
import { addThemePost } from './themepost';
import { MAUSOLEUM_FILL, THEMERMS_ID, WATER_VAULT_FILL } from './themetable';
import { messagesEn } from './messages.en';
import { readobjnam, wishNames } from './objnam_read';
import { mkWished } from './wish';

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

/** A fill's work in room `room` of the new level, with the data its theme recorded. */
type Fill = (ctx: Ctx, level: Level, room: number, data?: Json) => void;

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

/**
 * ref: dat/themerms.lua "Ice room": the room's floor iced over; one time in four each square gets
 * a melt timer of `1000 - level_difficulty() * 100 + rn2(1000)` turns (rows then columns)
 */
const iceRoom: Fill = (ctx, level, room) => {
  const ice = selRoom(level, room);
  setSel(level, ice, 'I'); // des.terrain(ice, "I")
  if (percent(ctx, 25)) {
    const mintime = 1000 - levelDifficulty(ctx, level) * 100;
    eachSelRows(level, ice, (x, y) =>
      startMeltTimerAt(ctx, level.id, x, y, mintime + ctx.rng.rn2(1000)),
    );
  }
};

/**
 * ref: dat/themerms.lua "Cloud room": a sleeping fog cloud for each four squares, then a
 * harmless cloud over the whole room that never thins (des.gas_cloud({ selection = fog }))
 */
const cloudRoom: Fill = (ctx, level, room) => {
  const fog = selRoom(level, room);
  for (let i = 1, n = selCount(fog) / 4; i <= n; i++)
    desMonster(ctx, level, room, { id: 'nh:fog_cloud', asleep: true });
  createGasCloudSelection(ctx, level, fog, 0, { byHero: false, mklev: true });
};

/**
 * des.feature("fountain") in the room: a random DRY spot (furniture stays). ref: src/sp_lev.c
 * lspo_feature(), sel_set_feature()
 */
function desFountain(ctx: Ctx, level: Level, room: number): void {
  const p = getLocation(ctx, level, THEME_LDEF, (q) => dry(ctx, level, q), room);
  if (!p || isFurnitureId(ctx.defs, terrainIdAt(level, p.x, p.y))) return;
  setTer(level, p.x, p.y, T.fountain);
}

/**
 * ref: dat/themerms.lua "Garden" (lit rooms only: themetable.ts): a sleeping wood nymph for each
 * six squares, each with a fountain 30% of the time; the walls become trees once the level is
 * made (themepost.ts)
 */
const garden: Fill = (ctx, level, room) => {
  const npts = selCount(selRoom(level, room)) / 6;
  for (let i = 1; i <= npts; i++) {
    desMonster(ctx, level, room, { id: 'nh:wood_nymph', asleep: true });
    if (percent(ctx, 30)) desFountain(ctx, level, room);
  }
  addThemePost(ctx, { handler: 'garden', room });
};

/**
 * bury_an_obj()'s draws for an object nothing is buried with (Q5: the object is thrown away
 * after): obj_resists(otmp, 0, 0), then for organic material other than a corpse a rot timer of
 * 250 + rnd(250) unless obj_resists(otmp, 5, 95). ref: src/dig.c bury_an_obj() (not under ice)
 */
function buryDraws(ctx: Ctx, obj: Entity): void {
  if (objResists(ctx, obj, 0, 0)) return;
  if (obj.def === 'nh:corpse') return;
  if (isOrganic(ctx.defs.object(obj.def)) && !objResists(ctx, obj, 5, 95)) ctx.rng.rnd(250);
}

/**
 * ref: dat/themerms.lua "Buried treasure": a chest is buried in the room (`buried = true`:
 * bury_an_obj() once it is made, so it rots away after `250 + rnd(250)` turns unless
 * `obj_resists(otmp, 5, 95)`, its contents then buried in turn), `d(3,4)` random objects go
 * into it, and the post-level pass burns an engraving pointing at it ("Dig 3 east 2 south").
 * ref: src/sp_lev.c create_object() (o->buried), lspo_object() (the contents function after)
 */
const buriedTreasure: Fill = (ctx, level, room) => {
  const chest = desObject(ctx, level, room, { id: 'nh:chest' });
  const at = chest?.c.pos;
  if (!chest || !at) return;
  deleteContents(ctx, chest.id); // `contents = function`: SP_OBJ_CONTAINER
  const { x, y } = at;
  // buried = true; a chest never resists, nor merges into the ground
  if (buryAnObj(ctx, chest) === 'gone') return;
  // keep track of the last buried treasure (its ox, oy)
  addThemePost(ctx, { handler: 'dig', x, y });
  for (let i = 1, n = d(ctx, 3, 4); i <= n; i++) {
    const o = desObject(ctx, level, room, {});
    const it = o?.c.item;
    if (!o || !it) continue;
    delete o.c.pos; // into the chest (add_to_container())
    it.containedIn = chest.id;
    it.placed = ctx.state.seq++;
    reindex(ctx.state, o);
  }
};

/**
 * ref: dat/themerms.lua "Buried zombies": `width * height / 2` buried corpses of kinds that rise
 * as zombies (more kinds with the level difficulty), each with its rot timer replaced by a
 * zombify timer of `math.random(990, 1010)` turns. Nothing is buried and no corpse is zombified
 * in this port (m30): the corpses are made for their draws and thrown away (DEVIATIONS.md
 * "Themed rooms (m27)").
 */
const buriedZombies: Fill = (ctx, level, room) => {
  const r = level.rooms[room];
  if (!r) return;
  const diff = levelDifficulty(ctx, level);
  // start with [1..4] for low difficulty
  const zombifiable: DefId[] = ['nh:kobold', 'nh:gnome', 'nh:orc', 'nh:dwarf'];
  if (diff > 3) {
    zombifiable.push('nh:elf', 'nh:human'); // medium difficulty
    if (diff > 6) zombifiable.push('nh:ettin', 'nh:giant'); // high difficulty
  }
  const area = (1 + r.hx - r.lx) * (1 + r.hy - r.ly);
  for (let i = 1; i <= area / 2; i++) {
    shuffle(ctx, zombifiable);
    const o = desObject(ctx, level, room, { id: 'nh:corpse', montype: zombifiable[0] as DefId });
    if (!o) continue;
    buryDraws(ctx, o); // buried = true
    // o:stop_timer("rot-corpse"); o:start_timer("zombify-mon", math.random(990, 1010))
    ctx.state.timers = ctx.state.timers.filter(
      (t) => !(t.kind === 'nh:rot_corpse' && (t.data as { id?: unknown } | null)?.id === o.id),
    );
    ctx.rng.rn2(21);
    ctx.remove(o.id);
  }
};

/**
 * ref: dat/themerms.lua "Teleportation hub": two to four spots of the room's plain floor, each
 * taken out of the choice, get seen teleportation traps with fixed destinations once the level
 * is made (themepost.ts). The spot is room-relative there, and `pos.x > 0` (meant for "none
 * left", -1) also skips the room's first column. The Lua's `pos.x + rm.region.x1 - 1`,
 * `pos.y + rm.region.y1` turns the room-relative spot into the post pass's map-relative one
 * (xstart 1): the same square.
 */
const teleportationHub: Fill = (ctx, level, room) => {
  const r = level.rooms[room];
  if (!r) return;
  const locs = selFilterMapchar(level, selRoom(level, room), '.');
  for (let i = 1, n = 2 + ctx.rng.rn2(3); i <= n; i++) {
    const pos = selRndcoord(ctx.rng, level, locs); // locs:rndcoord(1)
    if (pos) locs[pos.y * level.width + pos.x] = false;
    if (pos && pos.x - r.lx > 0) addThemePost(ctx, { handler: 'teleporter', x: pos.x, y: pos.y });
  }
};

/**
 * ref: dat/themerms.lua "Mausoleum": the 1x1 centre room's waiting monster of the class the
 * theme drew (`{ class }`), or a corpse of a random `@` (`{ montype: '@' }`), on its square.
 * Recorded by themerms.ts (the draws before it stay in the room pass), not in the fill draw.
 */
const mausoleum: Fill = (ctx, level, room, data) => {
  const r = level.rooms[room];
  if (!r || data === null || typeof data !== 'object' || Array.isArray(data)) return;
  const cls = data['class'];
  if (typeof cls === 'string')
    desMonster(ctx, level, room, { class: cls, x: 0, y: 0, waiting: true });
  else desObject(ctx, level, room, { id: 'nh:corpse', montype: '@' }, { x: r.lx, y: r.ly });
};

/** ref: dat/themerms.lua "Water-surrounded vault" `nasty_undead` */
const NASTY_UNDEAD: readonly DefId[] = ['nh:giant_zombie', 'nh:ettin_zombie', 'nh:vampire_lord'];

/**
 * ref: dat/themerms.lua "Water-surrounded vault": the escape item (`obj.new()`, which is
 * readobjnam()'s object, as for a wish), a chest at the first of the shuffled spots holding it
 * (unlocked when the item is glass, so it need not be kicked open), chests at the other three,
 * then one of the nasty undead, shuffled, at the room's top-left square. The spots and the item
 * were drawn while the room was made (themerms.ts).
 */
const waterVault: Fill = (ctx, level, room, data) => {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return;
  const spots = (Array.isArray(data['spots']) ? data['spots'] : []).flatMap((p) =>
    Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number'
      ? [{ x: p[0], y: p[1] }]
      : [],
  );
  const name = data['item'];
  const r = level.rooms[room];
  if (!r || typeof name !== 'string' || spots.length === 0) return;
  const at = (p: Pos): Pos => ({ x: r.lx + p.x, y: r.ly + p.y });
  const spec = readobjnam(name, wishNames(ctx.state, ctx.defs, messagesEn));
  const itm = spec !== null && spec !== 'nothing' ? mkWished(ctx, spec, { wizard: false }) : null;
  const itmEnt = itm === null ? undefined : ctx.state.entities[String(itm)];
  const glass = itmEnt !== undefined && ctx.defs.object(itmEnt.def).material === 'glass';
  const box = desObject(ctx, level, room, { id: 'nh:chest' }, at(spots[0] as Pos));
  if (box?.c.item && glass) delete box.c.item.locked; // olocked = "no"
  if (box && itm !== null) putIn(ctx.defs, ctx.state, box.id, itm);
  else if (itm !== null) ctx.remove(itm);
  for (const p of spots.slice(1)) desObject(ctx, level, room, { id: 'nh:chest' }, at(p));
  const undead = [...NASTY_UNDEAD];
  shuffle(ctx, undead);
  desMonster(ctx, level, room, { id: undead[0] as DefId, x: 0, y: 0 });
};

/** The fills this module makes, by fill id (themetable.ts; the mausoleum's: themerms.ts). */
const FILLS: Readonly<Record<string, Fill>> = {
  [MAUSOLEUM_FILL]: mausoleum,
  [WATER_VAULT_FILL]: waterVault,
  'nh:ice_room': iceRoom,
  'nh:cloud_room': cloudRoom,
  'nh:garden': garden,
  'nh:buried_treasure': buriedTreasure,
  'nh:buried_zombies': buriedZombies,
  'nh:teleportation_hub': teleportationHub,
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
    if (fn && level.rooms[f.room]) fn(ctx, level, f.room, f.data);
  }
}

/** Registers the fills' newLevel hook; before registerMklev() (which deletes the list). */
export function registerThemeFills(api: ModApi): void {
  api.on('newLevel', makeThemeFills);
}
