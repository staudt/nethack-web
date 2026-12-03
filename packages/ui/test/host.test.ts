import { afterEach, describe, expect, test, vi } from 'vitest';
import type {
  ActionOffer,
  AsyncCoreQuery,
  ClientMod,
  Description,
  DefId,
  GameEvent,
  Dir,
  Glyph,
  PlayerAction,
  Pos,
  Prompt,
  Renderer,
  UiCommand,
  ViewItem,
  ViewUpdate,
} from '@nh/core';
import {
  DEFAULT_STEP_DELAY_MS,
  createUi,
  defaultKeymap,
  movementKeys,
  formatStr,
  hpLevel,
  uiMessagesEn,
  type GameClient,
  type Ui,
  type UiOptions,
} from '../src/index';

class FakeRenderer implements Renderer {
  mounted: object | null = null;
  applied: ViewUpdate[] = [];
  glyphs: [string, Glyph][] = [];
  cell: Pos | null = { x: 0, y: 0 };
  destroyed = false;
  mount(el: object) {
    this.mounted = el;
  }
  apply(v: ViewUpdate) {
    this.applied.push(v);
  }
  setGlyph(id: DefId, g: Glyph) {
    this.glyphs.push([id, g]);
  }
  cellAt() {
    return this.cell;
  }
  resize() {}
  destroy() {
    this.destroyed = true;
  }
}

function fakeGame() {
  const acts: PlayerAction[] = [];
  const state = {
    offers: [] as ActionOffer[],
    desc: {
      terrain: null,
      remembered: false,
      trap: null,
      visible: false,
      entities: [],
      objects: [],
    } as Description,
    describeCalls: [] as Pos[],
  };
  const query = {
    describe: (p: Pos) => {
      state.describeCalls.push(p);
      return Promise.resolve(state.desc);
    },
    actionsFor: () => Promise.resolve(state.offers),
    pathTo: () => Promise.resolve(null),
    options: () => Promise.resolve([]),
    trapAt: () => Promise.resolve(null),
  } as AsyncCoreQuery;
  const game: GameClient = { act: (a) => void acts.push(a), query };
  return { game, acts, state };
}

const view = (x = 5, y = 5): ViewUpdate => ({
  kind: 'delta',
  turn: 1,
  cells: [],
  entities: [],
  player: { id: 1, x, y },
  status: {},
  inventory: [],
});
const flush = () => new Promise((r) => setTimeout(r, 0));
const key = (k: string, code = k, init: KeyboardEventInit = {}) =>
  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: k, code, bubbles: true, cancelable: true, ...init }),
  );
const keyUp = (k: string, code = k) =>
  document.dispatchEvent(new KeyboardEvent('keyup', { key: k, code, bubbles: true }));
function tap(el: Element) {
  const o = { clientX: 1, clientY: 1, bubbles: true };
  el.dispatchEvent(
    Object.assign(new Event('pointerdown', o), { clientX: 1, clientY: 1, pointerId: 1 }),
  );
  el.dispatchEvent(
    Object.assign(new Event('pointerup', o), { clientX: 1, clientY: 1, pointerId: 1 }),
  );
}
const mk = (extra: { mods?: ClientMod[]; opts?: Partial<UiOptions> } = {}) => {
  const root = document.createElement('div');
  document.body.append(root);
  const renderer = new FakeRenderer();
  const g = fakeGame();
  const ui = createUi({
    root,
    renderer,
    game: g.game,
    mods: extra.mods ?? [defaultKeymap],
    ...extra.opts,
  });
  return { root, renderer, ui, ...g };
};
const btns = (root: Element) =>
  [...root.querySelectorAll('.nh-sheet button')] as HTMLButtonElement[];
const logText = (root: Element) =>
  [...root.querySelectorAll('.nh-log-recent .nh-line')].map((e) => e.textContent);
const offer = (dir: 'n' | 'e', label = 'Go'): ActionOffer => ({
  action: { type: 'move', dir },
  labelKey: label,
  source: 't',
});

