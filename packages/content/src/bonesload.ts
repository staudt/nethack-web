// Finding bones (m31 step 4): when a level is about to be made, getbones() may load a dead hero's
// level instead, one time in three, from the bones files the host hands the core (core's
// `loadLevel` hook, ctx.loadBones()). The payload comes in with fresh ids (bonesfile.ts); then
// the rules of C's ghostly getlev() and getbones(): the monsters' births counted again (a kind
// genocided or extinct in this game, or a unique already met, is gone), shopkeepers re-homed and
// calmed unless she is the customer who angered them, the monsters' peacefulness worked out for
// the new hero, shapeshifters and hiders settled, gas clouds no longer the old hero's doing, the
// missing down stairs between Medusa and the Castle made, dangling magic portals removed, names
// and engravings sanitized, and an artifact that already exists in this game (or is her quest
// artifact) made ordinary while the others now exist ("bones" origin). Shop damage is repaired
// on arrival by shkdamage.ts's levelChange hook (C's getbones() fix_shop_damage(): the shop
// level is not yet the current one here). Wizard mode's "Get bones?" and "Unlink bones?" are
// toggles answered ahead (bonesopt.ts, `wiz:bones`); a level holding her own bones marks the
// arrival for "This place seems familiar..." (bonesopt.ts familiarArrival()).
// ref: src/bones.c getbones(), resetobjs() (restoring), sanitize_name(); src/restore.c getlev()
// (ghostly), restmonchn() (ghostly), restshk(), restpriest(); src/region.c rest_regions()
// (ghostly); src/makemon.c propagate(); src/engrave.c sanitize_engravings()
//
// The fruit chain comes by bonestab.ts's `fruits` rule (ghostfruit()). Not ported: trickery() (the
// key is exact: core's loadBones() hands out only the file of that key), the "Discarding unusable
// bones" message (core refuses files of another format, version or mod list; the app deletes stale
// ones), set_malign() (the port computes a monster's alignment value from its peacefulness when it
// is killed: luck.ts malign()), restpriest()'s and restshk()'s level re-pointing (bonestab.ts's
// epri and eshk rules move it with the level).
import {
  getLevel,
  inRooms,
  mazexy,
  rootDungeon,
  type Ctx,
  type Entity,
  type EntityId,
  type GameState,
  type Json,
  type Level,
  type NewLevelAt,
} from '@nh/core';
import { artifactExistsItem, existArtifact, isQuestArtifact } from './artistate';
import { bonesIncludeName, bonesKey, cemeteryOf } from './bones';
import { setFamiliar, wizBones } from './bonesopt';
import { importBones, type BonesData } from './bonesfile';
import { isTable } from './bonestab';
import { chamOf, restoreCham } from './chamstate';
import { engravingsOn } from './engr';
import { eshkOf, insideShop, shopKeeper } from './eshk';
import { peaceMinded } from './generation';
import { hideMonst } from './hide';
import { wizardMode } from './knoxstate';
import { isBranchlev, medusaDepth, strongholdDepth } from './levelflags';
import { uState } from './luck';
import { mongone } from './mondeath';
import { isUnicorn } from './mondata';
import { christenMonst, mgivenname } from './mname';
import { heroName } from './plname';
import { MAGIC_PORTAL } from './portal';
import { cloudsOf, removeCloud } from './region';
import { pacifyShk } from './shk';
import { T, setTerrain } from './terrain';
import { propagate } from './vanquished';

type Nh = { numbones?: number };

/** How many bones levels she has loaded this game. ref: u.uroleplay.numbones */
export const numBones = (state: Readonly<GameState>): number =>
  (state.modData['nh'] as Nh | undefined)?.numbones ?? 0;

function addNumBones(ctx: Pick<Ctx, 'state'>): void {
  const nh = (ctx.state.modData['nh'] ??= {}) as Nh;
  nh.numbones = (nh.numbones ?? 0) + 1;
}

/**
 * While loading bones, text the old player may have supplied is made harmless: control
 * characters become '.', and so does a leading '@', '=' or '{' (the port's message params read
 * those as a key, a proper name or a message). ref: src/bones.c sanitize_name()
 */
export function sanitizeName(name: string): string {
  const out = sanitizeText(name);
  return /^[@={]/.test(out) ? `.${out.slice(1)}` : out;
}

/** Control characters become '.' (engravings: read as quoted text). ref: sanitize_name() */
function sanitizeText(text: string): string {
  let out = '';
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    // non-printable or undesirable (C0, DEL and C1: C masks the 8th bit before testing)
    out += c < 0x20 || (c >= 0x7f && c < 0xa0) ? '.' : ch;
  }
  return out;
}

