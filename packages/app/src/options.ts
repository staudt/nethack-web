// The device's options: the player's name, the run speed, what the end of the game discloses,
// the new game's character (role, race, gender, alignment) and bones files (m31). Client-side;
// the name and the character go into a new game (core's Character, kept in its save), the options
// themselves never (ref: src/options.c; doc/Guidebook `name`, `runmode`, `disclose`, `role`,
// `race`, `gender`, `align`, `bones`). The movement keys (`nh.keys`, keys.ts) and the zoom (`nh.zoom`,
// the UI's) keep their own storage keys.
//
// m33: `game` keeps the player's game options (core OptionDefs, by id) as preferences: every new
// game is sent them (`new.options`; the core drops what it does not know), and an in-game change
// becomes the preference too (plan m33 Q3). Unknown ids are kept, so a wizard-only option
// survives a normal game.
//
// Storage: localStorage `nh.options` = { version: 1, name?, runmode?, disclose?, role?, race?,
// gender?, align?, bones?, game? }. Reading never throws: missing, broken or unknown data reads as
// the defaults, field by field.
import {
  PL_NAME_MAX,
  canonicalJson,
  checkOptionValue,
  type Alignment,
  type CharacterChoices,
  type DefId,
  type Gender,
  type Json,
  type OptionDef,
  type OptionView,
} from '@nh/core';
import type { Disclose, KeyLayout, MenuEntry } from '@nh/ui';

/** C's runmode values (flags.runmode RUN_TPORT, RUN_LEAP, RUN_STEP, RUN_CRAWL). */
export type RunMode = 'teleport' | 'run' | 'walk' | 'crawl';

export interface ClientOptions {
  name?: string;
  runmode?: RunMode;
  disclose?: Disclose;
  /** The new game's role and race (def ids) or "random"; absent: the menus ask. */
  role?: string;
  race?: string;
  gender?: Gender | 'random';
  align?: Alignment | 'random';
  /**
   * m31: C's `bones` option ("Allow saving and loading bones files", default on): false sends
   * the games no bones files and stores none (the game's own draws happen either way).
   */
  bones?: boolean;
  /** m33: game option preferences by option id (only the ones set away from the default). */
  game?: Record<string, Json>;
}

/** The character options, in the Options sheet's order. */
export const CHARACTER_OPTIONS = ['role', 'race', 'gender', 'align'] as const;
export type CharacterOption = (typeof CHARACTER_OPTIONS)[number];

export const OPTIONS_KEY = 'nh.options';
/** C's PL_NSIZ - 1 (core's PL_NAME_MAX). */
export const NAME_MAX = PL_NAME_MAX;
export const RUNMODES: readonly RunMode[] = ['teleport', 'run', 'walk', 'crawl'];
export const DISCLOSES: readonly Disclose[] = ['ask', 'all', 'none'];
/** Today's pace; C's default is 'run'. */
export const DEFAULT_RUNMODE: RunMode = 'walk';

const isRunMode = (v: unknown): v is RunMode => RUNMODES.includes(v as RunMode);
const isDisclose = (v: unknown): v is Disclose => DISCLOSES.includes(v as Disclose);
const isId = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= 64;
const isGender = (v: unknown): v is Gender | 'random' =>
  v === 'male' || v === 'female' || v === 'random';
const isAlign = (v: unknown): v is Alignment | 'random' =>
  v === -1 || v === 0 || v === 1 || v === 'random';

/**
 * A name as stored: trimmed, at most {@link NAME_MAX} characters, without leading '@', '=' or
 * '{' (core's okName(): message params reserve them); blank is no name.
 */
export function cleanName(text: string): string | undefined {
  const n = text
    .replace(/^[\s@={]+/, '')
    .trim()
    .slice(0, NAME_MAX)
    .trim();
  return n === '' ? undefined : n;
}

export function loadOptions(s: Pick<Storage, 'getItem'> | null): ClientOptions {
  let raw: unknown;
  try {
    const text = s?.getItem(OPTIONS_KEY);
    if (!text) return {};
    raw = JSON.parse(text);
  } catch {
    return {};
  }
  if (typeof raw !== 'object' || raw === null) return {};
  const o = raw as Record<string, unknown>;
  if (o['version'] !== 1) return {};
  const name = typeof o['name'] === 'string' ? cleanName(o['name']) : undefined;
  return {
    ...(name !== undefined ? { name } : {}),
    ...(isRunMode(o['runmode']) ? { runmode: o['runmode'] } : {}),
    ...(isDisclose(o['disclose']) ? { disclose: o['disclose'] } : {}),
    ...(isId(o['role']) ? { role: o['role'] } : {}),
    ...(isId(o['race']) ? { race: o['race'] } : {}),
    ...(isGender(o['gender']) ? { gender: o['gender'] } : {}),
    ...(isAlign(o['align']) ? { align: o['align'] } : {}),
    ...(typeof o['bones'] === 'boolean' ? { bones: o['bones'] } : {}),
    ...gamePrefs(o['game']),
  };
}

/** The stored game preferences: a plain object of JSON values, else none. */
function gamePrefs(v: unknown): { game?: Record<string, Json> } {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  const out: Record<string, Json> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>))
    if (/^[^:]+:[^:]+$/.test(k) && x !== undefined) out[k] = x as Json;
  return Object.keys(out).length > 0 ? { game: out } : {};
}

