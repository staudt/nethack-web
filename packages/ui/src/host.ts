import type {
  ActionOffer,
  ClientApi,
  ClientMod,
  Description,
  Dir,
  GameEvent,
  Glyph,
  MenuItem,
  Params,
  PlayerAction,
  Pos,
  Prompt,
  Renderer,
  Target,
  AsyncCoreQuery,
  UiCommand,
  ViewCell,
  ViewEntity,
  ViewItem,
  ViewUpdate,
} from '@nh/core';
import { ARROW_CODES, DEFAULT_CHORD_MS, createChord, dirOf } from './chord';
import { attachKeyUp, attachKeys, attachPinch, attachTap } from './input';
import { COMPASS_EXTRA_KEYS, openCompass, openTextPrompt } from './compass';
import { createGetpos, getposInput, type Getpos, type GetposInput } from './getpos';
import { clampCell, pinchCell } from './pinch';
import {
  DEFAULT_LOCALE,
  hasMessage,
  mergeMessages,
  translate,
  uiMessagesEn,
  type Catalogs,
} from './i18n';
import { buildLayout } from './layout';
import { Keymap } from './keymap';
import { classKey, groupInventory } from './inventory';
import { openChecklist, openMenu, type MenuEntry, type OpenMenu } from './menu';
import { createMessageLog } from './messageLog';
import { injectStyles } from './styles';
import { statusLines } from './status';
import { playEnd, type Disclose, type EndEntry, type EndSummary } from './gameover';
import { openHelp } from './help';
import { openOptionsSheet, type OptionsSheetSpec } from './options';
import { TERRAIN_VIEWS, hasLayers, terrainDisoriented, type TerrainView } from './terrain';

/**
 * Delay before the UI sends `continue` for the next move of a travel, run or meal, so the hero is
 * seen walking. A little faster than NetHack's runmode "walk" delay.
 */
export const DEFAULT_STEP_DELAY_MS = 60;

/**
 * What a renderer may offer for zoom (the ASCII renderer does); the UI feature-detects it so
 * other renderers need not implement it.
 */
export interface ZoomableRenderer {
  setFit(on: boolean): void;
  setZoom(cellCssPx: number): void;
  resetZoom(): void;
  getCell(): number;
}
const isZoomable = (r: object): r is ZoomableRenderer =>
  typeof (r as Partial<ZoomableRenderer>).setFit === 'function' &&
  typeof (r as Partial<ZoomableRenderer>).setZoom === 'function' &&
  typeof (r as Partial<ZoomableRenderer>).getCell === 'function';

/**
 * What a renderer may offer to draw a thrown object in flight or a ray: glyphs (a legend id or a
 * literal glyph) over map cells, drawn in order and replacing the previous ones; `[]` removes
 * them. Feature-detected like {@link ZoomableRenderer}.
 */
export interface FlashRenderer {
  flash(cells: readonly { pos: Pos; g: string | Glyph }[]): void;
}

/** ref: src/display.c zapdir_to_glyph(): S_vbeam, S_hbeam, S_lslant or S_rslant */
const beamChar = (dx: number, dy: number): string =>
  dx === 0 ? '|' : dy === 0 ? '-' : dx === dy ? '\\' : '/';
/**
 * The explosion box at offset (dx, dy) from the centre. ref: src/explode.c explosion[][],
 * defsym.h S_expl_tl .. S_expl_br (`/-\\`, `| |`, `\\-/`)
 */
const explosionChar = (dx: number, dy: number): string =>
  dy === 0 ? (dx === 0 ? ' ' : '|') : dx === 0 ? '-' : dx < 0 === dy < 0 ? '/' : '\\';
const isFlashable = (r: object): r is FlashRenderer =>
  typeof (r as Partial<FlashRenderer>).flash === 'function';

/**
 * What a renderer may offer to show the position cursor (NetHack's getpos() cursor) and keep it
 * in view; null removes it and the camera follows the hero again. Feature-detected like
 * {@link ZoomableRenderer}.
 */
export interface CursorRenderer {
  setCursor(pos: Pos | null): void;
}
const hasCursor = (r: object): r is CursorRenderer =>
  typeof (r as Partial<CursorRenderer>).setCursor === 'function';

/**
 * What a renderer may offer to mark a position prompt's valid cells (NetHack's
 * getpos_hilitefunc); null removes the marks. Feature-detected like {@link CursorRenderer}.
 */
export interface HighlightRenderer {
  setHighlights(cells: readonly Pos[] | null): void;
}
const hasHighlights = (r: object): r is HighlightRenderer =>
  typeof (r as Partial<HighlightRenderer>).setHighlights === 'function';

/** localStorage key of the per-device zoom: `fit`, or the cell width in CSS px. */
export const ZOOM_STORAGE_KEY = 'nh.zoom';

export interface GameClient {
  act(action: PlayerAction): void;
  query: AsyncCoreQuery;
}

export interface UiOptions {
  root: HTMLElement;
  renderer: Renderer;
  game: GameClient;
  mods: ClientMod[];
  locale?: string;
  /** Window for chording two arrow keys into a diagonal; 0 disables. Default 100. */
  chordWindowMs?: number;
  /**
   * Delay between the moves of a multi-turn action, and between the frames of a flying object.
   * Default {@link DEFAULT_STEP_DELAY_MS}. {@link Ui.configure} changes only the moves' delay.
   */
  stepDelayMs?: number;
  /** Called by the tombstone's New game button; falls back to the menu item with id 'new'. */
  onNewGame?: () => void;
  /**
   * Direction prefixes such as NetHack's `g` and `G`. A key bound to the ui command
   * `prefix:<name>` arms the prefix; the next direction key then performs `prefixes[name](dir)`.
   */
  prefixes?: Record<string, (dir: Dir) => PlayerAction>;
  /** Object ids the look cursor's `o`/`O` skip (NetHack skips boulders and rocks). */
  lookSkipObjects?: readonly string[];
  /** The finished game, once per game over (the app records the score). */
  onGameOver?: (s: EndSummary) => void;
  /** Extra buttons on the end sheet ("High scores"); `back` shows the end sheet again. */
  endEntries?: () => EndEntry[];
}

type ListEvent = Extract<GameEvent, { type: 'list' }>;

