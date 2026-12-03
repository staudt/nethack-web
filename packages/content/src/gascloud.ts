// Gas clouds: making one, what it does each turn to the hero and the monsters inside, and how it
// thins and goes. The records are region.ts's; the cloud is drawn and blocks sight through the
// `nh:gas_cloud` perception's overlays (core's PerceptionDef.overlays, m25 step 8).
//
// createGasCloud() spreads `cloudsize` squares breadth-first from the centre over squares a cloud
// may cover (valid_cloud_pos()), in a shuffled order of the four directions; it lives rn1(3, 4)
// turns, longer when cramped. Each turn (run_regions(), after the timeouts) a cloud at 0 expires:
// a thick one (5 or more damage) halves its damage and lives 2 more turns, a thin one goes
// ("The gas cloud around you dissipates.", "You see a gas cloud dissipate."); the others age a
// turn and poison whoever is inside: "Your eyes sting." and a turn of blindness, "Something is
// burning your lungs!" and rnd(damage) + 5 damage, or only "You cough!" when she resists poison;
// a monster coughs, is blinded, and loses rnd(damage) + 5 hit points unless it resists poison,
// angry with her and killed by her when the cloud is her fault.
// ref: src/region.c create_gas_cloud(), make_gas_cloud(), run_regions(), expire_gas_cloud(),
// inside_gas_cloud(); src/allmain.c moveloop_core()
//
// The other sources (m25 step 10): a fog cloud's vapor on its square each turn, the hezrou's
// stench and the steam vortex's vapor on the square they leave (a monster or the hero in that
// form), the steam vortex's death, poison-gas breath's 1x1 clouds (buzz.ts), boiling water's
// and a fountain's steam (ice.ts) and the Plane of Fire's fumaroles.
// ref: src/monmove.c m_everyturn_effect(), m_postmove_effect(); src/mon.c mondead();
// src/zap.c zap_over_floor(); src/mkmaze.c fumaroles()
//
// m27: createGasCloudSelection() is create_gas_cloud_selection() for des.gas_cloud's selection
// form (themerms.lua's cloud room: a harmless cloud that never ages).
// ref: src/region.c create_gas_cloud_selection(); src/sp_lev.c lspo_gas_cloud()
//
// Not ported: body_part() (always "eyes" and "lungs").
import { youSee } from './hear';
import { deaf } from './deaf';
import {
  cellIndex,
  getLevel,
  getPlayer,
  heroXray,
  inBounds,
  sortedIds,
  type AppearanceDef,
  type Ctx,
  type DefId,
  type Entity,
  type Level,
  type LevelId,
  type ModApi,
  type Msg,
} from '@nh/core';
import { killedByHero, setPoisonGasCloud } from './buzz';
import { isSwallowed } from './engulfstate';
import { halfGasDamage } from './glib';
import { losehp } from './hp';
import { monkilled, setDeathCloud } from './mondeath';
import { heroSees } from './mongear';
import { resists } from './mresist';
import { isCancelled, mcansee, setMblinded } from './mstate';
import { wakeNearto } from './noise';
import { setmangry } from './peaceful';
import { setVrockCloud } from './monflee';
import { isFireLevel, levelFlags } from './levelflags';
import { levelTemperature } from './temperature';
import { T, terrainIdAt } from './terrain';
import { monNam } from './perception';
import { P, hasProp, makeBlinded, maybeHalfPhys } from './props';
import {
  POISON_CLOUD,
  VAPOR_CLOUD,
  addCloud,
  cloudOverlays,
  cloudsOf,
  heroInsideGasCloud,
  heroPoisongasOk,
  insideCloud,
  mPoisongasOk,
  removeCloud,
  setPostmoveEffect,
  stampRegions,
  validCloudPos,
  visibleRegionAt,
  type GasCloud,
} from './region';
import { heroForm } from './upoly';
import { M_SEEN, monstseesu, monstunseesu } from './musestate';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** ref: src/region.c MAX_CLOUD_SIZE */
const MAX_CLOUD_SIZE = 150;

const FOG_CLOUD = 'nh:fog_cloud';

/** Who made the cloud. ref: make_gas_cloud() `!gi.in_mklev && !svc.context.mon_moving` */
export interface CloudSource {
  /** C's `!context.mon_moving`: the hero did it (her fault unless during level creation) */
  byHero: boolean;
  /** C's `gi.in_mklev`: made with the level (never her fault, no envelope message) */
  mklev?: boolean;
}

