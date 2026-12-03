import type { BonesFile, CharacterChoices, ClientMod, PlayerAction } from '@nh/core';
import { messagesEn } from '@nh/content';
import { createAsciiRenderer } from '@nh/render-ascii';
import { DEFAULT_STEP_DELAY_MS, createUi, movementKeys, translate } from '@nh/ui';
import { bonesMessage, idbBonesStore, loadBonesPool } from './bones';
import { chooseCharacter, prefsFromWords, type CharacterPrefs } from './character';
import {
  extendedCommands,
  keyHelpEn,
  loadLayout,
  lookOptions,
  numpadKeys,
  runPrefixes,
  runKeys,
  saveLayout,
  vanillaKeys,
  wizardKeys,
} from './keys';
import { WIZARD, bootPlan, modsForSave, newGameMods, savedSeed } from './mods';
import {
  DEFAULT_RUNMODE,
  characterWords,
  loadOptions,
  openOptions,
  runmodeDelay,
  saveOptions,
  setGamePref,
  withGamePrefs,
  type ClientOptions,
} from './options';
import { parseParams } from './params';
import { createRemote, type Remote } from './remote';
import { addScore, isoDate, loadScores, scoreRows, type ScoreResult } from './scores';
import { clearSave, loadSave, writeSave } from './storage';
import { openTitle } from './title';
import pkg from '../package.json';

const AUTOSAVE_EVERY = 25;

const randomSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
const params = parseParams(location.search, randomSeed);

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const remote: Remote = createRemote({
  postMessage: (m) => worker.postMessage(m),
  addEventListener: (t, fn) => worker.addEventListener(t, fn),
});

let size = { w: params.width, h: params.height };
let started = false;
let acts = 0;
let dead = false;
let loading = false;
/** The game mods of the current game include the wizard mod: show the status-line marker. */
let wizard = false;
let wizardKeysBound = false;
/** The current game's seed, for its score entry. */
let seed: number | null = null;
/** The last finished game's place on the score list. */
let lastScore: ScoreResult | null = null;
/** The game mod ids last named to the worker (the game in progress, or the next one). */
let gameMods: string[] = [];

/** m31: the device's bones files; every read and write goes through one queue, in order. */
const bonesStore = idbBonesStore();
let bonesWork: Promise<unknown> = Promise.resolve();
const bonesQueue = <T>(fn: () => Promise<T>): Promise<T> => {
  const p = bonesWork.then(fn);
  bonesWork = p.catch(() => undefined);
  return p;
};
/** The pool for a game of `mods`; none with the `bones` option off. */
const bonesPool = (mods: readonly string[]): Promise<BonesFile[]> =>
  options.bones === false ? Promise.resolve([]) : bonesQueue(() => loadBonesPool(bonesStore, mods));

/** Names the game mods for the next new game or load (from the URL or the save, never state). */
function useMods(ids: string[]): void {
  wizard = ids.includes(WIZARD);
  gameMods = [...ids];
  // Wizard keys (^f, ^w, ...) once a wizard game starts; they shadow browser shortcuts.
  if (wizard && !wizardKeysBound) {
    wizardKeysBound = true;
    wizardKeys.register(ui.api);
  }
  remote.setMods(ids);
}

/** The game mods' English text, for the character menus (the UI's catalog is its own). */
const modText = (key: string): string => translate({ en: messagesEn }, 'en', key);

/** The character the device options fix, with the URL's on top (C: rc file, then command line). */
const characterPrefs = (cs: CharacterChoices): CharacterPrefs => ({
  ...prefsFromWords(cs, modText, characterWords(options)),
  ...prefsFromWords(cs, modText, params.character),
});

/**
 * A new game: the character menus ("Shall I pick ...?"), then the game. Quitting the menus
 * opens the title. `gameSeed` is the URL's seed (boot); otherwise a random one.
 */
function startNew(wizardMode = params.wizard, gameSeed?: number): void {
  dead = false;
  loading = false;
  acts = 0;
  // no game until the character is chosen: nothing to autosave
  started = false;
  lastScore = null;
  const mods = newGameMods(wizardMode);
  useMods(mods);
  // the player's name (C's plname): the device's; "wizard" in wizard mode, as set_playmode()
  const name = wizardMode ? 'wizard' : options.name;
  void remote
    .choices()
    .then((cs) =>
      chooseCharacter(
        {
          showText: (title, entries, onClose) => ui.showText(title, entries, onClose),
          t: modText,
          rn2: (n) => Math.floor(Math.random() * n),
          name,
        },
        cs,
        characterPrefs(cs),
      ),
    )
    .then(
      (character) => {
        if (character === null) {
          showTitle();
          return;
        }
        void bonesPool(mods).then((pool) => {
          started = true;
          seed = gameSeed ?? randomSeed();
          remote.newGame(
            seed,
            size.w,
            size.h,
            name !== undefined ? { ...character, name } : character,
            pool,
            options.game,
          );
        });
      },
      (e: unknown) => ui.notify('ui.error', { message: String(e) }),
    );
}