let ui: Ui | undefined;
afterEach(() => {
  ui?.destroy();
  ui = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('host', () => {
  test('mounts renderer into map and has base layout', () => {
    const m = mk();
    ui = m.ui;
    expect(m.renderer.mounted).toBe(m.root.querySelector('.nh-map'));
    expect(m.root.querySelector('.nh-bar')?.textContent).toContain('☰');
    expect(document.getElementById('nh-ui-style')).not.toBeNull();
  });

  test('keydown k acts move n; modifiers ignored; unbound ignored', () => {
    const m = mk();
    ui = m.ui;
    key('k', 'KeyK');
    key('k', 'KeyK', { ctrlKey: true });
    key('k', 'KeyK', { altKey: true });
    key('k', 'KeyK', { metaKey: true });
    key('q', 'KeyQ');
    expect(m.acts).toEqual([{ type: 'move', dir: 'n' }]);
  });

  test('Alt+<letter> bindings act by physical key (macOS Option types another character)', () => {
    const pray: UiCommand = { type: 'action', action: { type: 'mod', action: 'nh:pray' } };
    const m = mk({
      mods: [
        defaultKeymap,
        { id: 't', version: '1', register: (api) => api.bindKey('Alt+p', pray) },
      ],
    });
    ui = m.ui;
    key('π', 'KeyP', { altKey: true });
    key('p', 'KeyP', { altKey: true, metaKey: true });
    key('p', 'KeyP');
    expect(m.acts).toEqual([{ type: 'mod', action: 'nh:pray' }]);
  });

  test('arrow chord via DOM events makes one diagonal; numpad and vi stay instant', () => {
    vi.useFakeTimers();
    try {
      const m = mk();
      ui = m.ui;
      key('ArrowUp');
      key('ArrowLeft');
      keyUp('ArrowUp');
      keyUp('ArrowLeft');
      vi.advanceTimersByTime(500);
      expect(m.acts).toEqual([{ type: 'move', dir: 'nw' }]);
      m.acts.length = 0;
      key('ArrowUp', 'Numpad8');
      key('k', 'KeyK');
      expect(m.acts).toEqual([
        { type: 'move', dir: 'n' },
        { type: 'move', dir: 'n' },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  test('tap adjacent cell with one offer acts', async () => {
    const m = mk();
    ui = m.ui;
    m.ui.update(view(), [], null);
    m.renderer.cell = { x: 6, y: 5 };
    m.state.offers = [offer('e')];
    tap(m.root.querySelector('.nh-map')!);
    await flush();
    expect(m.acts).toEqual([{ type: 'move', dir: 'e' }]);
  });

  test('tap self shows menu; clicking offer acts; Cancel closes', async () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { go: 'Go north' });
    m.ui.update(view(), [], null);
    m.renderer.cell = { x: 5, y: 5 };
    m.state.offers = [offer('n', 'go')];
    tap(m.root.querySelector('.nh-map')!);
    await flush();
    const b = btns(m.root);
    expect(b.map((x) => x.textContent)).toEqual(['a - Go north', 'Cancel']);
    b[0]!.click();
    expect(m.acts).toEqual([{ type: 'move', dir: 'n' }]);
    expect(btns(m.root)).toHaveLength(0);
  });

  test('modal swallows keys', async () => {
    const m = mk();
    ui = m.ui;
    m.state.offers = [offer('n')];
    (m.root.querySelector('.nh-actions-btn') as HTMLElement).click();
    await flush();
    key('k', 'KeyK');
    expect(m.acts).toEqual([]);
    key('Escape');
    expect(btns(m.root)).toHaveLength(0);
  });

  test('Look mode describes and logs; remembered suffix', async () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { 'nh:floor': 'floor', 'nh:newt': 'newt' });
    m.ui.update(view(), [], null);
    m.renderer.cell = { x: 6, y: 5 };
    m.state.offers = [offer('e')];
    m.state.desc = {
      terrain: 'nh:floor',
      remembered: true,
      trap: null,
      visible: false,
      entities: [],
      objects: [],
    };
    (m.root.querySelector('.nh-look-btn') as HTMLElement).click();
    tap(m.root.querySelector('.nh-map')!);
    await flush();
    expect(m.acts).toEqual([]);
    expect(logText(m.root)).toEqual([
      'Pick a monster, object or location.',
      'You see: floor (remembered).',
    ]);
    m.state.desc = {
      terrain: 'nh:floor',
      remembered: true,
      trap: null,
      visible: true,
      entities: [{ id: 2, def: 'nh:newt' }],
      objects: [],
    };
    m.renderer.cell = { x: 9, y: 9 };
    m.state.offers = [];
    tap(m.root.querySelector('.nh-map')!);
    await flush();
    expect(logText(m.root).at(-1)).toBe('You see: newt, floor.');
  });

  test('unexplored description', async () => {
    const m = mk();
    ui = m.ui;
    m.ui.update(view(), [], null);
    m.renderer.cell = { x: 20, y: 20 };
    tap(m.root.querySelector('.nh-map')!);
    await flush();
    expect(logText(m.root)).toEqual([uiMessagesEn['describe.unexplored']]);
  });

  test('msg events are translated, onEvent runs after, notify logs', () => {
    const seen: string[] = [];
    const mod: ClientMod = {
      id: 'm',
      version: '1',
      register(api) {
        api.addMessages('en', { hit: 'You hit the {what}.', 'nh:newt': 'newt' });
        api.onEvent((e) => seen.push(e.type + ':' + logText(document.body).length));
        api.setGlyph('nh:floor', { ch: '.', fg: '#fff' });
      },
    };
    const m = mk({ mods: [mod] });
    ui = m.ui;
    const evs: GameEvent[] = [
      { type: 'msg', key: 'hit', params: { what: '@nh:newt' } },
      { type: 'searched' },
    ];
    m.ui.update(view(), evs, null);
    m.ui.notify('ui.saved');
    expect(logText(m.root)).toEqual(['You hit the newt.', 'Game saved.']);
    expect(seen).toEqual(['msg:1', 'searched:1']);
    expect(m.renderer.glyphs).toEqual([['nh:floor', { ch: '.', fg: '#fff' }]]);
    expect(m.renderer.applied).toHaveLength(1);
  });

  test('log shows last 3, history keeps up to 200', () => {
    const m = mk();
    ui = m.ui;
    for (let i = 0; i < 205; i++) m.ui.notify('ui.saved', { i });
    expect(logText(m.root)).toHaveLength(3);
    expect(m.root.querySelectorAll('.nh-log-history .nh-line')).toHaveLength(200);
    const log = m.root.querySelector('.nh-log') as HTMLElement;
    const hist = m.root.querySelector('.nh-log-history') as HTMLElement;
    expect(hist.hidden).toBe(true);
    log.click();
    expect(hist.hidden).toBe(false);
  });

  test('menu items from addMenuItem appear in order and run', () => {
    const run1 = vi.fn(),
      run2 = vi.fn();
    const mod: ClientMod = {
      id: 'm',
      version: '1',
      register(api) {
        api.addMessages('en', { a: 'Alpha', b: 'Beta' });
        api.addMenuItem({ id: 'a', labelKey: 'a', run: run1 });
        api.addMenuItem({ id: 'b', labelKey: 'b', run: run2 });
      },
    };
    const m = mk({ mods: [mod] });
    ui = m.ui;
    (m.root.querySelector('.nh-menu-btn') as HTMLElement).click();
    expect(btns(m.root).map((b) => b.textContent)).toEqual([
      'a - Alpha',
      'b - Beta',
      'c - Count',
      'd - Help',
      'Cancel',
    ]);
    btns(m.root)[1]!.click();
    expect(run2).toHaveBeenCalled();
    expect(run1).not.toHaveBeenCalled();
  });

  test('yn prompt answers via buttons', () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { q: 'Really?' });
    const prompt: Prompt = { id: 'p1', kind: 'yn', key: 'q' };
    m.ui.update(view(), [], prompt);
    m.ui.update(view(), [], prompt);
    expect(btns(m.root).map((b) => b.textContent)).toEqual(['Yes', 'No']);
    btns(m.root)[0]!.click();
    expect(m.acts).toEqual([{ type: 'answer', promptId: 'p1', value: true }]);
    m.ui.update(view(), [], null);
    expect(btns(m.root)).toHaveLength(0);
  });

  test('a prompt asked again with the same id after its answer is shown again', () => {
    // wizard mode: "no" to "Die?", and the monsters kill her again in the same step
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { q: 'Die?' });
    const die: Prompt = { id: 'die', kind: 'yn', key: 'q' };
    m.ui.update(view(), [], die);
    btns(m.root)[1]!.click();
    expect(m.acts).toEqual([{ type: 'answer', promptId: 'die', value: false }]);
    expect(btns(m.root)).toHaveLength(0);
    m.ui.update(view(), [], die);
    expect(btns(m.root).map((b) => b.textContent)).toEqual(['Yes', 'No']);
    key('n', 'KeyN');
    expect(m.acts.at(-1)).toEqual({ type: 'answer', promptId: 'die', value: false });
    m.ui.update(view(), [], null);
    expect(btns(m.root)).toHaveLength(0);
  });

  test('a prompt whose sheet was closed for another comes back when the core sends it again', () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { q: 'Die?' });
    const die: Prompt = { id: 'die', kind: 'yn', key: 'q' };
    m.ui.update(view(), [], die);
    m.ui.showText('Help', [{ label: 'text', run: () => {} }]);
    expect(btns(m.root).map((b) => b.textContent)).not.toContain('Yes');
    // the core's answer to a stray action: the same prompt, nothing else
    m.ui.update(view(), [], die);
    expect(btns(m.root).map((b) => b.textContent)).toEqual(['Yes', 'No']);
  });

  test('a cancellable prompt has Cancel and Escape, which answer null', () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { q: 'Really?' });
    m.ui.update(view(), [], { id: 'p1', kind: 'yn', key: 'q', cancellable: true });
    expect(btns(m.root).map((b) => b.textContent)).toEqual(['Yes', 'No', 'Cancel']);
    btns(m.root)[2]!.click();
    expect(m.acts).toEqual([{ type: 'answer', promptId: 'p1', value: null }]);
    m.ui.update(view(), [], {
      id: 'p2',
      kind: 'menu',
      key: 'q',
      options: [{ value: 1, key: 'q' }],
      cancellable: true,
    });
    key('Escape', 'Escape');
    expect(m.acts.at(-1)).toEqual({ type: 'answer', promptId: 'p2', value: null });
  });

  test('a prompt that is not cancellable has no Cancel button', () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { q: 'Really?' });
    m.ui.update(view(), [], { id: 'p1', kind: 'yn', key: 'q' });
    key('Escape', 'Escape');
    expect(m.acts).toEqual([]);
    expect(btns(m.root)).toHaveLength(2);
  });

  test('menu prompt lists options', () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { q: 'Pick', o1: 'One' });
    m.ui.update(view(), [], {
      id: 'p2',
      kind: 'menu',
      key: 'q',
      options: [{ value: 7, key: 'o1' }],
    });
    btns(m.root)[0]!.click();
    expect(m.acts).toEqual([{ type: 'answer', promptId: 'p2', value: 7 }]);
  });

  test('destroy removes DOM, style and listeners', () => {
    const m = mk();
    m.ui.destroy();
    expect(m.root.childNodes).toHaveLength(0);
    expect(document.getElementById('nh-ui-style')).toBeNull();
    expect(m.renderer.destroyed).toBe(true);
    key('k', 'KeyK');
    expect(m.acts).toEqual([]);
  });
});