/**
 * create_gas_cloud(): a cloud of up to `cloudsize` squares grown breadth-first from x,y on her
 * level, dealing `damage` a turn (0: harmless vapor). The centre is always in it; each square
 * tries the four directions in a shuffled order, and where all four are open it skips one at
 * random half the time, so open-floor clouds are not always diamonds. The time to live,
 * rn1(3, 4), grows by `cloudsize / squares` when there was no room. "You are enveloped in a
 * cloud of noxious gas!" (or steam) when it reaches her and she was not in one already.
 */
export function createGasCloud(
  ctx: Ctx,
  x: number,
  y: number,
  cloudsize: number,
  damage: number,
  src: CloudSource,
): GasCloud {
  return makeGasCloud(ctx, x, y, cloudsize, damage, src).cloud;
}

/**
 * createGasCloud() that also says whether "You are enveloped in a cloud of ..." was its message
 * (C's `iflags.last_msg == PLNMSG_ENVELOPED_IN_GAS`, which boiling water checks).
 */
export function makeGasCloud(
  ctx: Ctx,
  x: number,
  y: number,
  cloudsize: number,
  damage: number,
  src: CloudSource,
): { cloud: GasCloud; enveloped: boolean } {
  const level = getLevel(ctx.state);
  const xs = [x];
  const ys = [y];
  let insideCloudAlready = heroInsideGasCloud(ctx.state);
  const u = getPlayer(ctx.state).c.pos;
  // a single-point cloud on hero and it deals no damage. probably a natural cause of being
  // polyed. don't message about it
  if (
    src.byHero &&
    u &&
    u.level === level.id &&
    u.x === x &&
    u.y === y &&
    cloudsize === 1 &&
    (!damage || heroPoisongasOk(ctx) === 'ok')
  )
    insideCloudAlready = true;
  const size = Math.min(cloudsize, MAX_CLOUD_SIZE);
  for (let curr = 0; curr < xs.length; curr++) {
    if (xs.length >= size) break;
    const xx = xs[curr]!;
    const yy = ys[curr]!;
    // Primitive Fisher-Yates-Knuth shuffle to randomize the order of directions chosen.
    const dirs: [number, number][] = [
      [0, -1],
      [0, 1],
      [-1, 0],
      [1, 0],
    ];
    for (let i = 4; i > 0; --i) {
      const swap = ctx.rng.rn2(i);
      const tmp = dirs[swap]!;
      dirs[swap] = dirs[i - 1]!;
      dirs[i - 1] = tmp;
    }
    let nvalid = 0;
    for (const [dx, dy] of dirs) {
      const nx = xx + dx;
      const ny = yy + dy;
      if (validCloudPos(level, nx, ny)) {
        nvalid++;
        // don't pick a location we've already picked
        let unpicked = true;
        for (let j = 0; j < xs.length; j++)
          if (xs[j] === nx && ys[j] === ny) {
            unpicked = false;
            break;
          }
        // randomly disrupt the natural breadth-first search, so that clouds released in open
        // spaces don't always tend towards a rhombus shape
        if (nvalid === 4 && !ctx.rng.rn2(2)) continue;
        if (unpicked) {
          xs.push(nx);
          ys.push(ny);
        }
      }
      if (xs.length >= size) break; // don't try further directions
    }
  }
  let ttl = ctx.rng.rn2(3) + 4; // rn1(3, 4)
  // If cloud was constrained in small space, give it more time to live.
  ttl = Math.trunc((ttl * cloudsize) / xs.length);
  const cloud: GasCloud = {
    cells: xs.map((cx, i) => cellIndex(level, cx, ys[i]!)),
    ttl,
    damage,
  };
  return { cloud, enveloped: finishGasCloud(ctx, level.id, cloud, src, insideCloudAlready) };
}

/**
 * The common end of making a cloud: the hero's fault when she made it (not with the level), on
 * its level's list, and "You are enveloped in a cloud of ..." when it reaches her and she was not
 * in one already (`inside`); whether that was said. ref: src/region.c make_gas_cloud()
 */
