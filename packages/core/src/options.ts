// m33: game options. Mods define them (`ModApi.defineOption()`); the game holds only the values
// set away from the defaults (`GameState.options`). ref: include/optlist.h; src/options.c
import { canonicalJson } from './hash';
import type { DefId, Json } from './types/common';
import type { OptionDef, Registry } from './types/mod';
import type { OptionView } from './types/query';
import type { GameState } from './types/state';

const copy = <T extends Json>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export const sameJson = (a: Json, b: Json): boolean => canonicalJson(a) === canonicalJson(b);

/**
 * `value` as option `def` keeps it (a set sorted), or null when the def refuses it: the wrong
 * type for its kind, a choice it does not list, a set with an unknown or repeated value, text
 * longer than `maxLength`, an int outside `min`..`max`, or its own `normalize()` saying no.
 */
export function checkOptionValue(def: OptionDef, value: unknown): Json | null {
  const v = kindValue(def, value);
  if (v === null || !def.normalize) return v;
  // the def's answer must still be a value of its kind
  const n = def.normalize(copy(v));
  return n === null ? null : kindValue(def, n);
}

/** `value` as the def's kind keeps it (a set sorted), or null. */
function kindValue(def: OptionDef, value: unknown): Json | null {
  const values = (def.choices ?? []).map((c) => c.value);
  let v: Json;
  switch (def.kind) {
    case 'bool':
      if (typeof value !== 'boolean') return null;
      v = value;
      break;
    case 'choice':
      if (typeof value !== 'string' || !values.includes(value)) return null;
      v = value;
      break;
    case 'set': {
      if (!Array.isArray(value)) return null;
      const list: unknown[] = value;
      if (list.some((x) => typeof x !== 'string' || !values.includes(x))) return null;
      if (new Set(list).size !== list.length) return null;
      v = [...(list as string[])].sort();
      break;
    }
    case 'text':
      if (typeof value !== 'string') return null;
      if (def.maxLength !== undefined && [...value].length > def.maxLength) return null;
      v = value;
      break;
    case 'int':
      if (typeof value !== 'number' || !Number.isInteger(value)) return null;
      if (def.min !== undefined && value < def.min) return null;
      if (def.max !== undefined && value > def.max) return null;
      v = value;
      break;
    default:
      return null;
  }
  return v;
}

/** Option `id`'s value in `state`: the setting, else the default (a copy). Unknown ids throw. */
export function optionValue(registry: Registry, state: Readonly<GameState>, id: DefId): Json {
  const def = registry.option(id);
  return copy(Object.hasOwn(state.options, id) ? (state.options[id] as Json) : def.default);
}

/**
 * Stores `value` for option `id` as the `option` action does and returns the value it had, or
 * null when nothing moved. Throws for an unknown id, a `when: 'new'` option or a refused value.
 */
export function storeOption(
  registry: Registry,
  state: GameState,
  id: DefId,
  value: unknown,
): { def: OptionDef; value: Json; old: Json } | null {
  if (typeof id !== 'string' || !registry.hasOption(id))
    throw new Error(`Unknown option '${String(id)}'`);
  const def = registry.option(id);
  if (def.when === 'new') throw new Error(`Option '${id}' can only be set for a new game`);
  const v = checkOptionValue(def, value);
  if (v === null) throw new Error(`Bad value ${JSON.stringify(value)} for option '${id}'`);
  const old = optionValue(registry, state, id);
  if (sameJson(v, old)) return null;
  if (sameJson(v, def.default)) delete state.options[id];
  else state.options[id] = v;
  return { def, value: copy(v), old };
}

/**
 * The new game's options from the requested ones: each known id with a value its def keeps and
 * that differs from the default; the rest (unknown ids, bad values) are dropped silently, so a
 * stale device preference never blocks a game. Keys in sorted order.
 */
export function resolveOptions(
  registry: Registry,
  requested: Readonly<Record<string, unknown>> | undefined,
): Record<DefId, Json> {
  const out: Record<DefId, Json> = {};
  if (typeof requested !== 'object' || requested === null) return out;
  for (const id of Object.keys(requested).sort()) {
    if (!registry.hasOption(id as DefId)) continue;
    const def = registry.option(id as DefId);
    const v = checkOptionValue(def, requested[id]);
    if (v !== null && !sameJson(v, def.default)) out[id as DefId] = v;
  }
  return out;
}

/** The options as a sheet sees them, in registration order; `state` null: the defaults. */
export function optionViews(registry: Registry, state: Readonly<GameState> | null): OptionView[] {
  return registry.options.map((d) => ({
    id: d.id,
    labelKey: d.labelKey,
    ...(d.helpKey !== undefined ? { helpKey: d.helpKey } : {}),
    ...(d.section !== undefined ? { section: d.section } : {}),
    kind: d.kind,
    ...(d.choices !== undefined
      ? { choices: d.choices.map((c) => ({ value: c.value, labelKey: c.labelKey })) }
      : {}),
    ...(d.min !== undefined ? { min: d.min } : {}),
    ...(d.max !== undefined ? { max: d.max } : {}),
    ...(d.maxLength !== undefined ? { maxLength: d.maxLength } : {}),
    when: d.when,
    default: copy(d.default),
    value: state ? optionValue(registry, state, d.id) : copy(d.default),
  }));
}
