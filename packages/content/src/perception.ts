// How the hero perceives monsters and objects: blindness, telepathy, warning and hallucination,
// and the Underwater view (m30). ref: src/display.c (canspotmon, sensemon, tp_sensemon,
// display_warning(), warning_of(), under_water()), src/do_name.c rndmonnam(), src/display.c
// random_monster() / random_object()
import { engulferOf } from './engulfstate';
import {
  cellRules,
  getPlayer,
  isVisible,
  type AppearanceDef,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameState,
  type ModApi,
  type Pos,
  type Registry,
} from '@nh/core';
import { blockersOf } from './boulder';
import { isWaterLevel } from './levelflags';
import { isPool } from './liquid';
import { uinwater } from './uinwater';
import { clearPath } from './clearpath';
import { P, hasExtrinsic, hasProp, heroHas, heroXrayRange, warnOfMonFlags } from './props';
import { STATUE } from './statuestate';
import { heroFormId } from './upoly';
import {
  REMEMBERED_UNSEEN_APPEARANCE,
  cantSeeSelf,
  mapInvisible,
  monInvisible,
  monVisible,
  seeInvisible,
  unmapInvisible,
  wormKnown,
} from './invis';
import { epriOf, priestname } from './epri';
import { isMinion } from './emin';
import { givenNameParam, mgivenname, msgParam } from './mname';
import { isUndetected } from './hidestate';
import { isWormTail, wormHeadEntity } from './wormstate';
import { MIMIC_APPEARANCES, mappearance, mimicShownAs } from './mimicstate';
import { eshkOf, shkName } from './eshk';
import { AMOROUS_DEMON, SUCCUBUS, genderedDef, monFemale, monNameKey } from './gender';
import { isSteed, monPos, uSteed } from './steedstate';