/** Loads a save with the mods it was made with (and the device's bones files for them). */
function loadText(text: string, mods: string[] = modsForSave(text, params.wizard)): void {
  void bonesPool(mods).then((pool) => {
    loading = true;
    started = true;
    dead = false;
    seed = savedSeed(text);
    useMods(mods);
    remote.load(text, pool);
  });
}

// Count acts so we can autosave without blocking the UI.
const rawAct = remote.act.bind(remote);
remote.act = (action: PlayerAction) => {
  rawAct(action);
  if (++acts % AUTOSAVE_EVERY === 0) void saveNow();
};

async function saveNow(): Promise<boolean> {
  if (!started || dead) return false;
  try {
    await writeSave(await remote.save());
    return true;
  } catch {
    return false;
  }
}

const storage = ((): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
})();
/** Number pad by default (k kicks); vi keys (hjkl move) as a remembered setting. */
const layout = loadLayout(storage);
/** The device's options (name, run speed, disclosure). */
let options: ClientOptions = loadOptions(storage);

/** Hands the options the UI applies live to it. */
function applyOptions(): void {
  ui.configure({
    stepDelayMs: runmodeDelay(options.runmode ?? DEFAULT_RUNMODE, DEFAULT_STEP_DELAY_MS),
    disclose: options.disclose ?? 'ask',
  });
}

function showOptions(back?: () => void): void {
  // the character rows need the roles and races: one worker round trip
  void remote.choices().then(
    (choices) => openOptionsWith(back, { choices, t: modText }),
    () => openOptionsWith(back),
  );
}

/** Stores the device options and applies them. */
function setOptions(o: ClientOptions): void {
  options = o;
  saveOptions(storage, o);
  applyOptions();
}

/**
 * m33: the game options sheet. In a game: the running game's options; each change is sent as an
 * `option` action and becomes the preference. At the title: the preferences for the next game.
 */
function showGameOptions(back: () => void): void {
  const fail = (e: unknown): void => {
    ui.notify('ui.error', { message: String(e) });
    back();
  };
  if (started && !dead) {
    remote.query.options().then(
      (views) =>
        ui.showOptions({
          title: 'Game options',
          options: views,
          newGame: false,
          set: (id, value) => {
            remote.act({ type: 'option', id, value });
            const view = views.find((v) => v.id === id);
            if (view) setOptions(setGamePref(options, view, value));
          },
          onClose: back,
        }),
      fail,
    );
    return;
  }
  remote.choices().then((cs) => {
    const views = withGamePrefs(cs.options, options.game);
    ui.showOptions({
      title: 'Game options (new games)',
      options: views,
      newGame: true,
      set: (id, value) => {
        const view = views.find((v) => v.id === id);
        if (view) setOptions(setGamePref(options, view, value));
      },
      onClose: back,
    });
  }, fail);
}

function openOptionsWith(
  back?: () => void,
  character?: { choices: CharacterChoices; t(key: string): string },
): void {
  openOptions(
    {
      ...(character ? { character } : {}),
      showText: (title, entries, onClose) => ui.showText(title, entries, onClose),
      askText: (title, initial, max) => ui.askText(title, initial, max),
      get: () => options,
      set: setOptions,
      gameOptions: showGameOptions,
      layout,
      switchLayout: () => {
        // Keys are bound at start-up: save, remember the choice and reload.
        saveLayout(storage, layout === 'numpad' ? 'vi' : 'numpad');
        void saveNow().then(() => location.reload());
      },
      resetZoom: () => ui.resetZoom(),
    },
    back,
  );
}

/** The high-score list: the last game's place on it, if it has just ended. */
function showScores(own: ScoreResult | null, back?: () => void): void {
  ui.showText('High scores', scoreRows(loadScores(storage), own), back);
}

/** The title screen: Play (asking the name the first time), Wizard mode, High scores, Help, Options. */
function showTitle(): void {
  // no game in play: nothing to autosave until Play or Load
  started = false;
  openTitle({
    showText: (title, entries, onClose) => ui.showText(title, entries, onClose),
    askText: (title, initial, max) => ui.askText(title, initial, max),
    getOptions: () => options,
    setOptions,
    play: (wizardMode) => startNew(wizardMode),
    scores: (back) => showScores(null, back),
    help: (back) => ui.showHelp(back),
    options: (back) => showOptions(back),
  });
}