describe('status bar, tombstone, tap to act', () => {
  const st = (status: Record<string, string | number>): ViewUpdate => ({ ...view(), status });
  const lines = (root: Element) =>
    [...root.querySelectorAll('.nh-status-line')].map((e) => e.textContent);

  test('Str formatting', () => {
    const cases: [number, string][] = [
      [3, '3'],
      [18, '18'],
      [19, '18/01'],
      [68, '18/50'],
      [117, '18/99'],
      [118, '18/**'],
      [119, '19'],
      [125, '25'],
    ];
    for (const [n, s] of cases) expect(formatStr(n)).toBe(s);
  });

  test('status bar renders snapshot and delta', () => {
    const m = mk();
    ui = m.ui;
    m.ui.update(
      st({
        str: 68,
        dex: 14,
        con: 18,
        int: 7,
        wis: 9,
        cha: 7,
        dlvl: 1,
        hp: 16,
        hpmax: 16,
        ac: 6,
        xl: 1,
        xp: 0,
        turn: 123,
      }),
      [],
      null,
    );
    expect(lines(m.root)).toEqual([
      'St:18/50Dx:14Co:18In:7Wi:9Ch:7',
      'Dlvl:1HP:16(16)AC:6Xp:1/0T:123',
    ]);
    m.ui.update(st({ dlvl: 2, turn: 124 }), [], null);
    expect(lines(m.root)).toEqual(['Dlvl:2T:124']);
  });

  test('HP colors', () => {
    expect(hpLevel(16, 16)).toBe('ok');
    expect(hpLevel(10, 30)).toBe('ok');
    expect(hpLevel(9, 30)).toBe('warn');
    expect(hpLevel(5, 100)).toBe('crit');
    expect(hpLevel(2, 20)).toBe('crit');
    const m = mk();
    ui = m.ui;
    m.ui.update(st({ hp: 3, hpmax: 30 }), [], null);
    expect(m.root.querySelector('.nh-hp-crit')?.textContent).toBe('HP:3(30)');
  });

  // content's English for the end of the game (the ui tests cannot import content)
  const END_EN: Record<string, string> = {
    'end.killer.died': 'killed by {killer}',
    'end.killer.starving': 'died of {killer}',
    'end.ends.died': 'died',
    'end.ends.escaped': 'escaped',
    'end.ends.quit': 'quit',
    'end.goodbye': 'Goodbye {name} the {role}...',
    'end.died_in': 'You {ends} in {dungeon} on dungeon level {depth},',
    'end.escaped': 'You escaped from the dungeon,',
    'end.died_in_points':
      'You {ends} in {dungeon} on dungeon level {depth} with {points} point{ps},',
    'end.escaped_points': 'You escaped from the dungeon with {points} point{ps},',
    'end.gold_moves': 'and {gold} piece{gs} of gold, after {moves} move{ms}.',
    'end.level_hp': 'You were level {level} with a maximum of {hp} hit point{hs} when you {ends}.',
    'end.ask.inventory': 'Do you want your possessions identified?',
    'end.ask.attributes': 'Do you want to see your attributes?',
    'end.inventory': 'Your possessions:',
    'end.attributes': 'Final attributes:',
    'role.valkyrie': 'Valkyrie',
    'nh:main': 'The Dungeons of Doom',
    'nh:jackal': 'jackal',
    'killer.starvation': 'starvation',
    'killer.poly.stuck': 'killed while stuck in creature form',
    'killer.touching_artifact': 'touching {what}',
    'killer.handling': 'handling {what|an}',
    'nh:silver_saber': 'silver saber',
    'inv.a': 'a - a long sword',
    'enl.x': 'You are stunned.',
  };
  const LISTS: GameEvent[] = [
    { type: 'list', titleKey: 'disco.title', items: [{ key: 'enl.x' }] },
    {
      type: 'list',
      ask: 'end.ask.inventory',
      titleKey: 'end.inventory',
      items: [{ key: 'inv.a' }],
    },
    {
      type: 'list',
      ask: 'end.ask.attributes',
      titleKey: 'end.attributes',
      items: [{ key: 'enl.x' }],
    },
  ];
  const over = (more: Record<string, string | number> = {}): ViewUpdate =>
    st({
      dead: 'died',
      killer: '@nh:jackal',
      endHow: 'died',
      endTurn: 77,
      endDepth: 3,
      endLevel: 2,
      endDungeon: 'nh:main',
      role: 'role.valkyrie',
      gold: 12,
      hpmax: 16,
      turn: 77,
      ...more,
    });
  const mkEnd = (opts: Partial<UiOptions> = {}) => {
    const onNewGame = vi.fn();
    const m = mk({ opts: { onNewGame, ...opts } });
    ui = m.ui;
    m.ui.api.addMessages('en', END_EN);
    const title = () => m.root.querySelector('.nh-sheet-title')?.textContent;
    const texts = () => [...m.root.querySelectorAll('.nh-sheet-text')].map((e) => e.textContent);
    const rip = () => m.root.querySelector('.nh-rip')?.textContent ?? null;
    return { ...m, onNewGame, title, texts, rip };
  };

  test('end: plain lists, then each question; Yes shows the list; the stone after the last', () => {
    const m = mkEnd();
    m.ui.update(over(), LISTS, null);
    // a list without a question shows first, as before
    expect(m.title()).toBe('[disco.title]');
    (m.root.querySelector('.nh-cancel') as HTMLButtonElement).click();
    expect(m.title()).toBe('Do you want your possessions identified?');
    expect(btns(m.root).map((b) => b.textContent)).toEqual(['Yes', 'No', 'Quit']);
    expect(m.rip()).toBeNull();
    key('y');
    expect(m.title()).toBe('Your possessions:');
    expect(m.texts()).toEqual(['a - a long sword']);
    (m.root.querySelector('.nh-cancel') as HTMLButtonElement).click();
    expect(m.title()).toBe('Do you want to see your attributes?');
    key('n');
    const stone = m.rip() ?? '';
    for (const part of [
      'REST',
      'Valkyrie',
      '12 Au',
      'killed by a',
      'jackal',
      String(new Date().getFullYear()),
    ])
      expect(stone).toContain(part);
    expect(m.texts()).toEqual([
      'Goodbye Valkyrie the Valkyrie...',
      'You died in The Dungeons of Doom on dungeon level 3,',
      'and 12 pieces of gold, after 77 moves.',
      'You were level 2 with a maximum of 16 hit points when you died.',
    ]);
    // the stone stays: Escape and another game-over update do nothing
    key('Escape');
    m.ui.update(over(), [], null);
    expect(m.root.querySelectorAll('.nh-sheet').length).toBe(1);
    btns(m.root)[0]?.click();
    expect(m.onNewGame).toHaveBeenCalledOnce();
  });

  test.each([['q'], ['Escape']])('end: %s at a question skips every later one', (k) => {
    const m = mkEnd();
    m.ui.update(over(), LISTS.slice(1), null);
    key(k);
    expect(m.rip()).toContain('jackal');
    expect(m.title()).toBe('You died');
  });

  test('end: disclose all shows the asked lists without asking; none skips them', () => {
    const m = mkEnd();
    m.ui.configure({ disclose: 'all' });
    m.ui.update(over(), LISTS.slice(1), null);
    expect(m.title()).toBe('Your possessions:');
    key('Escape');
    expect(m.title()).toBe('Final attributes:');
    key('Escape');
    expect(m.rip()).toContain('jackal');
    m.ui.destroy();
    const n = mkEnd();
    n.ui.configure({ disclose: 'none' });
    n.ui.update(over(), LISTS, null);
    // a list without a question is not a disclosure: it still shows
    expect(n.title()).toBe('[disco.title]');
    key('Escape');
    expect(n.rip()).toContain('jackal');
  });

  test('end: no player name falls back to the role', () => {
    const m = mkEnd();
    m.ui.update(over(), [], null);
    expect(m.texts()[0]).toBe('Goodbye Valkyrie the Valkyrie...');
  });

  test("end: Enter answers Yes; the character's name goes on the stone and in Goodbye", () => {
    const m = mkEnd();
    m.ui.update(over({ name: 'Brunhilde', gold: 1, hpmax: 1, endTurn: 1 }), LISTS.slice(2), null);
    key('Enter');
    expect(m.title()).toBe('Final attributes:');
    key('Escape');
    expect(m.rip()).toContain('Brunhilde');
    expect(m.texts()).toEqual([
      'Goodbye Brunhilde the Valkyrie...',
      'You died in The Dungeons of Doom on dungeon level 3,',
      'and 1 piece of gold, after 1 move.',
      'You were level 2 with a maximum of 1 hit point when you died.',
    ]);
  });

  test('end: no questions without lists; starving words; a mod how falls back to killed by', () => {
    const m = mkEnd();
    m.ui.update(over({ endHow: 'starving', killer: '@killer.starvation' }), [], null);
    expect(m.rip()).toContain('died of');
    expect(m.rip()).toContain('starvation');
    m.ui.destroy();
    const n = mkEnd();
    n.ui.update(over({ endHow: 'mod:melted', killer: '=Izchak' }), [], null);
    expect(n.rip()).toContain('killed by');
    expect(n.rip()).toContain('Izchak');
  });

  test('end: a NO_KILLER_PREFIX killer is the whole text (topten.c formatkiller())', () => {
    const m = mkEnd();
    m.ui.update(over({ killer: '!@killer.poly.stuck' }), [], null);
    const rip = (m.rip() ?? '').replace(/[\s|]+/g, ' ');
    expect(rip).toContain('killed while stuck in creature form');
    expect(rip).not.toContain('killed by');
    m.ui.destroy();
  });

  test('end: a killer phrase with a param ("touching Stormbringer", "handling a silver saber")', () => {
    const m = mkEnd();
    m.ui.update(over({ killer: '@killer.touching_artifact|=Stormbringer' }), [], null);
    expect((m.rip() ?? '').replace(/[\s|]+/g, ' ')).toContain('killed by touching Stormbringer');
    m.ui.destroy();
    const m2 = mkEnd();
    m2.ui.update(over({ killer: '@killer.handling|@nh:silver_saber' }), [], null);
    expect((m2.rip() ?? '').replace(/[\s|]+/g, ' ')).toContain('killed by handling a silver saber');
    m2.ui.destroy();
  });

  test('end: the points clause once content scores the game; gold in containers counts', () => {
    const m = mkEnd();
    m.ui.update(over({ score: 1, endGold: 30 }), [], null);
    expect(m.rip()).toContain('30 Au');
    expect(m.texts().slice(1, 3)).toEqual([
      'You died in The Dungeons of Doom on dungeon level 3 with 1 point,',
      'and 30 pieces of gold, after 77 moves.',
    ]);
    m.ui.destroy();
    const n = mkEnd();
    n.ui.update(over({ dead: 'escaped', endHow: 'escaped', score: 312 }), [], null);
    expect(n.texts()[1]).toBe('You escaped from the dungeon with 312 points,');
  });

  test('end: escaping asks the questions but shows no stone', () => {
    const m = mkEnd();
    m.ui.update(
      over({ dead: 'escaped', endHow: 'escaped', killer: 'escaped' }),
      LISTS.slice(1),
      null,
    );
    key('n');
    key('n');
    expect(m.rip()).toBeNull();
    expect(m.title()).toBe('You escaped the dungeon.');
    expect(m.texts()).toEqual([
      'Goodbye Valkyrie the Valkyrie...',
      'You escaped from the dungeon,',
      'and 12 pieces of gold, after 77 moves.',
      'You were level 2 with a maximum of 16 hit points when you escaped.',
    ]);
    key('Enter');
    expect(m.onNewGame).toHaveBeenCalledOnce();
  });

  test('end: quitting asks the questions, then "You quit." with no stone', () => {
    const onGameOver = vi.fn();
    const m = mkEnd({ onGameOver });
    m.ui.update(over({ dead: 'quit', endHow: 'quit', killer: 'quit' }), LISTS.slice(1), null);
    expect(m.title()).toBe('Do you want your possessions identified?');
    key('q');
    expect(m.rip()).toBeNull();
    expect(m.title()).toBe('You quit.');
    expect(m.texts()[1]).toBe('You quit in The Dungeons of Doom on dungeon level 3,');
    expect(onGameOver).toHaveBeenCalledWith(
      expect.objectContaining({ how: 'quit', death: 'quit' }),
    );
  });

  test('end: the summary goes to onGameOver once; High scores shows a sheet and comes back', () => {
    const onGameOver = vi.fn();
    const run = vi.fn((back: () => void) => {
      m.ui.showText(
        'High scores',
        [
          { label: 'Name', lead: ' No Points', aside: 'Hp [max]', run: () => {}, text: true },
          {
            label: 'Val died.',
            lead: '  1    12',
            aside: ' -  [16]',
            run: () => {},
            text: true,
            standout: true,
          },
        ],
        back,
      );
    });
    const m = mkEnd({
      onGameOver,
      endEntries: () => [{ labelKey: 'app.scores', run }],
    });
    m.ui.api.addMessages('en', { 'app.scores': 'High scores' });
    m.ui.update(
      over({
        name: 'Brunhilde',
        score: 12,
        plcode: 'Val-Hum-Fem-Neu',
        maxDepth: 4,
        hp: -3,
        endGold: 30,
      }),
      LISTS.slice(2),
      null,
    );
    expect(onGameOver).not.toHaveBeenCalled(); // not before the questions are answered
    key('q');
    expect(onGameOver).toHaveBeenCalledOnce();
    expect(onGameOver.mock.calls[0]?.[0]).toEqual({
      how: 'died',
      points: 12,
      name: 'Brunhilde',
      plcode: 'Val-Hum-Fem-Neu',
      death: 'killed by a jackal',
      dungeon: 'The Dungeons of Doom',
      deathLev: 3,
      maxLvl: 4,
      hp: -3,
      maxHp: 16,
      turns: 77,
      gold: 30,
    });
    expect(btns(m.root).map((b) => b.textContent)).toEqual(['a - High scores', 'b - New game']);
    btns(m.root)[0]?.click();
    expect(m.title()).toBe('High scores');
    const row = m.root.querySelector('.nh-standout');
    expect(row?.querySelector('.nh-row-lead')?.textContent).toBe('  1    12');
    expect(row?.querySelector('.nh-row-main')?.textContent).toBe('Val died.');
    expect(row?.querySelector('.nh-row-aside')?.textContent).toBe(' -  [16]');
    (m.root.querySelector('.nh-cancel') as HTMLButtonElement).click();
    // back on the end sheet, without recording the game again
    expect(m.rip()).toContain('Brunhilde');
    expect(onGameOver).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledOnce();
  });

  test('end: escaping and quitting record their own words, no score without content scoring', () => {
    const onGameOver = vi.fn();
    const m = mkEnd({ onGameOver });
    m.ui.api.addMessages('en', { 'end.ends.quit': 'quit' });
    m.ui.update(over({ dead: 'escaped', endHow: 'escaped', killer: 'escaped' }), [], null);
    expect(onGameOver.mock.calls[0]?.[0]).toMatchObject({
      how: 'escaped',
      death: 'escaped',
      points: null,
      plcode: null,
      maxLvl: null,
    });
    m.ui.destroy();
    const n = mkEnd({ onGameOver });
    n.ui.api.addMessages('en', { 'end.ends.quit': 'quit' });
    n.ui.update(over({ dead: 'quit', endHow: 'quit', killer: '' }), [], null);
    expect(onGameOver.mock.calls[1]?.[0]).toMatchObject({ how: 'quit', death: 'quit' });
  });

  test('tap on a distant cell: one offer acts, none describes', async () => {
    const m = mk();
    ui = m.ui;
    m.ui.update(view(5, 5), [], null);
    m.renderer.cell = { x: 20, y: 5 };
    m.state.offers = [offer('e', 'Travel')];
    tap(m.root.querySelector('.nh-map') as Element);
    await flush();
    expect(m.acts).toEqual([{ type: 'move', dir: 'e' }]);
    expect(m.state.describeCalls).toEqual([]);
    m.state.offers = [];
    tap(m.root.querySelector('.nh-map') as Element);
    await flush();
    expect(m.state.describeCalls).toEqual([{ x: 20, y: 5 }]);
  });
});