/**
 * Shop `room` of `level` has its shopkeeper in it. ref: src/shk.c tended_shop() (inhishop() on
 * the level being made)
 */
function tendedShop(ctx: Ctx, level: Level, room: number): boolean {
  const shk = shopKeeper(ctx, level.id, room);
  const e = shk === null ? null : eshkOf(ctx, shk);
  const p = shk === null ? undefined : ctx.state.entities[String(shk)]?.c.pos;
  return !!e && !!p && p.level === level.id && inRooms(level, p.x, p.y).includes(e.shoproom);
}

/**
 * After loading: an artifact that already exists in this game, or is her quest artifact, is an
 * ordinary object (no duplicate); any other now exists, come from bones. Another name is
 * sanitized. Partly eaten food on a tended shop's floor is the shop's no longer (all else there
 * is for sale). ref: src/bones.c resetobjs(ochain, TRUE) for one object
 */
export function resetobjRestore(ctx: Ctx, obj: Entity, level: Level): void {
  const it = obj.c.item;
  if (!it) return;
  // artifact bookkeeping needs to be done during restore; other fixups are done while saving
  if (it.artifact !== undefined) {
    const name = it.name ?? '';
    if (existArtifact(ctx.state, obj.def, name) || isQuestArtifact(ctx.state, obj)) {
      // prevent duplicate--revert to ordinary obj
      delete it.artifact;
      delete it.name;
    } else artifactExistsItem(ctx, obj.def, it, name, true, 'bones');
  } else if (it.name !== undefined) it.name = sanitizeName(it.name);
  // 3.6.3: set no_charge for partly eaten food in shop; all other items become goods for sale
  // if in a shop
  if (ctx.defs.object(obj.def).class === 'food' && (it.eaten ?? 0) !== 0) {
    let top: Entity = obj;
    for (let up = top.c.item?.containedIn; up !== undefined; up = top.c.item?.containedIn) {
      const next = ctx.state.entities[String(up)];
      if (!next) break;
      top = next;
    }
    const p = top.c.pos;
    const room = p && p.level === level.id ? insideShop(level, p.x, p.y) : null;
    // (can't use costly_spot() since its result depends upon hero's location)
    if (room !== null && tendedShop(ctx, level, room)) it.noCharge = true;
    else delete it.noCharge;
  }
}

/** The cemetery's newest record is hers: `who` starts with her name and a '-'. */
function sameHero(ctx: Ctx, level: Level): boolean {
  const name = heroName(ctx.state);
  const rec = cemeteryOf(ctx.state, level.id)[0];
  return name !== undefined && rec !== undefined && rec.who.startsWith(`${name}-`);
}

/**
 * The monsters of the loaded level as restmonchn() and getlev() leave them: births counted
 * (false: defunct), shopkeepers re-homed (pacified unless angered by a hero of her name),
 * peacefulness for this hero, shapes and hiding settled. Returns the defunct monsters.
 * ref: src/restore.c restmonchn() (ghostly), getlev() (ghostly); src/shk.c restshk()
 */
function ghostlyMonsters(ctx: Ctx, level: Level, mons: readonly EntityId[]): EntityId[] {
  const defunct: EntityId[] = [];
  const hers = sameHero(ctx, level);
  for (const id of mons) {
    const mon = ctx.state.entities[String(id)];
    if (!mon?.c.monster) continue;
    const mndx = chamOf(ctx, id) ?? mon.def;
    // cookie to trigger purge in getbones()
    if (!propagate(ctx, ctx.defs.monster(mndx), true, true)) defunct.push(id);
    const e = eshkOf(ctx, id);
    if (e) {
      // the customer is the old hero: the same one only by name
      e.customer = e.customer && hers;
      if (!mon.c.monster.peaceful && !e.customer) pacifyShk(ctx, id, true);
    }
  }
  const alignType = uState(ctx.state).alignType;
  for (const id of mons) {
    const mon = ctx.state.entities[String(id)];
    const m = mon?.c.monster;
    if (!mon || !m) continue;
    // reset peaceful/malign relative to new character; shopkeepers will reset based on name
    if (!eshkOf(ctx, id)) {
      const def = ctx.defs.monster(mon.def);
      m.peaceful =
        (isUnicorn(def) && Math.sign(alignType) === Math.sign(def.alignment)) ||
        peaceMinded(ctx, def);
    }
    // update shape-changers in case protection against them is different now than when the
    // level was saved
    restoreCham(ctx, mon);
    const now = ctx.state.entities[String(id)];
    // give hiders a chance to hide before their next move
    if (now?.c.monster) hideMonst(ctx, now);
  }
  return defunct;
}

