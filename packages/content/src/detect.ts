// Mapping the hero's memory from the real map: magic mapping's per-cell step and the periodic
// clairvoyance a temple donation gives; monster detection, one-shot or timed.
// ref: src/detect.c show_map_spot(), do_vicinity_map(), monster_detect()
// ref: src/allmain.c moveloop_core() (`seer_turn`)
// ref: src/potion.c peffect_monster_detection()
//
// Only terrain is mapped: the hero's memory holds no objects or monsters apart from what the
// view already shows, so clairvoyance reveals no objects and no "remembered, unseen" monsters,
// and never says "You sense your surroundings." (DEVIATIONS).
import { inEndgame } from './levelflags';
import { uHave } from './uhave';
import { WORM_TAIL, wormRec } from './wormstate';
import {
  getLevel,
  getPlayer,
  newMemory,
  sortedIds,
  type Ctx,
  type Entity,
  type Level,
  type ModApi,
} from '@nh/core';
import { BOULDER, boulderCells } from './boulder';
import { nhData } from './items';
import { isSwallowed } from './engulfstate';
import { REMEMBERED_UNSEEN } from './invis';
import { isFrozen, unfreezeMonst } from './mstate';
import {
  P,
  clairvoyanceBlocked,
  heroClairvoyant,
  heroHas,
  incrItimeout,
  timeoutLeft,
} from './props';
import { uinwater } from './uwater';
import { isSteed } from './steedstate';
import { T, setTerrain } from './terrain';
import { roomDiscovered } from './mapseen';
import { specialRoomsAt } from './urooms';

/**
 * Puts the real terrain of x,y into the hero's memory; a secret corridor is found (a secret door
 * is not: it stays remembered as the wall it looks like). Confused, 6 cells in 7 are skipped.
 * Unconfused, the overview learns the shop, temple or Delphi there (room_discovered()).
 * ref: src/detect.c show_map_spot() (no engravings)
 */
export function showMapSpot(ctx: Ctx, level: Level, x: number, y: number, cnf: boolean): void {
  if (cnf && ctx.rng.rn2(7)) return;
  const memory = (ctx.state.memory[level.id] ??= newMemory(level));
  const i = y * level.width + x;
  if (level.palette[level.cells[i] ?? 0] === T.scorr) setTerrain(level, x, y, T.corr);
  memory[i] = level.cells[i] ?? 0;
  // possibly update #overview
  const room =
    cnf || level.id !== ctx.state.currentLevel ? undefined : specialRoomsAt(level, x, y)[0];
  if (room !== undefined) roomDiscovered(ctx, room);
}

/**
 * A `premapped` level (Sokoban) is known from the start: every cell but stone goes into the
 * hero's memory, every boulder is remembered and every trap is seen. NetHack skips only stone
 * that is non-diggable or non-passwall, which solidify_map() makes of all of Sokoban's stone, so
 * all stone is skipped here. Run when the level is made, after its contents and fixups.
 * ref: src/detect.c premap_detect(), skip_premap_detect(); src/sp_lev.c load_special()
 * (`if (gc.coder->premapped) premap_detect()`)
 */
export function premapDetect(ctx: Ctx, level: Level): void {
  const memory = (ctx.state.memory[level.id] ??= newMemory(level));
  const objMemory = (ctx.state.objectMemory[level.id] ??= {});
  const boulders = boulderCells(ctx, level);
  for (let i = 0; i < level.cells.length; i++) {
    const t = level.cells[i] ?? 0;
    if (level.palette[t] === T.stone) continue;
    memory[i] = t;
    if (boulders.has(i)) objMemory[String(i)] = BOULDER; // map_object(sobj_at(BOULDER))
  }
  for (const t of level.traps) t.seen = true; // tseen = 1; map_trap()
}

/**
 * Clairvoyance: maps the area around the hero, 9 columns to her left and 10 to her right, 5 rows
 * above and 6 below (never column 0). ref: src/detect.c do_vicinity_map() with no spellbook
 * (the random farsight of allmain.c)
 */
export function doVicinityMap(ctx: Ctx): void {
  const pos = getPlayer(ctx.state).c.pos;
  if (!pos) return;
  const level = getLevel(ctx.state);
  const loY = Math.max(pos.y - 5, 0);
  const hiY = pos.y + 6 >= level.height ? level.height - 1 : pos.y + 6;
  const loX = Math.max(pos.x - 9, 1);
  const hiX = pos.x + 10 >= level.width ? level.width - 1 : pos.x + 10;
  const cnf = heroHas(ctx.state, P.CONFUSION);
  for (let x = loX; x <= hiX; x++)
    for (let y = loY; y <= hiY; y++) showMapSpot(ctx, level, x, y, cnf);
}

/**
 * While the hero is clairvoyant or carries the Amulet of Yendor (off the Planes; a cornuthaum
 * blocks both for anyone but a Wizard), the area around her is mapped every 15 to 45 turns.
 * ref: src/allmain.c moveloop_core(): `if (moves >= seer_turn) { if ((u.uhave.amulet ||
 * Clairvoyant) && !In_endgame(&u.uz) && !BClairvoyant) do_vicinity_map(); seer_turn = moves +
 * rn1(31, 15); }`. The counter only runs while she has a vision coming (C rolls it in every
 * game; here that would move every replay), so the first vision comes at once (DEVIATIONS).
 */
