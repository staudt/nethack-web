import { describe, expect, test, vi } from 'vitest';
import { makeplural } from '../src/plural';
import type { Params } from '@nh/core';
import { justAn, mergeMessages, sSuffix, translate, type Catalogs } from '../src/i18n';

const cats: Catalogs = {
  en: { hi: 'Hello {name}', 'nh:newt': 'newt', see: 'See {what} x{n}', only: 'en only' },
  pt: { hi: 'Ola {name}' },
};

describe('translate', () => {
  test('placeholders', () => {
    expect(translate(cats, 'en', 'hi', { name: 'Bob' })).toBe('Hello Bob');
    expect(translate(cats, 'en', 'see', { what: 'x', n: 3 })).toBe('See x x3');
    expect(translate(cats, 'en', 'hi')).toBe('Hello {name}');
  });
  test('@ params are translated as keys', () => {
    expect(translate(cats, 'en', 'see', { what: '@nh:newt', n: 1 })).toBe('See newt x1');
  });
  test('= params are proper names: no article under any modifier', () => {
    const c: Catalogs = {
      en: { a: '{m|The} waits.', b: 'You see {m|the}.', c: '{m|The_s} shop', d: '{m|an} {m}' },
    };
    expect(translate(c, 'en', 'a', { m: '=Izchak' })).toBe('Izchak waits.');
    expect(translate(c, 'en', 'b', { m: '=Izchak' })).toBe('You see Izchak.');
    expect(translate(c, 'en', 'c', { m: '=Izchak' })).toBe("Izchak's shop");
    expect(translate(c, 'en', 'd', { m: '=Izchak' })).toBe('Izchak Izchak');
  });
  test('|C, |s, |S and |t: capitalized, possessive, without "the" (m24 quest texts)', () => {
    const c: Catalogs = {
      en: {
        the: 'the {name}',
        'nh:norn': 'Norn',
        cap: '{x|C} rises.',
        pos: '{x|s} lair',
        Pos: '{x|S} lair',
        strip: 'A {x|t} may be vulnerable.',
      },
    };
    const norn = { key: 'the', params: { name: '@nh:norn' } };
    expect(translate(c, 'en', 'cap', { x: norn })).toBe('The Norn rises.');
    expect(translate(c, 'en', 'pos', { x: norn })).toBe("the Norn's lair");
    expect(translate(c, 'en', 'Pos', { x: norn })).toBe("The Norn's lair");
    expect(translate(c, 'en', 'strip', { x: norn })).toBe('A Norn may be vulnerable.');
    // proper names take them too; s_suffix()'s endings
    expect(translate(c, 'en', 'pos', { x: '=Lord Surtur' })).toBe("Lord Surtur's lair");
    expect(translate(c, 'en', 'pos', { x: '=Ixoth' })).toBe("Ixoth's lair");
    expect(translate(c, 'en', 'pos', { x: '=Thoth Amon' })).toBe("Thoth Amon's lair");
    expect(translate(c, 'en', 'pos', { x: '=the Eyes' })).toBe("the Eyes' lair");
    expect(translate(c, 'en', 'pos', { x: 'it' })).toBe('its lair');
    expect(translate(c, 'en', 'cap', { x: '=the Orb of Fate' })).toBe('The Orb of Fate rises.');
    expect(translate(c, 'en', 'strip', { x: '=Lord Surtur' })).toBe(
      'A Lord Surtur may be vulnerable.',
    );
    expect(sSuffix('you')).toBe('your');
  });
  test('missing keys, incl. nested, show [key] and warn once', () => {
    const w = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(translate(cats, 'en', 'nope.a')).toBe('[nope.a]');
    expect(translate(cats, 'en', 'nope.a')).toBe('[nope.a]');
    expect(translate(cats, 'en', 'see', { what: '@nh:ghost', n: 1 })).toBe('See [nh:ghost] x1');
    expect(w).toHaveBeenCalledTimes(2);
    w.mockRestore();
  });
  test('locale fallback to en', () => {
    expect(translate(cats, 'pt', 'hi', { name: 'A' })).toBe('Ola A');
    expect(translate(cats, 'pt', 'only')).toBe('en only');
  });
  test('later addMessages wins', () => {
    const c: Catalogs = { en: { a: '1', b: 'b' } };
    mergeMessages(c, 'en', { a: '2' });
    expect(translate(c, 'en', 'a')).toBe('2');
    expect(translate(c, 'en', 'b')).toBe('b');
  });
});

describe('translate nested messages', () => {
  const c: Catalogs = {
    en: { outer: 'You see {what}.', mid: '{n} of {inner}', leaf: 'apple', loop: '<{x}>' },
  };
  test('{ key, params } params are translated recursively, two levels deep', () => {
    expect(
      translate(c, 'en', 'outer', {
        what: { key: 'mid', params: { n: 3, inner: { key: 'leaf' } } },
      }),
    ).toBe('You see 3 of apple.');
  });
  test('the depth guard stops runaway nesting', () => {
    let p: Params = { x: { key: 'leaf' } };
    for (let i = 0; i < 8; i++) p = { x: { key: 'loop', params: p } };
    const out = translate(c, 'en', 'loop', p);
    expect(out).toMatch(/^<(<)+\[loop\]>+$/);
    expect(out).not.toContain('apple');
  });
});