const item = (
  id: number,
  letter: string,
  cls: ViewItem['cls'],
  name: string,
  eq = false,
): ViewItem => ({
  id,
  letter,
  g: `nh:${name.replace('wielded_', '')}`,
  cls,
  name: { key: `obj.${name}` },
  equipped: eq ? (cls === 'weapon' ? 'weapon' : 'body') : null,
});
const invView = (inventory: ViewItem[]): ViewUpdate =>
  ({
    kind: 'full',
    levelId: 'l',
    width: 1,
    height: 1,
    legend: { 'nh:dagger': { ch: ')', fg: '#0ff' } },
    cells: [],
    entities: [],
    player: { id: 1, x: 5, y: 5 },
    turn: 1,
    status: {},
    inventory,
  }) as unknown as ViewUpdate;
// Names come from content's doname: no article, with the equipped suffix included.
const msgs = {
  'obj.dagger': 'dagger',
  'obj.ration': 'food ration',
  'obj.mail': 'mail',
  'obj.wielded_dagger': 'dagger (weapon in hand)',
};

describe('inventory, pickers, multi-select, list', () => {
  test('inventory sheet: grouped, suffixes, live update, tap -> actionsFor item -> act', async () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', msgs);
    const asked: unknown[] = [];
    m.game.query.actionsFor = (t) => {
      asked.push(t);
      return Promise.resolve([
        {
          action: { type: 'mod', action: 'nh:drop', params: { item: 1 } } as PlayerAction,
          labelKey: 'Drop',
          source: 't',
        },
      ]);
    };
    m.ui.update(
      invView([item(2, 'b', 'food', 'ration'), item(1, 'a', 'weapon', 'wielded_dagger', true)]),
      [],
      null,
    );
    (m.root.querySelector('.nh-inventory-btn') as HTMLElement).click();
    expect(m.root.querySelector('.nh-sheet-title')?.textContent).toBe('Inventory');
    expect([...m.root.querySelectorAll('.nh-sheet-heading')].map((e) => e.textContent)).toEqual([
      'Weapons',
      'Comestibles',
    ]);
    expect(btns(m.root).map((b) => b.textContent)).toEqual([
      ') a - a dagger (weapon in hand)',
      'b - a food ration',
      'Close',
    ]);
    m.ui.update(
      { ...(invView([item(1, 'a', 'weapon', 'dagger')]) as object), kind: 'delta' } as ViewUpdate,
      [],
      null,
    );
    expect(btns(m.root).map((b) => b.textContent)).toEqual([') a - a dagger', 'Close']);
    btns(m.root)[0]!.click();
    await flush();
    expect(asked).toEqual([{ kind: 'item', id: 1 }]);
    btns(m.root)[0]!.click();
    expect(m.acts).toEqual([{ type: 'mod', action: 'nh:drop', params: { item: 1 } }]);
    expect(btns(m.root)).toHaveLength(0);
  });

  test('empty inventory and escape; keyboard binding via ui command', () => {
    const mod: ClientMod = {
      id: 'k',
      version: '1',
      register: (api) => api.bindKey('i', { type: 'ui', id: 'inventory' }),
    };
    const m = mk({ mods: [defaultKeymap, mod] });
    ui = m.ui;
    m.ui.update(invView([]), [], null);
    key('i');
    expect(m.root.querySelector('.nh-sheet-text')?.textContent).toBe('Not carrying anything.');
    key('Escape');
    expect(btns(m.root)).toHaveLength(0);
  });

  test('pick:<action> filters items by offer; none logs a message; self:<action>', async () => {
    const mod: ClientMod = {
      id: 'k',
      version: '1',
      register: (api) => {
        api.bindKey('d', { type: 'ui', id: 'pick:nh:drop' });
        api.bindKey(',', { type: 'ui', id: 'self:nh:pickup' });
      },
    };
    const m = mk({ mods: [defaultKeymap, mod] });
    ui = m.ui;
    m.ui.api.addMessages('en', msgs);
    const drop = (id: number): ActionOffer => ({
      action: { type: 'mod', action: 'nh:drop', params: { item: id } } as PlayerAction,
      labelKey: 'D',
      source: 't',
    });
    m.game.query.actionsFor = (t) =>
      Promise.resolve(
        t.kind === 'self'
          ? [
              {
                action: { type: 'mod', action: 'nh:pickup' } as PlayerAction,
                labelKey: 'P',
                source: 't',
              },
            ]
          : 'id' in t && t.id === 2
            ? [drop(2)]
            : [
                {
                  action: { type: 'mod', action: 'nh:wield' } as PlayerAction,
                  labelKey: 'W',
                  source: 't',
                },
              ],
      );
    m.ui.update(
      invView([item(1, 'a', 'weapon', 'dagger'), item(2, 'b', 'food', 'ration')]),
      [],
      null,
    );
    key('d');
    await flush();
    expect(m.root.querySelector('.nh-sheet-title')?.textContent).toBe('What do you want to drop?');
    expect(btns(m.root).map((b) => b.textContent)).toEqual(['b - a food ration', 'Cancel']);
    btns(m.root)[0]!.click();
    expect(m.acts).toEqual([{ type: 'mod', action: 'nh:drop', params: { item: 2 } }]);
    m.ui.update(invView([item(1, 'a', 'weapon', 'dagger')]), [], null);
    key('d');
    await flush();
    expect(btns(m.root)).toHaveLength(0);
    expect(logText(m.root).at(-1)).toBe("You don't have anything to drop.");
    key(',');
    await flush();
    expect(m.acts.at(-1)).toEqual({ type: 'mod', action: 'nh:pickup' });
  });

  test('menus pick by letter: inventory letters for items, a-z for the rest, y/n for yn', async () => {
    const mod: ClientMod = {
      id: 'k',
      version: '1',
      register: (api) => api.bindKey('r', { type: 'ui', id: 'pick:nh:read' }),
    };
    const m = mk({ mods: [defaultKeymap, mod] });
    ui = m.ui;
    m.ui.api.addMessages('en', msgs);
    const read = (item: number): ActionOffer => ({
      action: { type: 'mod', action: 'nh:read', args: { item } } as PlayerAction,
      labelKey: 'R',
      source: 't',
    });
    m.game.query.actionsFor = (t) =>
      Promise.resolve(t.kind === 'item' && 'id' in t && t.id === 5 ? [read(5)] : []);
    m.ui.update(
      invView([item(1, 'a', 'weapon', 'dagger'), item(5, 'e', 'food', 'ration')]),
      [],
      null,
    );
    key('r');
    await flush();
    key('e', 'KeyE');
    expect(m.acts).toEqual([{ type: 'mod', action: 'nh:read', args: { item: 5 } }]);
    // auto letters in the self menu
    m.game.query.actionsFor = () =>
      Promise.resolve([
        { action: { type: 'wait' }, labelKey: 'W', source: 't' },
        { action: { type: 'search' }, labelKey: 'S', source: 't' },
      ]);
    (m.root.querySelector('.nh-actions-btn') as HTMLElement).click();
    await flush();
    key('b', 'KeyB');
    expect(m.acts.at(-1)).toEqual({ type: 'search' });
    // yn prompts take y and n
    m.ui.update(view(), [], { id: 'q', kind: 'yn', key: 'Q' });
    key('n', 'KeyN');
    expect(m.acts.at(-1)).toEqual({ type: 'answer', promptId: 'q', value: false });
  });

  test('pick:<action> lists matching floor offers first (eat the corpse here)', async () => {
    const mod: ClientMod = {
      id: 'k',
      version: '1',
      register: (api) => api.bindKey('e', { type: 'ui', id: 'pick:nh:eat' }),
    };
    const m = mk({ mods: [defaultKeymap, mod] });
    ui = m.ui;
    m.ui.api.addMessages('en', {
      ...msgs,
      'here.eat': 'Eat the {item} here',
      'nh:corpse': '{mon} corpse',
      'nh:jackal': 'jackal',
      'ui.pick.nh:eat': 'What do you want to eat?',
    });
    const eat = (item: number, labelKey: string, params?: ActionOffer['params']): ActionOffer => ({
      action: { type: 'mod', action: 'nh:eat', args: { item } } as PlayerAction,
      labelKey,
      ...(params ? { params } : {}),
      source: 't',
    });
    m.game.query.actionsFor = (t) =>
      Promise.resolve(
        t.kind === 'self'
          ? [eat(9, 'here.eat', { item: { key: 'nh:corpse', params: { mon: '@nh:jackal' } } })]
          : 'id' in t && t.id === 2
            ? [eat(2, 'E')]
            : [],
      );
    m.ui.update(
      invView([item(1, 'a', 'weapon', 'dagger'), item(2, 'b', 'food', 'ration')]),
      [],
      null,
    );
    key('e');
    await flush();
    expect(btns(m.root).map((b) => b.textContent)).toEqual([
      'a - Eat the jackal corpse here',
      'b - a food ration',
      'Cancel',
    ]);
    btns(m.root)[0]!.click();
    expect(m.acts).toEqual([{ type: 'mod', action: 'nh:eat', args: { item: 9 } }]);
  });

  const multi: Prompt = {
    id: 'p1',
    kind: 'menu',
    key: 'prompt.pickup',
    multi: true,
    options: [
      { value: 11, key: 'obj.dagger', glyph: 'nh:dagger' },
      { value: 12, key: 'obj.ration' },
      { value: 13, key: 'obj.mail' },
    ],
  };
  const rows = (root: Element) => [...root.querySelectorAll('.nh-check')] as HTMLElement[];

  test('a client glyph override waits while the level has a symbol set (m21 Q3)', () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { ...msgs, 'prompt.pickup': 'Pick up what?' });
    m.ui.api.setGlyph('nh:dagger', { ch: 'D', fg: '#fff' });
    const glyph = () => rows(m.root)[0]!.querySelector('.nh-glyph')?.textContent;
    m.ui.update(invView([]), [], multi);
    expect(glyph()).toBe('D');
    const rogue = {
      ...invView([]),
      legend: { 'nh:dagger': { ch: ')', fg: '#aaaaaa' } },
      symset: 'nh:rogue-symset',
    } as ViewUpdate;
    m.ui.update(rogue, [], { ...multi, id: 'p2' });
    expect(glyph()).toBe(')');
    m.ui.update(invView([]), [], { ...multi, id: 'p3' });
    expect(glyph()).toBe('D');
  });

  test('multi prompt: toggles, confirm answers array; cancel answers []', () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { ...msgs, 'prompt.pickup': 'Pick up what?' });
    m.ui.update(invView([]), [], multi);
    expect(rows(m.root)).toHaveLength(3);
    expect(rows(m.root)[0]!.querySelector('.nh-glyph')?.textContent).toBe(')');
    rows(m.root)[0]!.click();
    rows(m.root)[2]!.click();
    expect(rows(m.root).map((r) => r.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'true',
    ]);
    (m.root.querySelector('.nh-confirm') as HTMLElement).click();
    expect(m.acts).toEqual([{ type: 'answer', promptId: 'p1', value: [11, 13] }]);
    m.ui.update(invView([]), [], null);
    m.ui.update(invView([]), [], { ...multi, id: 'p2' });
    (m.root.querySelector('.nh-sheet .nh-cancel') as HTMLElement).click();
    expect(m.acts.at(-1)).toEqual({ type: 'answer', promptId: 'p2', value: [] });
  });

  test('multi prompt keyboard: letters and space toggle, enter confirms, escape cancels', () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { ...msgs, 'prompt.pickup': 'Pick up what?' });
    m.ui.update(invView([]), [], multi);
    key('b');
    key('ArrowUp');
    key(' ');
    key('Enter');
    expect(m.acts).toEqual([{ type: 'answer', promptId: 'p1', value: [11, 12] }]);
    m.ui.update(invView([]), [], { ...multi, id: 'p3' });
    key('Escape');
    expect(m.acts.at(-1)).toEqual({ type: 'answer', promptId: 'p3', value: [] });
  });

  test('list event shows a closable sheet', () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { 'disc.title': 'Discoveries', ...msgs });
    m.ui.update(
      invView([]),
      [
        {
          type: 'list',
          titleKey: 'disc.title',
          items: [{ key: 'obj.dagger' }, { key: 'obj.mail' }],
        },
      ],
      null,
    );
    expect(m.root.querySelector('.nh-sheet-title')?.textContent).toBe('Discoveries');
    expect([...m.root.querySelectorAll('.nh-sheet-text')].map((e) => e.textContent)).toEqual([
      'dagger',
      'mail',
    ]);
    btns(m.root)[0]!.click();
    expect(btns(m.root)).toHaveLength(0);
  });

  test('several list events show one sheet after another; a prompt with them comes last', () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', {
      t1: 'First',
      t2: 'Second',
      a: 'A',
      b: 'B',
      q: 'Really?',
      ...msgs,
    });
    const title = () => m.root.querySelector('.nh-sheet-title')?.textContent;
    const lists: GameEvent[] = [
      { type: 'list', titleKey: 't1', items: [{ key: 'a' }] },
      { type: 'list', titleKey: 't2', items: [{ key: 'b' }] },
    ];
    m.ui.update(invView([]), lists, null);
    expect(title()).toBe('First');
    expect(m.root.querySelectorAll('.nh-sheet')).toHaveLength(1);
    btns(m.root)[0]!.click();
    expect(title()).toBe('Second');
    key('Escape');
    expect(btns(m.root)).toHaveLength(0);

    // a list and a prompt in one update (the leader's text, then wizard mode's "adjust?")
    const prompt: Prompt = { id: 'p1', kind: 'yn', key: 'q' };
    m.ui.update(invView([]), [lists[0]!], prompt);
    expect(title()).toBe('First');
    btns(m.root)[0]!.click();
    expect(btns(m.root).map((b) => b.textContent)).toEqual(['Yes', 'No']);
    btns(m.root)[0]!.click();
    expect(m.acts).toEqual([{ type: 'answer', promptId: 'p1', value: true }]);
  });

  test('look text includes the top object and a count of the rest', async () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', { ...msgs, 'nh:floor': 'floor' });
    m.ui.update(view(), [], null);
    m.renderer.cell = { x: 6, y: 5 };
    m.state.desc = {
      terrain: 'nh:floor',
      remembered: true,
      trap: null,
      visible: true,
      entities: [],
      objects: [
        { id: 1, def: 'nh:dagger', name: { key: 'obj.dagger' } },
        { id: 2, def: 'nh:ration', name: { key: 'obj.ration' } },
        { id: 3, def: 'nh:mail', name: { key: 'obj.mail' } },
      ],
    };
    (m.root.querySelector('.nh-look-btn') as HTMLElement).click();
    tap(m.root.querySelector('.nh-map')!);
    await flush();
    expect(logText(m.root).at(-1)).toBe('You see: floor, a dagger, and 2 more objects.');
  });

  test("look text uses a creature's far-look name when core gives one (m32)", async () => {
    const m = mk();
    ui = m.ui;
    m.ui.api.addMessages('en', {
      ...msgs,
      'nh:floor': 'floor',
      'nh:kitten': 'kitten',
      'nh:newt': 'newt',
      'look.tame': 'tame {mon}',
    });
    m.ui.update(view(), [], null);
    m.renderer.cell = { x: 6, y: 5 };
    m.state.desc = {
      terrain: 'nh:floor',
      remembered: true,
      trap: null,
      visible: true,
      entities: [
        { id: 2, def: 'nh:kitten', name: { key: 'look.tame', params: { mon: '@nh:kitten' } } },
        { id: 3, def: 'nh:newt' },
      ],
      objects: [],
    };
    (m.root.querySelector('.nh-look-btn') as HTMLElement).click();
    tap(m.root.querySelector('.nh-map')!);
    await flush();
    expect(logText(m.root).at(-1)).toBe('You see: tame kitten, newt, floor.');
  });
});

