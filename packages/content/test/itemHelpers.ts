import {
  allContents,
  createEngine,
  createRng,
  getPlayer,
  inventoryOf,
  type Ctx,
  type Entity,
  type EntityId,
  type GameEvent,
  type GameState,
  type Msg,
  type Params,
  type Rng,
} from '@nh/core';
import { messagesEn, mksobj, vanillaMod, type ItemCtx } from '../src/index';
import { optOf } from '../src/opt';

export const engine = createEngine([vanillaMod]);
export const defs = engine.registry;
export const obj = (id: string) => defs.object(id as never);

export interface TestCtx extends ItemCtx {
  events: GameEvent[];
  /** As the engine's: the prompt becomes the state's pending one (trycall.ts asks after a use). */
  ask: Ctx['ask'];
  /** Timers asked for (not run). */
  scheduled: { delay: number; kind: string }[];
  schedule(delay: number, kind: string, data: unknown): void;
  /** Draws from (and advances) the state's cosmetic stream. */
  cosmetic: Rng;
  /** As the engine's: the option's value in the state, else its default. */
  option: Ctx['option'];
  /** As the engine's: the repeats left of a counted command (none here). */
  multi: Ctx['multi'];
}

/** A minimal Ctx for the item functions; its rng draws from (and advances) the state's. */
export function ctxFor(state: GameState): TestCtx {
  const events: GameEvent[] = [];
  const scheduled: { delay: number; kind: string }[] = [];
  return {
    schedule: (delay, kind) => scheduled.push({ delay, kind }),
    scheduled,
    state,
    rng: createRng(state.rng.core),
    cosmetic: createRng(state.rng.cosmetic),
    defs,
    events,
    option: (id) => optOf(state, defs, id),
    multi: () => state.occupation?.count ?? 0,
    emit: (e) => events.push(e),
    ask: (prompt, handler, data) => {
      state.pendingPrompt = { prompt, handler, data };
    },
    spawn: (e) => {
      const id = state.nextEntityId++;
      state.entities[String(id)] = { ...e, id };
      return id;
    },
    // as the engine's: deleting a container deletes its contents (ref: src/shk.c obfree())
    remove: (id) => {
      for (const inner of allContents(state, id)) delete state.entities[String(inner)];
      delete state.entities[String(id)];
    },
  };
}

export const freshState = (seed = 1): GameState => engine.newGame({ seed }).state;

/**
 * Cancels a pending "Call a bubbly potion:" (trycall.ts, asked after an unidentified type's use
 * showed nothing) the way a player escapes it, so a test about something else can go on.
 */
export function skipCall(state: GameState): void {
  if (state.pendingPrompt?.prompt.id === 'call-type')
    engine.step(state, { type: 'answer', promptId: 'call-type', value: null });
}
export const heroOf = (s: GameState): Entity => getPlayer(s);
export const itemOf = (s: GameState, id: EntityId) => {
  const it = s.entities[String(id)]?.c.item;
  if (!it) throw new Error(`no item ${id}`);
  return it;
};

/** Plain items: no hero kit (nor its discoveries), so tests control the inventory completely. */
export function bareState(seed = 1): GameState {
  const s = freshState(seed);
  for (const k of Object.keys(s.entities)) {
    if (s.entities[k]?.c.item) delete s.entities[k];
  }
  s.modData = {};
  s.discovered = [];
  return s;
}

/**
 * A message's key, or for a You_hear() line (`hear.you`, `hear.barely`, `hear.dream`, m30) the
 * key of what is heard.
 */
export function heardKey(e: { key: string; params?: Msg['params'] }): string {
  const line = e.params?.['line'];
  return /^hear\.(you|barely|dream|feel|feel_dream|see|see_dream)$/.test(e.key) &&
    typeof line === 'object'
    ? line.key
    : e.key;
}