/**
 * The options as the title's sheet shows them: each option's preference where it has a valid
 * one, else its default.
 */
export function withGamePrefs(
  views: readonly OptionView[],
  game: Readonly<Record<string, Json>> | undefined,
): OptionView[] {
  return views.map((v) => {
    if (!game || !Object.hasOwn(game, v.id)) return v;
    const kept = checkOptionValue(v as unknown as OptionDef, game[v.id]);
    return kept === null ? v : { ...v, value: kept };
  });
}

/** `o` with option `view`'s preference set to `value` (removed when it is the default). */
export function setGamePref(o: ClientOptions, view: OptionView, value: Json): ClientOptions {
  const game: Record<DefId, Json> = { ...(o.game ?? {}) };
  if (canonicalJson(value) === canonicalJson(view.default)) delete game[view.id];
  else game[view.id] = value;
  const next: ClientOptions = { ...o };
  if (Object.keys(game).length > 0) next.game = game;
  else delete next.game;
  return next;
}

/** The character options as words for the menus' parser (`prefsFromWords()`). */
export function characterWords(o: ClientOptions): Partial<Record<CharacterOption, string>> {
  const out: Partial<Record<CharacterOption, string>> = {};
  for (const k of CHARACTER_OPTIONS) {
    const v = o[k];
    if (v !== undefined) out[k] = String(v);
  }
  return out;
}

/** False when storage is missing or refuses (the options then last for this page only). */
export function saveOptions(s: Pick<Storage, 'setItem'> | null, o: ClientOptions): boolean {
  if (!s) return false;
  try {
    s.setItem(OPTIONS_KEY, JSON.stringify({ version: 1, ...o }));
    return true;
  } catch {
    return false;
  }
}

/**
 * The UI's delay between the moves of a run, travel or meal, from the walk pace (one
 * delay_output() per step). Teleport draws nothing until she stops (no delay here; the browser
 * may still paint some steps), run updates every 7th step (one delay per 7 steps, spread over
 * them), crawl adds four more delays per step.
 * ref: src/hack.c runmode_delay_output()
 */
export function runmodeDelay(mode: RunMode, walkMs: number): number {
  switch (mode) {
    case 'teleport':
      return 0;
    case 'run':
      return Math.round(walkMs / 7);
    case 'walk':
      return walkMs;
    case 'crawl':
      return walkMs * 5;
  }
}

const RUNMODE_TEXT: Record<RunMode, string> = {
  teleport: 'teleport (fastest: only where she stops)',
  run: 'run (fast)',
  walk: 'walk (every step)',
  crawl: 'crawl (slow)',
};
const DISCLOSE_TEXT: Record<Disclose, string> = {
  ask: 'ask about each list',
  all: 'show every list',
  none: 'show nothing',
};
type OnOff = 'on' | 'off';
const BONES_TEXT: Record<OnOff, string> = {
  on: 'on (save and find bones files)',
  off: 'off',
};
const LAYOUT_TEXT: Record<KeyLayout, string> = {
  numpad: 'number pad (k kicks)',
  vi: 'vi keys (hjkl move)',
};

export interface OptionsDeps {
  showText(title: string, entries: MenuEntry[], onClose?: () => void): void;
  askText(title: string, initial: string, maxLength: number): Promise<string | null>;
  get(): ClientOptions;
  /** Stores the options and applies them. */
  set(o: ClientOptions): void;
  layout: KeyLayout;
  /** The roles and races and their words; without them the character rows are left out. */
  character?: { choices: CharacterChoices; t(key: string): string };
  /** Saves the game, remembers the other layout and reloads (keys are bound at start-up). */
  switchLayout(): void;
  /** m33: opens the game options sheet; `back` reopens Options. Without it the row is left out. */
  gameOptions?(back: () => void): void;
  resetZoom(): void;
}

/** A sheet of choices; the current one is marked. Picking or Close goes back to Options. */
function choose<T extends string>(
  d: OptionsDeps,
  title: string,
  values: readonly T[],
  text: Record<T, string>,
  current: T,
  pick: (v: T) => void,
  back: () => void,
): void {
  d.showText(
    title,
    values.map((v) => ({
      label: `${text[v]}${v === current ? '  ✓' : ''}`,
      run: () => {
        pick(v);
        back();
      },
    })),
    back,
  );
}