function finishGasCloud(
  ctx: Ctx,
  levelId: LevelId,
  cloud: GasCloud,
  src: CloudSource,
  inside: boolean,
): boolean {
  if (!src.mklev && src.byHero) cloud.fault = true; // assume player has created it
  addCloud(ctx, levelId, cloud);
  if (!src.mklev && !inside && heroInsideGasCloud(ctx.state)) {
    // FIXME: "steam" is wrong if this cloud is just the trail of a fog cloud's movement
    say(ctx, cloud.damage ? 'gascloud.enveloped_gas' : 'gascloud.enveloped_steam');
    return true;
  }
  return false;
}

/**
 * create_gas_cloud_selection(): one cloud over the selected cells of `level` (`sel`: a flag per
 * cell, walked column by column), dealing `damage` a turn (0: harmless vapor), that never ages
 * (create_region()'s ttl -1, which des.gas_cloud keeps without a `ttl`).
 * ref: src/region.c create_gas_cloud_selection(), create_region(); src/sp_lev.c lspo_gas_cloud()
 */
export function createGasCloudSelection(
  ctx: Ctx,
  level: Level,
  sel: readonly boolean[],
  damage: number,
  src: CloudSource,
): GasCloud {
  const inside = heroInsideGasCloud(ctx.state);
  const cells: number[] = [];
  for (let x = 0; x < level.width; x++)
    for (let y = 0; y < level.height; y++) {
      const i = cellIndex(level, x, y);
      if (sel[i] === true) cells.push(i);
    }
  const cloud: GasCloud = { cells, ttl: -1, damage };
  finishGasCloud(ctx, level.id, cloud, src, inside);
  return cloud;
}

/** The turn's dissipation messages (C's gg.gas_cloud_diss_within and gas_cloud_diss_seen). */
interface Dissipation {
  within: boolean;
  seen: number;
}

/**
 * expire_gas_cloud(): a thick cloud (5 or more damage) halves its damage and lives 2 more turns
 * (false: still there); a thin one goes, counting her square and the squares she sees for the
 * messages (not while engulfed or blind; C's cansee() still sees the cloud's edge only).
 */
function expireGasCloud(ctx: Ctx, cloud: GasCloud, diss: Dissipation): boolean {
  if (cloud.damage >= 5) {
    cloud.damage = Math.trunc(cloud.damage / 2); // It dissipates, let's do less damage
    cloud.ttl = 2; // Here's the trick : reset ttl
    return false;
  }
  const h = getPlayer(ctx.state);
  if (hasProp(h, P.BLINDED) || isSwallowed(ctx)) return true;
  const level = getLevel(ctx.state);
  const u = h.c.pos;
  for (const c of cloud.cells) {
    const x = c % level.width;
    const y = Math.floor(c / level.width);
    if (u && u.level === level.id && u.x === x && u.y === y) diss.within = true;
    else if (heroSees(ctx, { level: level.id, x, y })) diss.seen++;
  }
  return true; // OK, it's gone, you can free it!
}

/**
 * inside_gas_cloud() for the hero: a fog cloud keeps the cloud going; damage 0 does nothing;
 * unless she does not breathe it, "Your eyes sting." (a turn of blindness) when she can see,
 * then "Something is burning your lungs!" "You cough and spit blood!" and rnd(damage) + 5
 * (halved by Half_physical_damage, then by a wet towel), or "You cough!" with poison
 * resistance; either wakes the monsters next to her.
 */
function heroInside(ctx: Ctx, cloud: GasCloud): void {
  // fog clouds maintain gas clouds, even poisonous ones
  if (cloud.ttl < 20 && heroForm(ctx)?.id === FOG_CLOUD) cloud.ttl += 5;
  if (cloud.damage < 1) return; // if no damage then there's nothing to do here...
  if (heroPoisongasOk(ctx) === 'ok') return;
  const h = getPlayer(ctx.state);
  const u = h.c.pos;
  if (!u) return;
  if (!hasProp(h, P.BLINDED)) {
    say(ctx, 'gascloud.eyes_sting');
    makeBlinded(ctx, 1, false);
  }
  if (!hasProp(h, P.POISON_RES)) {
    say(ctx, 'gascloud.burning_lungs');
    say(ctx, 'gascloud.cough_blood');
    wakeNearto(ctx, u.x, u.y, 2);
    let dam = maybeHalfPhys(ctx.state, ctx.rng.rnd(cloud.damage) + 5);
    if (halfGasDamage(ctx.state)) dam = Math.trunc((dam + 1) / 2); // worn towel
    losehp(ctx, dam, '@killer.gas_cloud');
    monstunseesu(ctx, M_SEEN.poison);
  } else {
    say(ctx, 'gascloud.cough');
    wakeNearto(ctx, u.x, u.y, 2);
    monstseesu(ctx, M_SEEN.poison);
  }
}

