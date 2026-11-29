import type { DefId, EntityId, Glyph, LevelId, Msg, Pos } from './common';
import type { EquipSlot } from './entity';
import type { ObjectClass } from './mod';

export interface ViewCell {
  /** Remembered terrain glyph key, or null if never seen. */
  g: DefId | null;
  /** Visible this turn. */
  v: boolean;
  /** Top object's shown id: seen now if visible, else remembered. Absent when none. */
  o?: DefId;
  /**
   * A remembered monster on a cell not seen now (live monsters are in `entities`), or, on any
   * cell, a marker such as the remembered-unseen `I` (a legend key that is not a monster def).
   * Drawn under any entity on the cell.
   */
  m?: DefId;
  /** A trap the hero has seen here (a TrapDef id); objects are drawn over it. */
  t?: DefId;
  /**
   * m25: an overlay on a visible cell (`PerceptionDef.overlays`, an AppearanceDef id: a gas
   * cloud), drawn over the terrain, objects and trap and under a marker (`m`) and any creature
   * on the cell. Never remembered: absent once the cell is out of sight. While it is shown the
   * cell's `g` and `o` are what the hero remembers there. ref: src/display.c show_region()
   */
  r?: DefId;
}

/** An item in the hero's inventory, as the player knows it. */
export interface ViewItem {
  id: EntityId;
  letter: string | null;
  /** Shown id (the appearance for randomized objects); a legend key. */
  g: DefId;
  cls: ObjectClass;
  name: Msg;
  equipped: EquipSlot | null;
}

/** A creature (hero or monster). Objects are in `ViewCell.o` and `inventory`. */
export interface ViewEntity {
  id: EntityId;
  g: DefId;
  x: number;
  y: number;
  /** The hero's pet, for highlighting (ref: hilite_pet). */
  tame?: true;
  /** The hero only: she cannot see herself (invisible); renderers may dim or hide her. */
  unseen?: true;
}

export interface ViewPlayer {
  id: EntityId;
  x: number;
  y: number;
}

export type Status = Record<string, string | number>;

export interface ViewSnapshot {
  kind: 'full';
  levelId: LevelId;
  width: number;
  height: number;
  /**
   * Glyphs from defs, already resolved through the level's symbol set when it has one; client
   * mods may override (render-ascii applies `setGlyph()` overrides only while `symset` is absent).
   */
  legend: Record<DefId, Glyph>;
  /**
   * m21: the SymsetDef the level is drawn with (`LevelDef.symset`, the Rogue level's), absent for
   * an ordinary level. Only full snapshots carry it: a level change always sends one.
   */
  symset?: DefId;
  cells: ViewCell[];
  entities: ViewEntity[];
  player: ViewPlayer;
  turn: number;
  status: Status;
  inventory: ViewItem[];
}

export interface ViewDelta {
  kind: 'delta';
  turn: number;
  /** Only changed cells. */
  cells: [index: number, cell: ViewCell][];
  /** Full visible list. */
  entities: ViewEntity[];
  player: ViewPlayer;
  status: Status;
  /** Full inventory list. */
  inventory: ViewItem[];
}

export type ViewUpdate = ViewSnapshot | ViewDelta;

/** Implemented by renderers. Type-only so DOM-free packages can reference it. */
export interface Renderer {
  mount(el: HTMLElementLike): void;
  apply(v: ViewUpdate): void;
  setGlyph(id: DefId, glyph: Glyph): void;
  cellAt(clientX: number, clientY: number): Pos | null;
  resize(): void;
  destroy(): void;
}

/** Structural stand-in for HTMLElement; core compiles without the DOM lib. */
export type HTMLElementLike = object;