/**
 * The stairs and portals of a level from another game: between Medusa and the Castle a level
 * without down stairs gets them (on a maze spot); a level that is no branch level loses its magic
 * portals (a branch level's stairs and portal already lead where this game's branch goes:
 * core's install()). ref: src/restore.c getlev() (ghostly)
 */
function ghostlyStairs(ctx: Ctx, level: Level, at: NewLevelAt): void {
  if (
    at.ref.dungeon === rootDungeon(ctx.state).id &&
    at.depth > medusaDepth(ctx.state) &&
    at.depth < strongholdDepth(ctx.state) &&
    level.down === null
  ) {
    const cc = mazexy(ctx.rng, level, { floor: T.floor, corr: T.corr });
    if (cc) {
      setTerrain(level, cc.x, cc.y, T.stairs_down);
      level.down = { x: cc.x, y: cc.y };
    }
  }
  if (!isBranchlev(ctx.state, at.ref))
    // Remove any dangling portals.
    for (const t of level.traps.filter((x) => x.def === MAGIC_PORTAL))
      ctx.removeTrap(level.id, { x: t.x, y: t.y });
}

/** The gas clouds are no longer the old hero's doing. ref: src/region.c rest_regions() (ghostly) */
function ghostlyRegions(ctx: Ctx, level: Level): void {
  const list = cloudsOf(ctx, level.id);
  if (!list) return;
  for (const r of list) delete r.fault; // settings pertained to old player
  for (let i = list.length - 1; i >= 0; i--) if (list[i]?.ttl === 0) removeCloud(ctx, level.id, i);
}

const isBonesData = (d: Json): d is Json & BonesData =>
  isTable(d) && d['v'] === 1 && isTable(d['level']) && Array.isArray(d['entities']);

/**
 * The vanilla `loadLevel` hook: one time in three (always in wizard mode; the draw is made
 * either way), a level that may have bones and has a file of its key from a game with the same
 * mods and map size is loaded instead of made. In wizard mode the "Get bones?" toggle off leaves
 * the file alone and "Unlink bones?" off keeps it on the device. ref: src/bones.c getbones(); src/mklev.c mklev()
 */
export function getbones(ctx: Ctx, at: NewLevelAt, install: (l: Level) => Level): boolean {
  // only once in three times do we find bones (the `bones` option is the device's: m31 Q7)
  if (ctx.rng.rn2(3) && !wizardMode(ctx.state)) return false;
  const key = bonesKey(ctx.state, at.ref); // null: no_bones_level()
  if (key === null) return false;
  // wizard mode: "Get bones?" (no: the file stays) and "Unlink bones?" (no: it is kept)
  const wiz = wizardMode(ctx.state) ? wizBones(ctx.state) : null;
  if (wiz && !wiz.get) return false;
  const data = ctx.loadBones(key, wiz && !wiz.unlink ? { keep: true } : undefined);
  // a file of another map size is unusable (C's is fixed); it is used up all the same
  if (data === null || !isBonesData(data)) return false;
  if (data.level.width !== at.width || data.level.height !== at.height) return false;
  const map = importBones(ctx, data, at, install);
  const level = getLevel(ctx.state, at.id);
  const news = Object.values(map).sort((a, b) => a - b);
  const mons = news.filter((id) => ctx.state.entities[String(id)]?.c.monster);
  const defunct = ghostlyMonsters(ctx, level, mons);
  ghostlyRegions(ctx, level);
  ghostlyStairs(ctx, level, at);
  // getbones(): getlev() keeps tabs on unique monsters and the birth counts; a monster that is
  // extinct or genocided is removed
  for (const id of mons) {
    const given = mgivenname(ctx.state, id);
    if (typeof given === 'string') christenMonst(ctx, id, sanitizeName(given));
    if (defunct.includes(id)) mongone(ctx, id);
  }
  // to correctly reset named artifacts on the level: every object that came (the monsters'
  // inventories, the floor, the buried objects, their contents), in the old order
  for (const id of news) {
    const obj = ctx.state.entities[String(id)];
    if (obj?.c.item) resetobjRestore(ctx, obj, level);
  }
  // ref: src/engrave.c sanitize_engravings() (a headstone's epitaph is a message, not text)
  for (const { e } of engravingsOn(ctx, level)) if (!e.msg) e.text = sanitizeText(e.text);
  addNumBones(ctx);
  // goto_level(): `familiar = bones_include_name(svp.plname)` once the level is made
  const name = heroName(ctx.state);
  if (name !== undefined && bonesIncludeName(ctx.state, level.id, name)) setFamiliar(ctx, level.id);
  return true;
}