/**
 * inside_gas_cloud() for a monster: a fog cloud keeps the cloud going; one that breathes the gas
 * coughs (when not silent: "The jackal coughs!" if she sees its square or it is within
 * `distu < 8`), wakes those near it, is angered when it is her cloud, is blinded for a turn,
 * then, unless it resists poison, loses rnd(damage) + 5 hit points. True when it died.
 */
function monInside(ctx: Ctx, cloud: GasCloud, mon: Entity): boolean {
  const def = ctx.defs.monster(mon.def);
  if (cloud.ttl < 20 && def.id === FOG_CLOUD) cloud.ttl += 5;
  if (cloud.damage < 1) return false;
  const resistsPoison = resists(ctx, mon, 'poison');
  if (mPoisongasOk(ctx, mon, resistsPoison) === 'ok') return false;
  const p = mon.c.pos;
  const hp = mon.c.hp;
  if (!p || !hp) return false;
  if (def.sound !== 'silent') {
    const u = getPlayer(ctx.state).c.pos;
    const near = u !== undefined && u.level === p.level && (u.x - p.x) ** 2 + (u.y - p.y) ** 2 < 8;
    if (heroSees(ctx, p) || near) say(ctx, 'gascloud.mon_coughs', { mon: monNam(ctx, mon) });
    wakeNearto(ctx, p.x, p.y, 2);
  }
  if (cloud.fault) setmangry(ctx, mon.id, true);
  if (!def.flags.includes('noeyes') && mcansee(ctx, mon.id)) setMblinded(ctx, mon.id, 1);
  if (resistsPoison) return false;
  hp.cur -= ctx.rng.rnd(cloud.damage) + 5;
  if (hp.cur > 0) return false;
  if (cloud.fault) killedByHero(ctx, mon);
  else monkilled(ctx, mon.id, true, '@gascloud.fltxt');
  return !ctx.state.entities[String(mon.id)]?.c.monster; // not lifesaved
}

/**
 * run_regions(): first the clouds at 0 expire (backward, as C, since the list changes); then
 * each cloud ages a turn and acts on her (unless engulfed) and on each monster of the level on
 * its squares; then "The gas cloud around you dissipates." (the cloud's other squares are not
 * seen unless she has X-ray vision beyond 1) and "You see a gas cloud dissipate." ("some gas
 * clouds" for more than one square).
 */
export function runRegions(ctx: Ctx): void {
  everyturnEffects(ctx);
  const levelId = ctx.state.currentLevel;
  const diss: Dissipation = { within: false, seen: 0 };
  const list = cloudsOf(ctx, levelId);
  if (!list) return;
  // End of life ?
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i];
    if (r?.ttl === 0 && expireGasCloud(ctx, r, diss)) removeCloud(ctx, levelId, i);
  }
  // Process remaining regions (the list may have been dropped with its last cloud)
  const live = cloudsOf(ctx, levelId) ?? [];
  const level = getLevel(ctx.state, levelId);
  for (let i = 0; i < live.length; i++) {
    const r = live[i]!;
    if (r.ttl > 0) r.ttl--; // Make the region age
    const u = getPlayer(ctx.state).c.pos;
    if (u && u.level === levelId && !isSwallowed(ctx) && insideCloud(level, r, u.x, u.y))
      heroInside(ctx, r);
    if (ctx.state.gameOver) return;
    // Check if any monster is inside region
    for (const id of sortedIds(ctx.state)) {
      const mon = ctx.state.entities[String(id)];
      const p = mon?.c.pos;
      if (!mon?.c.monster || !p || p.level !== levelId || id === ctx.state.playerId) continue;
      if (insideCloud(level, r, p.x, p.y)) monInside(ctx, r, mon);
      if (ctx.state.gameOver) return;
    }
  }
  if (diss.within) {
    say(ctx, 'gascloud.dissipates_around');
    // normally won't see additional dissipation when within
    if (heroXray(ctx.defs, ctx.state) <= 1) diss.seen = 0;
  }
  if (diss.seen)
    youSee(ctx, diss.seen === 1 ? 'gascloud.see_dissipate' : 'gascloud.see_dissipate_some');
}

