// The themed rooms and themed fills of dat/themerms.lua by name, in its order, with their
// frequencies and level-difficulty limits. A leaf: themerms.ts draws from it, the wizard's
// themed-room menu lists it.
// ref: dat/themerms.lua themerooms[], themeroom_fills[]

/** The ThemeRoomsDef id of vanilla's themed rooms (themerms.ts; `nh:main`'s `themeRooms`). */
export const THEMERMS_ID = 'nh:themerms';

/**
 * A theme's table entry: `frequency` omitted is 1; `mindiff`/`maxdiff` bound the level
 * difficulty; `eligible` (fills only) asks for a lit or an unlit room.
 */
export interface ThemeEntry {
  name: string;
  frequency?: number;
  mindiff?: number;
  maxdiff?: number;
  eligible?: 'lit' | 'unlit';
}

/** ref: dat/themerms.lua themeroom_fills[] */
export const THEMEROOM_FILLS: readonly ThemeEntry[] = [
  { name: 'Ice room' },
  { name: 'Cloud room' },
  { name: 'Boulder room', mindiff: 4 },
  { name: 'Spider nest' },
  { name: 'Trap room' },
  { name: 'Garden', eligible: 'lit' },
  { name: 'Buried treasure' },
  { name: 'Buried zombies' },
  { name: 'Massacre' },
  { name: 'Statuary' },
  { name: 'Light source', eligible: 'unlit' },
  { name: 'Temple of the gods' },
  { name: 'Ghost of an Adventurer' },
  { name: 'Storeroom' },
  { name: 'Teleportation hub' },
  { name: 'Meat' },
];

/** ref: dat/themerms.lua themerooms[] */
export const THEMEROOMS: readonly ThemeEntry[] = [
  { name: 'default', frequency: 1000 },
  { name: 'Fake Delphi' },
  { name: 'Room in a room' },
  { name: 'Huge room with another room inside' },
  { name: 'Nesting rooms' },
  { name: 'Default room with themed fill', frequency: 6 },
  { name: 'Unlit room with themed fill', frequency: 2 },
  { name: 'Room with both normal contents and themed fill', frequency: 2 },
  { name: 'Pillars' },
  { name: 'Mausoleum' },
  { name: 'Random dungeon feature in the middle of an odd-sized room' },
  { name: 'L-shaped' },
  { name: 'L-shaped, rot 1' },
  { name: 'L-shaped, rot 2' },
  { name: 'L-shaped, rot 3' },
  { name: 'Blocked center' },
  { name: 'Circular, small' },
  { name: 'Circular, medium' },
  { name: 'Circular, big' },
  { name: 'T-shaped' },
  { name: 'T-shaped, rot 1' },
  { name: 'T-shaped, rot 2' },
  { name: 'T-shaped, rot 3' },
  { name: 'S-shaped' },
  { name: 'S-shaped, rot 1' },
  { name: 'Z-shaped' },
  { name: 'Z-shaped, rot 1' },
  { name: 'Cross' },
  { name: 'Four-leaf clover' },
  { name: 'Water-surrounded vault' },
  { name: 'Twin businesses', mindiff: 4 },
];

/**
 * The entries this port makes so far (m27 step by step); the others are never eligible, so the
 * draws match NetHack's only once every entry is in (DEVIATIONS.md "Themed rooms (m27)").
 */
export const PORTED: ReadonlySet<string> = new Set(['default']);

/** The `modData.nh.themerm` key: the wizard's choice of room and fill by name. */
export interface ThemermChoice {
  room?: string;
  fill?: string;
}
