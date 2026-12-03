import type {
  DefId,
  Glyph,
  HTMLElementLike,
  Pos,
  Renderer,
  ViewCell,
  ViewEntity,
  ViewPlayer,
  ViewUpdate,
} from '@nh/core';
import {
  computeTarget,
  deadZoneFor,
  stepCamera,
  visibleRange,
  type CameraState,
  type MapSize,
  type ViewSize,
} from './camera';
import { GlyphAtlas } from './glyphAtlas';

export interface AsciiRendererOptions {
  fontFamily?: string;
  /** CSS px. Default: auto (see autoFontSize). */
  fontSizeCssPx?: number;
  /** Minimum cell width in CSS px (default 6). */
  minCellCssPx?: number;
  background?: string;
  /** Cell background behind the hero's pets (hilite_pet). Default a dark green. */
  petBackground?: string;
  /** Outline of the position cursor. Default yellow. */
  cursorColor?: string;
  /** Cell background of a position prompt's valid cells. Default a dark blue. */
  highlightBackground?: string;
}

export type AsciiRenderer = Renderer & {
  readonly camera: CameraState;
  /** Set the cell width in CSS px; the font size is derived from it. Leaves fit-to-width mode. */
  setZoom(cellCssPx: number): void;
  /** Fit-to-width: while on, the cell size is the largest that shows the map's whole width. */
  setFit(on: boolean): void;
  /** Back to the normal (automatic or configured) cell size; leaves fit-to-width mode. */
  resetZoom(): void;
  /** The current cell width in CSS px. */
  getCell(): number;
  readonly fit: boolean;
  /**
   * Overlays glyphs (a legend id, e.g. a thrown dagger, or a literal glyph, e.g. a ray) on map
   * cells, drawn in order and replacing any previous overlay; `[]` removes it. The ASCII
   * counterpart of NetHack's tmp_at(DISP_FLASH) and tmp_at(DISP_BEAM).
   */
  flash(cells: readonly FlashCell[]): void;
  /**
   * Shows the position cursor (NetHack's getpos() cursor, curs(WIN_MAP, cx, cy)) as a box on a
   * cell; the camera follows it instead of the hero, like cliparound(cx, cy). null removes it.
   */
  setCursor(pos: Pos | null): void;
  /**
   * Marks a position prompt's valid cells with a background (NetHack's getpos_hilitefunc,
   * HiliteBackground); null removes the marks.
   */
  setHighlights(cells: readonly Pos[] | null): void;
  /**
   * m33: hides map layers until called with null (the ui's `#terrain` views): creatures (the
   * snapshot's entities, and with them any flashed overlay such as the engulfer's box), and the
   * cells' remembered monsters and markers (`m`), objects (`o`), traps (`t`) and overlays (`r`).
   * Only the drawing changes; the mirrored view keeps every layer.
   */
  setHiddenLayers(layers: readonly MapLayer[] | null): void;
};

/** A map layer {@link AsciiRenderer.setHiddenLayers} can hide. */
export type MapLayer = 'entities' | 'm' | 'o' | 't' | 'r';

/**
 * The cell as drawn with `hidden` layers taken out: a trap or the terrain shows through a hidden
 * object, the terrain through a hidden trap. ref: src/detect.c reveal_terrain_getglyph()
 */
export function hideLayers(c: ViewCell, hidden: ReadonlySet<MapLayer>): ViewCell {
  if (hidden.size === 0) return c;
  const out: ViewCell = { g: c.g, v: c.v };
  if (c.m !== undefined && !hidden.has('m')) out.m = c.m;
  if (c.o !== undefined && !hidden.has('o')) out.o = c.o;
  if (c.t !== undefined && !hidden.has('t')) out.t = c.t;
  if (c.r !== undefined && !hidden.has('r')) out.r = c.r;
  return out;
}

/** One overlaid cell for {@link AsciiRenderer.flash}. */
export interface FlashCell {
  pos: Pos;
  g: DefId | string | Glyph;
}

/** Cell width (CSS px) that shows `mapWidth` columns across `cssWidth`, never below `min`. */
export function fitCell(cssWidth: number, mapWidth: number, min = 3): number {
  if (mapWidth <= 0) return min;
  return Math.max(min, Math.floor(cssWidth / mapWidth));
}

const MISSING: Glyph = { ch: '?', fg: '#f0f' };
const DEFAULT_FONT = 'ui-monospace, "DejaVu Sans Mono", Menlo, Consolas, monospace';
/** Cell height is fontSize * LINE (CSS px, ceil'd). */
const LINE = 1.2;