const HEZROU = 'nh:hezrou';
const STEAM_VORTEX = 'nh:steam_vortex';

/**
 * m_everyturn_effect(): a fog cloud (a monster or the hero in that form) leaves harmless vapor
 * on its square, unless a cloud is already there or it is flowing under a closed door. Its
 * vapor keeps going while it stays inside (inside_gas_cloud()'s fog-cloud boost).
 * ref: src/monmove.c m_everyturn_effect()
 */
function everyturnEffect(ctx: Ctx, x: number, y: number, byHero: boolean): void {
  const level = getLevel(ctx.state);
  const t = terrainIdAt(level, x, y);
  if (t === T.door_closed || t === T.door_locked) return;
  if (visibleRegionAt(ctx.state, level.id, x, y)) return;
  createGasCloud(ctx, x, y, 1, 0, { byHero }); // harmless vapor
}

/**
 * The fog clouds of her level, then the hero as one, leave their vapor: once a turn before the
 * clouds age (C calls m_everyturn_effect() for each monster in movemon() and for the hero
 * before each of her moves, both before run_regions()).
 */
function everyturnEffects(ctx: Ctx): void {
  const levelId = ctx.state.currentLevel;
  for (const id of sortedIds(ctx.state)) {
    if (id === ctx.state.playerId) continue;
    const mon = ctx.state.entities[String(id)];
    const p = mon?.c.pos;
    if (!mon?.c.monster || mon.def !== FOG_CLOUD || !p || p.level !== levelId) continue;
    if ((mon.c.hp?.cur ?? 0) <= 0) continue;
    everyturnEffect(ctx, p.x, p.y, false);
  }
  const u = getPlayer(ctx.state).c.pos;
  if (u && u.level === levelId && heroForm(ctx)?.id === FOG_CLOUD)
    everyturnEffect(ctx, u.x, u.y, true);
}

/**
 * m_postmove_effect(): a hezrou leaves a 1-square cloud of stench (8 damage) on the square it
 * leaves, an uncancelled steam vortex a puff of harmless vapor; `byHero` when it is the hero in
 * that form (her fault, as C's !context.mon_moving). It costs no move.
 * ref: src/monmove.c m_postmove_effect(), m_move(); src/hack.c domove_core()
 */
export function postmoveEffect(
  ctx: Ctx,
  form: DefId,
  x: number,
  y: number,
  byHero: boolean,
  cancelled = false,
): void {
  if (form === HEZROU)
    createGasCloud(ctx, x, y, 1, 8, { byHero }); // stench
  else if (form === STEAM_VORTEX && !cancelled) createGasCloud(ctx, x, y, 1, 0, { byHero }); // harmless vapor
}

/** The hero's move from `from`: her form's trail (m_postmove_effect(&youmonst)). */
export function heroPostmoveEffect(ctx: Ctx, from: { x: number; y: number }): void {
  const form = heroForm(ctx);
  if (form) postmoveEffect(ctx, form.id, from.x, from.y, true);
}

/**
 * fumaroles(): on a level with fumaroles (the Plane of Fire), rn2(3) tries at a random square
 * (one more on the Plane of Fire and one more on a hot level), each on lava making a cloud of
 * rn1(10, sizemin) squares dealing rn1(10, 5), never her fault (sizemin 5, plus 5 for each of
 * the two); "You hear a whoosh!" ("a loud whoosh" when one is within distu < 15). Each turn she
 * is there and when she arrives. C's Norep() is kept by saying the same whoosh only when it was
 * not said the turn before (DEVIATIONS "Gas clouds").
 * ref: src/mkmaze.c fumaroles(); src/allmain.c moveloop_core(); src/do.c goto_level()
 */