describe('run prefixes', () => {
  const prefixes = {
    rush: (dir: Dir): PlayerAction => ({
      type: 'mod',
      action: 'x:run',
      args: { dir, mode: 'rush' },
    }),
    run: (dir: Dir): PlayerAction => ({ type: 'mod', action: 'x:run', args: { dir, mode: 'run' } }),
  };
  const gestures = { prefixes };
  const runMod: ClientMod = {
    id: 'test-run',
    version: '1',
    register(api) {
      api.bindKey('g', { type: 'ui', id: 'prefix:rush' });
      api.bindKey('G', { type: 'ui', id: 'prefix:run' });
      api.bindKey('Shift+ArrowUp', { type: 'action', action: prefixes.rush('n') });
      api.bindKey('Shift+ArrowRight', { type: 'action', action: prefixes.rush('e') });
      api.bindKey('L', { type: 'action', action: prefixes.run('e') });
    },
  };

  test('Shift+arrow and Shift+letter run; Shift+arrows still chord into a diagonal', () => {
    vi.useFakeTimers();
    try {
      const m = mk({ mods: [defaultKeymap, runMod], opts: gestures });
      ui = m.ui;
      key('L', 'KeyL', { shiftKey: true });
      key('ArrowUp', 'ArrowUp', { shiftKey: true });
      vi.advanceTimersByTime(200);
      keyUp('ArrowUp');
      key('ArrowUp', 'ArrowUp', { shiftKey: true });
      key('ArrowRight', 'ArrowRight', { shiftKey: true });
      vi.advanceTimersByTime(200);
      keyUp('ArrowUp');
      keyUp('ArrowRight');
      key('ArrowUp', 'ArrowUp'); // without Shift it is still a plain move
      vi.advanceTimersByTime(200);
      expect(m.acts).toEqual([
        prefixes.run('e'),
        prefixes.rush('n'),
        prefixes.rush('ne'),
        { type: 'move', dir: 'n' },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  test('g and G prefixes run in the next direction key', () => {
    const m = mk({ mods: [defaultKeymap, runMod], opts: gestures });
    ui = m.ui;
    vi.useFakeTimers();
    key('g', 'KeyG');
    key('l', 'KeyL');
    key('G', 'KeyG', { shiftKey: true });
    key('ArrowUp', 'ArrowUp');
    vi.advanceTimersByTime(200); // a lone arrow waits out the chord window
    vi.useRealTimers();
    expect(m.acts).toEqual([
      { type: 'mod', action: 'x:run', args: { dir: 'e', mode: 'rush' } },
      { type: 'mod', action: 'x:run', args: { dir: 'n', mode: 'run' } },
    ]);
  });

  test('a prefix is cancelled by Escape or a non-direction key', () => {
    const m = mk({ mods: [defaultKeymap, runMod], opts: gestures });
    ui = m.ui;
    key('g', 'KeyG');
    key('Escape', 'Escape');
    key('l', 'KeyL');
    key('g', 'KeyG');
    key('Shift', 'ShiftLeft', { shiftKey: true }); // a modifier alone keeps it armed
    key('k', 'KeyK');
    expect(m.acts).toEqual([
      { type: 'move', dir: 'e' },
      { type: 'mod', action: 'x:run', args: { dir: 'n', mode: 'rush' } },
    ]);
  });

  test('g + two arrows within the chord window runs diagonally; G too', () => {
    vi.useFakeTimers();
    try {
      const m = mk({ mods: [defaultKeymap, runMod], opts: gestures });
      ui = m.ui;
      key('g', 'KeyG');
      key('ArrowUp', 'ArrowUp');
      key('ArrowLeft', 'ArrowLeft');
      keyUp('ArrowUp');
      keyUp('ArrowLeft');
      vi.advanceTimersByTime(200);
      expect(m.acts).toEqual([prefixes.rush('nw')]);
      key('G', 'KeyG', { shiftKey: true });
      key('ArrowDown', 'ArrowDown');
      key('ArrowRight', 'ArrowRight');
      keyUp('ArrowDown');
      keyUp('ArrowRight');
      vi.advanceTimersByTime(200);
      expect(m.acts).toEqual([prefixes.rush('nw'), prefixes.run('se')]);
      // the prefix is spent: the next arrow is a plain move
      key('ArrowUp', 'ArrowUp');
      keyUp('ArrowUp');
      vi.advanceTimersByTime(200);
      expect(m.acts[2]).toEqual({ type: 'move', dir: 'n' });
    } finally {
      vi.useRealTimers();
    }
  });

  test('g + Shift+arrow pairs and g + hjklyubn still run', () => {
    vi.useFakeTimers();
    try {
      const m = mk({ mods: [defaultKeymap, runMod], opts: gestures });
      ui = m.ui;
      key('g', 'KeyG');
      key('ArrowUp', 'ArrowUp', { shiftKey: true });
      key('ArrowRight', 'ArrowRight', { shiftKey: true });
      vi.advanceTimersByTime(200);
      expect(m.acts).toEqual([prefixes.rush('ne')]);
      key('g', 'KeyG');
      key('y', 'KeyY');
      expect(m.acts[1]).toEqual(prefixes.rush('nw'));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('multi-turn actions in the UI', () => {
  const CONT: PlayerAction = { type: 'continue' };
  const travelOffer: ActionOffer = {
    action: { type: 'mod', action: 'x:travel', args: { x: 20, y: 5 } },
    labelKey: 'Travel',
    source: 't',
  };
  const setup = (opts: Partial<UiOptions> = {}) => {
    vi.useFakeTimers();
    const m = mk({ opts });
    ui = m.ui;
    m.ui.update(view(5, 5), [], null);
    m.renderer.cell = { x: 20, y: 5 };
    m.state.offers = [travelOffer];
    return m;
  };
  afterEach(() => vi.useRealTimers());
  const mapOf = (m: { root: Element }) => m.root.querySelector('.nh-map') as Element;

  test('continue is sent after the step delay while continuing', () => {
    const m = setup();
    m.ui.update(view(), [], null, true);
    vi.advanceTimersByTime(DEFAULT_STEP_DELAY_MS - 1);
    expect(m.acts).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(m.acts).toEqual([CONT]);
    // the next view keeps it going; one that is not continuing stops it
    m.ui.update(view(), [], null, true);
    vi.advanceTimersByTime(DEFAULT_STEP_DELAY_MS);
    expect(m.acts).toEqual([CONT, CONT]);
    m.ui.update(view(), [], null, false);
    vi.advanceTimersByTime(1000);
    expect(m.acts).toHaveLength(2);
  });

  test('stepDelayMs configures the delay', () => {
    const m = setup({ stepDelayMs: 200 });
    m.ui.update(view(), [], null, true);
    vi.advanceTimersByTime(199);
    expect(m.acts).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(m.acts).toEqual([CONT]);
  });

  test("configure changes the step delay live, not a flight's", () => {
    const m = setup();
    m.ui.configure({ stepDelayMs: 300 });
    m.ui.update(view(), [], null, true);
    vi.advanceTimersByTime(299);
    expect(m.acts).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(m.acts).toEqual([CONT]);
    m.ui.configure({ stepDelayMs: 0 });
    m.ui.update(view(), [], null, true);
    vi.advanceTimersByTime(0);
    expect(m.acts).toEqual([CONT, CONT]);
  });

  test('a key cancels and is swallowed; nothing continues afterwards', () => {
    const m = setup();
    m.ui.update(view(), [], null, true);
    vi.advanceTimersByTime(30);
    key('k', 'KeyK');
    vi.advanceTimersByTime(1000);
    expect(m.acts).toEqual([]);
    key('k', 'KeyK'); // the next key is a normal move
    expect(m.acts).toEqual([{ type: 'move', dir: 'n' }]);
  });

  test('both arrows of a diagonal pressed to cancel are swallowed', () => {
    const m = setup();
    m.ui.update(view(), [], null, true);
    key('ArrowUp', 'ArrowUp');
    key('ArrowLeft', 'ArrowLeft');
    vi.advanceTimersByTime(1000);
    expect(m.acts).toEqual([]);
  });

  test('a bare Shift does not cancel', () => {
    const m = setup();
    m.ui.update(view(), [], null, true);
    key('Shift', 'ShiftLeft', { shiftKey: true });
    vi.advanceTimersByTime(DEFAULT_STEP_DELAY_MS);
    expect(m.acts).toEqual([CONT]);
  });

  test('a tap on the map cancels and is swallowed', async () => {
    const m = setup();
    m.ui.update(view(), [], null, true);
    m.state.offers = [travelOffer];
    tap(mapOf(m));
    await vi.advanceTimersByTimeAsync(1000);
    expect(m.acts).toEqual([]);
    tap(mapOf(m));
    await vi.advanceTimersByTimeAsync(10);
    expect(m.acts).toEqual([travelOffer.action]);
  });

  test('a bar button cancels and is swallowed', () => {
    const m = setup();
    m.ui.update(view(), [], null, true);
    (m.root.querySelector('.nh-bar button') as HTMLButtonElement).click();
    vi.advanceTimersByTime(1000);
    expect(m.acts).toEqual([]);
    expect(m.root.querySelector('.nh-sheet')).toBeNull();
    (m.root.querySelector('.nh-bar button') as HTMLButtonElement).click();
    expect(m.root.querySelector('.nh-sheet')).not.toBeNull();
  });

  test('cancelling while a continue is in flight ignores the view it brings', () => {
    const m = setup();
    m.ui.update(view(), [], null, true);
    vi.advanceTimersByTime(DEFAULT_STEP_DELAY_MS);
    expect(m.acts).toEqual([CONT]);
    key('k', 'KeyK'); // swallowed: cancels
    m.ui.update(view(), [], null, true); // the in-flight continue's view
    vi.advanceTimersByTime(1000);
    expect(m.acts).toEqual([CONT]);
    // a later travel animates again
    m.ui.update(view(), [], null, true);
    vi.advanceTimersByTime(DEFAULT_STEP_DELAY_MS);
    expect(m.acts).toEqual([CONT, CONT]);
  });

  test('a prompt stops continuing', () => {
    const m = setup();
    const prompt: Prompt = { id: 'p', kind: 'yn', key: 'q' };
    m.ui.update(view(), [], prompt, true);
    vi.advanceTimersByTime(1000);
    expect(m.acts).toEqual([]);
  });

  test('game over stops continuing', () => {
    const m = setup();
    m.ui.update({ ...view(), status: { dead: 'died' } }, [], null, true);
    vi.advanceTimersByTime(1000);
    expect(m.acts).toEqual([]);
  });

  test('destroy cancels the pending continue', () => {
    const m = setup();
    m.ui.update(view(), [], null, true);
    m.ui.destroy();
    vi.advanceTimersByTime(1000);
    expect(m.acts).toEqual([]);
  });
});

describe('look cursor (keyboard getpos)', () => {
  class CursorFake extends FakeRenderer {
    cursors: (Pos | null)[] = [];
    setCursor(p: Pos | null) {
      this.cursors.push(p && { ...p });
    }
  }
  const W = 12;
  const H = 8;
  const full = (over: Partial<Extract<ViewUpdate, { kind: 'full' }>> = {}): ViewUpdate => {
    const cells = Array.from({ length: W * H }, () => ({ g: 'nh:floor', v: true }) as const);
    return {
      kind: 'full',
      levelId: 'l1',
      width: W,
      height: H,
      legend: { 'nh:floor': { ch: '.', fg: '#fff' }, 'nh:down': { ch: '>', fg: '#fff' } },
      cells: cells.map((c) => ({ ...c })),
      entities: [{ id: 1, g: 'nh:hero', x: 5, y: 5 }],
      player: { id: 1, x: 5, y: 5 },
      turn: 1,
      status: {},
      inventory: [],
      ...over,
    };
  };
  const mkLook = (mods: ClientMod[] = [defaultKeymap]) => {
    const root = document.createElement('div');
    document.body.append(root);
    const renderer = new CursorFake();
    const g = fakeGame();
    const u = createUi({ root, renderer, game: g.game, mods, chordWindowMs: 0 });
    ui = u;
    return { root, renderer, ui: u, ...g };
  };
  const look = (m: { root: Element }) =>
    (m.root.querySelector('.nh-look-btn') as HTMLElement).click();

  test('starts on the hero; vi keys move, a capital moves 8 and stops at the edge; . picks', async () => {
    // vi layout: capitals are bound to runs (the app's runKeys); any direction command will do
    const run: ClientMod = {
      id: 'run',
      version: '1',
      register: (api) =>
        api.bindKey('L', {
          type: 'action',
          action: { type: 'mod', action: 'x:run', args: { dir: 'e' } },
        }),
    };
    const m = mkLook([defaultKeymap, run]);
    m.ui.update(full(), [], null);
    look(m);
    expect(m.renderer.cursors.at(-1)).toEqual({ x: 5, y: 5 });
    expect(logText(m.root).at(-1)).toBe('Pick a monster, object or location.');
    key('l', 'KeyL');
    key('k', 'KeyK');
    expect(m.renderer.cursors.at(-1)).toEqual({ x: 6, y: 4 });
    key('L', 'KeyL', { shiftKey: true });
    expect(m.renderer.cursors.at(-1)).toEqual({ x: W - 1, y: 4 });
    key('.', 'Period');
    await flush();
    expect(m.state.describeCalls).toEqual([{ x: W - 1, y: 4 }]);
    expect(m.acts).toEqual([]); // no move, no wait
    expect(m.renderer.cursors.at(-1)).toBeNull();
    // look mode is over: l moves the hero again
    key('l', 'KeyL');
    expect(m.acts).toEqual([{ type: 'move', dir: 'e' }]);
  });

  test('arrows and the number pad move it; Escape cancels without describing', async () => {
    const m = mkLook();
    m.ui.update(full(), [], null);
    look(m);
    key('ArrowDown', 'ArrowDown');
    key('7', 'Numpad7');
    expect(m.renderer.cursors.at(-1)).toEqual({ x: 4, y: 5 });
    key('Escape', 'Escape');
    await flush();
    expect(m.state.describeCalls).toEqual([]);
    expect(m.renderer.cursors.at(-1)).toBeNull();
    expect(m.root.querySelector('.nh-look-btn')!.getAttribute('aria-pressed')).toBe('false');
  });

  test('m/M cycle monsters nearest first, @ returns, o skips the configured objects', async () => {
    const v = full({
      entities: [
        { id: 1, g: 'nh:hero', x: 5, y: 5 },
        { id: 2, g: 'nh:newt', x: 9, y: 5 },
        { id: 3, g: 'nh:jackal', x: 6, y: 6 },
      ],
    });
    if (v.kind !== 'full') throw new Error();
    v.cells[2 * W + 2]!.o = 'nh:dagger';
    v.cells[5 * W + 4]!.o = 'nh:boulder';
    const root = document.createElement('div');
    document.body.append(root);
    const renderer = new CursorFake();
    const g = fakeGame();
    ui = createUi({
      root,
      renderer,
      game: g.game,
      mods: [defaultKeymap],
      lookSkipObjects: ['nh:boulder'],
    });
    ui.update(v, [], null);
    look({ root });
    key('m', 'KeyM');
    expect(renderer.cursors.at(-1)).toEqual({ x: 6, y: 6 });
    key('m', 'KeyM');
    expect(renderer.cursors.at(-1)).toEqual({ x: 9, y: 5 });
    key('m', 'KeyM'); // wraps to the hero
    expect(renderer.cursors.at(-1)).toEqual({ x: 5, y: 5 });
    key('M', 'KeyM', { shiftKey: true });
    expect(renderer.cursors.at(-1)).toEqual({ x: 9, y: 5 });
    key('@', 'Digit2', { shiftKey: true });
    expect(renderer.cursors.at(-1)).toEqual({ x: 5, y: 5 });
    key('o', 'KeyO');
    expect(renderer.cursors.at(-1)).toEqual({ x: 2, y: 2 });
    key(';', 'Semicolon');
    await flush();
    expect(g.state.describeCalls).toEqual([{ x: 2, y: 2 }]);
  });

  test('> jumps to the down stairs; a missing feature says so', () => {
    const v = full();
    if (v.kind !== 'full') throw new Error();
    v.cells[1 * W + 3]!.g = 'nh:down';
    const m = mkLook();
    m.ui.update(v, [], null);
    look(m);
    key('>', 'Period', { shiftKey: true });
    expect(m.renderer.cursors.at(-1)).toEqual({ x: 3, y: 1 });
    key('<', 'Comma', { shiftKey: true });
    expect(m.renderer.cursors.at(-1)).toEqual({ x: 3, y: 1 });
    expect(logText(m.root).at(-1)).toBe("Can't find dungeon feature '<'.");
  });

  describe('a position prompt', () => {
    class HiliteFake extends CursorFake {
      hilites: (readonly Pos[] | null)[] = [];
      setHighlights(c: readonly Pos[] | null) {
        this.hilites.push(c);
      }
    }
    const posPrompt: Prompt = {
      id: 'tele-where',
      kind: 'position',
      key: 'ui.look.pick',
      start: { x: 2, y: 3 },
      valid: [
        { x: 8, y: 1 },
        { x: 6, y: 5 },
      ],
    };
    const mkPos = () => {
      const root = document.createElement('div');
      document.body.append(root);
      const renderer = new HiliteFake();
      const g = fakeGame();
      const u = createUi({ root, renderer, game: g.game, mods: [defaultKeymap], chordWindowMs: 0 });
      ui = u;
      u.update(full(), [], posPrompt);
      return { root, renderer, ui: u, ...g };
    };
    const bars = (root: Element) => ({
      main: root.querySelector('.nh-bar:not(.nh-pos-bar)') as HTMLElement,
      pos: root.querySelector('.nh-pos-bar') as HTMLElement,
    });

    test('shows its question, the cursor on its start, the valid cells and Pick/Cancel', () => {
      const m = mkPos();
      expect(logText(m.root).at(-1)).toBe('Pick a monster, object or location.');
      expect(m.renderer.cursors.at(-1)).toEqual({ x: 2, y: 3 });
      expect(m.renderer.hilites.at(-1)).toEqual(posPrompt.valid);
      expect(bars(m.root).main.hidden).toBe(true);
      expect(bars(m.root).pos.hidden).toBe(false);
      expect(m.root.querySelector('.nh-modal')).toBeNull();
    });

    test('keys move it as in Look, z/Z jump between the valid cells, . answers the cell', () => {
      const m = mkPos();
      key('z', 'KeyZ'); // nearest valid cell to the hero (5,5) first
      expect(m.renderer.cursors.at(-1)).toEqual({ x: 6, y: 5 });
      key('z', 'KeyZ');
      expect(m.renderer.cursors.at(-1)).toEqual({ x: 8, y: 1 });
      key('l', 'KeyL');
      expect(m.acts).toEqual([]);
      key('.', 'Period');
      expect(m.acts).toEqual([{ type: 'answer', promptId: 'tele-where', value: { x: 9, y: 1 } }]);
      expect(m.renderer.cursors.at(-1)).toBeNull();
      expect(m.renderer.hilites.at(-1)).toBeNull();
      expect(bars(m.root).main.hidden).toBe(false);
      expect(bars(m.root).pos.hidden).toBe(true);
      // the cursor is gone: keys act again once the prompt is over
      m.ui.update(view(9, 1), [], null);
      key('h', 'KeyH');
      expect(m.acts.at(-1)).toEqual({ type: 'move', dir: 'w' });
    });

    test('a tap moves the cursor; a second tap on the same cell picks', () => {
      const m = mkPos();
      const map = m.root.querySelector('.nh-map')!;
      m.renderer.cell = { x: 2, y: 3 }; // the cursor's start: one tap only arms it
      tap(map);
      expect(m.acts).toEqual([]);
      m.renderer.cell = { x: 10, y: 6 };
      tap(map);
      expect(m.renderer.cursors.at(-1)).toEqual({ x: 10, y: 6 });
      expect(m.acts).toEqual([]);
      m.renderer.cell = { x: 9, y: 6 };
      tap(map);
      expect(m.acts).toEqual([]);
      tap(map);
      expect(m.acts).toEqual([{ type: 'answer', promptId: 'tele-where', value: { x: 9, y: 6 } }]);
    });

    test('the Pick button answers the cursor, Cancel and Escape answer null', () => {
      let m = mkPos();
      (m.root.querySelector('.nh-pos-pick') as HTMLElement).click();
      expect(m.acts).toEqual([{ type: 'answer', promptId: 'tele-where', value: { x: 2, y: 3 } }]);
      ui?.destroy();
      m = mkPos();
      (m.root.querySelector('.nh-pos-cancel') as HTMLElement).click();
      expect(m.acts).toEqual([{ type: 'answer', promptId: 'tele-where', value: null }]);
      ui?.destroy();
      m = mkPos();
      key('Escape', 'Escape');
      expect(m.acts).toEqual([{ type: 'answer', promptId: 'tele-where', value: null }]);
    });

    test('asked again with the same id after an answer (C\'s "Sorry..."), it is shown again', () => {
      const m = mkPos();
      (m.root.querySelector('.nh-pos-pick') as HTMLElement).click();
      expect(bars(m.root).pos.hidden).toBe(true);
      m.ui.update(view(), [], posPrompt);
      expect(bars(m.root).pos.hidden).toBe(false);
      expect(m.renderer.cursors.at(-1)).toEqual({ x: 2, y: 3 });
      key('Escape', 'Escape');
      expect(m.acts.at(-1)).toEqual({ type: 'answer', promptId: 'tele-where', value: null });
    });

    test('without a start the cursor is on the hero; the Look button is ignored', () => {
      const root = document.createElement('div');
      document.body.append(root);
      const renderer = new HiliteFake();
      const g = fakeGame();
      ui = createUi({ root, renderer, game: g.game, mods: [defaultKeymap] });
      ui.update(full(), [], { id: 'p', kind: 'position', key: 'ui.look.pick' });
      expect(renderer.cursors.at(-1)).toEqual({ x: 5, y: 5 });
      expect(renderer.hilites.at(-1)).toBeNull();
      look({ root });
      expect(renderer.cursors.at(-1)).toEqual({ x: 5, y: 5 });
      expect(root.querySelector('.nh-look-btn')!.getAttribute('aria-pressed')).toBe('false');
    });
  });

  test('a tap still picks directly while the cursor is up', async () => {
    const m = mkLook();
    m.ui.update(full(), [], null);
    look(m);
    key('h', 'KeyH');
    m.renderer.cell = { x: 1, y: 1 };
    tap(m.root.querySelector('.nh-map')!);
    await flush();
    expect(m.state.describeCalls).toEqual([{ x: 1, y: 1 }]);
    expect(m.renderer.cursors.at(-1)).toBeNull();
  });
});

describe('command counts (m33)', () => {
  const statusTexts = (root: Element) =>
    [...root.querySelectorAll('.nh-status-line')].map((e) => e.textContent);
  const input = (root: Element) => root.querySelector('.nh-text-input') as HTMLInputElement;

  test('vi keys: digits then a command send it counted; "Count: 20" shows meanwhile', () => {
    const m = mk({ mods: [movementKeys('vi')] });
    ui = m.ui;
    m.ui.update(view(), [], null);
    key('2', 'Digit2');
    key('0', 'Digit0');
    expect(statusTexts(m.root)).toContain('Count: 20');
    key('s', 'KeyS');
    expect(m.acts).toEqual([{ type: 'count', n: 20, action: { type: 'search' } }]);
    expect(statusTexts(m.root)).not.toContain('Count: 20');
    // Backspace takes a digit back, Escape drops the count
    key('3', 'Digit3');
    key('5', 'Digit5');
    key('Backspace', 'Backspace');
    key('l', 'KeyL');
    expect(m.acts.at(-1)).toEqual({ type: 'count', n: 3, action: { type: 'move', dir: 'e' } });
    key('7', 'Digit7');
    key('Escape', 'Escape');
    key('s', 'KeyS');
    expect(m.acts.at(-1)).toEqual({ type: 'search' });
    // a count of 1 is no count
    key('1', 'Digit1');
    key('s', 'KeyS');
    expect(m.acts.at(-1)).toEqual({ type: 'search' });
  });

  test('number pad: n then digits (which move otherwise) count the next command', () => {
    const m = mk({ mods: [movementKeys('numpad')] });
    ui = m.ui;
    m.ui.update(view(), [], null);
    key('n', 'KeyN');
    key('1', 'Digit1');
    key('2', 'Digit2');
    key('s', 'KeyS');
    expect(m.acts).toEqual([{ type: 'count', n: 12, action: { type: 'search' } }]);
    key('8', 'Digit8'); // a plain digit moves again
    expect(m.acts.at(-1)).toEqual({ type: 'move', dir: 'n' });
  });

  test('Menu > Count asks a number; the next action is counted, answers are not', async () => {
    const m = mk({ mods: [movementKeys('numpad')] });
    ui = m.ui;
    m.ui.update(view(), [], null);
    (m.root.querySelector('.nh-menu-btn') as HTMLElement).click();
    btns(m.root)
      .find((b) => b.textContent?.endsWith('Count'))!
      .click();
    expect(input(m.root).inputMode).toBe('numeric');
    input(m.root).value = '40';
    input(m.root).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flush();
    expect(statusTexts(m.root)).toContain('Count: 40');
    m.ui.update(view(), [], { id: 'q', kind: 'yn', key: 'q' });
    btns(m.root)[0]!.click();
    expect(m.acts.at(-1)?.type).toBe('answer');
    key('s', 'KeyS');
    expect(m.acts.at(-1)).toEqual({ type: 'count', n: 40, action: { type: 'search' } });
  });
});

describe('#terrain (m33)', () => {
  class LayerFake extends FakeRenderer {
    layers: (readonly string[] | null)[] = [];
    setHiddenLayers(l: readonly string[] | null) {
      this.layers.push(l);
    }
  }
  const mkTerrain = () => {
    const root = document.createElement('div');
    document.body.append(root);
    const renderer = new LayerFake();
    const g = fakeGame();
    const u = createUi({ root, renderer, game: g.game, mods: [movementKeys('vi')] });
    ui = u;
    return { root, renderer, ui: u, ...g };
  };
  const openTerrain = (root: Element) => {
    (root.querySelector('.nh-menu-btn') as HTMLElement).click();
    btns(root)
      .find((b) => b.textContent?.endsWith('Terrain'))!
      .click();
  };

  test("Menu > Terrain offers C's three views; one hides its layers until a key", () => {
    const m = mkTerrain();
    m.ui.update(view(), [], null);
    openTerrain(m.root);
    expect(btns(m.root).map((b) => b.textContent)).toEqual([
      'a - known map without monsters, objects, and traps',
      'b - known map without monsters and objects',
      'c - known map without monsters',
      'Cancel',
    ]);
    btns(m.root)[1]!.click();
    expect(m.renderer.layers.at(-1)).toEqual(['entities', 'm', 'o']);
    expect(logText(m.root).at(-1)).toBe('Showing known terrain and traps only...');
    // the key only puts the map back: no move is sent
    key('l', 'KeyL');
    expect(m.renderer.layers.at(-1)).toBeNull();
    expect(m.acts).toEqual([]);
    key('l', 'KeyL');
    expect(m.acts).toEqual([{ type: 'move', dir: 'e' }]);
  });

  test('a tap puts the map back; the bare view hides traps, objects and clouds too', () => {
    const m = mkTerrain();
    m.ui.update(view(), [], null);
    openTerrain(m.root);
    btns(m.root)[0]!.click();
    expect(m.renderer.layers.at(-1)).toEqual(['entities', 'm', 'o', 't', 'r']);
    expect(logText(m.root).at(-1)).toBe('Showing known terrain only...');
    tap(m.root.querySelector('.nh-map')!);
    expect(m.renderer.layers.at(-1)).toBeNull();
    expect(m.acts).toEqual([]);
  });

  test('confused, stunned or hallucinating: "You are too disoriented for this."', () => {
    const m = mkTerrain();
    m.ui.update({ ...view(), status: { conf: 1 } }, [], null);
    openTerrain(m.root);
    btns(m.root)[2]!.click();
    expect(logText(m.root).at(-1)).toBe('You are too disoriented for this.');
    expect(m.renderer.layers).toEqual([]);
  });
});
