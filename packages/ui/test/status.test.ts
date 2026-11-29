import { describe, expect, test } from 'vitest';
import { ripLines } from '../src/status';

describe('ripLines (rip.c genl_outrip)', () => {
  const stone = ripLines({ name: 'Valkyrie', gold: 12, death: 'killed by a jackal', year: 2026 });
  /** The face's text between the walls of `row`, trimmed. */
  const face = (row: number): string => (stone[row] ?? '').slice(19, 37).trim();
  /** Centre column of the text on `row` (rip.c: STONE_LINE_CENT 28). */
  const centre = (row: number): number => {
    const l = stone[row] ?? '';
    const t = face(row);
    return l.indexOf(t) + ((t.length + 1) >> 1);
  };

  test('15 lines, 47 columns at most, walls never move', () => {
    expect(stone).toHaveLength(15);
    expect(Math.max(...stone.map((l) => l.length))).toBe(47);
    for (let r = 6; r <= 12; r++) {
      expect(stone[r]?.charAt(18)).toBe('|');
      expect(stone[r]?.charAt(37)).toBe('|');
    }
  });

  test('name, gold, death and year centred on their lines', () => {
    expect(stone[2]?.trim()).toBe('/    REST    \\');
    expect(face(6)).toBe('Valkyrie');
    expect(face(7)).toBe('12 Au');
    expect(face(8)).toBe('killed by a');
    expect(face(9)).toBe('jackal');
    expect(face(12)).toBe('2026');
    for (const r of [6, 7, 8, 9, 12]) expect(centre(r)).toBe(28);
  });

  test('a long death wraps on spaces over four lines; the name is cut at 16', () => {
    const s = ripLines({
      name: 'Brunhilde-the-Mighty',
      gold: 2e9,
      death: 'killed by a falling rock while helpless, having been paralyzed',
      year: 1999,
    });
    const rows = s.slice(8, 12).map((l) => l.slice(19, 37).trim());
    expect(rows).toEqual(['killed by a', 'falling rock', 'while helpless,', 'having been']);
    for (const r of rows) expect(r.length).toBeLessThanOrEqual(16);
    expect(s[6]?.slice(19, 37).trim()).toBe('Brunhilde-the-Mi');
    expect(s[7]?.slice(19, 37).trim()).toBe('999999999 Au');
    expect(Math.max(...s.map((l) => l.length))).toBe(47);
  });

  test('a word longer than the line is cut at 16 characters', () => {
    const s = ripLines({ name: 'x', gold: 0, death: 'abcdefghijklmnopqrstu', year: 2026 });
    expect(s[8]?.slice(19, 37).trim()).toBe('abcdefghijklmnop');
    expect(s[9]?.slice(19, 37).trim()).toBe('qrstu');
  });
});

import { statusLines } from '../src/status';