export function fumaroles(ctx: Ctx): void {
  const level = getLevel(ctx.state);
  if (levelFlags(ctx, level).fumaroles !== true) return;
  let nmax = ctx.rng.rn2(3);
  let sizemin = 5;
  if (isFireLevel(ctx.state, level)) {
    nmax++;
    sizemin += 5;
  }
  if (levelTemperature(ctx, level) > 0) {
    nmax++;
    sizemin += 5;
  }
  let snd = false;
  let loud = false;
  const COLNO = level.width + 1; // the port's x is C's x - 1
  const ROWNO = level.height;
  const u = getPlayer(ctx.state).c.pos;
  for (let n = nmax; n; n--) {
    const x = ctx.rng.rn2(COLNO - 4) + 3 - 1; // rn1(COLNO - 4, 3)
    const y = ctx.rng.rn2(ROWNO - 4) + 3; // rn1(ROWNO - 4, 3)
    if (inBounds(level, x, y) && terrainIdAt(level, x, y) === T.lava) {
      const size = ctx.rng.rn2(10) + sizemin; // rn1(10, sizemin)
      const dam = ctx.rng.rn2(10) + 5; // rn1(10, 5)
      createGasCloud(ctx, x, y, size, dam, { byHero: false }); // clear_heros_fault()
      snd = true;
      if (u && u.level === level.id && (u.x - x) ** 2 + (u.y - y) ** 2 < 15) loud = true;
    }
  }
  if (!snd || deaf(ctx.state)) return;
  const key = loud ? 'gascloud.whoosh_loud' : 'gascloud.whoosh';
  const d = (ctx.state.modData['nh'] ??= {}) as { whoosh?: [string, number] };
  const last = d.whoosh;
  d.whoosh = [key, ctx.state.turn];
  if (last?.[0] === key && ctx.state.turn - last[1] <= 1) return; // Norep()
  say(ctx, key);
}

/** The two cloud glyphs. ref: include/defsym.h S_poisoncloud, S_cloud */
const CLOUD_APPEARANCES: readonly AppearanceDef[] = [
  { id: POISON_CLOUD, nameKey: POISON_CLOUD, class: 'rock', glyph: { ch: '#', fg: '#55ff55' } },
  { id: VAPOR_CLOUD, nameKey: VAPOR_CLOUD, class: 'rock', glyph: { ch: '#', fg: '#aaaaaa' } },
];

/** Leaving and arriving: the clouds of the level she returns to have aged meanwhile. */
function onLevelChange(ctx: Ctx, c: { from: LevelId | null; to: LevelId }): void {
  stampRegions(ctx, c.from, c.to);
}

/**
 * The cloud appearances, the overlay perception (drawn over the map in sight and blocking it)
 * and run_regions() at the end of each turn (registered after the timeouts, before regen_hp()).
 */
export function registerGasClouds(api: ModApi): void {
  // ref: src/monmove.c monflee(): the vrock's cloud
  setVrockCloud((ctx, x, y, byHero) => {
    createGasCloud(ctx, x, y, 5, 8, { byHero });
  });
  // ref: src/monmove.c m_move() -> m_postmove_effect()
  setPostmoveEffect((ctx, mon, x, y) => {
    postmoveEffect(ctx, mon.def, x, y, false, isCancelled(ctx, mon.id));
  });
  // ref: src/mon.c mondead(): a steam vortex leaves rn2(10) + 5 squares of harmless vapor
  setDeathCloud((ctx, mon, byHero) => {
    const p = mon.c.pos;
    if (mon.def === STEAM_VORTEX && p && p.level === ctx.state.currentLevel)
      createGasCloud(ctx, p.x, p.y, ctx.rng.rn2(10) + 5, 0, { byHero });
  });
  // ref: src/zap.c zap_over_floor() ZT_POISON_GAS: "poison gas with range 1: green dragon/iron
  // golem breath (AD_DRST); caller is placing a series of 1x1 clouds along the zap's path"
  setPoisonGasCloud((ctx, x, y, byHero) => {
    createGasCloud(ctx, x, y, 1, 8, { byHero });
  });
  for (const a of CLOUD_APPEARANCES) api.defineAppearance(a);
  api.definePerception({ id: 'nh:gas_cloud', overlays: cloudOverlays });
  api.on('endOfTurn', runRegions);
  api.on('levelChange', onLevelChange);
  // fumaroles() once a turn where movebubbles() would run, and on arrival after the pets
  api.on(
    'endOfTurn',
    (ctx) => {
      if (ctx.state.gameOver === null) fumaroles(ctx);
    },
    { priority: -12 },
  );
  api.on('levelChange', (ctx) => fumaroles(ctx), { priority: -1 });
}