/**
 * Auto font size. Desktop (>= 768 css px wide): 16px. Narrower (phones): sized so roughly 27
 * columns fit (advance of a monospace glyph is ~0.6em): cssWidth / 27 / 0.6, clamped 14..24.
 */
export function autoFontSize(cssWidth: number): number {
  if (cssWidth >= 768) return 16;
  return Math.min(24, Math.max(14, Math.round(cssWidth / 27 / 0.6)));
}

/**
 * The glyph id to draw over a cell's terrain (under creatures): an overlay in view (a gas
 * cloud), else the top object, else a seen trap, or null. Priority is monster > overlay > object
 * > trap > terrain (ref: src/display.c newsym(), show_region()).
 */
export function objectLayer(c: ViewCell): DefId | null {
  return c.r ?? c.o ?? c.t ?? null;
}

/**
 * The remembered monster glyph id to draw over a cell, under any entity there, or null: a
 * monster last seen on a cell out of view, or a marker (the remembered-unseen `I`) on any cell.
 * ref: src/display.c map_invisible()
 */
export function monsterLayer(c: ViewCell): DefId | null {
  return c.m ?? null;
}

/**
 * The glyph drawn for a legend id: a client mod's `setGlyph()` override while no symbol set is in
 * force, else the snapshot's legend (core has resolved it through the set). C keeps its
 * `roguesymset` apart from `symset` (plan m21 Q3).
 */
export function legendGlyph(
  id: DefId | string,
  legend: Readonly<Record<string, Glyph>>,
  overrides: ReadonlyMap<string, Glyph>,
  symset: DefId | undefined,
): Glyph | undefined {
  return (symset === undefined ? overrides.get(id) : undefined) ?? legend[id];
}

