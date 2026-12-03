// Making bones: when the hero dies, her level may be saved as a bones file for later games (m31
// step 3). The end of the game (disclose.ts finalDisclosure(), C's really_done()) asks
// can_make_bones() first and keeps u.ugrave_arise up to date (ugrave.ts); after the disclosure it
// says "Your body rises from the dead as ..." when she rises as a monster, then hands
// savebones() to `ctx.saveBones()`, which runs it on a throwaway copy of the state: her corpse
// and grave, her ghost or the undead she rises as (or her statue) with her belongings, the unique
// and quest monsters sent away, her pets wild, the objects' knowledge stripped and the special
// objects made worthless, the cemetery record; then the level slice (bonesfile.ts) is the file's
// payload, keyed as C's bones file names (set_bonesfile_name()). Finding bones is bonesload.ts's
// (step 4).
// ref: src/bones.c no_bones_level(), can_make_bones(), savebones(), drop_upon_death(),
// give_to_nearby_mon(), resetobjs() (saving), remove_mon_from_bones(), fixuporacle(),
// set_ghostly_objlist(); src/end.c really_done() (bones_ok, the arise codes, the corpse and
// grave); src/files.c set_bonesfile_name(); dat/dungeon.lua bonetag
//
// The fruit chain travels by bonestab.ts's `fruits` rule (goodfruit()). Not ported: PANICKED, the
// bones pools, the nhuuid ancestor, Punished (no ball and chain), forget_engravings() (no read or
// revealed marks on engravings), obj_attach_mid() (the corpse's tie to her ghost), a unique
// monster's corpse turned into a doppelganger's (its revival makes one), the prizes' `nomerge`
// (the prize ids are the game's and stay behind), mlstmv, finish_paybill() (no inherits(): the shopkeeper never takes her
// possessions, so `taken` is never set). Wizard mode's "Save bones?" and "Bones file already
// exists.  Replace it?" are toggles answered ahead (bonesopt.ts, `wiz:bones`).
import { NOVEL } from './noveltitle';
import {
  dungeonLayout,
  getLevel,
  getPlayer,
  inventoryOf,
  reindex,
  sortedEntities,
  specialLevelAt,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameState,
  type Json,
  type Level,
  type LevelId,
  type LevelRef,
  type Msg,
  type Pos,
} from '@nh/core';
import { extractBones, bonesEntities, type BonesData } from './bonesfile';
import { cemeteryOf, setEbones, wizBones, type Cemetery } from './bonesopt';
import { setGhostly } from './ghostly';
import { buriedOn } from './buriedstate';
import { endBurn } from './burnstate';
import { isWiz } from './wizstate';
import { isVlad } from './chamstate';
import { isSwallowed } from './engulfstate';
import type { EndHow } from './endstate';
import { heroFemale, setMonFemale } from './gender';
import { makemon, mnextoPos } from './generation';
import { isGrave, makeGrave, setGraveEmpty } from './grave';
import { addToInventory, merged, mksobj, removeFromInventory, objNoLongerHeld } from './items';
import { startCorpseTimeout } from './corpses';
import { wizardMode } from './knoxstate';
import { unleashAll } from './leashstate';
import {
  GEHENNOM_SPECIALS as G,
  GEHENNOM,
  KNOX,
  LUDIOS,
  PLANES,
  QLOCATE,
  QUEST,
  VLAD,
  isBranchlev,
} from './levelflags';
import { uState } from './luck';
import { mongone } from './mondeath';
import { canCarry, likesGems, likesGold, likesObjs, mDoWear, mongets } from './mongear';
import { isSpecialPm } from './mondata';
import { giveUToMResistances } from './mresist';
import { christenMonst, msgParam } from './mname';
import { setSeenRes } from './mstate';
import { usesKnown } from './objnam';
import { DELPHI, ORACLE } from './oracle';
import { plname, plnameGiven, heroName } from './plname';
import { MAGIC_PORTAL } from './portal';
import { questMonDef } from './questmon';
import { RACES_TAB } from './racetab';
import { ROLES_TAB, roleMonId } from './roletab';
import { dismountSteed, riding } from './steedstate';
import { bcUnplaced, punished } from './ballstate';
import { placebc, unpunish } from './ball';
import { mkcorpstat } from './statue';
import { cantRevive, freeOmonst, hasOmonst } from './omonst';
import { TRAP, rlocTo } from './trap';
import { ariseIsMonster, setUgraveArise, ugraveArise } from './ugrave';
import { heroFormId, ownHp, upolyd } from './upoly';
import { urace, urole } from './urole';
import { isGenocided } from './vanquished';
import { mAt } from './wormstate';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

