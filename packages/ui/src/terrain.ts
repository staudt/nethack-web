// m33: #terrain, a display mode over the snapshot (plan m33 Q13: no game action, no time,
// nothing in state). ref: src/cmd.c doterrain(); src/detect.c reveal_terrain()

/** A map layer a renderer can hide: creatures, and the cells' `m`, `o`, `t` and `r`. */
export type MapLayer = 'entities' | 'm' | 'o' | 't' | 'r';

/**
 * What a renderer may offer to hide map layers until called with null (the ASCII renderer
 * does). Feature-detected: without it Menu has no Terrain entry.
 */
export interface LayerRenderer {
  setHiddenLayers(layers: readonly MapLayer[] | null): void;
}
export const hasLayers = (r: object): r is LayerRenderer =>
  typeof (r as Partial<LayerRenderer>).setHiddenLayers === 'function';

export interface TerrainView {
  /** The menu's line. */
  labelKey: string;
  /** "Showing known terrain ... only...". */
  shownKey: string;
  hide: readonly MapLayer[];
}

/**
 * doterrain()'s three views of normal play, the first preselected. Monsters (with the
 * remembered-unseen marker) are always hidden; a gas cloud shows only with the traps ("we
 * either show both traps and visible regions or neither"). The explore and wizard mode views
 * (the full map, the levl typ codes) are not ported.
 */
export const TERRAIN_VIEWS: readonly TerrainView[] = [
  // TER_MAP
  {
    labelKey: 'ui.terrain.map',
    shownKey: 'ui.terrain.shown.map',
    hide: ['entities', 'm', 'o', 't', 'r'],
  },
  // TER_MAP | TER_TRP
  {
    labelKey: 'ui.terrain.traps',
    shownKey: 'ui.terrain.shown.traps',
    hide: ['entities', 'm', 'o'],
  },
  // TER_MAP | TER_TRP | TER_OBJ
  {
    labelKey: 'ui.terrain.objects',
    shownKey: 'ui.terrain.shown.objects',
    hide: ['entities', 'm'],
  },
];

/**
 * reveal_terrain()'s refusal: "You are too disoriented for this." while hallucinating, stunned
 * or confused (the status fields the bottom line shows as Hallu, Stun and Conf).
 */
export function terrainDisoriented(status: Readonly<Record<string, string | number>>): boolean {
  // a true or positive field, as the bottom line reads it (status.ts)
  const on = (k: string): boolean => {
    const v = status[k] as unknown;
    return v === true || (typeof v === 'number' && v > 0);
  };
  return on('hallu') || on('stun') || on('conf');
}