describe('JSON message params (m25 step 6)', () => {
  const c: Catalogs = {
    en: {
      hit: '{mon|The} hits!',
      kill: 'You kill {mon|the}!',
      see: 'You see {mon|an}.',
      poss: '{mon|The_s} wand',
      'priest.of': '{who} of {god}',
      'nh:angel': 'Angel',
      'god.mitra': 'Mitra',
      renegade: 'renegade {what}',
      mpl: '{name} the {rank}',
      'rank.x': 'Champion',
    },
  };
  const angel = JSON.stringify({
    key: 'priest.of',
    params: { who: '@nh:angel', god: '@god.mitra' },
  });
  test("'{...}' is a message: articles apply to its text", () => {
    expect(translate(c, 'en', 'hit', { mon: angel })).toBe('The Angel of Mitra hits!');
    expect(translate(c, 'en', 'see', { mon: angel })).toBe('You see an Angel of Mitra.');
    expect(translate(c, 'en', 'poss', { mon: angel })).toBe("The Angel of Mitra's wand");
    const rene = JSON.stringify({
      key: 'priest.of',
      params: { who: { key: 'renegade', params: { what: '@nh:angel' } }, god: '@god.mitra' },
    });
    expect(translate(c, 'en', 'see', { mon: rene })).toBe('You see a renegade Angel of Mitra.');
  });
  test("'={...}' is a proper name made of a message: no article", () => {
    const mike = '=' + JSON.stringify({ key: 'mpl', params: { name: '=Mike', rank: '@rank.x' } });
    expect(translate(c, 'en', 'kill', { mon: mike })).toBe('You kill Mike the Champion!');
    expect(translate(c, 'en', 'hit', { mon: mike })).toBe('Mike the Champion hits!');
    expect(translate(c, 'en', 'poss', { mon: mike })).toBe("Mike the Champion's wand");
  });
  test('malformed JSON renders [bad param] and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(translate(c, 'en', 'hit', { mon: '{oops' })).toBe('The [bad param] hits!');
    expect(translate(c, 'en', 'kill', { mon: '={"nokey":1}' })).toBe('You kill [bad param]!');
    translate(c, 'en', 'hit', { mon: '{oops' });
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe('{param|an}', () => {
  const cat = {
    en: {
      see: 'You see here {item|an}.',
      spear: 'spear',
      apple: 'apple',
      unicorn: 'unicorn horn',
      two: '{count} {name}',
      'nh:dagger.plural': 'daggers',
    },
  };
  test('picks a/an from the rendered text (just_an)', () => {
    expect(translate(cat, 'en', 'see', { item: { key: 'spear' } })).toBe('You see here a spear.');
    expect(translate(cat, 'en', 'see', { item: { key: 'apple' } })).toBe('You see here an apple.');
    expect(translate(cat, 'en', 'see', { item: { key: 'unicorn' } })).toBe(
      'You see here a unicorn horn.',
    );
    expect(
      translate(cat, 'en', 'see', {
        item: { key: 'two', params: { count: 2, name: { key: 'nh:dagger.plural' } } },
      }),
    ).toBe('You see here 2 daggers.');
  });
  test.each([
    ['elven dagger', 'an '],
    ['one-eyed sam', 'a '],
    ['onerous task', 'an '],
    ['eucalyptus leaf', 'a '],
    ['x', 'an '],
    ['xray', 'an '],
    ['xorn', 'a '],
    ['the Amulet', ''],
    ['iron bars', ''],
    ['useful tool', 'a '],
    ['uncursed dagger', 'an '],
  ])('%s', (s, want) => expect(justAn(s)).toBe(want));
});

describe('{param|the}, {param|The} and the possessives', () => {
  const cat = {
    en: {
      bite: '{mon|The} bites {who|the}!',
      acid: 'You are splashed by {mon|the_s} acid! {mon|The_s} acid burns.',
      'nh:newt': 'newt',
      'pronoun.it': 'it',
    },
  };
  test('names take "the"; a pronoun does not, and is capitalized at the start', () => {
    expect(translate(cat, 'en', 'bite', { mon: '@nh:newt', who: '@nh:newt' })).toBe(
      'The newt bites the newt!',
    );
    expect(translate(cat, 'en', 'bite', { mon: '@pronoun.it', who: '@nh:newt' })).toBe(
      'It bites the newt!',
    );
  });
  test('possessives: "the newt\'s", "its"', () => {
    expect(translate(cat, 'en', 'acid', { mon: '@nh:newt' })).toBe(
      "You are splashed by the newt's acid! The newt's acid burns.",
    );
    expect(translate(cat, 'en', 'acid', { mon: '@pronoun.it' })).toBe(
      'You are splashed by its acid! Its acid burns.',
    );
  });
});

describe('{x|plural}: makeplural()', () => {
  test.each([
    ['jackal', 'jackals'],
    ['fox', 'foxes'],
    ['homunculus', 'homunculi'],
    ['dwarf', 'dwarves'],
    ['watchman', 'watchmen'],
    ['human', 'humans'],
    ['kobold shaman', 'kobold shamans'],
    ['manes', 'manes'],
    ['uruk-hai', 'uruk-hai'],
    ['housecat', 'housecats'],
    ['lichen', 'lichens'],
    ['giant mimic', 'giant mimics'],
    ['mumak', 'mumakil'],
    ['ettin mummy', 'ettin mummies'],
    ['water moccasin', 'water moccasins'],
    ['erinys', 'erinyes'],
    ['vortex', 'vortices'],
    ['nemesis', 'nemeses'],
    ['mouse', 'mice'],
    ['wolf', 'wolves'],
    ['grid bug', 'grid bugs'],
    ['lord of the dead', 'lords of the dead'],
  ])('%s -> %s', (one, many) => {
    expect(makeplural(one)).toBe(many);
  });

  test('the modifier pluralizes a translated key', () => {
    const cat = { en: { 'v.many': '{n} {mon|plural}', 'nh:jackal': 'jackal' } };
    expect(translate(cat, 'en', 'v.many', { n: 3, mon: '@nh:jackal' })).toBe('3 jackals');
  });
});