export function createAsciiRenderer(opts: AsciiRendererOptions = {}): AsciiRenderer {
  const fontFamily = opts.fontFamily ?? DEFAULT_FONT;
  const background = opts.background ?? '#000';
  const petBackground = opts.petBackground ?? '#1d3b24';
  const cursorColor = opts.cursorColor ?? '#ff0';
  const highlightBackground = opts.highlightBackground ?? '#1f2f55';
  const minCell = opts.minCellCssPx ?? 6;

  let host: HTMLElement | null = null;
  let canvas: HTMLCanvasElement | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let resizeObs: ResizeObserver | null = null;
  let mql: MediaQueryList | null = null;
  let atlas: GlyphAtlas | null = null;

  let cssW = 0;
  let cssH = 0;
  let dpr = 1;
  const baseFont = opts.fontSizeCssPx ?? 0; // 0 => auto
  let fontSize = baseFont;
  let fitOn = false;
  let explicitZoom = false;
  let cellW = 10;
  let cellH = 20;

  // View mirror
  let width = 0;
  let height = 0;
  let cells: ViewCell[] = [];
  let entities: ViewEntity[] = [];
  let player: ViewPlayer | null = null;
  let baseLegend: Record<string, Glyph> = {};
  let symset: DefId | undefined;
  const overrides = new Map<string, Glyph>();
  let flashed: readonly FlashCell[] = [];
  let cursor: Pos | null = null;
  /** Highlighted cells as `y * width + x`. */
  let highlights = new Set<number>();
  let hidden: ReadonlySet<MapLayer> = new Set();

  // Camera
  let cam: CameraState = { x: 0, y: 0 };
  let target: CameraState = { x: 0, y: 0 };

  let dirty = false;
  let raf = 0;
  let lastTs = 0;

  const view = (): ViewSize => ({ cols: cssW / cellW, rows: cssH / cellH });
  const map = (): MapSize => ({ width, height });

  function glyphFor(id: DefId | string): Glyph {
    return legendGlyph(id, baseLegend, overrides, symset) ?? MISSING;
  }

  /** Font size (CSS px) whose monospace advance is `cell` px. */
  function fontForCell(cell: number): number {
    const m = (ctx ?? document.createElement('canvas').getContext('2d'))!;
    m.save();
    m.font = `100px ${fontFamily}`;
    const ratio = m.measureText('M').width / 100 || 0.6;
    m.restore();
    return Math.max(4, cell / ratio);
  }

  function measure(): void {
    if (fitOn && width > 0) fontSize = fontForCell(fitCell(cssW, width));
    const size = fontSize > 0 ? fontSize : autoFontSize(cssW);
    const m = (ctx ?? document.createElement('canvas').getContext('2d'))!;
    m.save();
    m.font = `${size}px ${fontFamily}`;
    const adv = m.measureText('M').width;
    m.restore();
    // An explicit zoom (pinch, fit) may go below the automatic minimum; the epsilon absorbs
    // float noise in the measured advance.
    cellW = Math.max(explicitZoom ? 3 : Math.ceil(minCell), Math.ceil(adv - 0.01));
    cellH = Math.ceil(size * LINE);
    const px = size * dpr;
    atlas = new GlyphAtlas({
      slotW: Math.ceil(cellW * dpr),
      slotH: Math.ceil(cellH * dpr),
      dpr,
      font: `${px}px ${fontFamily}`,
    });
  }

  function retarget(jump: boolean): void {
    if (!player || width === 0) return;
    const v = view();
    const follow = cursor ?? player;
    target = computeTarget(jump ? { x: -1e9, y: -1e9 } : target, follow, map(), v, deadZoneFor(v));
    if (jump) cam = { ...target };
  }

  function schedule(): void {
    dirty = true;
    if (raf || !canvas) return;
    raf = requestAnimationFrame(frame);
  }

  function frame(ts: number): void {
    raf = 0;
    if (!canvas || !ctx) return;
    const dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 1 / 60;
    lastTs = ts;
    const animating = cam.x !== target.x || cam.y !== target.y;
    if (animating) {
      cam = stepCamera(cam, target, dt);
      dirty = true;
    }
    if (dirty) {
      draw();
      dirty = false;
    }
    if (cam.x !== target.x || cam.y !== target.y) raf = requestAnimationFrame(frame);
    else lastTs = 0;
  }

  function draw(): void {
    if (!ctx || !atlas) return;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, cssW, cssH);
    if (width === 0) return;
    // Snap the scroll offset to device pixels so glyphs stay crisp.
    const ox = Math.round(cam.x * cellW * dpr) / dpr;
    const oy = Math.round(cam.y * cellH * dpr) / dpr;
    const r = visibleRange(cam, view(), map());
    for (let y = r.y0; y < r.y1; y++) {
      const dy = y * cellH - oy;
      for (let x = r.x0; x < r.x1; x++) {
        const raw = cells[y * width + x];
        const c = raw && hideLayers(raw, hidden);
        // an overlay may cover a cell she has never mapped
        if (!c || (c.g === null && c.r === undefined)) continue;
        const px = x * cellW - ox;
        const top = objectLayer(c);
        const mon = monsterLayer(c);
        const hl = highlights.has(y * width + x);
        if (hl || mon !== null || top !== null) {
          // Objects, traps and remembered monsters cover the terrain glyph.
          ctx.fillStyle = hl ? highlightBackground : background;
          ctx.fillRect(px, dy, cellW, cellH);
        }
        if (mon !== null) {
          // A monster last seen here, dimmed like a remembered object, or a marker on a cell in
          // view (drawn plain), on top of what lies there.
          atlas.draw(ctx, glyphFor(mon), !c.v, px, dy, cellW, cellH);
        } else if (top !== null) {
          // Overlays, objects and traps replace the terrain glyph; dimmed when only remembered.
          atlas.draw(ctx, glyphFor(top), !c.v, px, dy, cellW, cellH);
        } else if (c.g !== null) {
          atlas.draw(ctx, glyphFor(c.g), !c.v, px, dy, cellW, cellH);
        }
      }
    }
    const drawn = hidden.has('entities') ? [] : entities;
    for (const e of drawn) {
      if (e.x < r.x0 || e.x >= r.x1 || e.y < r.y0 || e.y >= r.y1) continue;
      const dx = e.x * cellW - ox;
      const dy = e.y * cellH - oy;
      ctx.fillStyle = e.tame
        ? petBackground
        : highlights.has(e.y * width + e.x)
          ? highlightBackground
          : background;
      ctx.fillRect(dx, dy, cellW, cellH);
      // A hero who cannot see herself (invisible) is drawn dimmed, not hidden (DEVIATIONS).
      atlas.draw(ctx, glyphFor(e.g), e.unseen === true, dx, dy, cellW, cellH);
    }
    for (const { pos: f, g } of hidden.has('entities') ? [] : flashed) {
      if (f.x < r.x0 || f.x >= r.x1 || f.y < r.y0 || f.y >= r.y1) continue;
      const fx = f.x * cellW - ox;
      const fy = f.y * cellH - oy;
      ctx.fillStyle = background;
      ctx.fillRect(fx, fy, cellW, cellH);
      atlas.draw(ctx, typeof g === 'string' ? glyphFor(g) : g, false, fx, fy, cellW, cellH);
    }
    if (cursor && cursor.x >= r.x0 && cursor.x < r.x1 && cursor.y >= r.y0 && cursor.y < r.y1) {
      ctx.strokeStyle = cursorColor;
      ctx.lineWidth = Math.max(1, Math.round(cellW / 8));
      const lw = ctx.lineWidth;
      ctx.strokeRect(
        cursor.x * cellW - ox + lw / 2,
        cursor.y * cellH - oy + lw / 2,
        cellW - lw,
        cellH - lw,
      );
    }
  }

  function layout(): void {
    if (!host || !canvas || !ctx) return;
    const rect = host.getBoundingClientRect();
    cssW = Math.max(1, Math.floor(rect.width || host.clientWidth));
    cssH = Math.max(1, Math.floor(rect.height || host.clientHeight));
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textBaseline = 'middle';
    measure();
    // Re-target from the current camera so the player stays in view.
    retarget(false);
    cam = { ...target };
    schedule();
  }

  function watchDpr(): void {
    mql?.removeEventListener('change', onDprChange);
    mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    mql.addEventListener('change', onDprChange);
  }
  function onDprChange(): void {
    watchDpr();
    layout();
  }

  const api: AsciiRenderer = {
    get camera(): CameraState {
      return cam;
    },
    mount(el: HTMLElementLike): void {
      if (canvas) api.destroy();
      host = el as HTMLElement;
      canvas = document.createElement('canvas');
      canvas.style.cssText = 'width:100%;height:100%;display:block;touch-action:none';
      host.appendChild(canvas);
      ctx = canvas.getContext('2d');
      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(() => layout());
        resizeObs.observe(host);
      }
      watchDpr();
      layout();
    },
    apply(u: ViewUpdate): void {
      if (u.kind === 'full') {
        const resized = u.width !== width;
        width = u.width;
        height = u.height;
        cells = u.cells.slice();
        entities = u.entities;
        player = u.player;
        baseLegend = u.legend;
        symset = u.symset;
        if (ctx) {
          if (fitOn && resized) measure();
          retarget(true);
          target = { ...cam };
        }
      } else {
        if (width === 0) return;
        for (const [i, c] of u.cells) cells[i] = c;
        entities = u.entities;
        player = u.player;
        retarget(false);
      }
      schedule();
    },
    setGlyph(id: DefId, glyph: Glyph): void {
      overrides.set(id, glyph);
      atlas?.clear();
      schedule();
    },
    cellAt(clientX: number, clientY: number): Pos | null {
      if (!canvas || width === 0) return null;
      const rect = canvas.getBoundingClientRect();
      const x = Math.floor((clientX - rect.left) / cellW + cam.x);
      const y = Math.floor((clientY - rect.top) / cellH + cam.y);
      if (x < 0 || y < 0 || x >= width || y >= height) return null;
      return { x, y };
    },
    resize(): void {
      layout();
    },
    setZoom(cellCssPx: number): void {
      if (!ctx) return;
      fitOn = false;
      explicitZoom = true;
      fontSize = fontForCell(cellCssPx);
      layout();
    },
    setFit(on: boolean): void {
      if (on === fitOn) return;
      fitOn = on;
      if (on) explicitZoom = true;
      else {
        explicitZoom = false;
        fontSize = baseFont;
      }
      layout();
    },
    resetZoom(): void {
      fitOn = false;
      explicitZoom = false;
      fontSize = baseFont;
      layout();
    },
    flash(cells: readonly FlashCell[]): void {
      flashed = cells;
      schedule();
    },
    setCursor(pos: Pos | null): void {
      cursor = pos ? { x: pos.x, y: pos.y } : null;
      retarget(false);
      schedule();
    },
    setHighlights(cells: readonly Pos[] | null): void {
      highlights = new Set((cells ?? []).map((p) => p.y * width + p.x));
      schedule();
    },
    setHiddenLayers(layers: readonly MapLayer[] | null): void {
      hidden = new Set(layers ?? []);
      schedule();
    },
    getCell(): number {
      return cellW;
    },
    get fit(): boolean {
      return fitOn;
    },
    destroy(): void {
      resizeObs?.disconnect();
      resizeObs = null;
      mql?.removeEventListener('change', onDprChange);
      mql = null;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      canvas?.remove();
      canvas = null;
      ctx = null;
      host = null;
      atlas = null;
    },
  };
  return api;
}