export function registerClairvoyance(api: ModApi): void {
  api.on('endOfTurn', (ctx) => {
    const seer =
      heroClairvoyant(ctx.state) || (uHave(ctx.state, 'amulet') && !clairvoyanceBlocked(ctx.state));
    if (!seer || inEndgame(ctx.state)) return;
    const d = nhData(ctx);
    if (ctx.state.turn < (d.seerTurn ?? 0)) return;
    doVicinityMap(ctx);
    d.seerTurn = ctx.state.turn + ctx.rng.rn2(31) + 15;
  });
}

/**
 * Detect monsters with no object: every monster of the level goes into the hero's monster
 * memory at its cell (it stays shown until the cell is seen again, where NetHack redraws the
 * map after browse_map()) and "You sense the presence of monsters." Returns true, saying
 * nothing, when the level has no monster (the caller gives its own feeling). A cursed source
 * wakes the sleeping and paralyzed ones: "Monsters sense the presence of you." With a monster
 * class symbol (a crystal ball's) only that class is mapped (`~`: long worms and their tails).
 * Her steed counts (C's fmon holds it) but is not remembered: she is drawn as it on her square.
 * ref: src/detect.c monster_detect()
 */
export function monsterDetect(ctx: Ctx, cursed = false, mclass: string | null = null): boolean {
  const level = getLevel(ctx.state);
  const mons: Entity[] = [];
  for (const id of sortedIds(ctx.state)) {
    const e = ctx.state.entities[String(id)];
    if (!e?.c.monster || id === ctx.state.playerId) continue;
    if (e.c.pos?.level !== level.id && !isSteed(ctx.state, id)) continue;
    mons.push(e);
  }
  if (mons.length === 0) return true;
  const memory = (ctx.state.monsterMemory[level.id] ??= {});
  let woken = false;
  for (const e of mons) {
    const p = e.c.pos;
    const ch = ctx.defs.monster(e.def).glyph.ch;
    if (!mclass || ch === mclass || (e.def === 'nh:long_worm' && mclass === '~')) {
      if (p) memory[String(p.y * level.width + p.x)] = e.def;
      // ref: display_monster() -> detect_wsegs(): a worm's tail is shown with it
      for (const s of wormRec(ctx.state, e.id)?.segs ?? []) {
        const sp = ctx.state.entities[String(s)]?.c.pos;
        if (sp) memory[String(sp.y * level.width + sp.x)] = WORM_TAIL;
      }
    }
    const m = e.c.monster;
    if (cursed && m && (m.asleep || isFrozen(ctx, e.id))) {
      m.asleep = false;
      unfreezeMonst(ctx, e.id);
      woken = true;
    }
  }
  ctx.emit({ type: 'msg', key: 'cast.sense_monsters' });
  if (woken) ctx.emit({ type: 'msg', key: 'detect.sense_you' });
  return false;
}

/**
 * The blessed branch of peffect_monster_detection() (a blessed potion, or the spell cast at
 * Skilled): monsters are sensed for a while (Detect_monsters, the `senses` perception), 1 turn more
 * once 300 or more are left, else rn1(40, 21) for the spell and rn2(100) + 100 for the potion; every
 * remembered unseen `I` of the level is forgotten; "You feel lonely." when the level has no
 * monster. `nothing`: she was already detecting monsters (potion_nothing); `unkn`: no monster
 * (potion_unkn). `fallThrough`: swallowed or underwater, the caller goes on with the one-shot
 * detection (the timeout is kept). The end of the timeout is a plain redraw (nh_timeout()'s
 * see_monsters(), which the view does every turn). ref: src/potion.c peffect_monster_detection()
 */
export function blessedMonsterDetect(
  ctx: Ctx,
  spell: boolean,
): { nothing: boolean; unkn: boolean; fallThrough: boolean } {
  const h = getPlayer(ctx.state);
  const nothing = heroHas(ctx.state, P.DETECT_MONSTERS);
  // after a while, repeated uses become less effective
  const i =
    timeoutLeft(ctx.state, h, P.DETECT_MONSTERS) >= 300
      ? 1
      : spell
        ? ctx.rng.rn2(40) + 21
        : ctx.rng.rn2(100) + 100;
  incrItimeout(ctx.state, h, P.DETECT_MONSTERS, i);
  const level = getLevel(ctx.state);
  const memory = ctx.state.monsterMemory[level.id];
  if (memory)
    for (const k of Object.keys(memory).sort())
      if (memory[k] === REMEMBERED_UNSEEN) delete memory[k]; // unmap_object()
  let unkn = true;
  for (const id of sortedIds(ctx.state)) {
    const e = ctx.state.entities[String(id)];
    if (e?.c.monster && id !== ctx.state.playerId && e.c.pos?.level === level.id) {
      unkn = false; // MON_AT()
      break;
    }
  }
  // if swallowed or underwater, fall through to uncursed case
  if (isSwallowed(ctx) || uinwater(ctx)) return { nothing, unkn, fallThrough: true };
  if (unkn) ctx.emit({ type: 'msg', key: 'detect.lonely' });
  return { nothing, unkn, fallThrough: false };
}