/** The Options sheet: each row opens its choice and comes back; Close runs `onClose`. */
export function openOptions(d: OptionsDeps, onClose?: () => void): void {
  const o = d.get();
  const again = (): void => openOptions(d, onClose);
  const runmode = o.runmode ?? DEFAULT_RUNMODE;
  const disclose = o.disclose ?? 'ask';
  const bones: OnOff = o.bones === false ? 'off' : 'on';
  const entries: MenuEntry[] = [
    {
      label: `Name: ${o.name ?? '(not set)'}`,
      run: () => {
        // ref: src/role.c the "Who are you?" prompt (askname)
        void d.askText('Who are you?', o.name ?? '', NAME_MAX).then((text) => {
          if (text !== null) {
            const next = { ...d.get() };
            const name = cleanName(text);
            if (name === undefined) delete next.name;
            else next.name = name;
            d.set(next);
          }
          again();
        });
      },
    },
    {
      label: `Run speed: ${runmode}`,
      run: () =>
        choose(
          d,
          'Run speed',
          RUNMODES,
          RUNMODE_TEXT,
          runmode,
          (v) => d.set({ ...d.get(), runmode: v }),
          again,
        ),
    },
    {
      label: `End of game: ${DISCLOSE_TEXT[disclose]}`,
      run: () =>
        choose(
          d,
          'At the end of the game',
          DISCLOSES,
          DISCLOSE_TEXT,
          disclose,
          (v) => d.set({ ...d.get(), disclose: v }),
          again,
        ),
    },
    ...(d.character ? characterRows(d, d.character, again) : []),
    ...(d.gameOptions
      ? [{ label: 'Game options', run: () => d.gameOptions?.(again) } satisfies MenuEntry]
      : []),
    {
      // ref: doc/Guidebook `bones`
      label: `Bones files: ${bones}`,
      run: () =>
        choose(
          d,
          'Bones files',
          ['on', 'off'] as const,
          BONES_TEXT,
          bones,
          (v) => {
            const next = { ...d.get() };
            if (v === 'on') delete next.bones;
            else next.bones = false;
            d.set(next);
          },
          again,
        ),
    },
    {
      label: `Movement keys: ${LAYOUT_TEXT[d.layout]}`,
      run: () =>
        choose(
          d,
          'Movement keys (reloads)',
          ['numpad', 'vi'] as const,
          LAYOUT_TEXT,
          d.layout,
          (v) => {
            if (v !== d.layout) d.switchLayout();
          },
          again,
        ),
    },
    {
      label: 'Reset zoom',
      run: () => {
        d.resetZoom();
        again();
      },
    },
  ];
  d.showText('Options', entries, onClose);
}

const OPTION_TITLE: Record<CharacterOption, string> = {
  role: 'Role',
  race: 'Race',
  gender: 'Gender',
  align: 'Alignment',
};
const ALIGN_WORD: Record<Alignment, string> = { [-1]: 'chaotic', 0: 'neutral', 1: 'lawful' };

/**
 * The Role, Race, Gender and Alignment rows: each "ask" (the menus ask every new game),
 * "random", or a value, which skips its menu. ref: doc/Guidebook `role`, `race`, `gender`, `align`
 */
function characterRows(
  d: OptionsDeps,
  ch: { choices: CharacterChoices; t(key: string): string },
  back: () => void,
): MenuEntry[] {
  const { choices, t } = ch;
  const values: Record<CharacterOption, { value: string | number; text: string }[]> = {
    role: choices.roles.map((r) => ({ value: r.id, text: t(r.nameKey) })),
    race: choices.races.map((r) => ({ value: r.id, text: t(r.nameKey) })),
    gender: (['male', 'female'] as const).map((g) => ({ value: g, text: t(`gender.${g}`) })),
    align: ([1, 0, -1] as const).map((a) => ({ value: a, text: t(`align.${ALIGN_WORD[a]}`) })),
  };
  return CHARACTER_OPTIONS.map((k) => {
    const cur = d.get()[k];
    const all = [
      { value: undefined, text: 'ask each game' },
      { value: 'random', text: 'random' },
      ...values[k],
    ];
    const shown =
      cur === undefined ? 'ask' : (all.find((v) => v.value === cur)?.text ?? String(cur));
    return {
      label: `${OPTION_TITLE[k]}: ${shown}`,
      run: () =>
        d.showText(
          OPTION_TITLE[k],
          all.map((v) => ({
            label: `${v.text}${v.value === cur ? '  ✓' : ''}`,
            run: () => {
              const next: ClientOptions = { ...d.get() };
              if (v.value === undefined) delete next[k];
              else Object.assign(next, { [k]: v.value });
              d.set(next);
              back();
            },
          })),
          back,
        ),
    };
  });
}