export interface Ui {
  /**
   * `continuing`: a multi-turn action is in progress. The UI sends `continue` after the step
   * delay until it ends; any input meanwhile cancels it and is swallowed.
   */
  update(view: ViewUpdate, events: GameEvent[], prompt: Prompt | null, continuing?: boolean): void;
  notify(key: string, params?: Params): void;
  /**
   * A sheet of rows (the app's score list and options): text rows, and buttons that close it
   * and run; Close runs `onClose`.
   */
  showText(title: string, entries: MenuEntry[], onClose?: () => void): void;
  /**
   * A text input sheet starting at `initial` (works with a phone's on-screen keyboard): the
   * trimmed text, at most `maxLength` characters, or null on Cancel.
   */
  askText(title: string, initial: string, maxLength: number): Promise<string | null>;
  /**
   * m33: the game options sheet (any mod's options, from `CoreQuery.options()` or
   * `CharacterChoices.options`): each change goes to `spec.set`; Close runs `spec.onClose`.
   */
  showOptions(spec: OptionsSheetSpec): void;
  /** Device options, applied at once: the run speed's step delay, what the end discloses. */
  configure(o: { stepDelayMs?: number; disclose?: Disclose }): void;
  /** Back to the normal zoom (not fitted, not pinched), remembered. */
  resetZoom(): void;
  /** The help menu (as `?` and Menu > Help); closing it runs `onClose` (the app's title). */
  showHelp(onClose?: () => void): void;
  readonly api: ClientApi;
  destroy(): void;
}

/** m33: the largest command count (core's MAX_COUNT, C's get_count() limit). */
const MAX_CMD_COUNT = 32767;
/** Actions a count never wraps (core refuses them). */
const UNCOUNTED: ReadonlySet<string> = new Set(['count', 'option', 'answer', 'continue']);