/** Renders a Msg with the English catalog; `{x|an}` adds a/an unless the text starts with a digit or "the "; `{x|the}`, `{x|The}`, `{x|the_s}`, `{x|The_s}` as in the UI ('=Name' is a proper name; '{...}' a message in JSON). */
export function render(msg: Msg | string, cat: Record<string, string> = messagesEn): string {
  if (typeof msg === 'string')
    return msg.startsWith('@')
      ? render({ key: msg.slice(1) }, cat)
      : // a message in JSON ('{...}', '={...}' as a proper name), as the ui reads it
        msg.startsWith('{') || msg.startsWith('={')
        ? render(JSON.parse(msg.replace(/^=/, '')) as Msg, cat)
        : msg.startsWith('=@')
          ? render({ key: msg.slice(2) }, cat) // a proper name with a translated text
          : msg.startsWith('=')
            ? msg.slice(1)
            : msg;
  const tpl = cat[msg.key];
  if (tpl === undefined) throw new Error(`no message ${msg.key}`);
  const params: Params = msg.params ?? {};
  return tpl.replace(/\{(\w+)(?:\|(\w+))?\}/g, (_m, name: string, mod?: string) => {
    const v = params[name];
    const text = v === undefined ? '' : typeof v === 'number' ? String(v) : render(v, cat);
    // the generic modifiers (ui i18n.ts): capitalized, possessive, without "the"
    const up = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
    const poss = (s: string): string =>
      /^it$/i.test(s) ? `${s}s` : s.endsWith('s') ? `${s}'` : `${s}'s`;
    if (mod === 'C') return up(text);
    if (mod === 's') return poss(text);
    if (mod === 'S') return poss(up(text));
    if (mod === 't') return text.replace(/^the /i, '');
    if (mod !== undefined && typeof v === 'string' && v.startsWith('=')) {
      // a proper name: no article ("Orcus appears ..."), capitalized by The/An as in the ui
      const out = mod.endsWith('_s') ? `${text}'s` : text;
      return mod.startsWith('T') || mod === 'An' ? up(out) : out;
    }
    if (mod === 'An') {
      if (/^[0-9]/.test(text)) return text;
      if (/^the /i.test(text)) return text.charAt(0).toUpperCase() + text.slice(1);
      return `${/^[aeiou]/i.test(text) ? 'An' : 'A'} ${text}`;
    }
    if (mod !== undefined && mod !== 'an') {
      const pronoun = typeof v === 'string' && v.startsWith('@pronoun.');
      const poss = mod.endsWith('_s');
      const out = pronoun ? text + (poss ? 's' : '') : `the ${text}${poss ? "'s" : ''}`;
      return mod.startsWith('T') ? out.charAt(0).toUpperCase() + out.slice(1) : out;
    }
    if (mod !== 'an') return text;
    if (/^[0-9]/.test(text) || /^the /i.test(text)) return text;
    return `${/^[aeiou]/i.test(text) ? 'an' : 'a'} ${text}`;
  });
}

// ---- a small level for the item action tests ----
import {
  cellRules,
  computeVisible,
  newMemory,
  type DefId,
  type Level,
  type PlayerAction,
  type StepResult,
} from '@nh/core';
import { T } from '../src/index';

/**
 * Stops random monster generation (`modData.nh.debugMongen`, NetHack's iflags.debug_mongen), so
 * a test's outcome does not hang on whether the seed spawns a monster nearby.
 */
export function quiet(state: GameState): void {
  const nh = (state.modData['nh'] ??= {}) as Record<string, unknown>;
  nh['debugMongen'] = true;
}

/**
 * Drops the kit's random extras, the Valkyrie's oil lamp 1 time in 6 (ref: src/u_init.c
 * u_init_role()) and the second food ration of mksobj_init()'s 1 in 6 pair (m32 step 6), which
 * come and go with any change to the new-game draws, so the hero has the fixed kit, its
 * discoveries (ini_inv() knows the lamp and the potion of oil) and its letters (the lamp is the
 * kit's last item: the letter counter goes back to the one before it).
 */
export function fixedKit(state: GameState): void {
  for (const e of inventoryOf(state, state.playerId)) {
    if (e.def === 'nh:food_ration' && e.c.item) e.c.item.quantity = 1;
    if (e.def === 'nh:oil_lamp') {
      delete state.entities[String(e.id)];
      // ini_inv() made the lamp and the potion of oil known
      state.discovered = state.discovered.filter(
        (d) => d !== 'nh:oil_lamp' && d !== 'nh:potion_of_oil',
      );
      const nh = state.modData['nh'] as { lastinvnr?: number } | undefined;
      if (nh && typeof nh.lastinvnr === 'number') nh.lastinvnr--;
    }
  }
}

/**
 * Hero (with the real kit) on a lit floor strip; other entities are removed and random monster
 * generation is off (`quiet`). `@` marks her.
 */
