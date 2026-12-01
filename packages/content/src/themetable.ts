// The themed rooms and themed fills of dat/themerms.lua by name, in its order, with their
// frequencies and level-difficulty limits. A leaf: themerms.ts draws from it, the wizard's
// themed-room menu lists it.
// ref: dat/themerms.lua themerooms[], themeroom_fills[]
import type { DefId } from '@nh/core';

/** The ThemeRoomsDef id of vanilla's themed rooms (themerms.ts; `nh:main`'s `themeRooms`). */
export const THEMERMS_ID = 'nh:themerms';

/**
 * A theme's table entry: `frequency` omitted is 1; `mindiff`/`maxdiff` bound the level
 * difficulty; `eligible` (fills only) asks for a lit or an unlit room. A fill's `id` is what
 * `ThemeGen.fill()` records (themefill.ts makes it).
 */
export interface ThemeEntry {
  id?: DefId;
  name: string;
  frequency?: number;
  mindiff?: number;
  maxdiff?: number;
  eligible?: 'lit' | 'unlit';
}

/**
 * The mausoleum's centre (themerms.ts records it, themefill.ts makes it): not a drawn fill, the
 * room's own `des.monster` or `des.object`. ref: dat/themerms.lua "Mausoleum"
 */
export const MAUSOLEUM_FILL: DefId = 'nh:mausoleum';

/** ref: dat/themerms.lua themeroom_fills[] */
export const THEMEROOM_FILLS: readonly ThemeEntry[] = [
  { id: 'nh:ice_room', name: 'Ice room' },
  { id: 'nh:cloud_room', name: 'Cloud room' },
  { id: 'nh:boulder_room', name: 'Boulder room', mindiff: 4 },
  { id: 'nh:spider_nest', name: 'Spider nest' },
  { id: 'nh:trap_room', name: 'Trap room' },
  { id: 'nh:garden', name: 'Garden', eligible: 'lit' },
  { id: 'nh:buried_treasure', name: 'Buried treasure' },
  { id: 'nh:buried_zombies', name: 'Buried zombies' },
  { id: 'nh:massacre', name: 'Massacre' },
  { id: 'nh:statuary', name: 'Statuary' },
  { id: 'nh:light_source', name: 'Light source', eligible: 'unlit' },
  { id: 'nh:temple_of_the_gods', name: 'Temple of the gods' },
  { id: 'nh:ghost_of_an_adventurer', name: 'Ghost of an Adventurer' },
  { id: 'nh:storeroom', name: 'Storeroom' },
  { id: 'nh:teleportation_hub', name: 'Teleportation hub' },
  { id: 'nh:meat', name: 'Meat' },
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
export const PORTED: ReadonlySet<string> = new Set([
  'default',
  // m27 step 2: the fill rooms and the first ten fills
  'Default room with themed fill',
  'Unlit room with themed fill',
  'Room with both normal contents and themed fill',
  'Boulder room',
  'Spider nest',
  'Trap room',
  'Massacre',
  'Statuary',
  'Light source',
  'Temple of the gods',
  'Ghost of an Adventurer',
  'Storeroom',
  'Meat',
  // m27 step 3: the other six fills
  'Ice room',
  'Cloud room',
  'Garden',
  'Buried treasure',
  'Buried zombies',
  'Teleportation hub',
  // m27 step 4: subroom and terrain shapes
  'Fake Delphi',
  'Room in a room',
  'Huge room with another room inside',
  'Nesting rooms',
  'Pillars',
  'Mausoleum',
  'Random dungeon feature in the middle of an odd-sized room',
  'Twin businesses',
]);

/** The `modData.nh.themerm` key: the wizard's choice of room and fill by name. */
export interface ThemermChoice {
  room?: string;
  fill?: string;
}
