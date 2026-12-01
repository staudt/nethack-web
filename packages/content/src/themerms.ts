// The Dungeons of Doom's themed rooms: one theme drawn per room pass of a random level, by
// frequency among the eligible ones, and its rooms made through core's ThemeGen. It runs inside
// core's level generation with a read-only state: nothing here writes state or emits.
// ref: dat/themerms.lua themerooms_generate(), pre_themerooms_generate(), is_eligible(),
// lookup_by_name(), themeroom_fill(); src/nhlua.c nhl_get_debug_themerm_name()
import type { DefId, Rng, ThemeGen, ThemeRoom, ThemeRoomsDef } from '@nh/core';
import { levelDifficulty } from './levdiff';
import { percent, shuffle } from './selection';
import {
  MAUSOLEUM_FILL,
  PORTED,
  WATER_VAULT_FILL,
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

/**
 * Makes the theme room at x,y of the current map stocked with ordinary contents and, 30% of the
 * time, themed with a fill. ref: dat/themerms.lua filler_region()
 */
export function fillerRegion(g: ThemeGen, x: number, y: number): void {
  const themed = percent(g, 30);
  g.region(
    { area: [x, y, x, y], type: themed ? 'themed' : 'ordinary', irregular: true, filled: true },
    themed ? (rm) => themeroomFill(g, rm) : undefined,
  );
}

/**
 * The map-shaped rooms: each map and the spot of its floor filler_region() floods from.
 * ref: dat/themerms.lua (the L, T, S and Z shapes, the circles, the cross, the clover; the
 * blocked centre's map, whose contents are {@link blockedCenter})
 */
export const MAP_ROOMS: Readonly<Record<string, { map: readonly string[]; x: number; y: number }>> =
  {
    // ref: dat/themerms.lua "L-shaped"
    'L-shaped': {
      map: [
        '-----xxx',
        '|...|xxx',
        '|...|xxx',
        '|...----',
        '|......|',
        '|......|',
        '|......|',
        '--------',
      ],
      x: 1,
      y: 1,
    },
    // ref: dat/themerms.lua "L-shaped, rot 1"
    'L-shaped, rot 1': {
      map: [
        'xxx-----',
        'xxx|...|',
        'xxx|...|',
        '----...|',
        '|......|',
        '|......|',
        '|......|',
        '--------',
      ],
      x: 5,
      y: 1,
    },
    // ref: dat/themerms.lua "L-shaped, rot 2"
    'L-shaped, rot 2': {
      map: [
        '--------',
        '|......|',
        '|......|',
        '|......|',
        '----...|',
        'xxx|...|',
        'xxx|...|',
        'xxx-----',
      ],
      x: 1,
      y: 1,
    },
    // ref: dat/themerms.lua "L-shaped, rot 3"
    'L-shaped, rot 3': {
      map: [
        '--------',
        '|......|',
        '|......|',
        '|......|',
        '|...----',
        '|...|xxx',
        '|...|xxx',
        '-----xxx',
      ],
      x: 1,
      y: 1,
    },
    // ref: dat/themerms.lua "Blocked center"
    'Blocked center': {
      map: [
        '-----------',
        '|.........|',
        '|.........|',
        '|.........|',
        '|...LLL...|',
        '|...LLL...|',
        '|...LLL...|',
        '|.........|',
        '|.........|',
        '|.........|',
        '-----------',
      ],
      x: 1,
      y: 1,
    },
    // ref: dat/themerms.lua "Circular, small"
    'Circular, small': {
      map: ['xx---xx', 'x--.--x', '--...--', '|.....|', '--...--', 'x--.--x', 'xx---xx'],
      x: 3,
      y: 3,
    },
    // ref: dat/themerms.lua "Circular, medium"
    'Circular, medium': {
      map: [
        'xx-----xx',
        'x--...--x',
        '--.....--',
        '|.......|',
        '|.......|',
        '|.......|',
        '--.....--',
        'x--...--x',
        'xx-----xx',
      ],
      x: 4,
      y: 4,
    },
    // ref: dat/themerms.lua "Circular, big"
    'Circular, big': {
      map: [
        'xxx-----xxx',
        'x---...---x',
        'x-.......-x',
        '--.......--',
        '|.........|',
        '|.........|',
        '|.........|',
        '--.......--',
        'x-.......-x',
        'x---...---x',
        'xxx-----xxx',
      ],
      x: 5,
      y: 5,
    },
    // ref: dat/themerms.lua "T-shaped"
    'T-shaped': {
      map: [
        'xxx-----xxx',
        'xxx|...|xxx',
        'xxx|...|xxx',
        '----...----',
        '|.........|',
        '|.........|',
        '|.........|',
        '-----------',
      ],
      x: 5,
      y: 5,
    },
    // ref: dat/themerms.lua "T-shaped, rot 1"
    'T-shaped, rot 1': {
      map: [
        '-----xxx',
        '|...|xxx',
        '|...|xxx',
        '|...----',
        '|......|',
        '|......|',
        '|......|',
        '|...----',
        '|...|xxx',
        '|...|xxx',
        '-----xxx',
      ],
      x: 2,
      y: 2,
    },
    // ref: dat/themerms.lua "T-shaped, rot 2"
    'T-shaped, rot 2': {
      map: [
        '-----------',
        '|.........|',
        '|.........|',
        '|.........|',
        '----...----',
        'xxx|...|xxx',
        'xxx|...|xxx',
        'xxx-----xxx',
      ],
      x: 2,
      y: 2,
    },
    // ref: dat/themerms.lua "T-shaped, rot 3"
    'T-shaped, rot 3': {
      map: [
        'xxx-----',
        'xxx|...|',
        'xxx|...|',
        '----...|',
        '|......|',
        '|......|',
        '|......|',
        '----...|',
        'xxx|...|',
        'xxx|...|',
        'xxx-----',
      ],
      x: 5,
      y: 5,
    },
    // ref: dat/themerms.lua "S-shaped"
    'S-shaped': {
      map: [
        '-----xxx',
        '|...|xxx',
        '|...|xxx',
        '|...----',
        '|......|',
        '|......|',
        '|......|',
        '----...|',
        'xxx|...|',
        'xxx|...|',
        'xxx-----',
      ],
      x: 2,
      y: 2,
    },
    // ref: dat/themerms.lua "S-shaped, rot 1"
    'S-shaped, rot 1': {
      map: [
        'xxx--------',
        'xxx|......|',
        'xxx|......|',
        '----......|',
        '|......----',
        '|......|xxx',
        '|......|xxx',
        '--------xxx',
      ],
      x: 5,
      y: 5,
    },
    // ref: dat/themerms.lua "Z-shaped"
    'Z-shaped': {
      map: [
        'xxx-----',
        'xxx|...|',
        'xxx|...|',
        '----...|',
        '|......|',
        '|......|',
        '|......|',
        '|...----',
        '|...|xxx',
        '|...|xxx',
        '-----xxx',
      ],
      x: 5,
      y: 5,
    },
    // ref: dat/themerms.lua "Z-shaped, rot 1"
    'Z-shaped, rot 1': {
      map: [
        '--------xxx',
        '|......|xxx',
        '|......|xxx',
        '|......----',
        '----......|',
        'xxx|......|',
        'xxx|......|',
        'xxx--------',
      ],
      x: 2,
      y: 2,
    },
    // ref: dat/themerms.lua "Cross"
    Cross: {
      map: [
        'xxx-----xxx',
        'xxx|...|xxx',
        'xxx|...|xxx',
        '----...----',
        '|.........|',
        '|.........|',
        '|.........|',
        '----...----',
        'xxx|...|xxx',
        'xxx|...|xxx',
        'xxx-----xxx',
      ],
      x: 6,
      y: 6,
    },
    // ref: dat/themerms.lua "Four-leaf clover"
    'Four-leaf clover': {
      map: [
        '-----x-----',
        '|...|x|...|',
        '|...---...|',
        '|.........|',
        '---.....---',
        'xx|.....|xx',
        '---.....---',
        '|.........|',
        '|...---...|',
        '|...|x|...|',
        '-----x-----',
      ],
      x: 6,
      y: 6,
    },
  };

/** A map-shaped room: its map, then filler_region() at its spot. */
function mapRoom(g: ThemeGen, name: string): void {
  const m = MAP_ROOMS[name];
  if (!m) return;
  g.map(m.map, () => fillerRegion(g, m.x, m.y));
}

/**
 * ref: dat/themerms.lua "Blocked center": 30% of the time the lava block becomes walls or a
 * pool (`shuffle()` of the two), then filler_region().
 */
function blockedCenter(g: ThemeGen): void {
  const m = MAP_ROOMS['Blocked center'];
  if (!m) return;
  g.map(m.map, () => {
    if (percent(g, 30)) {
      const terr = ['-', 'P'];
      shuffle(g, terr);
      g.replaceTerrain({ area: [1, 1, 9, 9], from: 'L', to: terr[0] as string });
    }
    fillerRegion(g, m.x, m.y);
  });
}

/** ref: dat/themerms.lua "Water-surrounded vault" `escape_items` */
const ESCAPE_ITEMS: readonly string[] = [
  'scroll of teleportation',
  'ring of teleportation',
  'wand of teleportation',
  'wand of digging',
];

/**
 * ref: dat/themerms.lua "Water-surrounded vault": a moat round a closed 2x2 room (the unjoined
 * themed region), its chest spots shuffled and its escape item drawn here, before the first
 * object; the four chests (the escape item in the first), and one of the nasty undead shuffled
 * at its top-left square, are fill `nh:water_vault` (themefill.ts), spots room-relative. No
 * random arrival lands in it (`exclusion()`).
 */
function waterVault(g: ThemeGen): void {
  g.map(['}}}}}}', '}----}', '}|..|}', '}|..|}', '}----}', '}}}}}}'], () => {
    g.region(
      { area: [3, 3, 3, 3], type: 'themed', irregular: true, filled: false, joined: false },
      () => {
        const chestSpots: [number, number][] = [
          [2, 2],
          [3, 2],
          [2, 3],
          [3, 3],
        ];
        shuffle(g, chestSpots);
        const item = ESCAPE_ITEMS[mathRandom(g.rng, 1, ESCAPE_ITEMS.length) - 1] as string;
        // the map's (2,2) is the room's top-left floor square
        g.fill(WATER_VAULT_FILL, { spots: chestSpots.map(([x, y]) => [x - 2, y - 2]), item });
      },
    );
    g.exclusion([2, 2, 3, 3]);
  });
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
  // m27 step 4: subroom and terrain shapes
  // ref: dat/themerms.lua "Fake Delphi"
  'Fake Delphi': (g) => {
    g.room({ type: 'ordinary', w: 11, h: 9, filled: true }, () => {
      g.room({ type: 'ordinary', x: 4, y: 3, w: 3, h: 3, filled: true }, () => randomDoor(g));
    });
  },
  // ref: dat/themerms.lua "Room in a room" (the inner room unfilled)
  'Room in a room': (g) => {
    g.room({ type: 'ordinary', filled: true }, () => {
      g.room({ type: 'ordinary' }, () => randomDoor(g));
    });
  },
  // ref: dat/themerms.lua "Huge room with another room inside"
  'Huge room with another room inside': (g) => {
    const w = g.rng.rn2(10) + 11;
    const h = g.rng.rn2(5) + 8;
    g.room({ type: 'ordinary', w, h, filled: true }, () => {
      if (percent(g, 90))
        g.room({ type: 'ordinary', filled: true }, () => {
          randomDoor(g);
          if (percent(g, 50)) randomDoor(g);
        });
    });
  },
  // ref: dat/themerms.lua "Nesting rooms" (`math.floor(rm.width / 2)`: Lua's float division)
  'Nesting rooms': (g) => {
    const w = 9 + g.rng.rn2(4);
    const h = 9 + g.rng.rn2(4);
    g.room({ type: 'ordinary', w, h, filled: true }, (rm) => {
      const wid = mathRandom(g.rng, Math.floor(rm.width / 2), rm.width - 2);
      const hei = mathRandom(g.rng, Math.floor(rm.height / 2), rm.height - 2);
      g.room({ type: 'ordinary', w: wid, h: hei, filled: true }, () => {
        if (percent(g, 90))
          g.room({ type: 'ordinary', filled: true }, () => {
            randomDoor(g);
            if (percent(g, 15)) randomDoor(g);
          });
        randomDoor(g);
        if (percent(g, 15)) randomDoor(g);
      });
    });
  },
  // ref: dat/themerms.lua "Pillars" (`for x = 0, (rm.width / 4) - 1`: a float bound)
  Pillars: (g) => {
    g.room({ type: 'themed', w: 10, h: 10 }, (rm) => {
      const terr = ['-', '-', '-', '-', 'L', 'P', 'T'];
      shuffle(g, terr);
      const t = terr[0] as string;
      for (let x = 0; x <= rm.width / 4 - 1; x++)
        for (let y = 0; y <= rm.height / 4 - 1; y++) {
          g.terrain(x * 4 + 2, y * 4 + 2, t);
          g.terrain(x * 4 + 3, y * 4 + 2, t);
          g.terrain(x * 4 + 2, y * 4 + 3, t);
          g.terrain(x * 4 + 3, y * 4 + 3, t);
        }
    });
  },
  // ref: dat/themerms.lua "Mausoleum": the closed 1x1 centre holds a waiting M, V, L or Z, or a
  // corpse of a human or elf (`montype = "@"`), made by themefill.ts once the level exists
  Mausoleum: (g) => {
    const w = 5 + g.rng.rn2(3) * 2;
    const h = 5 + g.rng.rn2(3) * 2;
    g.room({ type: 'themed', w, h }, (rm) => {
      const x = (rm.width - 1) / 2;
      const y = (rm.height - 1) / 2;
      g.room({ type: 'themed', x, y, w: 1, h: 1, joined: false }, () => {
        if (percent(g, 50)) {
          const mons = ['M', 'V', 'L', 'Z'];
          shuffle(g, mons);
          g.fill(MAUSOLEUM_FILL, { class: mons[0] as string });
        } else g.fill(MAUSOLEUM_FILL, { montype: '@' });
        if (percent(g, 20)) g.door({ state: 'secret', wall: 'all' });
      });
    });
  },
  // ref: dat/themerms.lua "Random dungeon feature in the middle of an odd-sized room"
  'Random dungeon feature in the middle of an odd-sized room': (g) => {
    const wid = 3 + g.rng.rn2(3) * 2;
    const hei = 3 + g.rng.rn2(3) * 2;
    g.room({ type: 'ordinary', filled: true, w: wid, h: hei }, (rm) => {
      const feature = ['C', 'L', 'I', 'P', 'T'];
      shuffle(g, feature);
      g.terrain((rm.width - 1) / 2, (rm.height - 1) / 2, feature[0] as string);
    });
  },
  'Twin businesses': twinBusinesses,
  // m27 step 5: map-shaped rooms
  'Blocked center': blockedCenter,
  'Water-surrounded vault': waterVault,
  ...Object.fromEntries(
    Object.keys(MAP_ROOMS)
      .filter((n) => n !== 'Blocked center')
      .map((n) => [n, (g: ThemeGen) => mapRoom(g, n)]),
  ),
};

/** ref: dat/nhlib.lua math.random(a, b) = nh.random(a, b + 1 - a) = a + rn2(b + 1 - a) */
const mathRandom = (rng: Pick<Rng, 'rn2'>, a: number, b: number): number => a + rng.rn2(b + 1 - a);

/** des.door({ state = "random", wall = "all" }) */
const randomDoor = (g: ThemeGen): void => g.door({ state: 'random', wall: 'all' });

type Wall = 'north' | 'south' | 'east' | 'west';

/**
 * ref: dat/themerms.lua "Twin businesses": a 9x5 themed room holding a weapon shop and an armor
 * shop (3x3, unjoined, stocked), placed by one of eight placements with their walls drawn as
 * the Lua's table constructor draws them, each with one door (`shopdoorstate()`).
 */
function twinBusinesses(g: ThemeGen): void {
  g.room({ type: 'themed', w: 9, h: 5 }, () => {
    const p50 = (): boolean => percent(g, 50);
    const southeast = (): Wall => (p50() ? 'south' : 'east');
    const northeast = (): Wall => (p50() ? 'north' : 'east');
    const northwest = (): Wall => (p50() ? 'north' : 'west');
    const southwest = (): Wall => (p50() ? 'south' : 'west');
    // the table constructor draws its walls in order (arguments evaluate left to right)
    const placements: {
      lx: number;
      ly: number;
      rx: number;
      ry: number;
      lwall: Wall;
      rwall: Wall;
    }[] = [];
    const add = (
      lx: number,
      ly: number,
      rx: number,
      ry: number,
      lwall: Wall,
      rwall: Wall,
    ): void => {
      placements.push({ lx, ly, rx, ry, lwall, rwall });
    };
    add(1, 1, 4, 1, 'south', southeast());
    add(1, 2, 4, 2, 'north', northeast());
    add(1, 1, 5, 1, southeast(), southwest());
    add(1, 1, 5, 2, southeast(), northwest());
    add(1, 2, 5, 1, northeast(), southwest());
    add(1, 2, 5, 2, northeast(), northwest());
    add(2, 1, 5, 1, southwest(), 'south');
    add(2, 2, 5, 2, northwest(), 'north');
    let ltype: DefId = 'nh:weapon_shop';
    let rtype: DefId = 'nh:armor_shop';
    if (p50()) [ltype, rtype] = [rtype, ltype];
    const shopdoorstate = (): 'locked' | 'closed' | 'open' =>
      percent(g, 1) ? 'locked' : percent(g, 50) ? 'closed' : 'open';
    const p = placements[mathRandom(g.rng, 1, placements.length) - 1] as (typeof placements)[0]; // d(#placements)
    const shop = (type: DefId, x: number, y: number, wall: Wall): void => {
      g.room({ type, x, y, w: 3, h: 3, filled: true, joined: false }, () => {
        g.door({ state: shopdoorstate(), wall });
      });
    };
    shop(ltype, p.lx, p.ly, p.lwall);
    shop(rtype, p.rx, p.ry, p.rwall);
  });
}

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