export function createUi(opts: UiOptions): Ui {
  const { root, renderer } = opts;
  /**
   * m33: the command count being typed (digits with vi keys, `n` then digits with the number
   * pad, or Menu > Count); the next action is sent as `{ type: 'count' }` (C's multi).
   * ref: src/cmd.c parse() get_count()
   */
  let cmdCount: number | null = null;
  /** The `n` prefix armed the count: digits add to it even where they move. */
  let countArmed = false;
  let showCount = (): void => {};
  const setCount = (n: number | null): void => {
    cmdCount = n === null ? null : Math.min(n, MAX_CMD_COUNT);
    if (n === null) countArmed = false;
    showCount();
  };
  const game: GameClient = {
    query: opts.game.query,
    act(a) {
      if (cmdCount === null || UNCOUNTED.has(a.type)) {
        opts.game.act(a);
        return;
      }
      const n = cmdCount;
      setCount(null);
      // a count of 0 or 1 is no count (C: multi is the count less one)
      opts.game.act(n > 1 ? { type: 'count', n, action: a } : a);
    },
  };
  const locale = opts.locale ?? DEFAULT_LOCALE;
  const doc = root.ownerDocument;
  const catalogs: Catalogs = { [DEFAULT_LOCALE]: { ...uiMessagesEn } };
  const keymap = new Keymap();
  const eventHandlers: ((e: GameEvent) => void)[] = [];
  const menuItems: MenuItem[] = [];
  const glyphOverrides = new Map<string, Glyph>();
  let legend: Record<string, Glyph> = {};
  // the level's symbol set (ViewSnapshot.symset): client glyph overrides wait while one is in force
  let symset: string | undefined;
  let inventory: ViewItem[] = [];
  let invOpen = false;
  const glyphOf = (id: string): Glyph | undefined =>
    (symset === undefined ? glyphOverrides.get(id) : undefined) ?? legend[id];
  const t = (key: string, params?: Params): string => translate(catalogs, locale, key, params);

  const style = injectStyles(doc);
  const log = createMessageLog(doc);
  const layout = buildLayout(root, log.el);
  let zoomFit = false;
  const refreshText = (): void => {
    layout.menuBtn.textContent = '☰';
    layout.menuBtn.setAttribute('aria-label', t('ui.menu'));
    layout.actionsBtn.textContent = t('ui.actions');
    layout.lookBtn.textContent = t('ui.look.mode');
    layout.zoomBtn.textContent = '⤢';
    layout.zoomBtn.setAttribute('aria-label', t(zoomFit ? 'ui.zoom.normal' : 'ui.zoom.fit'));
    layout.inventoryBtn.textContent = t('ui.inventory');
    log.setHistoryTitle(t('ui.history'));
  };

  const api: ClientApi = {
    bindKey: (key, cmd) => keymap.bind(key, cmd),
    addMessages: (loc, cat) => {
      mergeMessages(catalogs, loc, cat);
      refreshText();
    },
    setGlyph: (id, glyph) => {
      glyphOverrides.set(id, glyph);
      renderer.setGlyph(id, glyph);
    },
    onEvent: (fn) => {
      eventHandlers.push(fn);
    },
    addMenuItem: (item) => {
      menuItems.push(item);
    },
  };
  // `?` opens help (ref: src/cmd.c, `?` dohelp); a mod may rebind it.
  keymap.bind('?', { type: 'ui', id: 'help' });
  for (const mod of opts.mods) mod.register(api);
  refreshText();

  renderer.mount(layout.map);

  // Zoom: fit-to-width toggle and pinch, remembered per device.
  const zoomer: ZoomableRenderer | null = isZoomable(renderer) ? renderer : null;
  let zoomCell: number | null = null; // the pinched cell width, null = normal
  const store = (): Storage | null => {
    try {
      return doc.defaultView?.localStorage ?? null;
    } catch {
      return null;
    }
  };
  const saveZoom = (): void => {
    try {
      store()?.setItem(
        ZOOM_STORAGE_KEY,
        zoomFit ? 'fit' : zoomCell === null ? '' : String(zoomCell),
      );
    } catch {
      /* storage unavailable: the zoom just is not remembered */
    }
  };
  const applyZoom = (): void => {
    if (!zoomer) return;
    if (zoomFit) zoomer.setFit(true);
    else if (zoomCell !== null) zoomer.setZoom(zoomCell);
    else zoomer.resetZoom();
    layout.zoomBtn.setAttribute('aria-pressed', String(zoomFit));
    layout.zoomBtn.setAttribute('aria-label', t(zoomFit ? 'ui.zoom.normal' : 'ui.zoom.fit'));
  };
  if (zoomer) {
    try {
      const saved = store()?.getItem(ZOOM_STORAGE_KEY);
      if (saved === 'fit') zoomFit = true;
      else if (saved && Number.isFinite(Number(saved))) zoomCell = clampCell(Number(saved));
    } catch {
      /* ignore */
    }
    if (zoomFit || zoomCell !== null) applyZoom();
  } else layout.zoomBtn.hidden = true;

  let destroyed = false;
  let playerPos: Pos | null = null;
  let lookMode = false;
  /** The keyboard look cursor, while look mode is on and a view has arrived. */
  let getpos: Getpos | null = null;
  const cursorRenderer: CursorRenderer | null = hasCursor(renderer) ? renderer : null;
  const hiliteRenderer: HighlightRenderer | null = hasHighlights(renderer) ? renderer : null;
  const layerRenderer = hasLayers(renderer) ? renderer : null;
  /** m33 #terrain: a view without some layers is shown until the next key or tap. */
  let terrainShown = false;
  /** Ends the #terrain view (C's map_redisplay()); false when none was shown. */
  const endTerrain = (): boolean => {
    if (!terrainShown) return false;
    terrainShown = false;
    layerRenderer?.setHiddenLayers(null);
    return true;
  };
  /** The core's position prompt being answered with the cursor, if any. */
  let posPrompt: Prompt | null = null;
  /** The cell the last tap put the cursor on; a second tap there picks it. */
  let tapArmed: Pos | null = null;
  // Its button bar (Pick, Cancel), shown instead of the main bar while it is up.
  const posBar = doc.createElement('div');
  posBar.className = 'nh-bar nh-pos-bar';
  posBar.hidden = true;
  const mkPosBtn = (cls: string, label: string): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = `nh-btn ${cls}`;
    b.textContent = label;
    return b;
  };
  const posPickBtn = mkPosBtn('nh-pos-pick', t('ui.pos.pick'));
  const posCancelBtn = mkPosBtn('nh-pos-cancel', t('ui.cancel'));
  posBar.append(posPickBtn, posCancelBtn);
  layout.bar.after(posBar);
  // The UI's copy of the map, for the look cursor (rule 4: never GameState).
  let mapW = 0;
  let mapH = 0;
  let mapCells: ViewCell[] = [];
  let mapEntities: ViewEntity[] = [];
  const lookSkip: ReadonlySet<string> = new Set(opts.lookSkipObjects ?? []);
  let modal: OpenMenu | null = null;
  let promptId: string | null = null;
  /** List sheets (`list` events) waiting to be shown, and the one on screen. */
  const listQueue: ListEvent[] = [];
  let listShown: OpenMenu | null = null;
  /** A prompt that came with list sheets: shown once the last of them is closed. */
  let promptAfterLists: Prompt | null = null;

  // Multi-turn actions (travel, run, meals) advance by `continue` messages, one per step delay.
  let stepDelayMs = opts.stepDelayMs ?? DEFAULT_STEP_DELAY_MS;
  // A thrown object's flight keeps its pace whatever the run speed (C's tmp_at() delay_output)
  const flightDelayMs = stepDelayMs;
  let disclose: Disclose = 'ask';
  let stepTimer: ReturnType<typeof setTimeout> | null = null;
  /** A `continue` was sent and its view has not arrived yet. */
  let continueInFlight = false;
  /** The next view's `continuing` is ignored (the player cancelled while a continue was in flight). */
  let skipNextContinuing = false;
  // Projectile flights: the update that carries them is held back until the flight is drawn.
  const flasher: FlashRenderer | null = isFlashable(renderer) ? renderer : null;
  let anim: { timer: ReturnType<typeof setTimeout>; done: () => void } | null = null;
  /** Ends a flight at once (dropping the remaining frames) and applies the held-back update. */
  function finishAnimation(): void {
    const a = anim;
    if (!a) return;
    anim = null;
    clearTimeout(a.timer);
    flasher?.flash([]);
    a.done();
  }
  /**
   * Swallowed: C's swallow box (S_sw_tl .. S_sw_br, `/-\\`, `| |`, `\\-/`) in the engulfer's colour
   * around the hero, kept as the overlay until she is out. ref: src/display.c swallowed()
   */
  let swallowShown = false;
  const showSwallowBox = (engulfer: unknown): void => {
    if (!flasher) return;
    const p = playerPos;
    if (typeof engulfer !== 'string' || !p) {
      if (swallowShown) flasher.flash([]);
      swallowShown = false;
      return;
    }
    const fg = glyphOf(engulfer)?.fg ?? '#aaaaaa';
    const box: { pos: Pos; g: Glyph }[] = [];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        if (p.x + dx < 0 || p.y + dy < 0 || p.x + dx >= mapW || p.y + dy >= mapH) continue;
        box.push({ pos: { x: p.x + dx, y: p.y + dy }, g: { ch: explosionChar(dx, dy), fg } });
      }
    flasher.flash(box);
    swallowShown = true;
  };
  const clearStepTimer = (): void => {
    if (stepTimer !== null) clearTimeout(stepTimer);
    stepTimer = null;
  };
  const isContinuing = (): boolean => stepTimer !== null || continueInFlight;
  /**
   * Input while a multi-turn action animates only cancels it: stops sending `continue` (the
   * engine drops the occupation with the next real action) and the input itself is swallowed.
   */
  const cancelContinuing = (): boolean => {
    finishAnimation(); // a flight in progress is skipped; the input is then handled normally
    if (!isContinuing()) return false;
    clearStepTimer();
    if (continueInFlight) skipNextContinuing = true;
    continueInFlight = false;
    chordReset();
    prefix = null;
    return true;
  };

  // Assigned once runCommand exists; showModal only runs after that.
  let chordReset = (): void => {};
  /** The armed direction prefix (see UiOptions.prefixes), if any. */
  let prefix: string | null = null;

  const closeModal = (): void => {
    endPosition();
    const m = modal;
    modal = null;
    promptId = null;
    invOpen = false;
    m?.close();
  };
  const showSheet = (make: (onClose: () => void) => OpenMenu): OpenMenu => {
    closeModal();
    endTerrain();
    chordReset();
    prefix = null;
    const m: OpenMenu = make(() => {
      if (modal === m) {
        modal = null;
        invOpen = false;
        // A prompt's sheet closes before its answer is sent: the question is off screen now, so
        // the next one is shown even if it has the same id (a second "Die?" after "no").
        promptId = null;
      }
    });
    modal = m;
    return m;
  };
  const showModal = (
    title: string,
    entries: MenuEntry[],
    dismissable: boolean | string,
    sel?: number,
    onCancel?: () => void,
  ): OpenMenu =>
    showSheet((onClose) =>
      openMenu(root, {
        title,
        entries,
        ...(dismissable
          ? { cancelLabel: typeof dismissable === 'string' ? dismissable : t('ui.cancel') }
          : {}),
        ...(sel !== undefined ? { sel } : {}),
        ...(onCancel ? { onCancel } : {}),
        onClose,
      }),
    );

  /**
   * The next waiting list sheet; closing it opens the one after, and after the last the prompt
   * that came with them (if any).
   */
  const showNextList = (): void => {
    const ev = listQueue.shift();
    if (!ev) {
      listShown = null;
      const p = promptAfterLists;
      promptAfterLists = null;
      if (p) showPrompt(p);
      return;
    }
    listShown = showModal(
      t(ev.titleKey),
      ev.items.map((m) => ({ label: t(m.key, m.params), run: () => {}, text: true })),
      t('ui.close'),
      undefined,
      showNextList,
    );
  };

  const offerEntries = (offers: ActionOffer[]): MenuEntry[] =>
    offers.map((o) => ({ label: t(o.labelKey, o.params), run: () => game.act(o.action) }));

  let lastStatus: ViewUpdate['status'] | null = null;
  const renderStatus = (s: ViewUpdate['status']): void => {
    lastStatus = s;
    const lines = statusLines(s, t, (k) => hasMessage(catalogs, locale, k)).map((fields) => {
      const div = doc.createElement('div');
      div.className = 'nh-status-line';
      for (const f of fields) {
        const span = doc.createElement('span');
        span.textContent = f.text;
        if (f.cls) span.className = f.cls;
        div.append(span);
      }
      return div;
    });
    // m33: the count being typed, as C's "Count: 20"
    if (cmdCount !== null) {
      const div = doc.createElement('div');
      div.className = 'nh-status-line nh-cmdcount';
      div.textContent = t('ui.cmdcount.shown', { n: cmdCount });
      lines.push(div);
    }
    layout.status.replaceChildren(...lines.filter((l) => l.childElementCount > 0 || l.textContent));
  };
  showCount = () => {
    if (lastStatus) renderStatus(lastStatus);
  };
  /** Menu > Count: a number, then the next action is repeated that many times. */
  const askCount = (): void => {
    void askText(t('ui.cmdcount.ask'), '', 5, true).then((text) => {
      const n = text === null ? NaN : Number(text);
      if (Number.isInteger(n) && n > 0) setCount(n);
      else if (text !== null) log.push(t('ui.cmdcount.bad'));
    });
  };

  let tombstone = false;
  const newGame = (): void => {
    if (opts.onNewGame) opts.onNewGame();
    else menuItems.find((m) => m.id === 'new')?.run();
  };
  /** The end of the game: the disclosure questions and lists, then the stone and summary. */
  const showTombstone = (s: ViewUpdate['status'], lists: ListEvent[]): void => {
    tombstone = true;
    playEnd(
      {
        t,
        has: (k) => hasMessage(catalogs, locale, k),
        open: (spec) => showSheet((onClose) => openMenu(root, { ...spec, onClose })),
        disclose,
        year: new Date().getFullYear(),
        onNewGame: newGame,
        onGameOver: opts.onGameOver,
        endEntries: opts.endEntries,
      },
      lists,
      s,
    );
  };

  /** Leaves the position prompt's cursor mode (the answer, if any, is already sent). */
  function endPosition(): void {
    if (!posPrompt) return;
    posPrompt = null;
    promptId = null; // off screen: the next prompt is shown, whatever its id
    tapArmed = null;
    getpos = null;
    cursorRenderer?.setCursor(null);
    hiliteRenderer?.setHighlights(null);
    posBar.hidden = true;
    layout.bar.hidden = false;
  }
  const answerPosition = (pos: Pos | null): void => {
    const p = posPrompt;
    if (!p) return;
    endPosition();
    game.act({ type: 'answer', promptId: p.id, value: pos ? { x: pos.x, y: pos.y } : null });
  };
  /**
   * A position prompt: its question in the log, the cursor on its start (else the hero), its
   * valid cells highlighted, and the Pick/Cancel bar. Keys work as in Look (`z`/`Z` jump between
   * the valid cells); a tap moves the cursor and a second tap on the same cell picks it, so one
   * stray tap never decides. ref: src/getpos.c getpos()
   */
  const startPosition = (p: Prompt): void => {
    closeModal();
    chordReset();
    prefix = null;
    if (lookMode) setLook(false);
    log.push(t(p.key, p.params));
    const here = playerPos;
    if (!here || mapW === 0) {
      game.act({ type: 'answer', promptId: p.id, value: null }); // no map to point at
      return;
    }
    promptId = p.id;
    const valid = p.valid ?? [];
    getpos = createGetpos(
      () => ({
        width: mapW,
        height: mapH,
        cells: mapCells,
        entities: mapEntities,
        player: playerPos ?? here,
        glyphOf,
        skipObjects: lookSkip,
        valid,
      }),
      p.start,
    );
    posPrompt = p;
    cursorRenderer?.setCursor(getpos.cursor);
    hiliteRenderer?.setHighlights(valid.length ? valid : null);
    layout.bar.hidden = true;
    posBar.hidden = false;
  };
  const onPosPick = (): void => {
    if (getpos && posPrompt) answerPosition(getpos.cursor);
  };
  const onPosCancel = (): void => answerPosition(null);
  posPickBtn.addEventListener('click', onPosPick);
  posCancelBtn.addEventListener('click', onPosCancel);

  const setLook = (on: boolean): void => {
    lookMode = on;
    layout.lookBtn.setAttribute('aria-pressed', String(on));
    getpos = null;
    const p = playerPos;
    if (on && p && mapW > 0) {
      getpos = createGetpos(() => ({
        width: mapW,
        height: mapH,
        cells: mapCells,
        entities: mapEntities,
        player: playerPos ?? p,
        glyphOf,
        skipObjects: lookSkip,
      }));
    }
    cursorRenderer?.setCursor(getpos ? getpos.cursor : null);
    // ref: src/pager.c do_look(): "Pick a monster, object or location."
    if (on) log.push(t('ui.look.pick'));
  };

  const openActions = (target: Target): void => {
    void game.query.actionsFor(target).then((offers) => {
      if (destroyed) return;
      showModal(t('ui.actions'), offerEntries(offers), true);
    });
  };

  // The item name (doname) already says "(weapon in hand)" / "(being worn)".
  const itemLabel = (it: ViewItem): string =>
    it.letter === null
      ? t('ui.item.unlettered', { name: it.name })
      : t('ui.item', { letter: it.letter, name: it.name });
  const itemEntry = (it: ViewItem, run: () => void): MenuEntry => {
    const glyph = glyphOf(it.g);
    return {
      label: itemLabel(it),
      run,
      ...(glyph ? { glyph } : {}),
      ...(it.letter ? { key: it.letter } : {}),
    };
  };

  const openItemActions = (it: ViewItem): void => {
    void game.query.actionsFor({ kind: 'item', id: it.id }).then((offers) => {
      if (destroyed) return;
      showModal(itemLabel(it), offerEntries(offers), true);
    });
  };

  const inventoryEntries = (): MenuEntry[] => {
    if (inventory.length === 0)
      return [{ label: t('ui.inventory.empty'), run: () => {}, text: true }];
    const out: MenuEntry[] = [];
    for (const grp of groupInventory(inventory)) {
      out.push({ label: t(classKey(grp.cls)), run: () => {}, heading: true });
      for (const it of grp.items) out.push(itemEntry(it, () => openItemActions(it)));
    }
    return out;
  };
  const showInventory = (sel?: number): void => {
    showSheet((onClose) =>
      openMenu(root, {
        title: t('ui.inventory'),
        entries: inventoryEntries(),
        cancelLabel: t('ui.close'),
        ...(sel !== undefined ? { sel } : {}),
        onClose,
      }),
    );
    invOpen = true;
  };
  const openInventory = (): void => showInventory();

  /** Ask which inventory items offer `actionId` and let the player choose one. */
  /**
   * Item picker for a key like `e`: things on the floor offered for this action come first
   * (NetHack's "There is a X here; eat it?"), then inventory items that offer it.
   */
  const pickItem = (actionId: string): void => {
    const items = inventory;
    const matches = (x: ActionOffer): boolean =>
      x.action.type === 'mod' && x.action.action === actionId;
    void Promise.all([
      game.query.actionsFor({ kind: 'self' }),
      ...items.map((it) => game.query.actionsFor({ kind: 'item', id: it.id })),
    ]).then(([self, ...all]) => {
      if (destroyed) return;
      const entries: MenuEntry[] = (self ?? []).filter(matches).map((o) => ({
        label: t(o.labelKey, o.params),
        run: () => game.act(o.action),
      }));
      items.forEach((it, i) => {
        const o = all[i]?.find(matches);
        if (o) entries.push(itemEntry(it, () => game.act(o.action)));
      });
      if (entries.length === 0) log.push(t(`ui.pick.none.${actionId}`));
      else showModal(t(`ui.pick.${actionId}`), entries, true);
    });
  };

  /** Perform the self offer carrying mod action `actionId`, if there is one. */
  const selfAction = (actionId: string): void => {
    void game.query.actionsFor({ kind: 'self' }).then((offers) => {
      if (destroyed) return;
      const o = offers.find((x) => x.action.type === 'mod' && x.action.action === actionId);
      if (o) game.act(o.action);
    });
  };

  /** One of #terrain's views. ref: src/detect.c reveal_terrain() */
  const showTerrain = (v: TerrainView): void => {
    if (!layerRenderer) return;
    if (lastStatus && terrainDisoriented(lastStatus)) {
      log.push(t('ui.terrain.disoriented'));
      return;
    }
    if (lookMode) setLook(false);
    terrainShown = true;
    layerRenderer.setHiddenLayers(v.hide);
    log.push(t(v.shownKey));
  };
  /**
   * #terrain: which view, the first preselected; no time passes and nothing is sent to the game
   * (plan m33 Q13). ref: src/cmd.c doterrain()
   */
  const openTerrain = (): void => {
    if (!layerRenderer) return;
    showModal(
      t('ui.terrain.which'),
      TERRAIN_VIEWS.map((v) => ({ label: t(v.labelKey), run: () => showTerrain(v) })),
      true,
      0,
    );
  };

  const openMainMenu = (): void => {
    showModal(
      t('ui.menu'),
      [
        ...menuItems.map((it) => ({ label: t(it.labelKey), run: () => it.run() })),
        ...(layerRenderer ? [{ label: t('ui.terrain'), run: () => openTerrain() }] : []),
        { label: t('ui.cmdcount'), run: () => askCount() },
        { label: t('ui.help'), run: () => showHelp() },
      ],
      true,
    );
  };

  /** A command chosen in help; a direction prefix asks for its direction on the compass. */
  const runFromHelp = (cmd: UiCommand): void => {
    const make =
      cmd.type === 'ui' && cmd.id.startsWith('prefix:') ? opts.prefixes?.[cmd.id.slice(7)] : null;
    if (!make) {
      runCommand(cmd);
      return;
    }
    showSheet((onClose) =>
      openCompass(root, {
        title: t('ui.help.direction'),
        enabled: new Set(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']),
        cancelLabel: t('ui.compass.cancel'),
        onPick: (dir) => game.act(make(dir as Dir)),
        onCancel: () => {},
        onClose,
      }),
    );
  };
  const showHelp = (onClose?: () => void): void =>
    openHelp({
      ...(onClose ? { onClose } : {}),
      t,
      has: (k) => hasMessage(catalogs, locale, k),
      open: (spec) => showSheet((onClose) => openMenu(root, { ...spec, onClose })),
      entries: () => keymap.entries(),
      menuItems: () => menuItems,
      run: runFromHelp,
    });

  const describeLine = (d: Description): string => {
    // m32: the far look's words for a creature ("tame kitten called Tibbles") when core gives
    // them, else its shown kind (ref: src/pager.c lookat())
    const names = d.entities.map((e) => (e.name ? t(e.name.key, e.name.params) : t(e.def)));
    // an overlay in view (a gas cloud) covers the trap and terrain (ref: src/pager.c lookat())
    if (d.overlay !== undefined) names.push(t(d.overlay));
    else if (d.trap !== null) names.push(t(d.trap)); // a trap the hero has seen; its def id is its key
    if (d.terrain !== null && d.overlay === undefined) names.push(t(d.terrain));
    const [top] = d.objects;
    if (top) {
      names.push(t('ui.look.object', { name: top.name }));
      const more = d.objects.length - 1;
      if (more === 1) names.push(t('ui.look.more1'));
      else if (more > 1) names.push(t('ui.look.more', { n: more }));
    }
    if (names.length === 0) return t('describe.unexplored');
    let what = names.join(', ');
    if (d.remembered && !d.visible) what = t('ui.look.remembered', { what });
    return t('ui.look', { what });
  };

  const describe = (pos: Pos): void => {
    void game.query.describe(pos).then((d) => {
      if (destroyed) return;
      log.push(describeLine(d));
    });
  };

  /** One look-cursor input: move the cursor, or end look mode with a description or not. */
  const lookInput = (i: GetposInput): void => {
    const g = getpos;
    if (!g) return;
    const r = g.input(i);
    if (posPrompt) {
      tapArmed = null; // a key moved it: the next tap only moves it again
      if (r.type === 'pick') answerPosition(r.pos);
      else if (r.type === 'cancel') answerPosition(null);
      else {
        if (r.type === 'notfound') log.push(t('ui.look.nofeature', { ch: r.ch }));
        cursorRenderer?.setCursor(g.cursor);
      }
      return;
    }
    if (r.type === 'pick') {
      setLook(false);
      describe(r.pos);
    } else if (r.type === 'cancel') setLook(false);
    else {
      if (r.type === 'notfound') log.push(t('ui.look.nofeature', { ch: r.ch }));
      cursorRenderer?.setCursor(g.cursor);
    }
  };

  const onTap = (x: number, y: number): void => {
    if (modal) return;
    if (endTerrain()) return; // the tap only puts the map back
    const pos = renderer.cellAt(x, y);
    if (!pos) return;
    if (posPrompt && getpos) {
      // A position prompt: a tap moves the cursor there, a second tap on the same cell picks it
      // (a first tap on the cursor's start only arms it).
      const armed = tapArmed;
      if (armed && armed.x === pos.x && armed.y === pos.y) answerPosition(pos);
      else {
        lookInput({ type: 'to', pos });
        tapArmed = { x: pos.x, y: pos.y };
      }
      return;
    }
    const wasLook = lookMode;
    // Any other tap while a travel or run animates just cancels it.
    if (cancelContinuing()) return;
    if (wasLook) setLook(false);
    const p = playerPos;
    const dist = p ? Math.max(Math.abs(pos.x - p.x), Math.abs(pos.y - p.y)) : Infinity;
    if (!wasLook && dist === 0) {
      openActions({ kind: 'self' });
    } else if (wasLook) {
      describe(pos);
    } else {
      void game.query.actionsFor({ kind: 'cell', pos }).then((offers) => {
        if (destroyed) return;
        const [first] = offers;
        if (offers.length === 1 && first) game.act(first.action);
        else if (offers.length > 1) showModal(t('ui.actions'), offerEntries(offers), true);
        else describe(pos);
      });
    }
  };

  const runCommand = (cmd: UiCommand): void => {
    if (cmd.type === 'action') {
      game.act(cmd.action);
      return;
    }
    switch (cmd.id) {
      case 'menu':
        openMainMenu();
        break;
      case 'actions':
        openActions({ kind: 'self' });
        break;
      case 'look':
        if (!posPrompt) setLook(!lookMode);
        break;
      case 'inventory':
        openInventory();
        break;
      case 'help':
        showHelp();
        break;
      case 'count':
        askCount(); // from help or a tap: the number sheet
        break;
      case 'terrain':
        openTerrain();
        break;
      default:
        if (cmd.id.startsWith('pick:')) pickItem(cmd.id.slice(5));
        else if (cmd.id.startsWith('self:')) selfAction(cmd.id.slice(5));
        else menuItems.find((m) => m.id === cmd.id)?.run();
    }
  };

  /** Completes an armed prefix with a direction command, or runs the command. */
  const dispatchDirection = (cmd: UiCommand): void => {
    if (modal?.pickDir) {
      const d = dirOf(cmd);
      if (d !== null) modal.pickDir(d);
      return;
    }
    if (getpos && !modal) {
      // A (chorded) arrow while the look cursor is up moves it.
      const i = getposInput({ key: '', code: '' }, cmd);
      if (i) lookInput(i);
      return;
    }
    if (prefix === null) {
      runCommand(cmd);
      return;
    }
    const make = opts.prefixes?.[prefix];
    prefix = null;
    const dir = dirOf(cmd);
    if (make && dir !== null) game.act(make(dir as Dir));
  };
  const chord = createChord({
    windowMs: opts.chordWindowMs ?? DEFAULT_CHORD_MS,
    dispatch: dispatchDirection,
  });
  chordReset = chord.reset;
  const win = doc.defaultView;
  win?.addEventListener('blur', chord.reset);
  const detachKeyUp = attachKeyUp(doc, (e) => chord.up(e.code));
  let swallowUntil = -Infinity;
  const detachKeys = attachKeys(doc, (e) => {
    if (modal) {
      if (e.ctrlKey || e.altKey) return false;
      if (modal.pickDir && ARROW_CODES.has(e.code)) {
        // Arrows wait for the chord window, so Up+Left pick one diagonal.
        const cmd = keymap.resolve(e);
        if (cmd && dirOf(cmd) !== null) {
          chord.down(e.code, e.repeat, cmd);
          return true;
        }
      }
      return modal.onKey(e);
    }
    // #terrain's view: any key puts the map back and is swallowed (browser shortcuts pass)
    if (terrainShown) {
      if (e.ctrlKey || e.altKey || e.metaKey) return false;
      if (e.key === 'Shift') return true;
      endTerrain();
      return true;
    }
    // A cancel swallows its key, and any key pressed with it (the second arrow of a diagonal).
    const now = e.timeStamp;
    if (now < swallowUntil && e.key !== 'Shift') return true;
    if (e.key !== 'Shift' && cancelContinuing()) {
      swallowUntil = now + (opts.chordWindowMs ?? DEFAULT_CHORD_MS);
      return true;
    }
    const cmd = keymap.resolve(e);
    if (getpos) {
      // The look cursor takes every key (ref: src/getpos.c getpos(), force: unknown keys are
      // ignored); browser shortcuts with Ctrl or Alt pass through.
      if (e.ctrlKey || e.altKey) return false;
      const i = getposInput(e, cmd);
      if (i?.type === 'move' && !i.fast && ARROW_CODES.has(e.code) && cmd) {
        // Arrows wait for the chord window, so Up+Left move the cursor diagonally.
        chord.down(e.code, e.repeat, cmd);
        return true;
      }
      if (i) lookInput(i);
      return true;
    }
    if ((e.ctrlKey || e.altKey) && !cmd) return false;
    // m33: a command count: digits (bound as `count:<d>` with vi keys, or any digit after the
    // number pad's `n`), Backspace takes one back, Escape drops it (ref: src/cmd.c get_count())
    if (cmd?.type === 'ui' && cmd.id === 'count') {
      countArmed = true;
      setCount(cmdCount ?? 0);
      return true;
    }
    const digit =
      cmd?.type === 'ui' && cmd.id.startsWith('count:')
        ? cmd.id.slice(6)
        : countArmed && /^[0-9]$/.test(e.key) && !e.ctrlKey && !e.altKey
          ? e.key
          : null;
    if (digit !== null && /^[0-9]$/.test(digit)) {
      setCount((cmdCount ?? 0) * 10 + Number(digit));
      return true;
    }
    if (cmdCount !== null && (e.key === 'Escape' || e.key === 'Backspace')) {
      setCount(e.key === 'Escape' || cmdCount < 10 ? null : Math.floor(cmdCount / 10));
      return true;
    }
    if (prefix !== null) {
      // The key after a prefix: a direction completes it; anything else cancels it.
      if (!cmd && e.key !== 'Escape') return false; // Shift alone, etc.
      if (cmd && ARROW_CODES.has(e.code) && dirOf(cmd) !== null) {
        // Arrows wait for the chord window, so Up+Left give one diagonal run.
        chord.down(e.code, e.repeat, cmd);
        return true;
      }
      const make = opts.prefixes?.[prefix];
      prefix = null;
      chord.reset();
      const dir = cmd ? dirOf(cmd) : null;
      if (make && cmd?.type === 'action' && dir !== null) game.act(make(dir as Dir));
      return true;
    }
    if (!cmd) return false;
    if (cmd.type === 'ui' && cmd.id.startsWith('prefix:')) {
      prefix = cmd.id.slice(7);
      return true;
    }
    if (ARROW_CODES.has(e.code)) {
      chord.down(e.code, e.repeat, cmd);
      return true;
    }
    runCommand(cmd);
    return true;
  });
  const detachTap = attachTap(layout.map, onTap);
  let pinchStart = 0;
  const detachPinch = attachPinch(layout.map, {
    onStart: () => {
      if (modal || !zoomer) return;
      cancelContinuing();
      pinchStart = zoomer.getCell();
    },
    onScale: (scale) => {
      if (!zoomer || pinchStart === 0) return;
      const cell = pinchCell(pinchStart, 1, scale);
      zoomFit = false;
      zoomCell = cell;
      layout.zoomBtn.setAttribute('aria-pressed', 'false');
      zoomer.setZoom(cell);
    },
    onEnd: () => {
      if (pinchStart === 0) return;
      pinchStart = 0;
      saveZoom();
      refreshText();
    },
  });
  const onZoomBtn = (): void => {
    if (cancelContinuing()) return;
    if (modal || !zoomer) return;
    zoomFit = !zoomFit;
    applyZoom();
    saveZoom();
    refreshText();
  };
  layout.zoomBtn.addEventListener('click', onZoomBtn);
  const onMenuBtn = (): void => {
    if (cancelContinuing()) return;
    if (!modal) openMainMenu();
  };
  const onActionsBtn = (): void => {
    if (cancelContinuing()) return;
    if (!modal) openActions({ kind: 'self' });
  };
  const onLookBtn = (): void => {
    if (cancelContinuing()) return;
    if (!modal && !posPrompt) setLook(!lookMode);
  };
  const onInventoryBtn = (): void => {
    if (cancelContinuing()) return;
    if (!modal) openInventory();
  };
  layout.inventoryBtn.addEventListener('click', onInventoryBtn);
  layout.menuBtn.addEventListener('click', onMenuBtn);
  layout.actionsBtn.addEventListener('click', onActionsBtn);
  layout.lookBtn.addEventListener('click', onLookBtn);

  const showPrompt = (p: Prompt): void => {
    if (p.kind === 'position') {
      startPosition(p);
      return;
    }
    const answer =
      (value: unknown): MenuEntry['run'] =>
      () =>
        game.act({ type: 'answer', promptId: p.id, value: value as never });
    if (p.kind === 'menu' && p.multi) {
      const opts = p.options ?? [];
      showSheet((onClose) =>
        openChecklist(root, {
          title: t(p.key, p.params),
          options: opts.map((o) => {
            const glyph = o.glyph ? glyphOf(o.glyph) : undefined;
            return {
              label: t(o.key, o.params),
              ...(glyph ? { glyph } : {}),
              ...(o.max !== undefined && o.max > 1 ? { max: o.max } : {}),
              ...(o.letter ? { key: o.letter } : {}),
            };
          }),
          confirmLabel: t('ui.confirm'),
          cancelLabel: t('ui.cancel'),
          lessLabel: t('ui.count.less'),
          moreLabel: t('ui.count.more'),
          // A count below the stack size answers { value, count }; the whole stack is the value.
          onConfirm: (chosen) =>
            answer(
              chosen.flatMap(({ index, count }) => {
                const o = opts[index];
                if (!o) return [];
                return [o.max !== undefined && count < o.max ? { value: o.value, count } : o.value];
              }),
            )(),
          onCancel: () => answer([])(),
          onClose,
        }),
      );
      promptId = p.id;
      return;
    }
    if (p.kind === 'direction') {
      const opts = p.options ?? [];
      const known = new Set(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']);
      const valueOf = new Map<string, unknown>();
      for (const o of opts)
        if (typeof o.value === 'string' && known.has(o.value)) valueOf.set(o.value, o.value);
      showSheet((onClose) =>
        openCompass(root, {
          title: t(p.key, p.params),
          enabled: new Set(valueOf.keys()),
          cancelLabel: t('ui.compass.cancel'),
          dirLabels: Object.fromEntries(
            opts.flatMap((o) =>
              typeof o.value === 'string' ? [[o.value, t(o.key, o.params)]] : [],
            ),
          ),
          extras: opts
            .filter((o) => !(typeof o.value === 'string' && known.has(o.value)))
            .map((o) => {
              const k = typeof o.value === 'string' ? COMPASS_EXTRA_KEYS[o.value] : undefined;
              return {
                label: t(o.key, o.params),
                ...(k !== undefined ? { key: k } : {}),
                run: answer(o.value),
              };
            }),
          onPick: (dir) => answer(valueOf.get(dir))(),
          onCancel: () => answer(null)(),
          onClose,
        }),
      );
      promptId = p.id;
      return;
    }
    if (p.kind === 'text') {
      showSheet((onClose) =>
        openTextPrompt(root, {
          title: t(p.key, p.params),
          maxLength: p.maxLength ?? 80,
          ...(p.numeric ? { numeric: true } : {}),
          okLabel: t('ui.text.ok'),
          cancelLabel: t('ui.cancel'),
          onSubmit: (text) => answer(text)(),
          onCancel: () => answer(null)(),
          onClose,
        }),
      );
      promptId = p.id;
      return;
    }
    const entries: MenuEntry[] =
      p.kind === 'yn' && !p.options
        ? [
            // NetHack's yn: y and n answer it
            { label: t('ui.yes'), run: answer(true), key: 'y' },
            { label: t('ui.no'), run: answer(false), key: 'n' },
          ]
        : (p.options ?? []).map((o) => {
            const glyph = o.glyph ? glyphOf(o.glyph) : undefined;
            return {
              label: t(o.key, o.params),
              run: answer(o.value),
              ...(glyph ? { glyph } : {}),
              ...(o.letter ? { key: o.letter } : {}),
            };
          });
    // A cancellable prompt (NetHack's ESC) gets a Cancel button and Escape, which answer null.
    if (p.cancellable) showModal(t(p.key, p.params), entries, true, undefined, answer(null));
    else showModal(t(p.key, p.params), entries, false);
    promptId = p.id;
  };

  const askText = (
    title: string,
    initial: string,
    maxLength: number,
    numeric = false,
  ): Promise<string | null> => {
    return new Promise((resolve) => {
      if (destroyed) {
        resolve(null);
        return;
      }
      showSheet((onClose) =>
        openTextPrompt(root, {
          title,
          initial,
          maxLength,
          ...(numeric ? { numeric: true } : {}),
          okLabel: t('ui.text.ok'),
          cancelLabel: t('ui.cancel'),
          onSubmit: resolve,
          onCancel: () => resolve(null),
          onClose: () => {
            onClose();
            // replaced by another sheet: no answer (a submit resolves first, synchronously)
            queueMicrotask(() => resolve(null));
          },
        }),
      );
    });
  };

  return {
    api,
    update(view, events, prompt, continuing = false) {
      if (destroyed) return;
      finishAnimation();
      // Each frame is the whole overlay: a projectile is one cell, a ray keeps its trail.
      const frames: { pos: Pos; g: string | Glyph }[][] = [];
      if (flasher)
        for (const ev of events) {
          if (ev.type === 'projectile') for (const pos of ev.path) frames.push([{ pos, g: ev.g }]);
          else if (ev.type === 'ray' && ev.kind === 'explosion') {
            // the whole 3x3 box at once, held for two delays (nh_delay_output() twice)
            const box = ev.path.map((s) => ({
              pos: { x: s.x, y: s.y },
              g: { ch: explosionChar(s.dx, s.dy), fg: ev.fg },
            }));
            if (box.length) frames.push(box, box);
          } else if (ev.type === 'ray') {
            let trail: { pos: Pos; g: Glyph }[] = [];
            for (const s of ev.path) {
              const g = { ch: beamChar(s.dx, s.dy), fg: ev.fg };
              trail = [...trail, { pos: { x: s.x, y: s.y }, g }];
              frames.push(trail);
            }
          }
        }
      if (frames.length === 0) {
        applyUpdate(view, events, prompt, continuing);
        return;
      }
      // One cell per step, like a walking hero; then the view, messages and the next `continue`.
      let i = 0;
      const next = (): void => {
        const f = frames[i++];
        if (!f) {
          finishAnimation();
          return;
        }
        flasher?.flash(f);
        anim = { timer: setTimeout(next, flightDelayMs), done };
      };
      const done = (): void => applyUpdate(view, events, prompt, continuing);
      next();
    },
    notify(key, params) {
      if (!destroyed) log.push(t(key, params));
    },
    showText(title, entries, onClose) {
      if (!destroyed) showModal(title, entries, t('ui.close'), undefined, onClose);
    },
    askText,
    showOptions(spec) {
      if (destroyed) return;
      openOptionsSheet(
        {
          showText: (title, entries, onClose) =>
            void showModal(title, entries, t('ui.close'), undefined, onClose),
          askText,
          checklist: (title, rows, done) =>
            void showSheet((onClose) =>
              openChecklist(root, {
                title,
                options: rows.map((r) => ({ label: r.label, checked: r.checked })),
                confirmLabel: t('ui.confirm'),
                cancelLabel: t('ui.cancel'),
                onConfirm: (chosen) => {
                  const on = rows.map(() => false);
                  for (const c of chosen) on[c.index] = true;
                  done(on);
                },
                onCancel: () => done(null),
                onClose,
              }),
            ),
          t: (key) => t(key),
        },
        spec,
      );
    },
    configure(o) {
      if (o.stepDelayMs !== undefined) stepDelayMs = Math.max(0, o.stepDelayMs);
      if (o.disclose !== undefined) disclose = o.disclose;
    },
    resetZoom() {
      if (destroyed || !zoomer) return;
      zoomFit = false;
      zoomCell = null;
      applyZoom();
      saveZoom();
      refreshText();
    },
    showHelp(onClose) {
      if (!destroyed) showHelp(onClose);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (anim) clearTimeout(anim.timer);
      anim = null;
      clearStepTimer();
      closeModal();
      detachKeys();
      detachKeyUp();
      win?.removeEventListener('blur', chord.reset);
      chord.reset();
      detachTap();
      detachPinch();
      layout.zoomBtn.removeEventListener('click', onZoomBtn);
      layout.inventoryBtn.removeEventListener('click', onInventoryBtn);
      layout.menuBtn.removeEventListener('click', onMenuBtn);
      layout.actionsBtn.removeEventListener('click', onActionsBtn);
      layout.lookBtn.removeEventListener('click', onLookBtn);
      posPickBtn.removeEventListener('click', onPosPick);
      posCancelBtn.removeEventListener('click', onPosCancel);
      renderer.destroy();
      root.replaceChildren();
      root.classList.remove('nh-ui');
      style.remove();
    },
  };

  function applyUpdate(
    view: ViewUpdate,
    events: GameEvent[],
    prompt: Prompt | null,
    continuing: boolean,
  ): void {
    {
      clearStepTimer();
      continueInFlight = false;
      endTerrain();
      const keepGoing = continuing && !skipNextContinuing;
      skipNextContinuing = false;
      renderer.apply(view);
      if (view.kind === 'full') {
        legend = view.legend;
        symset = view.symset;
        mapW = view.width;
        mapH = view.height;
        mapCells = view.cells.slice();
      } else for (const [i, c] of view.cells) mapCells[i] = c;
      mapEntities = view.entities;
      inventory = view.inventory;
      renderStatus(view.status);
      playerPos = { x: view.player.x, y: view.player.y };
      showSwallowBox(view.status['engulfed']);
      const lists: ListEvent[] = [];
      for (const ev of events) {
        if (ev.type === 'msg') log.push(t(ev.key, ev.params));
        else if (ev.type === 'list') lists.push(ev);
        for (const fn of eventHandlers) fn(ev);
      }
      if (view.status['dead'] !== undefined) {
        listQueue.length = 0;
        promptAfterLists = null;
        if (!tombstone) showTombstone(view.status, lists);
        return;
      }
      if (keepGoing && !prompt && lists.length === 0) {
        stepTimer = setTimeout(() => {
          stepTimer = null;
          continueInFlight = true;
          game.act({ type: 'continue' });
        }, stepDelayMs);
      }
      if (tombstone) {
        tombstone = false;
        closeModal();
      }
      // Each list sheet is shown in turn (the next when the previous is closed); a prompt that
      // came with them waits until the last one is closed (C shows its windows before asking).
      listQueue.push(...lists);
      promptAfterLists = null;
      if (prompt) {
        if (listQueue.length > 0 && promptId !== prompt.id) promptAfterLists = prompt;
        else if (promptId !== prompt.id) showPrompt(prompt);
      } else if (promptId !== null) {
        closeModal();
      }
      if (listQueue.length > 0) {
        if (!listShown || modal !== listShown) showNextList();
      } else if (invOpen && modal) {
        showInventory(modal.getSel());
      }
    }
  }
}