/**
 * Menu > New game. During a game it goes through #quit ("Really quit without saving?", the end
 * sequence, then New game on the end sheet opens the title); with no game in play, the title.
 */
function newGameFromMenu(): void {
  const title = (): void => void clearSave().then(showTitle);
  if (!started || dead) {
    title();
    return;
  }
  remote.query.actionsFor({ kind: 'self' }).then((offers) => {
    const quit = offers.find((o) => o.action.type === 'mod' && o.action.action === 'nh:quit');
    if (quit) remote.act(quit.action);
    else title();
  }, title);
}

const appMenuMod: ClientMod = {
  id: 'app',
  version: '0.1.0',
  register(api) {
    api.addMenuItem({
      id: 'app.new',
      labelKey: 'ui.newgame',
      run: newGameFromMenu,
    });
    api.addMenuItem({
      id: 'app.save',
      labelKey: 'ui.save',
      run: () => {
        void saveNow().then((ok) => {
          if (ok) ui.notify('ui.saved');
        });
      },
    });
    api.addMenuItem({
      id: 'app.load',
      labelKey: 'ui.load',
      run: () => {
        void loadSave().then((text) => {
          if (text === null) ui.notify('ui.nosave');
          else {
            loadText(text);
          }
        });
      },
    });
    api.addMenuItem({
      id: 'app.scores',
      labelKey: 'app.scores',
      run: () => showScores(null),
    });
    api.addMenuItem({ id: 'app.options', labelKey: 'app.options', run: showOptions });
    // ref: src/cmd.c `O` doset()
    api.bindKey('O', { type: 'ui', id: 'app.options' });
  },
};

const root = document.getElementById('app');
if (!root) throw new Error('missing #app');

const ui = createUi({
  root,
  renderer: createAsciiRenderer(),
  game: remote,
  mods: [
    movementKeys(layout),
    vanillaKeys,
    ...(layout === 'numpad' ? [numpadKeys] : []),
    runKeys(layout),
    appMenuMod,
    extendedCommands(remote),
  ],
  ...runPrefixes,
  ...lookOptions,
  onNewGame: () => void clearSave().then(showTitle),
  // ref: src/end.c really_done(): `if (!wizard) topten()`
  onGameOver: (s) => {
    const entry = {
      ...s,
      points: s.points ?? 0,
      date: isoDate(new Date()),
      seed,
      version: pkg.version,
    };
    lastScore = { entry, rank: wizard ? null : addScore(storage, entry), wizard };
  },
  endEntries: () => [{ labelKey: 'app.scores', run: (back) => showScores(lastScore, back) }],
});
applyOptions();
ui.api.addMessages('en', messagesEn);
ui.api.addMessages('en', keyHelpEn);
ui.api.addMessages('en', {
  'app.options': 'Options',
  'app.scores': 'High scores',
  'ui.status.wizard': 'Wizard',
});

remote.onView((m) => {
  if (loading) {
    loading = false;
    ui.notify('ui.loaded');
  }
  if (m.view.status['dead'] !== undefined && !dead) {
    // NetHack deletes the save on death; stop autosaving.
    dead = true;
    void clearSave();
  }
  if (m.view.kind === 'full') size = { w: m.view.width, h: m.view.height };
  // The wizard marker is a status word from the app's own mod list, not from the game state.
  const view = wizard ? { ...m.view, status: { ...m.view.status, wizard: 1 } } : m.view;
  ui.update(view, m.events, m.prompt, m.continuing);
});
// m31: the files a death made are kept (the `bones` option on); the ones a game used are deleted.
remote.onBones((m) => {
  const mods = [...gameMods];
  const keep = options.bones !== false;
  void bonesQueue(() => bonesMessage(bonesStore, mods, m, keep));
});
remote.onError((e) => {
  if (loading) {
    // The save could not be restored (e.g. an older save version).
    ui.notify('ui.save_incompatible');
    void clearSave().then(() => startNew());
    return;
  }
  ui.notify('ui.error', { message: e });
});

const flush = (): void => void saveNow();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush();
});
addEventListener('pagehide', flush);

async function boot(): Promise<void> {
  const stored = params.forceNew || params.explicit ? null : await loadSave();
  const plan = bootPlan(params, stored);
  // `started` is set by the game's start (loadText, startNew), once the worker has one
  if (plan.kind === 'title') {
    showTitle();
    return;
  }
  if (plan.kind === 'load') {
    loadText(plan.save, plan.mods);
    return;
  }
  if (params.forceNew) await clearSave();
  startNew(plan.mods.includes(WIZARD), params.seed);
}

void boot();

(window as unknown as { nethack: unknown }).nethack = {
  hash: () => remote.hash(),
  save: () => remote.save(),
  remote,
};