// ---------------------------------------------------------------------------------------------
// the bones file's name

/** The dungeons' bones tags; a dungeon without one has no bones. ref: dat/dungeon.lua bonetag */
const DUNGEON_TAGS: Readonly<Record<DefId, string>> = {
  'nh:main': 'D',
  [GEHENNOM]: 'G',
  'nh:mines': 'M',
  [QUEST]: 'Q',
  [LUDIOS]: 'K',
  [VLAD]: 'T',
  [PLANES]: 'E',
};

/**
 * The special levels' bones tags (by special level id); a special level without one has no bones
 * (Medusa, the Castle, the Sanctum, the Wizard's Tower's lowest level, Vlad's Tower, the Planes,
 * Sokoban, Mines' End, the quest's home and goal). ref: dat/dungeon.lua bonetag
 */
const SPECIAL_TAGS: Readonly<Record<DefId, string>> = {
  'nh:rogue': 'R',
  'nh:oracle': 'O',
  'nh:bigroom': 'B',
  [G.valley]: 'V',
  [G.juiblex]: 'J',
  [G.baalz]: 'B',
  [G.asmodeus]: 'A',
  [G.wizard2]: 'X',
  [G.wizard3]: 'Y',
  [G.orcus]: 'O',
  [G.fakewiz1]: 'F',
  [G.fakewiz2]: 'G',
  'nh:minetown': 'T',
  [QLOCATE]: 'L',
  [KNOX]: 'K',
};

/**
 * Whether level `ref` can never have bones: a special level or dungeon without a bones tag, the
 * bottom level of its dungeon, a branch level below a dungeon's first, the vibrating square's
 * level. ref: src/bones.c no_bones_level()
 */
export function noBonesLevel(state: Readonly<GameState>, ref: LevelRef): boolean {
  const sp = specialLevelAt(state, ref);
  if (sp && SPECIAL_TAGS[sp.id] === undefined) return true;
  if (DUNGEON_TAGS[ref.dungeon] === undefined) return true;
  const bottom = dungeonLayout(state, ref.dungeon).levels;
  // no bones on the last or multiway branch levels in any dungeon (level 1 isn't multiway)
  if (bottom !== null && ref.dlevel === bottom) return true;
  if (isBranchlev(state, ref) && ref.dlevel > 1) return true;
  // no bones in the invocation level
  return bottom !== null && ref.dungeon === GEHENNOM && ref.dlevel === bottom - 1;
}

/**
 * The bones file key of level `ref` ("D0.5", "M0.T", "QBar.L"), or null for a level that never
 * has bones. ref: src/files.c set_bonesfile_name() (without "bon" and the pool digit)
 */
export function bonesKey(state: Readonly<GameState>, ref: LevelRef): string | null {
  if (noBonesLevel(state, ref)) return null;
  const sp = specialLevelAt(state, ref);
  const quest = ref.dungeon === QUEST ? ROLES_TAB[urole(state)].filecode : '0';
  const tail = sp ? (SPECIAL_TAGS[sp.id] as string) : String(ref.dlevel);
  return `${DUNGEON_TAGS[ref.dungeon] as string}${quest}.${tail}`;
}

/**
 * Whether her death here may leave bones: a level that can have them, not swallowed, no magic
 * portal on a level that is no branch level, and `!rn2(1 + (depth >> 2))` fails (fewer ghosts on
 * low levels) unless in wizard mode (the draw is made either way). ref: src/bones.c
 * can_make_bones() (the `bones` option is the device's: m31 Q7)
 */