/** A deterministic 32-bit mix of a few integers (for hallucinated glyphs, which use no RNG). */
function mix(...ns: number[]): number {
  let h = 0x9e3779b9;
  for (const n of ns) {
    h = Math.imul(h ^ (n | 0), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return h >>> 0;
}

/**
 * ref: include/display.h _tp_sensemon(): a monster with a mind is sensed by a blind telepathic
 * hero anywhere on her level, or (Unblind_telepat: a worn amulet of ESP) within
 * `u.unblind_telepat_range` = BOLT_LIM^2 per worn telepathy item (src/worn.c
 * recalc_telepat_range(); only the amulet exists here).
 */
export function telepathSenses(state: Readonly<GameState>, defs: Registry, mon: Entity): boolean {
  if (!defs.isMonster(mon.def) || !heroHas(state, P.TELEPAT)) return false;
  const hero = getPlayer(state);
  const hp = hero.c.pos;
  const mp = mon.c.pos;
  if (!mp || !hp || mp.level !== hp.level) return false;
  if (defs.monster(mon.def).flags.includes('mindless')) return false;
  if (heroHas(state, P.BLINDED)) return true;
  if (!hasExtrinsic(hero, P.TELEPAT)) return false;
  const dx = mp.x - hp.x;
  const dy = mp.y - hp.y;
  return dx * dx + dy * dy <= BOLT_LIM * BOLT_LIM; // one telepathy item
}

/**
 * Warning of a monster's kind: while the hero wields an artifact that warns of what it is made
 * to slay (Sting, Orcrist: orcs; Grimtooth: elves), every such monster on her level is sensed.
 * ref: include/hack.h MATCH_WARN_OF_MON() (warntype.obj; no polymorph or species warning)
 */
export function warnOfMonSenses(state: Readonly<GameState>, defs: Registry, mon: Entity): boolean {
  if (!defs.isMonster(mon.def) || !heroHas(state, P.WARN_OF_MON)) return false;
  const hp = getPlayer(state).c.pos;
  if (!hp || mon.c.pos?.level !== hp.level) return false;
  const flags = defs.monster(mon.def).flags;
  return warnOfMonFlags(state).some((f) => flags.includes(f));
}

/**
 * Timed monster detection (a blessed potion, the spell at Skilled): every monster of her level is
 * sensed while it lasts. ref: include/display.h sensemon() (`Detect_monsters`), src/display.c
 * newsym() (`!worm_tail && Detect_monsters`)
 */
export function detectSenses(state: Readonly<GameState>, defs: Registry, mon: Entity): boolean {
  if (!defs.isMonster(mon.def) || !heroHas(state, P.DETECT_MONSTERS)) return false;
  const hp = getPlayer(state).c.pos;
  return !!hp && mon.c.pos?.level === hp.level;
}

/** ref: include/hack.h BOLT_LIM */
const BOLT_LIM = 8;

/**
 * Infravision: a polymorphed hero whose form has it sees an infravisible monster in the dark when
 * nothing blocks the line to it (it is not hidden by invisibility). ref: include/display.h
 * see_with_infrared() (only the view and canspotmon() use it; content's canseemon() does not)
 */
export function infraSees(state: Readonly<GameState>, defs: Registry, mon: Entity): boolean {
  if (!defs.isMonster(mon.def) || !heroHas(state, P.INFRAVISION) || heroHas(state, P.BLINDED))
    return false;
  if (!defs.monster(mon.def).flags.includes('infravisible')) return false;
  if (!monVisible({ state }, mon)) return false; // mon_visible(): not invisible, not hiding
  const hp = getPlayer(state).c.pos;
  const mp = mon.c.pos;
  if (!mp || !hp || mp.level !== hp.level) return false;
  const level = state.levels[mp.level];
  if (!level) return false;
  // couldsee()
  const opaque = cellRules(level, defs).opaque;
  return clearPath(level, opaque, hp.x, hp.y, mp.x, mp.y, blockersOf({ state, defs }, level.id));
}

/** ref: include/display.h WARNCOUNT: warning levels 0..5 */
const WARNCOUNT = 6;
/** ref: src/allmain.c `svc.context.warnlevel = 1` (never changed): level-0 monsters never warn */
const WARNLEVEL = 1;

/** The perception def that shows warning digits (not a way of spotting the monster). */
export const WARNING_PERCEPTION: DefId = 'nh:warning';

/** The legend key of a warning digit. */
export const warningGlyph = (wl: number): DefId => `nh:warning_${wl}`;

/**
 * The warning digits, as legend entries: '0'..'5' in C's colours (white, three reds, magenta,
 * bright magenta; '0' is never shown, as warnlevel is 1). Class 'rock' keeps them out of the
 * shuffled description pools. ref: src/drawing.c def_warnsyms[]
 */
export const WARNING_APPEARANCES: readonly AppearanceDef[] = [
  '#ffffff',
  '#cc3333',
  '#cc3333',
  '#cc3333',
  '#bb44bb',
  '#ff55ff',
].map((fg, wl) => ({
  id: warningGlyph(wl),
  nameKey: warningGlyph(wl),
  class: 'rock' as const,
  glyph: { ch: String(wl), fg },
}));

/**
 * The warning level (1..5) the hero feels from this monster, or null: she has Warning, it is a
 * hostile monster on her level less than 10 squares away (distance² < 100), and `m_lev / 4` is
 * at least the warning threshold. ref: include/display.h _mon_warning(); src/display.c
 * warning_of()
 */
export function warningLevel(
  state: Readonly<GameState>,
  defs: Registry,
  mon: Entity,
): number | null {
  if (!defs.isMonster(mon.def) || !heroHas(state, P.WARNING)) return null;
  const m = mon.c.monster;
  if (!m || m.peaceful) return null;
  const hp = getPlayer(state).c.pos;
  const mp = mon.c.pos;
  if (!mp || !hp || mp.level !== hp.level) return null;
  const dx = mp.x - hp.x;
  const dy = mp.y - hp.y;
  if (dx * dx + dy * dy >= 100) return null;
  const tmp = Math.trunc(m.level / 4);
  if (tmp < WARNLEVEL) return null;
  return Math.min(tmp, WARNCOUNT - 1);
}

/** The monster's cell is in her sight. */
function cellSeen(state: Readonly<GameState>, mon: Entity): boolean {
  const p = mon.c.pos;
  const level = p ? state.levels[p.level] : undefined;
  return (
    !!p && !!level && p.level === state.currentLevel && isVisible(state, p.y * level.width + p.x)
  );
}

/**
 * The warning digit shown for a monster she neither sees nor senses, or null. Hallucinating, the
 * digit is any of 1..5, from the turn and the monster (C uses the display RNG).
 * ref: src/display.c newsym() `mon_warning(mon)` branches, display_warning()
 */
export function warningShown(
  state: Readonly<GameState>,
  defs: Registry,
  mon: Entity,
): DefId | null {
  const wl = warningLevel(state, defs, mon);
  // newsym(): an invisible monster on a seen square still shows its warning digit
  if (wl === null || (cellSeen(state, mon) && monVisible({ state }, mon))) return null;
  if (telepathSenses(state, defs, mon)) return null;
  return warningGlyph(
    heroHas(state, P.HALLUC) ? ((state.turn + mon.id) % (WARNCOUNT - 1)) + 1 : wl,
  );
}

/**
 * How her steed shows in her place: its own kind (gendered) when it is visible to her
 * (mon_visible(): not invisible unless she sees invisible, not hiding), a random monster while
 * she hallucinates; null when she is not riding or cannot see it. ref: include/display.h
 * maybe_display_usteed(), ridden_mon_to_glyph() (with rn2_on_display_rng: the cosmetic mix here)
 */
function steedGlyph(state: Readonly<GameState>, defs: Registry): DefId | null {
  const steed = uSteed(state);
  if (!steed || !monVisible({ state }, steed)) return null;
  if (heroHas(state, P.HALLUC))
    return defs.monsters[mix(state.seed, state.turn, steed.id) % defs.monsters.length]?.id ?? null;
  return genderedDef({ state, defs }, steed);
}

/**
 * The random monster a hallucinating hero sees for this creature this turn (the one the map
 * draws, from the cosmetic mix: no RNG). ref: src/do_name.c rndmonnam()
 */
export const halluMonId = (state: Readonly<GameState>, defs: Registry, id: EntityId): DefId =>
  defs.monsters[mix(state.seed, state.turn, id) % defs.monsters.length]?.id ?? 'nh:newt';

/**
 * The vanilla perception: blindness (no sight), telepathy while blind, hallucination (every
 * creature and floor object looks like a random one, changing each turn) and the Underwater
 * view (sight confined to the water next to her).
 */
export function registerPerception(api: ModApi): void {
  // the engulfer's def while the hero is swallowed: the ui draws C's swallow box around her
  // (ref: src/display.c swallowed())
  api.defineStatus({
    id: 'nh:engulfed',
    field: 'engulfed',
    value: (state) => {
      const id = engulferOf(state);
      return id === null ? null : (state.entities[String(id)]?.def ?? null);
    },
  });
  for (const a of WARNING_APPEARANCES) api.defineAppearance(a);
  // first, so that its digit wins over hallucination's random monster
  api.definePerception({
    id: WARNING_PERCEPTION,
    // (never for a worm's tail: newsym() `mon_warning(mon) && !worm_tail`)
    senses: (state, defs, mon) => !isWormTail(mon) && warningShown(state, defs, mon) !== null,
    shownAs: (state, defs, e) =>
      defs.isMonster(e.def) && !isWormTail(e) ? warningShown(state, defs, e) : null,
  });
  // invisibility: an invisible monster is not seen on a visible square unless she sees invisible
  // (mon_visible()), and an invisible hero who can't see invisible can't see herself
  // (canspotself()); a polymorphed hero is drawn as her form (display_self()), unseen or not, and
  // a riding one as her steed when she sees it (maybe_display_usteed(): a random monster while
  // hallucinating), so these answers come from this one def; null otherwise so that later defs
  // get a turn
  api.defineAppearance(REMEMBERED_UNSEEN_APPEARANCE);
  api.definePerception({
    id: 'nh:invisibility',
    // (a worm's tail is seen as its worm is: mon_visible() of the worm)
    hides: (state, _defs, mon) =>
      monInvisible({ state }, wormHeadEntity(state, mon)) && !seeInvisible(state),
    self: (state, defs) => {
      const form = steedGlyph(state, defs) ?? heroFormId(state);
      const unseen = cantSeeSelf(state);
      if (form === null && !unseen) return null;
      return {
        ...(form !== null ? { g: form } : {}),
        ...(unseen ? { unseen: true as const } : {}),
      };
    },
  });
  // hiding: a monster under an object or on the ceiling (mundetected) is not seen; telepathy still
  // senses it (core lets `senses` win, as sensemon() does in C's display_monster() callers)
  // ref: include/display.h _mon_visible()
  api.definePerception({
    id: 'nh:hiding',
    hides: (state, _defs, mon) => isUndetected({ state }, mon.id),
  });
  // mimicry: a disguised mimic is drawn, described and remembered as what it pretends to be,
  // unless she senses it (telepathy, timed monster detection); hallucinating she sees a random
  // object (furniture stays furniture, a monster disguise is a random monster)
  // ref: src/display.c display_monster() (the mimic case), map_object(), what_mon()
  for (const a of MIMIC_APPEARANCES) api.defineAppearance(a);
  api.definePerception({
    id: 'nh:mimicry',
    shownAs(state, defs, e) {
      if (!defs.isMonster(e.def)) return null;
      const ap = mappearance({ state }, e.id);
      const shown = ap ? mimicShownAs(state, defs, e) : null;
      if (!ap || shown === null || telepathSenses(state, defs, e) || detectSenses(state, defs, e))
        return null;
      if (!heroHas(state, P.HALLUC) || ap.type === 'furniture') return shown;
      const pool = ap.type === 'monster' ? defs.monsters : defs.objects;
      return pool[mix(state.seed, state.turn, e.id) % pool.length]?.id ?? shown;
    },
  });
  api.definePerception({
    id: 'nh:senses',
    // swallowed: "You see nothing, nothing can see you" (ref: src/vision.c vision_recalc())
    blind: (state) => heroHas(state, P.BLINDED) || engulferOf(state) !== null,
    // a worm's tail is only ever seen, never sensed (newsym(): `!worm_tail && tp_sensemon()`)
    senses: (state, defs, mon) =>
      !isWormTail(mon) &&
      (telepathSenses(state, defs, mon) ||
        infraSees(state, defs, mon) ||
        warnOfMonSenses(state, defs, mon) ||
        detectSenses(state, defs, mon)),
    shownAs(state, defs, e) {
      if (!heroHas(state, P.HALLUC)) return null;
      // ref: random_monster() / random_object(): any monster or object glyph; a statue is seen
      // as a random monster (display.c: "statues are seen as random monsters")
      const pool = defs.isMonster(e.def) || e.def === STATUE ? defs.monsters : defs.objects;
      return pool[mix(state.seed, state.turn, e.id) % pool.length]?.id ?? null;
    },
  });
  // X-ray vision: the Eyes of the Overworld, worn, see everything within 3 squares
  // ref: src/artifact.c set_artifact_intrinsic() SPFX_XRAY, src/vision.c vision_recalc()
  api.definePerception({ id: 'nh:xray', xray: (state) => heroXrayRange(state) });
  // Underwater: in the water (u.uinwater) she sees only the water next to her (and her X-ray
  // circle), the rest of the map blank until she surfaces; not on the Plane of Water (its own
  // display), not while swallowed (swallowing has the higher precedence: blind above)
  api.definePerception({ id: 'nh:underwater', confine: underwaterCells });
  // a female amorous demon is drawn and described as a succubus (C's pmnames[FEMALE] and her
  // own glyph); last, so that hallucination, warning and telepathy answer first
  // ref: src/display.c display_monster() (mon_to_glyph()'s gender), src/do_name.c pmname()
  api.defineAppearance(SUCCUBUS_APPEARANCE);
  api.definePerception({
    id: 'nh:amorous_demon',
    shownAs: (state, defs, e) =>
      e.def === AMOROUS_DEMON && defs.isMonster(e.def) && monFemale({ state, defs }, e)
        ? SUCCUBUS
        : null,
  });
}

/**
 * The squares an Underwater hero sees: the water (is_pool()) among her own and the eight around
 * her; null when she is not Underwater (dry, on the Plane of Water, or swallowed).
 * ref: src/vision.c vision_recalc() (the Underwater branch); src/display.c under_water()
 */
export function underwaterCells(state: Readonly<GameState>, defs: Registry): Pos[] | null {
  if (!uinwater({ state }) || isWaterLevel(state) || engulferOf(state) !== null) return null;
  const hp = getPlayer(state).c.pos;
  const level = state.levels[state.currentLevel];
  if (!hp || !level) return null;
  const out: Pos[] = [];
  for (let y = hp.y - 1; y <= hp.y + 1; y++)
    for (let x = hp.x - 1; x <= hp.x + 1; x++)
      if (isPool({ defs }, level, x, y)) out.push({ x, y });
  return out;
}

/** The succubus: the amorous demon's row drawn and named for a female. */
const SUCCUBUS_APPEARANCE: AppearanceDef = {
  id: SUCCUBUS,
  nameKey: SUCCUBUS,
  class: 'rock',
  glyph: { ch: '&', fg: '#aaaaaa' }, // the row's glyph (CLR_GRAY)
};

/**
 * ref: include/display.h sensemon(): telepathy and warning of a monster's kind (and infravision,
 * which C counts in canseemon()); the warning digit is not a sense of the monster.
 */
export function sensemon(ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity): boolean {
  return ctx.defs.perceptions.some(
    (d) => d.id !== WARNING_PERCEPTION && d.senses?.(ctx.state, ctx.defs, mon) === true,
  );
}

/**
 * ref: src/display.h canspotmon(): seen (canseemon(): its cell is visible and mon_visible()) or
 * sensed. A warning digit is neither (sensemon() counts only warning of a monster's kind).
 */
export function canSpotMon(ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity): boolean {
  const p = monPos(ctx.state, mon); // (her steed is on her square)
  const hero = getPlayer(ctx.state).c.pos;
  if (!p || p.level !== hero?.level) return false;
  const level = ctx.state.levels[p.level];
  // (a worm with a tail in view counts as seen: canseemon()'s worm_known())
  const seen = level && (isVisible(ctx.state, p.y * level.width + p.x) || wormKnown(ctx, mon));
  if (seen && monVisible(ctx, mon)) return true;
  return sensemon(ctx, mon);
}

/**
 * A thrown or kicked object or a ray crosses (x, y) of her level holding `mon` (or nothing): on a
 * square she sees, a monster she can't spot there is remembered as `I`, and an `I` with nothing
 * there is forgotten. ref: src/zap.c bhit() THROWN_WEAPON/KICKED_WEAPON ("'I' present but no
 * monster: erase"), dobuzz() ("reveal/unreveal invisible monsters before tmp_at()")
 */
export function revealUnseenAt(
  ctx: Pick<Ctx, 'state' | 'defs'>,
  mon: Entity | null | undefined,
  x: number,
  y: number,
): void {
  const level = ctx.state.levels[ctx.state.currentLevel];
  if (!level || x < 0 || y < 0 || x >= level.width || y >= level.height) return;
  if (!isVisible(ctx.state, y * level.width + x)) return;
  if (!mon) unmapInvisible(ctx, x, y);
  else if (!canSpotMon(ctx, mon)) mapInvisible(ctx, x, y);
}

/**
 * Like monNam(), but "someone" (humanoids that are neither animals nor mindless) or "something"
 * instead of "it" for a monster she can't see or sense; while hallucinating either, at random.
 * ref: src/do_name.c some_mon_nam() (AUGMENT_IT)
 */
export function someMonNam(ctx: Pick<Ctx, 'state' | 'defs' | 'cosmetic'>, mon: Entity): string {
  if (canSpotMon(ctx, mon)) return monNam(ctx, mon);
  const def = ctx.defs.monster(mon.def);
  const sOne = hasProp(getPlayer(ctx.state), P.HALLUC)
    ? !ctx.cosmetic.rn2(2)
    : def.flags.includes('humanoid') &&
      !def.flags.includes('animal') &&
      !def.flags.includes('mindless');
  return sOne ? '@pronoun.someone' : '@pronoun.something';
}

/** The id of a random monster for a hallucinated name. ref: src/do_name.c rndmonnam() */
export function rndmonnam(ctx: Pick<Ctx, 'defs' | 'cosmetic'>): DefId {
  const all = ctx.defs.monsters;
  return all[ctx.cosmetic.rn2(all.length)]?.id ?? 'nh:newt';
}

/**
 * y_monnam(): monNam() with "your" in place of the article for a tame monster ("your pony", "your
 * saddled pony"; a named one is just its name); "saddled" is redundant for her steed ("your
 * pony"). ref: src/do_name.c y_monnam() (ARTICLE_YOUR; SUPPRESS_SADDLE for a named monster or
 * u.usteed)
 */
export function yMonnam(ctx: Pick<Ctx, 'state' | 'defs' | 'cosmetic'>, mon: Entity): string {
  const steed = isSteed(ctx.state, mon.id);
  const n = monNam(ctx, mon, { suppressSaddle: true });
  if (!((mon.c.monster?.tame ?? 0) > 0) || !n.startsWith('@') || n === '@pronoun.it')
    return monNam(ctx, mon, { suppressSaddle: steed });
  const inner = !steed && saddleShown(ctx, mon) ? saddledParam(n) : n;
  return msgParam({ key: 'mon.your', params: { mon: inner } }, true);
}

/**
 * Her steed as C's `x_monnam(u.usteed, your ? ARTICLE_YOUR : ARTICLE_THE, NULL, SUPPRESS_SADDLE |
 * SUPPRESS_HALLUCINATION, FALSE)`: "your pony" (a named one is just its name), or with `your`
 * false the plain kind for a `{mon|the}` modifier ("the pony"). Its real kind even while she
 * hallucinates. ref: src/insight.c status_enlightenment() `steedname`; src/do_wear.c
 * toggle_stealth()
 */
export function steedName(
  ctx: Pick<Ctx, 'state' | 'defs' | 'cosmetic'>,
  steed: Entity,
  your: boolean,
): string {
  const n = monNam(ctx, steed, { suppressSaddle: true, suppressHallucination: true });
  if (!your || !n.startsWith('@') || n === '@pronoun.it') return n;
  return msgParam({ key: 'mon.your', params: { mon: n } }, true);
}

/**
 * Whether the monster wears a saddle (W_SADDLE in misc_worn_check), read from
 * `modData.nh.saddled` (items.ts setWornSaddle()) without importing items.ts.
 */
function wearsSaddle(state: Readonly<GameState>, monId: EntityId): boolean {
  const saddled = (state.modData['nh'] as { saddled?: Record<string, number> } | undefined)
    ?.saddled;
  if (!saddled) return false;
  return Object.entries(saddled).some(
    ([item, mon]) => mon === monId && state.entities[item]?.c.item?.carriedBy === monId,
  );
}

/** x_monnam()'s "saddled ": it wears a saddle, she is not blind and not hallucinating. */
export function saddleShown(ctx: Pick<Ctx, 'state'>, mon: Entity): boolean {
  const h = getPlayer(ctx.state);
  return wearsSaddle(ctx.state, mon.id) && !hasProp(h, P.BLINDED) && !hasProp(h, P.HALLUC);
}

/** "saddled <name>" (articles apply: "the saddled pony"). */
const saddledParam = (name: string): string =>
  msgParam({ key: 'mon.saddled', params: { mon: name } }, false);

/**
 * noit_mon_nam()/noit_Monnam(): the monster's name even when she can't spot it (the caller knows
 * who it is), else as monNam(). ref: src/do_name.c noit_mon_nam()
 */
export const noitMonNam = (ctx: Pick<Ctx, 'state' | 'defs' | 'cosmetic'>, mon: Entity): string =>
  canSpotMon(ctx, mon) ? monNam(ctx, mon) : `@${monNameKey(ctx, mon)}`;

/**
 * A monster's name as a message param, as the hero perceives it: '@pronoun.it' when she can't see or
 * sense it (Monnam's "it"); a priest's or minion's name with its god (epri.ts priestname():
 * "priest of Odin", "renegade Angel of Set", in JSON for the ui); a random monster while
 * hallucinating; a shopkeeper's proper name ('=Izchak'); a given name ('=Fido', a ghost's
 * "Gregory's ghost", a player monster's "Mike the Champion": mname.ts); else '@<def>'. Use it with
 * the `{mon|the}` / `{mon|The}` modifiers ("the newt", "It", "Fido"). A monster wearing a saddle is
 * "the saddled pony" (a message as JSON: never parse it) unless it has a name, she is blind or
 * hallucinating, or `suppressSaddle` (C's SUPPRESS_SADDLE: poly_steed(), loot_mon()).
 * `suppressHallucination` (C's SUPPRESS_HALLUCINATION) names its real kind while she hallucinates.
 * ref: src/do_name.c mon_nam(), x_monnam() (no "invisible" or adjectives for other monsters; no
 * "called" form)
 */
export function monNam(
  ctx: Pick<Ctx, 'state' | 'defs' | 'cosmetic'>,
  mon: Entity,
  opts: { suppressSaddle?: boolean; suppressHallucination?: boolean } = {},
): string {
  // x_monnam(): `do_it = !canspotmon(mtmp) && ... && mtmp != u.usteed && !engulfing_u(mtmp)`
  const engulfing = engulferOf(ctx.state) === mon.id;
  if (!canSpotMon(ctx, mon) && !engulfing && !isSteed(ctx.state, mon.id)) return '@pronoun.it';
  // the end of the game suppresses hallucination
  const halluc =
    hasProp(getPlayer(ctx.state), P.HALLUC) &&
    ctx.state.gameOver === null &&
    !opts.suppressHallucination;
  // priests and minions: priestname() (its own hallucination; engulfing her suppresses
  // "invisible")
  if (epriOf(ctx, mon.id) || isMinion(ctx.state, mon.id))
    return priestname(ctx, mon, {
      hallu: halluc ? rndmonnam(ctx) : null,
      invis: !engulfing && monInvisible(ctx, mon),
      female: monFemale(ctx, mon),
    });
  if (halluc) return `@${rndmonnam(ctx)}`;
  const eshk = eshkOf(ctx, mon.id);
  if (eshk) return shkName(eshk); // "Izchak" (ref: x_monnam() isshk)
  // a given name: "Fido"; a ghost's "Gregory's ghost"
  const given = mgivenname(ctx.state, mon.id);
  if (given !== null)
    return mon.def === 'nh:ghost'
      ? msgParam({ key: 'mname.ghost', params: { name: givenNameParam(given) } }, true)
      : givenNameParam(given);
  // a personal name takes no article: "Medusa" (ref: x_monnam() type_is_pname()); a kind with
  // gendered names by the monster's gender: "gnome lady", "succubus" (mon_pmname())
  const name = ctx.defs.monster(mon.def).flags.includes('pname')
    ? `=@${mon.def}`
    : `@${monNameKey(ctx, mon)}`;
  // "the saddled pony" (adjectives keep the article even before a personal name)
  return !opts.suppressSaddle && saddleShown(ctx, mon) ? saddledParam(name) : name;
}