describe('statusLines line 2', () => {
  test('NetHack order with gold, hunger and encumbrance', () => {
    const [, l2] = statusLines({
      dlvl: 1,
      gold: 0,
      hp: 16,
      hpmax: 16,
      pw: 2,
      pwmax: 2,
      ac: 6,
      xl: 1,
      xp: 0,
      turn: 1,
      hunger: 'weak',
      encumbrance: 'strained',
    });
    expect(l2.map((f) => f.text)).toEqual([
      'Dlvl:1',
      '$:0',
      'HP:16(16)',
      'Pw:2(2)',
      'AC:6',
      'Xp:1/0',
      'T:1',
      'Weak',
      'Strained',
    ]);
    expect(l2.at(-2)?.cls).toBe('nh-hp-crit');
    expect(l2.at(-1)?.cls).toBe('nh-hp-crit');
  });

  test('a level that names its place shows it in place of Dlvl:N (ref: src/botl.c describe_level())', () => {
    const t = (k: string): string => (k === 'nh:ludios' ? 'Fort Ludios' : k);
    const [, l2] = statusLines({ dlvl: 21, place: 'nh:ludios', gold: 5, turn: 9 }, t);
    expect(l2.map((f) => f.text)).toEqual(['Fort Ludios', '$:5', 'T:9']);
  });

  test('in the Quest: "Home N" in place of Dlvl:N (ref: src/botl.c describe_level())', () => {
    const [, l2] = statusLines({ dlvl: 14, home: 2, gold: 5, turn: 9 });
    expect(l2.map((f) => f.text)).toEqual(['Home 2', '$:5', 'T:9']);
  });

  test('polymorphed: HD:n in place of Xp (ref: src/botl.c)', () => {
    const [, l2] = statusLines({ xl: 3, xp: 40, hd: 2, turn: 5 });
    expect(l2.map((f) => f.text)).toEqual(['HD:2', 'T:5']);
  });

  test('line 1: "Name the Rank", the attributes, the alignment (ref: src/botl.c do_statusline1())', () => {
    const t = (k: string): string =>
      ({
        'rank.valkyrie.1': 'Stripling',
        'status.align.neutral': 'Neutral',
        'nh:hill_orc': 'hill orc',
      })[k] ?? k;
    const s = { rank: 'rank.valkyrie.1', align: 'status.align.neutral', str: 17, dex: 14 };
    // the name is core's `name` field (the character's), never a status word
    const [l1, l2] = statusLines({ ...s, name: 'brunhilde' }, t, () => true);
    expect(l1.map((f) => f.text)).toEqual(['Brunhilde the Stripling', 'St:17', 'Dx:14', 'Neutral']);
    expect(l2).toEqual([]);
    // no name: the rank alone; polymorphed: the form's name in capitalised words
    expect(statusLines(s, t)[0][0]?.text).toBe('Stripling');
    expect(
      statusLines({ ...s, name: 'b', rank: 'nh:hill_orc', hd: 1 }, t, () => true)[0][0]?.text,
    ).toBe('B the Hill Orc');
  });

  test('mild states have no critical class; absent fields are omitted', () => {
    const [, l2] = statusLines({ turn: 3, hunger: 'hungry', encumbrance: 'burdened' });
    expect(l2.map((f) => f.text)).toEqual(['T:3', 'Hungry', 'Burdened']);
    expect(l2[2]?.cls).toBeUndefined();
  });
});

import { goodbyeLines } from '../src/gameover';