export function canMakeBones(ctx: Ctx): boolean {
  const level = getLevel(ctx.state);
  const ref = { dungeon: level.dungeon, dlevel: level.dlevel };
  if (noBonesLevel(ctx.state, ref)) return false; // no bones for specific levels
  if (isSwallowed(ctx)) return false; // no bones when swallowed
  // no bones on non-branches with portals
  if (!isBranchlev(ctx.state, ref) && level.traps.some((t) => t.def === MAGIC_PORTAL)) return false;
  if (level.depth <= 0) return false; // bulletproofing for endgame
  // fewer ghosts on low levels
  if (!ctx.rng.rn2(1 + (level.depth >> 2)) && !wizardMode(ctx.state)) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------
// the epitaph and the cemetery record

/** aligns[1 - u.ualign.type].filecode. ref: src/role.c aligns[] */
export const alignFilecode = (t: number): string => (t > 0 ? 'Law' : t < 0 ? 'Cha' : 'Neu');

/** "Val-Hum-Fem-Neu": her role, race, gender and alignment file codes. */
export function plcode(state: Readonly<GameState>): string {
  const role = ROLES_TAB[urole(state)].filecode;
  const race = RACES_TAB[urace(state)].filecode;
  const gend = heroFemale(state) ? 'Fem' : 'Mal';
  return `${role}-${race}-${gend}-${alignFilecode(uState(state).alignType)}`;
}

/**
 * The death as the tombstone words it ("killed by a jackal", "petrified by a cockatrice",
 * "killed by Medusa", "killed by touching Stormbringer"), as a message: game over's killer param
 * and `how`, read as the ui's deathText() reads them (KILLED_BY_AN monsters, complete `killer.*`
 * phrases, bare '=' names, '!' with no prefix). ref: src/topten.c formatkiller()
 */
export function deathMsg(killer: string, how: EndHow): Msg {
  const noPrefix = killer.startsWith('!');
  const k = noPrefix ? killer.slice(1) : killer;
  const def = k.startsWith('@') ? k.slice(1) : k;
  const prefix = `end.killer.${how}`;
  const bar = def.indexOf('|');
  if (def.startsWith('killer.') && bar > 0) {
    const phrase: Msg = { key: def.slice(0, bar), params: { what: def.slice(bar + 1) } };
    return noPrefix ? phrase : { key: prefix, params: { killer: msgParam(phrase, false) } };
  }
  const named = def.startsWith('=') || def.startsWith('killer.');
  const bare = def.startsWith('=') ? def : `@${def}`;
  if (noPrefix) return { key: 'bones.text', params: { text: bare } };
  const param = !def
    ? ''
    : named
      ? bare
      : msgParam({ key: 'bones.an', params: { what: bare } }, false);
  return { key: prefix, params: { killer: param } };
}

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

function addCemetery(ctx: Ctx, level: LevelId, rec: Cemetery): void {
  let nh = ctx.state.modData['nh'];
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  let t = nh['cemetery'];
  if (!isObj(t)) {
    t = {};
    nh['cemetery'] = t;
  }
  t[level] = [rec, ...cemeteryOf(ctx.state, level)] as unknown as Json;
}

export { bonesIncludeName, cemeteryOf, ebonesOf, type Cemetery, type Ebones } from './bonesopt';

// ---------------------------------------------------------------------------------------------
// her belongings

/** place_object(): the top of the pile, without obj_no_longer_held() (the caller did it). */
function placeHere(ctx: Ctx, obj: Entity, level: LevelId, x: number, y: number): void {
  const it = obj.c.item;
  if (!it) return;
  it.equipped = null;
  obj.c.pos = { level, x, y };
  it.placed = ctx.state.seq++;
  reindex(ctx.state, obj);
}

/** add_to_container(): into the statue, merging with a stack there. */
function addToStatue(ctx: Ctx, statue: EntityId, obj: Entity): void {
  const it = obj.c.item;
  if (!it) return;
  for (const o of sortedEntities(ctx.state))
    if (o.c.item?.containedIn === statue && merged(ctx, o, obj)) return;
  delete obj.c.pos;
  it.containedIn = statue;
  it.placed = ctx.state.seq++;
  reindex(ctx.state, obj);
}

/** curse(): coins are never cursed. ref: src/mkobj.c curse() */
function curse(ctx: Ctx, obj: Entity): void {
  const it = obj.c.item;
  if (it && ctx.defs.object(obj.def).class !== 'coin') it.buc = 'cursed';
}

/**
 * The object goes to a random object-liking monster on or next to (x, y), not on her square
 * (one that likes gold, gems, objects or magic, whatever the object), if it can carry it; else on
 * the floor at (x, y). ref: src/bones.c give_to_nearby_mon()
 */
function giveToNearbyMon(ctx: Ctx, obj: Entity, level: Level, x: number, y: number): void {
  const hp = getPlayer(ctx.state).c.pos;
  let selected: Entity | null = null;
  let nmon = 0;
  for (let xx = x - 1; xx <= x + 1; ++xx) {
    for (let yy = y - 1; yy <= y + 1; ++yy) {
      if (xx < 1 || yy < 0 || xx >= level.width || yy >= level.height) continue; // isok()
      if (hp && hp.level === level.id && hp.x === xx && hp.y === yy) continue; // u_at()
      const mtmp = mAt(ctx.state, level.id, xx, yy);
      if (!mtmp) continue;
      // This doesn't do any checks on otmp to see that it matches the likes_* property,
      // intentionally. Assume that the monster is rifling through and taking things that look
      // interesting.
      const d = ctx.defs.monster(mtmp.def);
      if (!(likesGold(d) || likesGems(d) || likesObjs(d) || d.flags.includes('magic'))) continue;
      nmon++;
      if (!ctx.rng.rn2(nmon)) selected = mtmp;
    }
  }
  if (selected && canCarry(ctx, selected.id, obj) > 0) addToInventory(ctx, selected.id, obj.id);
  else placeHere(ctx, obj, level.id, x, y);
}

/**
 * Her whole inventory leaves her, worn and welded things too, each item cursed 4 times in 5: to
 * the monster she rises as (`mon`), into her statue (`cont`: burning lights are snuffed), or onto
 * her square (1 in 8 to an object-liking monster next to it). Things held by no undead are no
 * longer held (a crysknife reverts). ref: src/bones.c drop_upon_death() (u.twoweap: her slots
 * do not travel)
 */
export function dropUponDeath(
  ctx: Ctx,
  mon: Entity | null,
  cont: EntityId | null,
  x: number,
  y: number,
): void {
  const level = getLevel(ctx.state);
  const undead = mon !== null && ctx.defs.monster(mon.def).flags.includes('undead');
  for (const obj of inventoryOf(ctx.state, ctx.state.playerId)) {
    const it = obj.c.item;
    if (!it) continue;
    removeFromInventory(ctx, obj.id); // obj_extract_self()
    // when turning into green slime, all gear remains held; other types "arise from the dead"
    // do aren't holding equipment during their brief interval as a corpse
    if (!mon || undead) objNoLongerHeld(ctx, obj.id);
    // lamps don't go out when dropped (Sunsword's light is its wielding: artifactLight())
    if (cont !== null && it.lit) endBurn(ctx, obj, true); // smother in statue
    it.equipped = null; // owornmask = 0
    if (ctx.rng.rn2(5)) curse(ctx, obj);
    if (mon) addToInventory(ctx, mon.id, obj.id);
    else if (cont !== null) addToStatue(ctx, cont, obj);
    else if (!ctx.rng.rn2(8)) giveToNearbyMon(ctx, obj, level, x, y);
    else placeHere(ctx, obj, level.id, x, y);
  }
}

// ---------------------------------------------------------------------------------------------
// the objects

const STATUE: DefId = 'nh:statue';
const CORPSE: DefId = 'nh:corpse';
const MUMMY_WRAPPING: DefId = 'nh:mummy_wrapping';
const GHOST: DefId = 'nh:ghost';
const GREEN_SLIME: DefId = 'nh:green_slime';

/**
 * Before saving: what the hero knew of the object (its enchantment or charges, its curse state,
 * its inventory letter) is forgotten, it is no longer free of charge, a name she gave it is gone
 * (an artifact's, a statue's, a novel's and a special monster's corpse's stay), an egg is not
 * hers, a tin of a unique monster is empty, and the Amulet, the Candelabrum, the Bell and the
 * Book of the Dead become cursed worthless things (a cheap plastic imitation, wax candles, a
 * bell, blank paper). Its other knowledge (rknown, lknown, cknown, tknown) is the dead game's
 * and stays behind. ref: src/bones.c resetobjs(ochain, FALSE) for one object
 */
export function resetobjSave(ctx: Ctx, obj: Entity): void {
  const it = obj.c.item;
  if (!it) return;
  if (usesKnown(ctx.defs.object(obj.def))) it.known.spe = false;
  it.known.buc = false;
  it.letter = null; // invlet
  delete it.noCharge;
  // strip user-supplied names; statue and some corpse names are left intact, presumably in
  // case they came from score file
  const corpseOf = it.corpseOf;
  const specialCorpse =
    obj.def === CORPSE &&
    corpseOf !== undefined &&
    ctx.defs.isMonster(corpseOf) &&
    isSpecialPm(ctx.defs.monster(corpseOf));
  if (
    it.name !== undefined &&
    !(it.artifact !== undefined || obj.def === STATUE || obj.def === NOVEL || specialCorpse)
  )
    delete it.name;
  // m34: discard incarnation details of unique monsters, shopkeepers, temple priests and vault
  // guards to prevent corpse revival or statue reanimation (the unique's corpse does not become a
  // doppelganger's here: revival makes one, cant_revive())
  if (
    (obj.def === CORPSE || obj.def === STATUE) &&
    corpseOf !== undefined &&
    ctx.defs.isMonster(corpseOf) &&
    hasOmonst(ctx.state, obj.id) &&
    cantRevive(ctx.defs.monster(corpseOf), false, false) !== null
  )
    freeOmonst(ctx, obj.id);
  switch (obj.def) {
    case 'nh:egg':
      it.spe = 0; // not "laid by you" in next game
      break;
    case 'nh:tin':
      // make tins of unique monster's meat be empty
      if (
        corpseOf !== undefined &&
        ctx.defs.isMonster(corpseOf) &&
        ctx.defs.monster(corpseOf).genFlags.includes('uniq')
      )
        delete it.corpseOf;
      break;
    case 'nh:amulet_of_yendor':
      // no longer the real Amulet
      obj.def = 'nh:fake_amulet_of_yendor';
      curse(ctx, obj);
      break;
    case 'nh:candelabrum_of_invocation':
      if (it.lit) endBurn(ctx, obj, true);
      obj.def = 'nh:wax_candle';
      it.age = 50; // assume used
      if (it.spe > 0) it.quantity = it.spe;
      it.spe = 0;
      curse(ctx, obj);
      break;
    case 'nh:bell_of_opening':
      obj.def = 'nh:bell';
      curse(ctx, obj);
      break;
    case 'nh:book_of_the_dead':
      obj.def = 'nh:spellbook_of_blank_paper';
      curse(ctx, obj);
      break;
  }
}

// ---------------------------------------------------------------------------------------------
// the monsters

const inRoom = (r: Level['rooms'][number], p: Pos): boolean =>
  p.x >= r.lx && p.x <= r.hx && p.y >= r.ly && p.y <= r.hy;

/**
 * The Oracle on her own level is kept, peaceful for the next hero, and put back into her Delphi
 * (made one again: the hero's first visit made it an ordinary room) when she was moved out; on
 * any other level she goes. Her original chamber is the level's one subroom (C's `orig_rtype`).
 * ref: src/bones.c fixuporacle()
 */
function fixuporacle(ctx: Ctx, oracle: Entity, level: Level): boolean {
  const sp = specialLevelAt(ctx.state, { dungeon: level.dungeon, dlevel: level.dlevel });
  if (sp?.id !== 'nh:oracle') return false;
  const m = oracle.c.monster;
  const p = oracle.c.pos;
  if (!m || !p) return false;
  m.peaceful = true; // for behavior toward next character
  const ridx = level.rooms.findIndex((r) => r.parent !== undefined);
  const room = level.rooms[ridx];
  if (!room) return true;
  if (room.type === DELPHI && inRoom(room, p)) return true; // no fixup needed
  if (!inRoom(room, p)) {
    // room found and she's not in it, so try to move her there
    const cc = { x: Math.trunc((room.lx + room.hx) / 2), y: Math.trunc((room.ly + room.hy) / 2) };
    const to = mnextoPos(ctx, level, oracle.id, cc, ctx.defs.monster(oracle.def));
    if (to) rlocTo(ctx, oracle, to.x, to.y, false);
  }
  // if she's in her room, mark it as such
  const np = oracle.c.pos;
  if (np && inRoom(room, np)) room.type = DELPHI;
  return true;
}

/**
 * The Wizard, Medusa, the quest's leader and nemesis, Vlad and an Oracle off her level are sent
 * away before the level is saved. ref: src/bones.c remove_mon_from_bones()
 */
function removeMonFromBones(ctx: Ctx, mon: Entity, level: Level): void {
  const qdef = questMonDef(ctx.state, ctx.defs.monster(mon.def));
  if (
    isWiz(ctx, mon.id) ||
    mon.def === 'nh:medusa' ||
    qdef.sound === 'nemesis' ||
    qdef.sound === 'leader' ||
    isVlad(ctx, mon) ||
    (mon.def === ORACLE && !fixuporacle(ctx, mon, level))
  )
    mongone(ctx, mon.id);
}

// ---------------------------------------------------------------------------------------------
// savebones()

/** Her own maximum hit points (u.uhpmax), parked while she is polymorphed. */
const uhpmax = (state: GameState): number => ownHp(state)?.max ?? 1;

/** Her form: u.umonnum (her role's monster unless polymorphed). */
const umonnum = (state: Readonly<GameState>): DefId => heroFormId(state) ?? roleMonId(urole(state));

/**
 * Her corpse and her grave when she leaves her ghost (u.ugrave_arise NON_PM) and her form leaves
 * corpses: her race's corpse (her form's when polymorphed) named after her, under a headstone
 * reading "Brunhilde, killed by a jackal"; a grave made where there was none is empty (the corpse
 * lies on it). Returns the corpse. ref: src/end.c really_done() (`bones_ok && u.ugrave_arise ==
 * NON_PM`)
 */
function corpseAndGrave(ctx: Ctx, killer: string, how: EndHow): EntityId | null {
  if (ugraveArise(ctx.state) !== 'none') return null;
  const umon = umonnum(ctx.state);
  if (ctx.defs.isMonster(umon) && ctx.defs.monster(umon).genFlags.includes('nocorpse')) return null;
  const hp = getPlayer(ctx.state).c.pos;
  if (!hp) return null;
  const level = getLevel(ctx.state, hp.level);
  // Base corpse on race when not poly'd since original u.umonnum is based on role, and all role
  // monsters are human.
  const mnum = !upolyd(ctx.state) ? RACES_TAB[urace(ctx.state)].mnum : umon;
  const wasAlreadyGrave = isGrave(level, hp.x, hp.y);
  // mk_named_object(CORPSE, ...): mkcorpstat(CORPSTAT_INIT), then its name
  const corpse = mksobj(ctx, ctx.defs.object(CORPSE), { init: true, corpseOf: mnum });
  const ce = ctx.state.entities[String(corpse)];
  const name = heroName(ctx.state);
  if (ce?.c.item && name !== undefined) ce.c.item.name = name;
  startCorpseTimeout(ctx, corpse);
  if (ce) placeHere(ctx, ce, level.id, hp.x, hp.y);
  const epitaph: Msg = {
    key: 'bones.grave',
    params: { name: plname(ctx), killer: msgParam(deathMsg(killer, how), false) },
  };
  makeGrave(ctx, level, hp.x, hp.y, msgParam(epitaph, false), true);
  // corpse isn't buried
  if (isGrave(level, hp.x, hp.y) && !wasAlreadyGrave) setGraveEmpty(ctx, level, hp.x, hp.y, true);
  return corpse;
}

/**
 * Her level as a bones file's payload, made on the throwaway copy `ctx.saveBones()` hands in:
 * her corpse and grave (corpseAndGrave()); her leashes off, her ball and chain off (unpunish())
 * and her steed off her square; the
 * Wizard, Medusa, the quest's leader and nemesis and Vlad sent away; then the undead she rises as
 * (u.ugrave_arise: her intrinsics, her name, her inventory, a mummy's wrapping, worn armor), or
 * her statue holding her inventory, or her inventory dropped and her ghost (named after her);
 * the ghost or risen monster at her level and maximum hit points, her gender, asleep, with her
 * EBONES; every pet wild and every monster's notes on her resistances forgotten; the traps not
 * hers and hidden; every object's knowledge reset (resetobjSave()); her cemetery record. Null
 * (no file) when the monster, statue or ghost cannot be made. ref: src/bones.c savebones()
 */
export function savebones(ctx: Ctx, how: EndHow, killer: string): BonesData | null {
  const hero = getPlayer(ctx.state);
  corpseAndGrave(ctx, killer, how);
  unleashAll(ctx);
  // new ghost or other undead isn't punished even if hero was (unwear uball, destroy uchain);
  // a ball and chain in limbo (she died swallowed) are put on the floor first, as
  // done_object_cleanup()'s lift_covet_and_placebc()
  if (punished(ctx.state)) {
    if (bcUnplaced(ctx.state)) placebc(ctx);
    unpunish(ctx);
  }
  // in case dismounting kills steed [is that even possible?], do so before cleaning up dead
  // monsters
  if (riding(ctx.state)) dismountSteed(ctx, 'bones');
  const hp = hero.c.pos;
  if (!hp) return null;
  const { x, y } = hp;
  const level = getLevel(ctx.state, hp.level);
  const onLevel = (): Entity[] =>
    sortedEntities(ctx.state).filter(
      (e) => e.c.monster && e.id !== ctx.state.playerId && e.c.pos?.level === level.id,
    );
  // send various unique monsters away
  for (const mon of onLevel()) removeMonFromBones(ctx, mon, level);

  // her possessions, before they are disposed of. ref: src/bones.c set_ghostly_objlist()
  const ghostly = inventoryOf(ctx.state, hero.id).map((o) => o.id);
  // dispose of your possessions, usually cursed
  const arise = ugraveArise(ctx.state);
  let mtmp: Entity | null = null;
  if (ariseIsMonster(arise)) {
    // give your possessions to the monster you become
    const id = makemon(
      ctx,
      ctx.defs.monster(arise),
      { x, y },
      {
        level: level.id,
        noInventory: true,
        inMklev: true, // use <u.ux,u.uy> as-is
        onHero: true,
      },
    );
    const mon = id === null ? undefined : ctx.state.entities[String(id)];
    if (!mon) {
      // arise-type might have been genocided
      dropUponDeath(ctx, null, null, x, y);
      setUgraveArise(ctx, 'none'); // in case caller cares
      return null;
    }
    giveUToMResistances(ctx, hero, mon.id);
    christenMonst(ctx, mon.id, plnameGiven(ctx.state));
    dropUponDeath(ctx, mon, null, x, y);
    // 'mtmp' now has hero's inventory; if 'mtmp' is a mummy, give it a wrapping unless already
    // carrying one
    if (
      ctx.defs.monster(mon.def).glyph.ch === 'M' &&
      !inventoryOf(ctx.state, mon.id).some((o) => o.def === MUMMY_WRAPPING)
    )
      mongets(ctx, mon.id, MUMMY_WRAPPING);
    mDoWear(ctx, mon.id, true);
    mtmp = mon;
  } else if (arise === 'statue') {
    // embed your possessions in your statue
    const statue = mkcorpstat(ctx, umonnum(ctx.state), { level: level.id, x, y });
    const st = ctx.state.entities[String(statue)]?.c.item;
    const name = heroName(ctx.state);
    if (st && name !== undefined) st.name = name;
    dropUponDeath(ctx, null, statue, x, y);
  } else {
    // drop everything
    dropUponDeath(ctx, null, null, x, y);
    // trick makemon() into allowing monster creation on your location
    const id = makemon(
      ctx,
      ctx.defs.monster(GHOST),
      { x, y },
      {
        level: level.id,
        inMklev: true,
        onHero: true,
        noName: true,
      },
    );
    const ghost = id === null ? undefined : ctx.state.entities[String(id)];
    if (!ghost) return null;
    christenMonst(ctx, ghost.id, plnameGiven(ctx.state));
    mtmp = ghost;
  }
  if (mtmp?.c.monster) {
    const ulevel = hero.c.experience?.level ?? 1;
    mtmp.c.monster.level = ulevel || 1;
    const max = uhpmax(ctx.state);
    mtmp.c.hp = { cur: max, max };
    setMonFemale(ctx, mtmp.id, heroFemale(ctx.state));
    mtmp.c.monster.asleep = true;
    const u = uState(ctx.state);
    setEbones(ctx, mtmp.id, {
      role: urole(ctx.state),
      race: urace(ctx.state),
      oldalign: { type: u.alignType, record: u.alignRecord },
      deathlevel: ulevel,
      luck: u.luck, // moreluck not included
      mnum: roleMonId(urole(ctx.state)),
      female: heroFemale(ctx.state),
      demigod: u.udemigod === true,
      crowned: u.uhandOfElbereth !== undefined,
    });
  }
  for (const mon of onLevel()) {
    const m = mon.c.monster;
    if (!m) continue;
    if ((m.tame ?? 0) > 0) {
      delete m.tame;
      m.peaceful = false;
    }
    // observations about the current hero won't apply to future game
    setSeenRes(ctx, mon.id, 0);
  }
  // set_ghostly_objlist() of every monster's inventory, the floor and the buried objects (the top
  // of each chain, not what they contain)
  for (const e of sortedEntities(ctx.state)) {
    const it = e.c.item;
    if (!it || it.containedIn !== undefined) continue;
    const by = it.carriedBy === null ? undefined : ctx.state.entities[String(it.carriedBy)];
    if (e.c.pos?.level === level.id || (by?.c.monster && by.c.pos?.level === level.id))
      ghostly.push(e.id);
  }
  for (const b of buriedOn(ctx.state, level.id)) ghostly.push(b.id);
  for (const id of ghostly) setGhostly(ctx, id);
  for (const t of level.traps) {
    if (t.data && typeof t.data === 'object' && !Array.isArray(t.data) && 'madeby_u' in t.data)
      delete (t.data as Table)['madeby_u'];
    t.seen = t.def === TRAP.hole; // unhideable_trap()
  }
  // every object on the level, in monsters, buried and in containers (resetobjs()'s recursion)
  for (const id of bonesEntities(ctx.state, level.id)) {
    const e = ctx.state.entities[String(id)];
    if (e?.c.item) resetobjSave(ctx, e);
  }
  // Hero is no longer on the map; all memory of the level is cleared: the payload carries
  // neither (bonesfile.ts), and a level installed from it starts unseen.
  // Attach bones info to the current level before saving.
  addCemetery(ctx, level.id, {
    who:
      heroName(ctx.state) !== undefined
        ? `${heroName(ctx.state)}-${plcode(ctx.state)}`
        : plcode(ctx.state),
    killer,
    how,
    x,
    y,
    turn: ctx.state.turn,
  });
  return extractBones(ctx.state, level.id, ctx.state.turn);
}

/** The deaths below GENOCIDED, which may leave bones. ref: include/hack.h DIED .. TURNED_SLIME */
const BONES_DEATHS: readonly EndHow[] = [
  'died',
  'choking',
  'poisoning',
  'starving',
  'drowning',
  'burning',
  'dissolved',
  'crushing',
  'stoning',
  'turned_slime',
];

/**
 * The start of really_done()'s bones part, before the disclosure: `bones_ok` (a death below
 * GENOCIDED and can_make_bones(), whose chance is drawn here) and u.ugrave_arise by how she died
 * (kept even without bones): burned or dissolved, no corpse; stoned, a statue; turned to slime, a
 * green slime unless they are genocided. ref: src/end.c really_done()
 */
export function bonesOk(ctx: Ctx, how: EndHow): boolean {
  const ok = BONES_DEATHS.includes(how) && canMakeBones(ctx);
  // maintain ugrave_arise even for !bones_ok
  if (how === 'burning' || how === 'dissolved') setUgraveArise(ctx, 'nocorpse');
  else if (how === 'stoning') setUgraveArise(ctx, 'statue');
  // it's possible to turn into slime even though green slimes have been genocided
  else if (how === 'turned_slime' && !isGenocided(ctx.state, GREEN_SLIME))
    setUgraveArise(ctx, GREEN_SLIME);
  return ok;
}

/**
 * really_done()'s bones part after the disclosure: "Your body rises from the dead as a human
 * zombie..." (given even if bones aren't going to be created, so that its presence or absence
 * doesn't tip off the player to new bones or their lack), then the bones file made on a copy of
 * the state; in wizard mode only when "Save bones?" is on, replacing a file of that key when
 * "Replace it?" is. ref: src/end.c really_done() `!wizard || paranoid_query(ParanoidBones, "Save
 * bones?")`; src/bones.c savebones() ("Bones file already exists.  Replace it?")
 */
export function makeBones(ctx: Ctx, how: EndHow, killer: string, ok: boolean): void {
  const arise = ugraveArise(ctx.state);
  if (ariseIsMonster(arise))
    say(ctx, arise !== GREEN_SLIME ? 'bones.body_rises' : 'bones.revenant_persists', {
      mon: `@${arise}`,
    });
  if (!ok) return;
  // wizard mode's "Save bones?" and, for a key that has a file, "Replace it?" (the device
  // replaces only when told: C's savebones() returns at once for an existing file otherwise)
  const wiz = wizardMode(ctx.state) ? wizBones(ctx.state) : null;
  if (wiz && !wiz.save) return;
  const level = getLevel(ctx.state);
  const key = bonesKey(ctx.state, { dungeon: level.dungeon, dlevel: level.dlevel });
  if (key === null) return;
  ctx.saveBones(
    key,
    (c) => savebones(c, how, killer) as unknown as Json,
    wiz?.replace === true ? { replace: true } : undefined,
  );
}
