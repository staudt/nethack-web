import { describe, expect, test } from 'vitest';
import type { Json, OptionView } from '@nh/core';
import type { MenuEntry } from '../src/menu';
import { openOptionsSheet, optionValueText, type OptionsSheetDeps } from '../src/options';
import { translate, uiMessagesEn } from '../src/i18n';

const ch = (...v: string[]) => v.map((value) => ({ value, labelKey: `c.${value}` }));
const VIEWS: OptionView[] = [
  { id: 'o:flag', labelKey: 'Flag', kind: 'bool', when: 'game', default: false, value: false },
  {
    id: 'o:mode',
    labelKey: 'Mode',
    section: 'Behavior',
    kind: 'choice',
    choices: ch('a', 'b'),
    when: 'game',
    default: 'a',
    value: 'a',
  },
  {
    id: 'o:bits',
    labelKey: 'Bits',
    section: 'Behavior',
    kind: 'set',
    choices: ch('x', 'y', 'z'),
    when: 'game',
    default: ['x'],
    value: ['x'],
  },
  {
    id: 'o:name',
    labelKey: 'Name',
    section: 'General',
    kind: 'text',
    maxLength: 5,
    when: 'game',
    default: 'slime',
    value: 'slime',
  },
  {
    id: 'o:limit',
    labelKey: 'Limit',
    section: 'Behavior',
    kind: 'int',
    min: 0,
    max: 3,
    when: 'game',
    default: 2,
    value: 2,
  },
  {
    id: 'o:pet',
    labelKey: 'Pet',
    kind: 'choice',
    choices: ch('cat', 'dog'),
    when: 'new',
    default: 'cat',
    value: 'cat',
  },
];

const t = (key: string): string =>
  key.startsWith('c.')
    ? key.slice(2).toUpperCase()
    : key.startsWith('ui.')
      ? translate({ en: uiMessagesEn }, 'en', key)
      : key;

/** Fake sheets: the last one shown, and a way to tap a row by its label's start. */
function harness(newGame = false) {
  const sets: [string, Json][] = [];
  let sheet: { title: string; entries: MenuEntry[]; onClose?: (() => void) | undefined } | null =
    null;
  let checklist: {
    rows: { label: string; checked: boolean }[];
    done: (c: boolean[] | null) => void;
  } | null = null;
  let ask: { initial: string; max: number; answer: (s: string | null) => void } | null = null;
  let closed = 0;
  const deps: OptionsSheetDeps = {
    showText: (title, entries, onClose) => void (sheet = { title, entries, onClose }),
    askText: (_title, initial, max) =>
      new Promise((resolve) => void (ask = { initial, max, answer: resolve })),
    checklist: (_title, rows, done) => void (checklist = { rows, done }),
    t,
  };
  openOptionsSheet(deps, {
    title: 'Game options',
    options: VIEWS,
    newGame,
    set: (id, v) => void sets.push([id, v]),
    onClose: () => void closed++,
  });
  const labels = (): string[] => sheet!.entries.map((e) => e.label);
  const tap = (start: string): void => {
    const e = sheet!.entries.find((x) => x.label.startsWith(start) && !x.text && !x.heading);
    if (!e) throw new Error(`no row ${start} in ${JSON.stringify(labels())}`);
    e.run();
  };
  return {
    sets,
    labels,
    tap,
    sheet: () => sheet!,
    checklist: () => checklist!,
    ask: () => ask!,
    closed: () => closed,
  };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('m33 options sheet', () => {
  test('rows grouped by section, the unsectioned first; new-game options read-only in a game', () => {
    const h = harness();
    expect(h.sheet().title).toBe('Game options');
    expect(h.labels()).toEqual([
      'Flag: off',
      'Pet: CAT (new game only)',
      'Behavior',
      'Mode: A',
      'Bits: X',
      'Limit: 2',
      'General',
      'Name: slime',
    ]);
    expect(h.sheet().entries[1]?.text).toBe(true);
    expect(h.sheet().entries[2]?.heading).toBe(true);
    h.sheet().onClose?.();
    expect(h.closed()).toBe(1);
  });

  test('at new game every option is editable', () => {
    const h = harness(true);
    h.tap('Pet:');
    h.tap('DOG');
    expect(h.sets).toEqual([['o:pet', 'dog']]);
    expect(h.labels()).toContain('Pet: DOG');
  });

  test('a bool toggles in place; a choice picks from its list (the current marked)', () => {
    const h = harness();
    h.tap('Flag:');
    expect(h.labels()[0]).toBe('Flag: on');
    h.tap('Mode:');
    expect(h.labels()).toEqual(['A  ✓', 'B']);
    h.tap('B');
    expect(h.sets).toEqual([
      ['o:flag', true],
      ['o:mode', 'b'],
    ]);
    expect(h.labels()).toContain('Mode: B');
  });

  test('a set opens the checklist pre-checked and sends the members sorted', () => {
    const h = harness();
    h.tap('Bits:');
    expect(h.checklist().rows).toEqual([
      { label: 'X', checked: true },
      { label: 'Y', checked: false },
      { label: 'Z', checked: false },
    ]);
    h.checklist().done([false, true, true]);
    expect(h.sets).toEqual([['o:bits', ['y', 'z']]]);
    expect(h.labels()).toContain('Bits: Y, Z');
    h.tap('Bits:');
    h.checklist().done([false, false, false]);
    expect(h.labels()).toContain('Bits: (none)');
    // Cancel changes nothing
    h.tap('Bits:');
    h.checklist().done(null);
    expect(h.sets).toHaveLength(2);
  });

  test('text through the text prompt with its maxLength', async () => {
    const h = harness();
    h.tap('Name:');
    expect([h.ask().initial, h.ask().max]).toEqual(['slime', 5]);
    h.ask().answer('kiwi');
    await flush();
    expect(h.sets).toEqual([['o:name', 'kiwi']]);
    expect(h.labels()).toContain('Name: kiwi');
  });

  test('an int through a stepper kept within min..max; Set sends it', async () => {
    const h = harness();
    h.tap('Limit:');
    h.tap('+');
    h.tap('+');
    h.tap('+');
    expect(h.labels()[0]).toBe('3 (0-3)');
    h.tap('Type a number');
    h.ask().answer('-4');
    await flush();
    expect(h.labels()[0]).toBe('0 (0-3)');
    h.tap('Set');
    expect(h.sets).toEqual([['o:limit', 0]]);
    expect(h.labels()).toContain('Limit: 0');
  });

  test('value words', () => {
    expect(optionValueText(VIEWS[2]!, t, ['x', 'z'])).toBe('X, Z');
    expect(optionValueText(VIEWS[3]!, t, '')).toBe('(none)');
  });
});