describe('goodbyeLines', () => {
  const EN: Record<string, string> = {
    'end.ends.died': 'died',
    'end.died_in': 'You {ends} in {dungeon} on dungeon level {depth},',
    'end.died_in_place': 'You {ends} in {dungeon},',
    'nh:main': 'The Dungeons of Doom',
    'nh:ludios': 'Fort Ludios',
  };
  const t = (k: string, p?: Record<string, unknown>): string =>
    (EN[k] ?? k).replace(/\{(\w+)\}/g, (_, n: string) => String(p?.[n] ?? ''));
  const has = (k: string): boolean => k in EN;

  test("the role's farewell opens it (ref: src/role.c Goodbye())", () => {
    const T: Record<string, string> = {
      ...EN,
      'end.goodbye': '{bye} {name} the {role}...',
      'goodbye.valkyrie': 'Farvel',
      'goodbye.default': 'Goodbye',
      'role.valkyrie': 'Valkyrie',
    };
    const tt = (k: string, p?: Record<string, unknown>): string =>
      (T[k] ?? k).replace(/\{(\w+)\}/g, (_, n: string) => String(p?.[n] ?? ''));
    const s = { dead: 'died', endHow: 'died', role: 'role.valkyrie' };
    expect(
      goodbyeLines({ t: tt, has }, { ...s, goodbye: 'goodbye.valkyrie' }, 'Brunhilde')[0],
    ).toBe('Farvel Brunhilde the Valkyrie...');
    expect(goodbyeLines({ t: tt, has }, s, 'Brunhilde')[0]).toBe(
      'Goodbye Brunhilde the Valkyrie...',
    );
  });

  test('a single-level branch names no dungeon level (ref: src/end.c really_done())', () => {
    const s = { dead: 'died', endHow: 'died', endDepth: 21 };
    expect(goodbyeLines({ t, has }, { ...s, endDungeon: 'nh:main' }, 'x')[1]).toBe(
      'You died in The Dungeons of Doom on dungeon level 21,',
    );
    expect(
      goodbyeLines({ t, has }, { ...s, endDungeon: 'nh:ludios', place: 'nh:ludios' }, 'x')[1],
    ).toBe('You died in Fort Ludios,');
    // in the Quest, its level there (ref: src/end.c `In_quest() ? dunlev() : depth()`)
    expect(goodbyeLines({ t, has }, { ...s, endDungeon: 'nh:main', home: 3 }, 'x')[1]).toBe(
      'You died in The Dungeons of Doom on dungeon level 3,',
    );
  });

  test('an ascension: the Demigoddess went to her reward (ref: src/end.c really_done())', () => {
    const T: Record<string, string> = {
      ...EN,
      'end.goodbye': '{bye} {name} the {role}...',
      'goodbye.default': 'Goodbye',
      'end.demigoddess': 'Demigoddess',
      'end.ascended_points': 'You went to your reward with {points} point{ps},',
    };
    const tt = (k: string, p?: Record<string, unknown>): string =>
      (T[k] ?? k).replace(/\{(\w+)\}/g, (_, n: string) => String(p?.[n] ?? ''));
    const s = { endHow: 'ascended', role: 'end.demigoddess', score: 123456 };
    expect(goodbyeLines({ t: tt, has }, s, 'Brunhilde').slice(0, 2)).toEqual([
      'Goodbye Brunhilde the Demigoddess...',
      'You went to your reward with 123456 points,',
    ]);
  });
});

import { endSummary } from '../src/gameover';

describe('endSummary', () => {
  const EN: Record<string, string> = {
    'end.ends.escaped': 'escaped',
    'end.with_amulet': '(with the Amulet)',
    'ui.rip.killed_by': 'killed by {killer}',
    'nh:jackal': 'jackal',
  };
  const t = (k: string, p?: Record<string, unknown>): string =>
    (EN[k] ?? k).replace(/\{(\w+)\}/g, (_, n: string) => String(p?.[n] ?? ''));
  const has = (k: string): boolean => k in EN;

  test("content's death suffix follows the killer (ref: src/end.c done())", () => {
    const esc = { endHow: 'escaped', deathSuffix: 'end.with_amulet' };
    expect(endSummary({ t, has }, esc, 'x').death).toBe('escaped (with the Amulet)');
    const died = { endHow: 'died', killer: '@nh:jackal' };
    expect(endSummary({ t, has }, died, 'x').death).toBe('killed by a jackal');
    expect(endSummary({ t, has }, { ...died, deathSuffix: 'end.with_amulet' }, 'x').death).toBe(
      'killed by a jackal (with the Amulet)',
    );
  });

  test('an ascension names no killer; an end on the Planes says where (m23 step 8)', () => {
    const T: Record<string, string> = {
      ...EN,
      'end.ends.ascended': 'ascended',
      'end.on_plane.fire': 'on the Plane of Fire',
    };
    const tt = (k: string, p?: Record<string, unknown>): string =>
      (T[k] ?? k).replace(/\{(\w+)\}/g, (_, n: string) => String(p?.[n] ?? ''));
    const asc = endSummary({ t: tt, has }, { endHow: 'ascended', killer: 'ascended' }, 'x');
    expect(asc.death).toBe('ascended');
    expect(asc.plane).toBeUndefined();
    const fire = { endHow: 'died', killer: '@nh:jackal', endPlane: 'end.on_plane.fire' };
    expect(endSummary({ t: tt, has }, fire, 'x').plane).toBe('on the Plane of Fire');
  });
});
