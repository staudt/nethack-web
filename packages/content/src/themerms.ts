// The Dungeons of Doom's themed rooms: one theme drawn per room pass of a random level, by
// frequency among the eligible ones, and its rooms made through core's ThemeGen. It runs inside
// core's level generation with a read-only state: nothing here writes state or emits.
// ref: dat/themerms.lua themerooms_generate(), pre_themerooms_generate(), is_eligible(),
// lookup_by_name(), themeroom_fill(); src/nhlua.c nhl_get_debug_themerm_name()
import type { Rng, ThemeGen, ThemeRoom, ThemeRoomsDef } from '@nh/core';
import { levelDifficulty } from './levdiff';
import { percent } from './selection';
import {
  PORTED,
  THEMEROOMS,
  THEMEROOM_FILLS,
  THEMERMS_ID,
  type ThemeEntry,
  type ThemermChoice,
} from './themetable';

/**
 * Reservoir sampling over `table` in its order: each eligible entry adds its frequency (1 when
 * omitted) to the total and, unless that is 0, replaces the pick when `rn2(total) < frequency`.
 * The index picked, or null when nothing is eligible. ref: dat/themerms.lua
 * themerooms_generate(), themeroom_fill()
 */
export function pickTheme(
  rng: Pick<Rng, 'rn2'>,
  table: readonly ThemeEntry[],
  eligible: (e: ThemeEntry) => boolean,
): number | null {
  let pick: number | null = null;
  let total = 0;
  table.forEach((e, i) => {
    if (!eligible(e)) return;
    const freq = e.frequency ?? 1;
    total += freq;
    // avoid rn2(0) if a room has freq 0
    if (freq > 0 && rng.rn2(total) < freq) pick = i;
  });
  return pick;
}

/**
 * Whether the entry may be made at level difficulty `diff` (and, for a fill with an `eligible`
 * rule, in a room lit `lit`); entries not ported yet never are (DEVIATIONS.md "Themed rooms
 * (m27)"). ref: dat/themerms.lua is_eligible()
 */
export function isEligible(e: ThemeEntry, diff: number, lit?: boolean): boolean {
  if (!PORTED.has(e.name)) return false;
  if (e.mindiff !== undefined && diff < e.mindiff) return false;
  if (e.maxdiff !== undefined && diff > e.maxdiff) return false;
  if (lit !== undefined && e.eligible !== undefined) return e.eligible === 'lit' ? lit : !lit;
  return true;
}

/** The index of the entry named `name`, or null. ref: dat/themerms.lua lookup_by_name() */
export function lookupByName(name: string | undefined, checkfills: boolean): number | null {
  if (name === undefined) return null;
  const i = (checkfills ? THEMEROOM_FILLS : THEMEROOMS).findIndex((e) => e.name === name);
  return i < 0 ? null : i;
}

/**
 * The wizard's choice (`wiz:themerm`, C's THEMERM and THEMERMFILL environment variables).
 * ref: src/nhlua.c nhl_get_debug_themerm_name()
 */
export function themermChoice(state: ThemeGen['state']): ThemermChoice {
  const nh = state.modData['nh'];
  const c = nh !== null && typeof nh === 'object' && !Array.isArray(nh) ? nh['themerm'] : undefined;
  if (c === null || typeof c !== 'object' || Array.isArray(c)) return {};
  const room = typeof c['room'] === 'string' ? c['room'] : undefined;
  const fill = typeof c['fill'] === 'string' ? c['fill'] : undefined;
  return { ...(room !== undefined && { room }), ...(fill !== undefined && { fill }) };
}

/**
 * A themed fill for room `rm`: the wizard's fill when it is eligible there (else none), or one
 * drawn from the fills eligible at this level difficulty and in a room lit as `rm`. Only the
 * draw is made here; `g.fill()` records it and content's themefill.ts makes its things once the
 * level exists (DEVIATIONS.md "Themed rooms (m27)"). ref: dat/themerms.lua themeroom_fill()
 * (no warnings)
 */
export function themeroomFill(g: ThemeGen, rm: ThemeRoom): void {
  const diff = levelDifficulty({ state: g.state }, g.level);
  const debugFill = lookupByName(themermChoice(g.state).fill, true);
  let pick: number | null;
  if (debugFill !== null) {
    pick = isEligible(THEMEROOM_FILLS[debugFill] as ThemeEntry, diff, rm.lit) ? debugFill : null;
  } else {
    pick = pickTheme(g.rng, THEMEROOM_FILLS, (e) => isEligible(e, diff, rm.lit));
  }
  const id = pick === null ? undefined : THEMEROOM_FILLS[pick]?.id;
  if (id !== undefined) g.fill(id); // else nh.impossible('no eligible themed room fills?')
}

/** The rooms' `contents`, by name (the entries made so far: see PORTED). */
const ROOMS: Readonly<Record<string, (g: ThemeGen) => void>> = {
  // ref: dat/themerms.lua "default"
  default: (g) => {
    g.room({ type: 'ordinary', filled: true });
  },
  // ref: dat/themerms.lua "Default room with themed fill"
  'Default room with themed fill': (g) => {
    g.room({ type: 'themed' }, (rm) => themeroomFill(g, rm));
  },
  // ref: dat/themerms.lua "Unlit room with themed fill" (`lit = 0`: no litstate_rnd() draw)
  'Unlit room with themed fill': (g) => {
    g.room({ type: 'themed', lit: false }, (rm) => themeroomFill(g, rm));
  },
  // ref: dat/themerms.lua "Room with both normal contents and themed fill"
  'Room with both normal contents and themed fill': (g) => {
    g.room({ type: 'themed', filled: true }, (rm) => themeroomFill(g, rm));
  },
};

/** Makes themed room `name` (the plain room while it is not ported). */
function makeRoom(g: ThemeGen, name: string): void {
  const fn = PORTED.has(name) && Object.hasOwn(ROOMS, name) ? ROOMS[name] : undefined;
  (fn ?? (ROOMS['default'] as (g: ThemeGen) => void))(g);
}

/**
 * One room pass: the wizard's room half the time (when eligible, else the plain room), or with
 * only a fill chosen the plain room or "Default room with themed fill" half the time each; else
 * a room drawn from the table. The level difficulty is level_difficulty() for the level being
 * made. ref: dat/themerms.lua themerooms_generate(), pre_themerooms_generate() (no warnings)
 */
export function themeroomsGenerate(g: ThemeGen): void {
  const choice = themermChoice(g.state);
  const diff = levelDifficulty({ state: g.state }, g.level);
  const debugRm = lookupByName(choice.room, false);
  const debugFill = lookupByName(choice.fill, true);
  if (debugRm !== null) {
    // the room may not be suitable for stairs, so the plain room half of the time
    let actual = 'default';
    const e = THEMEROOMS[debugRm] as ThemeEntry;
    if (percent({ rng: g.rng }, 50) && isEligible(e, diff)) actual = e.name;
    makeRoom(g, actual);
    return;
  } else if (debugFill !== null) {
    makeRoom(g, percent({ rng: g.rng }, 50) ? 'Default room with themed fill' : 'default');
    return;
  }
  const pick = pickTheme(g.rng, THEMEROOMS, (e) => isEligible(e, diff));
  if (pick === null) return; // nh.impossible('no eligible themed rooms?')
  makeRoom(g, (THEMEROOMS[pick] as ThemeEntry).name);
}

/** Vanilla's themed rooms (dungeon.lua's `themerooms = "themerms.lua"` for the Dungeons of Doom). */
export const THEMERMS: ThemeRoomsDef = { id: THEMERMS_ID, generate: themeroomsGenerate };