export function levelSetup(rows: string[] = ['.....', '..@..', '.....'], seed = 1) {
  const { state } = engine.newGame({ seed });
  quiet(state);
  // the replaced level's hidden vault teleporter and niche traps, engravings and disturbed
  // graves are gone
  for (const key of ['vaultTele', 'nicheTraps', 'engr', 'graves', 'levelFeat', 'buried'])
    delete (state.modData['nh'] as Record<string, unknown>)[key];
  for (const k of Object.keys(state.entities)) {
    const e = state.entities[k];
    if (e && !e.c.item && Number(k) !== state.playerId) delete state.entities[k];
    else if (e?.c.item && !e.c.item.carriedBy) delete state.entities[k];
  }
  fixedKit(state);
  const height = rows.length;
  const width = Math.max(...rows.map((r) => r.length));
  const palette: DefId[] = [T.stone, T.floor];
  const cells: number[] = [];
  let start = { x: 0, y: 0 };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const ch = rows[y]?.[x] ?? ' ';
      if (ch === '@') start = { x, y };
      cells.push(ch === ' ' ? 0 : 1);
    }
  const level: Level = {
    id: 'dlvl1',
    depth: 1,
    dungeon: 'nh:main',
    dlevel: 1,
    width,
    height,
    palette,
    cells,
    lit: cells.map(() => 1),
    rooms: [],
    traps: [],
    branch: null,
    up: null,
    down: null,
  };
  state.levels['dlvl1'] = level;
  state.memory['dlvl1'] = newMemory(level);
  delete state.objectMemory['dlvl1']; // the generated level's memories do not carry over
  delete state.monsterMemory['dlvl1'];
  state.currentLevel = 'dlvl1';
  const hero = getPlayer(state);
  if (hero.c.pos) Object.assign(hero.c.pos, { level: 'dlvl1', x: start.x, y: start.y });
  if (hero.c.hp) hero.c.hp = { cur: 500, max: 500 };
  state.visible = computeVisible(level, cellRules(level, defs), start); // the new level in view
  const step = (a: PlayerAction): StepResult => engine.stepAll(state, a);
  const mod = (action: string, args?: Record<string, unknown>): StepResult =>
    step({ type: 'mod', action: action as DefId, ...(args ? { args: args as never } : {}) });
  const msgKeys = (r: StepResult): string[] =>
    r.events.flatMap((e) => (e.type === 'msg' ? [e.key] : []));
  /** All message text of a step, rendered. */
  const text = (r: StepResult): string[] =>
    r.events.flatMap((e) =>
      e.type === 'msg' ? [render({ key: e.key, ...(e.params ? { params: e.params } : {}) })] : [],
    );
  const ctx = ctxFor(state);
  const here = { level: 'dlvl1', x: start.x, y: start.y };
  /** Puts a new item on the hero's cell (or in her inventory with `carry`). */
  const give = (id: string, o: Parameters<typeof mksobj>[2] = {}): EntityId =>
    mksobj(ctx, obj(id), { init: false, ...o });
  const floor = (id: string, o: Parameters<typeof mksobj>[2] = {}): EntityId =>
    give(id, { at: here, ...o });
  const carry = (id: string, o: Parameters<typeof mksobj>[2] = {}): EntityId =>
    give(id, { carriedBy: state.playerId, ...o });
  const letterOf = (id: EntityId) => itemOf(state, id).letter;
  const byLetter = (l: string): EntityId => {
    const e = inventoryOf(state, state.playerId).find((o) => o.c.item?.letter === l);
    if (!e) throw new Error(`no item ${l}`);
    return e.id;
  };
  return {
    state,
    ctx,
    hero,
    step,
    mod,
    msgKeys,
    text,
    give,
    floor,
    carry,
    letterOf,
    byLetter,
    here,
  };
}

/** Makes the kit uncursed (the real kit may be randomly blessed) so names are predictable. */
export function plainKit(state: GameState): void {
  for (const e of inventoryOf(state, state.playerId)) {
    if (e.c.item) e.c.item.buc = 'uncursed';
  }
}

/** "a - an uncursed +1 spear (weapon in right hand)" for an inventory item. */
export function invLine(state: GameState, e: Entity): string {
  return render({
    key: 'inv.menu_item',
    params: { letter: e.c.item?.letter ?? '?', item: defs.itemName(state, e) },
  });
}

/**
 * Keeps bottle occupants out of a test: a potion type of `ids` that looks smoky or milky (a
 * djinni or ghost 1 time in 13 when opened) swaps its appearance with another potion's.
 */
export function plainBottles(state: GameState, ...ids: string[]): void {
  const bottles = new Set(['nh:smoky_potion', 'nh:milky_potion']);
  for (const id of ids) {
    const app = state.appearances[id as never];
    if (app === undefined || !bottles.has(app)) continue;
    const other = Object.keys(state.appearances)
      .sort()
      .find((k) => {
        const a = state.appearances[k as never];
        return (
          k.startsWith('nh:potion_of_') && !ids.includes(k) && a !== undefined && !bottles.has(a)
        );
      });
    if (!other) continue;
    state.appearances[id as never] = state.appearances[other as never] as never;
    state.appearances[other as never] = app;
  }
}
