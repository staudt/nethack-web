import type { ActionType } from './types/action';
import type { DefId } from './types/common';
import type {
  ActionDef,
  HookName,
  HookOptions,
  Hooks,
  Mod,
  ModApi,
  RegisteredHook,
  Registry,
  RoleDef,
  RaceDef,
  TerrainDef,
  TimerDef,
  MonsterDef,
  BrainDef,
  AttackType,
  ObjectDef,
  ObjectClass,
  AppearanceDef,
  StatusDef,
  PerceptionDef,
  TrapDef,
  DungeonDef,
  SpecialLevelDef,
  LevelContent,
  LevelDef,
  SymsetDef,
  OptionDef,
  ThemeRoomsDef,
  ItemNamer,
} from './types/mod';
import { contentLists, specialLevelIssues } from './levelgen/spdef';
import { DEFAULT_DUNGEON } from './dungeon';
import { checkOptionValue } from './options';
import type { OptionKind } from './types/query';
import type { ArmorSlot } from './types/entity';

export interface ModLoadIssue {
  modId: string;
  defId?: string;
  /** Field path within the definition or mod, e.g. `glyph.ch`. */
  path: string;
  reason: string;
}

/** Thrown by `loadMods` with every problem found, not just the first. */
export class ModLoadError extends Error {
  readonly issues: readonly ModLoadIssue[];

  constructor(issues: ModLoadIssue[]) {
    const lines = issues.map(
      (i) => `  - [${i.modId}]${i.defId ? ` ${i.defId}` : ''} ${i.path}: ${i.reason}`,
    );
    super(`Failed to load mods:\n${lines.join('\n')}`);
    this.name = 'ModLoadError';
    this.issues = issues;
  }
}

const HOOK_NAMES: readonly HookName[] = [
  'beforeAction',
  'afterAction',
  'endOfTurn',
  'newGame',
  'newLevel',
  'loadLevel',
  'levelChange',
  'beforeGameOver',
];
const ACTION_TYPES: readonly ActionType[] = ['move', 'wait', 'search', 'answer', 'mod'];
const ATTACK_TYPES: readonly AttackType[] = [
  'claw',
  'bite',
  'kick',
  'butt',
  'touch',
  'sting',
  'hug',
  'spit',
  'engulf',
  'breath',
  'explode',
  'boom',
  'gaze',
  'tentacle',
  'weapon',
  'magic',
  'passive',
];
const SIZES: readonly MonsterDef['size'][] = [
  'tiny',
  'small',
  'medium',
  'large',
  'huge',
  'gigantic',
];
const OBJECT_CLASSES: readonly ObjectClass[] = [
  'weapon',
  'armor',
  'ring',
  'amulet',
  'tool',
  'food',
  'potion',
  'scroll',
  'spellbook',
  'wand',
  'coin',
  'gem',
  'rock',
  'ball',
  'chain',
  'venom',
];
const WAND_DIRS = ['nodir', 'immediate', 'ray'];
const ARMOR_SLOTS: readonly ArmorSlot[] = [
  'body',
  'cloak',
  'shirt',
  'helm',
  'gloves',
  'boots',
  'shield',
];

/** Used when no mod sets a namer: the actual name once discovered, else the description. */
const defaultItemNamer: ItemNamer = (state, defs, item) => {
  const def = defs.object(item.def);
  const app = state.appearances[def.id];
  const known = !app && def.descKey === undefined ? true : state.discovered.includes(def.id);
  const key = known
    ? def.nameKey
    : app
      ? defs.appearance(app).nameKey
      : (def.descKey ?? def.nameKey);
  return { key, params: { count: item.c.item?.quantity ?? 1 } };
};

const MOD_ID = /^[a-z][a-z0-9_-]*$/;
const DEF_NAME = /^[a-z][a-z0-9_-]*$/;

type AnyHook = RegisteredHook & { order: number; seq: number };

/**
 * Runs each mod's `register` in list order and validates everything it defines.
 * Dependencies must appear earlier in the list than the mods that need them.
 */
export function loadMods(mods: readonly Mod[]): Registry {
  const issues: ModLoadIssue[] = [];
  const terrains = new Map<string, TerrainDef>();
  const roles = new Map<string, RoleDef>();
  const roleMods = new Map<string, string>();
  const races = new Map<string, RaceDef>();
  const timers = new Map<string, TimerDef>();
  const monsters = new Map<string, MonsterDef & { mod: string }>();
  const brains = new Map<string, BrainDef>();
  const objects = new Map<string, ObjectDef & { mod: string }>();
  const appearances = new Map<string, AppearanceDef>();
  const statuses: (StatusDef & { mod: string })[] = [];
  const perceptions: PerceptionDef[] = [];
  const traps = new Map<string, TrapDef>();
  const dungeons = new Map<string, DungeonDef & { mod: string }>();
  const levels = new Map<string, LevelDef & { mod: string }>();
  const themeRooms = new Map<string, ThemeRoomsDef>();
  const symsets = new Map<string, SymsetDef & { mod: string }>();
  const options = new Map<string, OptionDef>();
  let itemNamer: ItemNamer = defaultItemNamer;
  const actions: (ActionDef & { mod: string })[] = [];
  const builtinHandlers = new Map<ActionType, string>();
  const allIds = new Set<string>();
  const hooks: AnyHook[] = [];
  const loaded: { id: string; version: string }[] = [];
  let seq = 0;

  mods.forEach((mod, order) => {
    const modId = typeof mod.id === 'string' ? mod.id : '?';
    const issue = (path: string, reason: string, defId?: string): void => {
      issues.push(defId === undefined ? { modId, path, reason } : { modId, defId, path, reason });
    };

    if (!MOD_ID.test(modId)) issue('id', `mod id must match ${MOD_ID}`);
    if (loaded.some((m) => m.id === modId)) issue('id', 'duplicate mod id');
    if (typeof mod.version !== 'string' || mod.version === '')
      issue('version', 'must be a non-empty string');
    if (typeof mod.register !== 'function') issue('register', 'must be a function');

    for (const dep of mod.dependsOn ?? []) {
      if (dep === modId) issue('dependsOn', 'mod depends on itself');
      else if (loaded.some((m) => m.id === dep)) continue;
      else if (mods.some((m) => m.id === dep))
        issue('dependsOn', `depends on '${dep}', which must be listed before it`);
      else issue('dependsOn', `depends on unknown mod '${dep}'`);
    }

    const checkId = (id: unknown, kind: string): id is DefId => {
      if (typeof id !== 'string') {
        issue('id', `${kind} id must be a string`);
        return false;
      }
      const [ns, name, ...rest] = id.split(':');
      if (ns !== modId || name === undefined || !DEF_NAME.test(name) || rest.length > 0) {
        issue('id', `${kind} id must be '${modId}:<name>' with name matching ${DEF_NAME}`, id);
        return false;
      }
      if (allIds.has(id)) {
        issue('id', 'duplicate definition id', id);
        return false;
      }
      allIds.add(id);
      return true;
    };
    const str = (v: unknown, path: string, id: string): void => {
      if (typeof v !== 'string' || v === '') issue(path, 'must be a non-empty string', id);
    };
    const bool = (v: unknown, path: string, id: string): void => {
      if (typeof v !== 'boolean') issue(path, 'must be a boolean', id);
    };
    const fn = (v: unknown, path: string, id: string): void => {
      if (typeof v !== 'function') issue(path, 'must be a function', id);
    };

    // ref: src/role.c genders[], aligns[]
    const choiceList = (
      v: unknown,
      path: string,
      id: string,
      allowed: readonly unknown[],
    ): void => {
      if (!Array.isArray(v) || v.length === 0) return issue(path, 'must be a non-empty array', id);
      if (v.some((x) => !allowed.includes(x)) || new Set(v).size !== v.length)
        issue(
          path,
          `must hold distinct values of ${allowed.map((a) => JSON.stringify(a)).join(', ')}`,
          id,
        );
    };
    const genders = (v: unknown, id: string): void =>
      choiceList(v, 'genders', id, ['male', 'female']);
    const aligns = (v: unknown, id: string): void => choiceList(v, 'aligns', id, [1, 0, -1]);

    const glyph = (g: unknown, id: string): void => {
      if (typeof g !== 'object' || g === null) return issue('glyph', 'must be { ch, fg }', id);
      const { ch, fg } = g as { ch?: unknown; fg?: unknown };
      if (typeof ch !== 'string' || [...ch].length !== 1)
        issue('glyph.ch', 'must be exactly one character', id);
      str(fg, 'glyph.fg', id);
    };

    let open = true;
    // A late call can't be reported as an issue (loading may have finished), so it throws.
    const guard = (what: string): true => {
      if (!open)
        throw new Error(
          `[${modId}] ${what} called after register() returned; registration must be synchronous`,
        );
      return true;
    };

    const api: ModApi = {
      defineTerrain(d) {
        if (!guard('defineTerrain') || !checkId(d.id, 'terrain')) return;
        str(d.nameKey, 'nameKey', d.id);
        bool(d.passable, 'passable', d.id);
        bool(d.opaque, 'opaque', d.id);
        if (d.door !== undefined && !['closed', 'locked', 'open', 'doorway'].includes(d.door))
          issue('door', "must be 'closed', 'locked', 'open' or 'doorway'", d.id);
        if (d.stairs !== undefined && !['up', 'down'].includes(d.stairs))
          issue('stairs', "must be 'up' or 'down'", d.id);
        if (d.liquid !== undefined && !['water', 'lava'].includes(d.liquid))
          issue('liquid', "must be 'water' or 'lava'", d.id);
        glyph(d.glyph, d.id);
        terrains.set(d.id, d);
      },
      defineRole(d) {
        if (!guard('defineRole') || !checkId(d.id, 'role')) return;
        str(d.nameKey, 'nameKey', d.id);
        if (!Number.isInteger(d.speed) || d.speed <= 0)
          issue('speed', 'must be a positive integer', d.id);
        glyph(d.glyph, d.id);
        if (d.movement !== undefined) fn(d.movement, 'movement', d.id);
        if (d.nameKeyFemale !== undefined) str(d.nameKeyFemale, 'nameKeyFemale', d.id);
        if (!Array.isArray(d.races) || d.races.length === 0)
          issue('races', 'must be a non-empty array', d.id);
        else if (
          d.races.some((r) => typeof r !== 'string') ||
          new Set(d.races).size !== d.races.length
        )
          issue('races', 'must hold distinct race ids', d.id);
        genders(d.genders, d.id);
        aligns(d.aligns, d.id);
        if (d.order !== undefined && !Number.isInteger(d.order))
          issue('order', 'must be an integer', d.id);
        roles.set(d.id, d);
        roleMods.set(d.id, modId);
      },
      defineRace(d) {
        if (!guard('defineRace') || !checkId(d.id, 'race')) return;
        str(d.nameKey, 'nameKey', d.id);
        str(d.adjKey, 'adjKey', d.id);
        genders(d.genders, d.id);
        aligns(d.aligns, d.id);
        races.set(d.id, d);
      },
      defineAction(d) {
        if (!guard('defineAction') || !checkId(d.id, 'action')) return;
        str(d.labelKey, 'labelKey', d.id);
        fn(d.offer, 'offer', d.id);
        fn(d.perform, 'perform', d.id);
        if (!ACTION_TYPES.includes(d.handles)) {
          issue('handles', `must be one of ${ACTION_TYPES.join(', ')}`, d.id);
        } else if (d.handles !== 'mod') {
          const prev = builtinHandlers.get(d.handles);
          if (prev !== undefined)
            issue('handles', `'${d.handles}' is already handled by ${prev}`, d.id);
          else builtinHandlers.set(d.handles, d.id);
        }
        actions.push({ ...d, mod: modId });
      },
      defineMonster(d) {
        if (!guard('defineMonster') || !checkId(d.id, 'monster')) return;
        str(d.nameKey, 'nameKey', d.id);
        glyph(d.glyph, d.id);
        const int = (v: unknown, path: string, min: number, max: number): void => {
          if (!Number.isInteger(v) || (v as number) < min || (v as number) > max)
            issue(path, `must be an integer in [${min}, ${max}]`, d.id);
        };
        // C's `schar mlevel`: the demon princes are above 50 (Asmodeus is 105)
        int(d.level, 'level', -1, 127);
        int(d.speed, 'speed', 0, 50);
        int(d.ac, 'ac', -20, 20);
        int(d.mr, 'mr', 0, 100);
        int(d.alignment, 'alignment', -128, 127);
        int(d.frequency, 'frequency', 0, 7);
        int(d.difficulty, 'difficulty', 0, 100);
        int(d.weight, 'weight', 0, 100000);
        int(d.nutrition, 'nutrition', 0, 10000);
        for (const [k, v] of [
          ['resists', d.resists],
          ['conveys', d.conveys],
        ] as const)
          if (!Array.isArray(v) || v.some((f) => typeof f !== 'string' || f === ''))
            issue(k, 'must be an array of non-empty strings', d.id);
        if (!Array.isArray(d.attacks) || d.attacks.length > 6)
          issue('attacks', 'must be an array of at most 6 attacks', d.id);
        else
          d.attacks.forEach((a, i) => {
            if (!ATTACK_TYPES.includes(a.at))
              issue(`attacks[${i}].at`, `must be one of ${ATTACK_TYPES.join(', ')}`, d.id);
            str(a.ad, `attacks[${i}].ad`, d.id);
            int(a.n, `attacks[${i}].n`, 0, 100);
            // up to 255 sides: C keeps the dice in a uchar (the black dragon's 1d255 disintegration)
            int(a.d, `attacks[${i}].d`, 0, 255);
          });
        if (!SIZES.includes(d.size)) issue('size', `must be one of ${SIZES.join(', ')}`, d.id);
        if (d.group !== null && d.group !== 'small' && d.group !== 'large')
          issue('group', "must be 'small', 'large' or null", d.id);
        for (const [k, v] of [
          ['flags', d.flags],
          ['genFlags', d.genFlags],
        ] as const)
          if (!Array.isArray(v) || v.some((f) => typeof f !== 'string' || f === ''))
            issue(k, 'must be an array of non-empty strings', d.id);
        if (typeof d.brain !== 'string') issue('brain', 'must be a brain id', d.id);
        monsters.set(d.id, { ...d, mod: modId });
      },
      defineBrain(d) {
        if (!guard('defineBrain') || !checkId(d.id, 'brain')) return;
        fn(d.act, 'act', d.id);
        if (d.movement !== undefined) fn(d.movement, 'movement', d.id);
        brains.set(d.id, d);
      },
      defineObject(d) {
        if (!guard('defineObject') || !checkId(d.id, 'object')) return;
        str(d.nameKey, 'nameKey', d.id);
        if (d.descKey !== undefined) str(d.descKey, 'descKey', d.id);
        if (!OBJECT_CLASSES.includes(d.class))
          issue('class', `must be one of ${OBJECT_CLASSES.join(', ')}`, d.id);
        glyph(d.glyph, d.id);
        const int = (v: unknown, path: string, min: number, max: number): void => {
          if (!Number.isInteger(v) || (v as number) < min || (v as number) > max)
            issue(path, `must be an integer in [${min}, ${max}]`, d.id);
        };
        int(d.prob, 'prob', 0, 1000);
        int(d.weight, 'weight', 0, 100000);
        int(d.cost, 'cost', 0, 100000);
        int(d.delay, 'delay', 0, 100);
        str(d.material, 'material', d.id);
        bool(d.merge, 'merge', d.id);
        bool(d.magic, 'magic', d.id);
        const dice = (v: unknown, path: string): void => {
          if (!Array.isArray(v) || v.length !== 2) return issue(path, 'must be [n, d]', d.id);
          int(v[0], `${path}[0]`, 0, 100);
          int(v[1], `${path}[1]`, 0, 100);
        };
        if (d.weapon !== undefined) {
          dice(d.weapon.small, 'weapon.small');
          dice(d.weapon.large, 'weapon.large');
          int(d.weapon.hitBonus, 'weapon.hitBonus', -20, 20);
          str(d.weapon.skill, 'weapon.skill', d.id);
          bool(d.weapon.bimanual, 'weapon.bimanual', d.id);
          if (!['pierce', 'slash', 'whack'].includes(d.weapon.kind))
            issue('weapon.kind', "must be 'pierce', 'slash' or 'whack'", d.id);
          if (
            d.weapon.role !== undefined &&
            !['launcher', 'ammo', 'missile'].includes(d.weapon.role)
          )
            issue('weapon.role', "must be 'launcher', 'ammo' or 'missile'", d.id);
        }
        if (d.armor !== undefined) {
          if (!ARMOR_SLOTS.includes(d.armor.slot))
            issue('armor.slot', `must be one of ${ARMOR_SLOTS.join(', ')}`, d.id);
          int(d.armor.ac, 'armor.ac', -20, 20);
          int(d.armor.mc, 'armor.mc', 0, 3);
        }
        if (d.class === 'armor' && d.armor === undefined)
          issue('armor', 'armor objects need armor stats', d.id);
        if (d.food !== undefined) int(d.food.nutrition, 'food.nutrition', 0, 10000);
        if (d.prop !== undefined) str(d.prop, 'prop', d.id);
        if (d.wand !== undefined && !WAND_DIRS.includes(d.wand.dir))
          issue('wand.dir', `must be one of ${WAND_DIRS.join(', ')}`, d.id);
        if (d.class === 'wand' && d.wand === undefined)
          issue('wand', 'wand objects need wand.dir', d.id);
        if (d.container !== undefined) {
          if (d.container.capacity !== null)
            int(d.container.capacity, 'container.capacity', 0, 100000);
          bool(d.container.box, 'container.box', d.id);
          if (d.container.holding !== undefined)
            bool(d.container.holding, 'container.holding', d.id);
        }
        if (d.spellbook !== undefined) int(d.spellbook.level, 'spellbook.level', 0, 7);
        if (d.class === 'spellbook' && d.spellbook === undefined)
          issue('spellbook', 'spellbook objects need spellbook.level', d.id);
        if (d.boulder !== undefined && (d.boulder as unknown) !== true)
          issue('boulder', 'must be true when given', d.id);
        if (d.use !== undefined) fn(d.use, 'use', d.id);
        if (d.zap !== undefined) fn(d.zap, 'zap', d.id);
        objects.set(d.id, { ...d, mod: modId });
      },
      defineAppearance(d) {
        if (!guard('defineAppearance') || !checkId(d.id, 'appearance')) return;
        str(d.nameKey, 'nameKey', d.id);
        if (!OBJECT_CLASSES.includes(d.class))
          issue('class', `must be one of ${OBJECT_CLASSES.join(', ')}`, d.id);
        glyph(d.glyph, d.id);
        appearances.set(d.id, d);
      },
      defineStatus(d) {
        if (!guard('defineStatus') || !checkId(d.id, 'status')) return;
        str(d.field, 'field', d.id);
        fn(d.value, 'value', d.id);
        statuses.push({ ...d, mod: modId });
      },
      definePerception(d) {
        if (!guard('definePerception') || !checkId(d.id, 'perception')) return;
        const parts = [
          'blind',
          'senses',
          'shownAs',
          'hides',
          'self',
          'lights',
          'overlays',
          'xray',
          'confine',
          'lookAt',
        ] as const;
        if (!parts.some((k) => d[k] !== undefined))
          issue('definePerception', `needs at least one of ${parts.join(', ')}`, d.id);
        for (const k of parts) if (d[k] !== undefined) fn(d[k], k, d.id);
        perceptions.push(d);
      },
      defineTrap(d) {
        if (!guard('defineTrap') || !checkId(d.id, 'trap')) return;
        str(d.nameKey, 'nameKey', d.id);
        glyph(d.glyph, d.id);
        if (d.hole !== undefined) bool(d.hole, 'hole', d.id);
        traps.set(d.id, d);
      },
      defineDungeon(d) {
        if (!guard('defineDungeon') || !checkId(d.id, 'dungeon')) return;
        str(d.nameKey, 'nameKey', d.id);
        const posInt = (v: unknown, path: string): void => {
          if (!Number.isInteger(v) || (v as number) < 1)
            issue(path, 'must be an integer >= 1', d.id);
        };
        const range = (v: unknown, path: string): void => {
          if (v !== undefined && (!Number.isInteger(v) || (v as number) < 0))
            issue(path, 'must be an integer >= 0', d.id);
        };
        if (d.levels !== undefined) {
          posInt(d.levels.base, 'levels.base');
          range(d.levels.range, 'levels.range');
        }
        if (d.entry !== undefined) {
          str(d.entry.from, 'entry.from', d.id);
          // with a chain level the base is relative to it and may be any integer
          if (d.entry.chain === undefined) posInt(d.entry.base, 'entry.base');
          else {
            str(d.entry.chain, 'entry.chain', d.id);
            if (!Number.isInteger(d.entry.base)) issue('entry.base', 'must be an integer', d.id);
          }
          range(d.entry.range, 'entry.range');
          if (d.entry.dir !== undefined && d.entry.dir !== 'up' && d.entry.dir !== 'down')
            issue('entry.dir', "must be 'up' or 'down'", d.id);
          if (
            d.entry.stairs !== undefined &&
            d.entry.stairs !== 'both' &&
            d.entry.stairs !== 'child' &&
            d.entry.stairs !== 'portal'
          )
            issue('entry.stairs', "must be 'both', 'child' or 'portal'", d.id);
        }
        if (d.entryLevel !== undefined) {
          if (!Number.isInteger(d.entryLevel)) issue('entryLevel', 'must be an integer', d.id);
          else if (d.entry === undefined)
            issue('entryLevel', 'the root dungeon has no branch stairs to arrive by', d.id);
          else if (d.entryLevel < 0 && d.levels === undefined)
            issue('entryLevel', 'cannot count from the bottom of an endless dungeon', d.id);
        }
        if (d.filler !== undefined) str(d.filler, 'filler', d.id);
        if (d.mazeFiller !== undefined) {
          const mf: unknown = d.mazeFiller;
          if (typeof mf !== 'object' || mf === null) issue('mazeFiller', 'must be an object', d.id);
          else {
            str(d.mazeFiller.below, 'mazeFiller.below', d.id);
            str(d.mazeFiller.def, 'mazeFiller.def', d.id);
            posInt(d.mazeFiller.roomsOneIn, 'mazeFiller.roomsOneIn');
            if (d.filler !== undefined)
              issue('mazeFiller', 'a dungeon with a filler makes no other levels', d.id);
          }
        }
        if (d.special !== undefined) {
          if (!Array.isArray(d.special)) issue('special', 'must be an array', d.id);
          else
            d.special.forEach((sp, i) => {
              const at = `special[${i}]`;
              if (typeof sp !== 'object' || sp === null)
                return issue(at, 'must be an object', d.id);
              str(sp.id, `${at}.id`, d.id);
              if (d.special?.some((o, j) => j < i && o.id === sp.id))
                issue(`${at}.id`, `duplicate special level '${sp.id}'`, d.id);
              str(sp.nameKey, `${at}.nameKey`, d.id);
              if (!Number.isInteger(sp.base) || sp.base === 0)
                issue(`${at}.base`, 'must be a non-zero integer', d.id);
              range(sp.range, `${at}.range`);
              if (
                sp.chance !== undefined &&
                (!Number.isInteger(sp.chance) || sp.chance < 0 || sp.chance > 100)
              )
                issue(`${at}.chance`, 'must be an integer 0..100', d.id);
              if (!Array.isArray(sp.variants) || sp.variants.length === 0)
                issue(`${at}.variants`, 'must be a non-empty array of LevelDef ids', d.id);
              if (sp.roleVariants !== undefined) {
                const rv: unknown = sp.roleVariants;
                if (typeof rv !== 'object' || rv === null || Array.isArray(rv))
                  issue(`${at}.roleVariants`, 'must be an object of LevelDef id lists', d.id);
                else
                  for (const [role, list] of Object.entries(sp.roleVariants))
                    if (!Array.isArray(list) || list.length === 0)
                      issue(
                        `${at}.roleVariants.${role}`,
                        'must be a non-empty array of LevelDef ids',
                        d.id,
                      );
              }
              if (sp.town !== undefined && typeof sp.town !== 'boolean')
                issue(`${at}.town`, 'must be a boolean', d.id);
              // the base must be inside the dungeon however few levels it rolls
              const fewest = d.levels?.base;
              if (sp.chain !== undefined) {
                str(sp.chain, `${at}.chain`, d.id);
                const k = d.special?.findIndex((o) => o.id === sp.chain) ?? -1;
                const target = d.special?.[k];
                if (!target || k >= i)
                  issue(`${at}.chain`, `'${sp.chain}' is not an earlier special level`, d.id);
                else if ((target.chance ?? 100) !== 100)
                  issue(`${at}.chain`, `'${sp.chain}' is not always made (chance 100)`, d.id);
                else if (Number.isInteger(sp.base) && sp.base !== 0) {
                  // ref: level_range(): the chained base must stay inside the dungeon wherever
                  // the chain level goes (checked for the fewest levels it can roll)
                  const span = chainSpan(d.special ?? [], k, fewest);
                  if (
                    span !== null &&
                    (sp.base + span.min < 1 ||
                      (fewest !== undefined && sp.base + span.max > fewest))
                  )
                    issue(
                      `${at}.base`,
                      `leaves the dungeon from '${sp.chain}' (as few as ${String(fewest)} levels)`,
                      d.id,
                    );
                }
              } else if (Number.isInteger(sp.base) && sp.base !== 0) {
                if (fewest === undefined && sp.base < 0)
                  issue(`${at}.base`, 'cannot count from the bottom of an endless dungeon', d.id);
                else if (fewest !== undefined && Math.abs(sp.base) > fewest)
                  issue(`${at}.base`, `is outside the dungeon (as few as ${fewest} levels)`, d.id);
              }
            });
        }
        if (d.roleFiller !== undefined) {
          const rf: unknown = d.roleFiller;
          if (typeof rf !== 'object' || rf === null) issue('roleFiller', 'must be an object', d.id);
          else {
            str(d.roleFiller.split, 'roleFiller.split', d.id);
            if (!d.special?.some((sp) => sp.id === d.roleFiller?.split))
              issue('roleFiller.split', `'${d.roleFiller.split}' is not a special level`, d.id);
            const by: unknown = d.roleFiller.byRole;
            if (typeof by !== 'object' || by === null || Array.isArray(by))
              issue('roleFiller.byRole', 'must be an object of [above, below] pairs', d.id);
            else
              for (const [role, pair] of Object.entries(d.roleFiller.byRole))
                if (!Array.isArray(pair) || pair.length !== 2)
                  issue(`roleFiller.byRole.${role}`, 'must be [above, below] LevelDef ids', d.id);
          }
        }
        if (d.themeRooms !== undefined) str(d.themeRooms, 'themeRooms', d.id);
        dungeons.set(d.id, { ...d, mod: modId });
      },
      defineThemeRooms(d) {
        if (!guard('defineThemeRooms') || !checkId(d.id, 'themeRooms')) return;
        fn(d.generate, 'generate', d.id);
        themeRooms.set(d.id, d);
      },
      defineLevel(d) {
        if (!guard('defineLevel') || !checkId(d.id, 'level')) return;
        for (const [path, reason] of levelDefIssues(d)) issue(path, reason, d.id);
        levels.set(d.id, { ...d, mod: modId });
      },
      defineSymset(d) {
        if (!guard('defineSymset') || !checkId(d.id, 'symset')) return;
        str(d.nameKey, 'nameKey', d.id);
        const oneChar = (v: unknown): boolean => typeof v === 'string' && [...v].length === 1;
        const table = (v: unknown, path: string): v is Record<string, unknown> => {
          if (v === undefined) return false;
          if (typeof v !== 'object' || v === null || Array.isArray(v)) {
            issue(path, 'must be an object', d.id);
            return false;
          }
          return true;
        };
        const glyphs: unknown = d.glyphs;
        if (table(glyphs, 'glyphs'))
          for (const k of Object.keys(glyphs).sort())
            if (!oneChar(glyphs[k])) issue(`glyphs.${k}`, 'must be exactly one character', d.id);
        const classes: unknown = d.classes;
        if (table(classes, 'classes'))
          for (const k of Object.keys(classes).sort()) {
            if (!OBJECT_CLASSES.includes(k as ObjectClass))
              issue(
                `classes.${k}`,
                `unknown object class; expected one of ${OBJECT_CLASSES.join(', ')}`,
                d.id,
              );
            else if (!oneChar(classes[k]))
              issue(`classes.${k}`, 'must be exactly one character', d.id);
          }
        if (d.fg !== undefined) str(d.fg, 'fg', d.id);
        symsets.set(d.id, { ...d, mod: modId });
      },
      defineOption(d) {
        if (!guard('defineOption') || !checkId(d.id, 'option')) return;
        const def = optionDefIssues(d, (path, reason) => issue(path, reason, d.id));
        if (def) options.set(d.id, def);
      },
      setItemNamer(namer) {
        if (!guard('setItemNamer')) return;
        if (typeof namer !== 'function') return issue('setItemNamer', 'must be a function');
        itemNamer = namer;
      },
      defineTimer(d) {
        if (!guard('defineTimer') || !checkId(d.id, 'timer')) return;
        fn(d.fire, 'fire', d.id);
        timers.set(d.id, d);
      },
      on<K extends HookName>(name: K, hookFn: Hooks[K], opts?: HookOptions) {
        if (!guard(`on('${String(name)}')`)) return;
        if (!HOOK_NAMES.includes(name)) {
          issue(`on('${String(name)}')`, `unknown hook; expected one of ${HOOK_NAMES.join(', ')}`);
          return;
        }
        const priority = opts?.priority ?? 0;
        if (!Number.isFinite(priority)) issue(`on('${name}').priority`, 'must be a finite number');
        if (typeof hookFn !== 'function') issue(`on('${name}')`, 'handler must be a function');
        hooks.push({ name, mod: modId, priority, fn: hookFn, order, seq: seq++ } as AnyHook & {
          name: HookName;
        });
      },
    };

    if (typeof mod.register === 'function') {
      try {
        mod.register(api);
      } catch (e) {
        issue('register', `threw: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    open = false;
    loaded.push({ id: modId, version: String(mod.version) });
  });

  // Cross-references are checked once every mod has registered.
  for (const t of terrains.values())
    if (t.looksLike !== undefined && !terrains.has(t.looksLike))
      issues.push({
        modId: t.id.split(':')[0] ?? '?',
        defId: t.id,
        path: 'looksLike',
        reason: `unknown terrain '${t.looksLike}'`,
      });
  for (const m of monsters.values())
    if (typeof m.brain === 'string' && !brains.has(m.brain))
      issues.push({
        modId: m.mod,
        defId: m.id,
        path: 'brain',
        reason: `unknown brain '${m.brain}'`,
      });

  for (const d of dungeons.values())
    if (typeof d.filler === 'string' && !levels.has(d.filler))
      issues.push({
        modId: d.mod,
        defId: d.id,
        path: 'filler',
        reason: `unknown level '${d.filler}'`,
      });
  for (const d of dungeons.values())
    if (typeof d.themeRooms === 'string' && !themeRooms.has(d.themeRooms))
      issues.push({
        modId: d.mod,
        defId: d.id,
        path: 'themeRooms',
        reason: `unknown themeRooms '${d.themeRooms}'`,
      });
  for (const d of dungeons.values()) {
    const def: unknown = d.mazeFiller?.def;
    if (typeof def === 'string' && def !== '' && !levels.has(def))
      issues.push({
        modId: d.mod,
        defId: d.id,
        path: 'mazeFiller.def',
        reason: `unknown level '${def}'`,
      });
  }
  for (const d of dungeons.values())
    (Array.isArray(d.special) ? d.special : []).forEach((sp, i) => {
      if (!Array.isArray(sp.variants)) return;
      sp.variants.forEach((v, j) => {
        if (typeof v !== 'string' || !levels.has(v))
          issues.push({
            modId: d.mod,
            defId: d.id,
            path: `special[${i}].variants[${j}]`,
            reason: `unknown level '${String(v)}'`,
          });
      });
    });
  // m24: the role-dependent levels name known roles and levels
  const levelIds = (ids: unknown, d: { mod: string; id: DefId }, path: string): void => {
    if (!Array.isArray(ids)) return;
    ids.forEach((v, j) => {
      if (typeof v !== 'string' || !levels.has(v))
        issues.push({
          modId: d.mod,
          defId: d.id,
          path: `${path}[${j}]`,
          reason: `unknown level '${String(v)}'`,
        });
    });
  };
  const knownRole = (role: string, d: { mod: string; id: DefId }, path: string): void => {
    if (!roles.has(role as DefId))
      issues.push({ modId: d.mod, defId: d.id, path, reason: `unknown role '${role}'` });
  };
  for (const d of dungeons.values()) {
    (Array.isArray(d.special) ? d.special : []).forEach((sp, i) => {
      const rv: unknown = sp.roleVariants;
      if (typeof rv !== 'object' || rv === null || Array.isArray(rv)) return;
      for (const role of Object.keys(rv).sort()) {
        const path = `special[${i}].roleVariants.${role}`;
        knownRole(role, d, path);
        levelIds((rv as Record<string, unknown>)[role], d, path);
      }
    });
    const by: unknown = d.roleFiller?.byRole;
    if (typeof by !== 'object' || by === null || Array.isArray(by)) continue;
    for (const role of Object.keys(by).sort()) {
      const path = `roleFiller.byRole.${role}`;
      knownRole(role, d, path);
      levelIds((by as Record<string, unknown>)[role], d, path);
    }
  }
  // A role's races must exist and each must share a gender and an alignment with it.
  for (const r of roles.values()) {
    if (!Array.isArray(r.races) || !Array.isArray(r.genders) || !Array.isArray(r.aligns)) continue;
    r.races.forEach((id, i) => {
      const race = races.get(id);
      const at = { modId: roleMods.get(r.id) ?? '?', defId: r.id, path: `races[${i}]` };
      if (!race) issues.push({ ...at, reason: `unknown race '${String(id)}'` });
      else if (
        !Array.isArray(race.genders) ||
        !Array.isArray(race.aligns) ||
        !r.genders.some((g) => race.genders.includes(g)) ||
        !r.aligns.some((a) => race.aligns.includes(a))
      )
        issues.push({
          ...at,
          reason: `race '${id}' shares no gender or no alignment with the role`,
        });
    });
  }
  // A symset's ids must be legend keys; a level's symset must exist.
  const legendKey = (id: string): boolean =>
    terrains.has(id) ||
    roles.has(id) ||
    monsters.has(id) ||
    objects.has(id) ||
    appearances.has(id) ||
    traps.has(id);
  for (const s of symsets.values()) {
    const glyphs: unknown = s.glyphs;
    if (typeof glyphs !== 'object' || glyphs === null) continue;
    for (const k of Object.keys(glyphs).sort())
      if (!legendKey(k))
        issues.push({
          modId: s.mod,
          defId: s.id,
          path: `glyphs.${k}`,
          reason: `unknown legend id '${k}' (a terrain, role, monster, object, appearance or trap)`,
        });
  }
  for (const l of levels.values()) {
    const ref = (path: string, reason: string): void =>
      void issues.push({ modId: l.mod, defId: l.id, path, reason });
    if (typeof l.symset === 'string' && !symsets.has(l.symset))
      ref('symset', `unknown symset '${l.symset}'`);
    if (l.init?.style === 'solidfill' || l.init?.style === 'mines' || l.init?.style === 'mazegrid')
      for (const key of ['fg', 'bg'] as const) {
        const id: unknown = (l.init as Record<string, unknown>)[key];
        if (typeof id === 'string' && !terrains.has(id))
          ref(`init.${key}`, `unknown terrain '${id}'`);
      }
    for (const [prefix, list] of contentLists(l)) {
      if (!Array.isArray(list)) continue;
      (list as LevelContent[]).forEach((c, i) => {
        if (typeof c !== 'object' || c === null) return;
        const known = c.kind === 'monster' ? monsters : c.kind === 'object' ? objects : traps;
        if (typeof c.id === 'string' && !known.has(c.id))
          ref(`${prefix}[${i}].id`, `unknown ${c.kind} '${c.id}'`);
        if (
          c.kind === 'monster' &&
          typeof c.class === 'string' &&
          [...c.class].length === 1 &&
          ![...monsters.values()].some((m) => m.glyph.ch === c.class)
        )
          ref(`${prefix}[${i}].class`, `no monster has glyph '${c.class}'`);
        if (typeof c.montype === 'string') {
          const ok =
            [...c.montype].length === 1
              ? [...monsters.values()].some((m) => m.glyph.ch === c.montype)
              : monsters.has(c.montype);
          if (!ok) ref(`${prefix}[${i}].montype`, `unknown montype '${c.montype}'`);
        }
        const ap: unknown = c.appearAs;
        if (ap !== undefined) {
          const a = ap as { kind?: unknown; id?: unknown };
          const id = typeof a.id === 'string' ? a.id : '';
          const ok =
            c.kind === 'monster' &&
            typeof ap === 'object' &&
            ap !== null &&
            (a.kind === 'object'
              ? objects.has(id)
              : a.kind === 'furniture'
                ? terrains.has(id) || appearances.has(id)
                : a.kind === 'monster' && monsters.has(id));
          if (!ok) ref(`${prefix}[${i}].appearAs`, `bad appearAs ${JSON.stringify(ap)}`);
        }
      });
    }
  }
  const dungeonList = orderDungeons(dungeons, issues);

  if (issues.length > 0) throw new ModLoadError(issues);

  const sortedHooks = [...hooks].sort(
    (a, b) => b.priority - a.priority || a.order - b.order || a.seq - b.seq,
  ) as (AnyHook & { name: HookName })[];
  const byName = new Map<HookName, RegisteredHook[]>();
  for (const name of HOOK_NAMES) {
    byName.set(
      name,
      sortedHooks
        .filter((h) => h.name === name)
        .map(({ mod, priority, fn }) => ({ mod, priority, fn })),
    );
  }
  const terrainList = [...terrains.values()];
  const roleList = [...roles.values()];
  const raceList = [...races.values()];

  const registry: Registry = {
    mods: loaded,
    terrain(id) {
      const t = terrains.get(id);
      if (!t) throw new Error(`Unknown terrain '${id}'`);
      return t;
    },
    hasTerrain: (id) => terrains.has(id),
    role(id) {
      const r = roles.get(id);
      if (!r) throw new Error(`Unknown role '${id}'`);
      return r;
    },
    race(id) {
      const r = races.get(id);
      if (!r) throw new Error(`Unknown race '${id}'`);
      return r;
    },
    timer(id) {
      const t = timers.get(id);
      if (!t) throw new Error(`Unknown timer '${id}'`);
      return t;
    },
    hasTimer: (id) => timers.has(id),
    monster(id) {
      const m = monsters.get(id);
      if (!m) throw new Error(`Unknown monster '${id}'`);
      return m;
    },
    isMonster: (id) => monsters.has(id),
    object(id) {
      const o = objects.get(id);
      if (!o) throw new Error(`Unknown object '${id}'`);
      return o;
    },
    isObject: (id) => objects.has(id),
    appearance(id) {
      const a = appearances.get(id);
      if (!a) throw new Error(`Unknown appearance '${id}'`);
      return a;
    },
    isAppearance: (id) => appearances.has(id),
    trap(id) {
      const t = traps.get(id);
      if (!t) throw new Error(`Unknown trap '${id}'`);
      return t;
    },
    isTrap: (id) => traps.has(id),
    dungeon(id) {
      const d = dungeonList.find((x) => x.id === id);
      if (!d) throw new Error(`Unknown dungeon '${id}'`);
      return d;
    },
    dungeons: dungeonList,
    themeRooms(id) {
      const t = themeRooms.get(id);
      if (!t) throw new Error(`Unknown themeRooms '${id}'`);
      return t;
    },
    level(id) {
      const l = levels.get(id);
      if (!l) throw new Error(`Unknown level '${id}'`);
      return l;
    },
    levels: [...levels.values()],
    symset(id) {
      const s = symsets.get(id);
      if (!s) throw new Error(`Unknown symset '${id}'`);
      return s;
    },
    symsets: [...symsets.values()],
    option(id) {
      const o = options.get(id);
      if (!o) throw new Error(`Unknown option '${id}'`);
      return o;
    },
    hasOption: (id) => options.has(id),
    options: [...options.values()],
    itemName: (state, item) => itemNamer(state, registry, item),
    objects: [...objects.values()],
    appearances: [...appearances.values()],
    statuses,
    perceptions,
    traps: [...traps.values()],
    brain(id) {
      const b = brains.get(id);
      if (!b) throw new Error(`Unknown brain '${id}'`);
      return b;
    },
    monsters: [...monsters.values()],
    roles: roleList,
    races: raceList,
    terrains: terrainList,
    actions,
    hooks: <K extends HookName>(name: K) => byName.get(name) as RegisteredHook<K>[],
  };
  return Object.freeze(registry);
}

/**
 * The lowest and highest level special level `k` of a dungeon can be placed on when the dungeon
 * has `fewest` levels (undefined: endless), following its own chain; null when that cannot be
 * told (a bad base or chain, reported on its own). ref: src/dungeon.c level_range()
 */
function chainSpan(
  special: readonly SpecialLevelDef[],
  k: number,
  fewest: number | undefined,
  depth = 0,
): { min: number; max: number } | null {
  const sp = special[k];
  if (!sp || !Number.isInteger(sp.base) || depth > special.length) return null;
  const lmax = fewest ?? Infinity;
  let min: number;
  let max: number;
  if (sp.chain !== undefined) {
    const j = special.findIndex((o) => o.id === sp.chain);
    const span = j >= 0 && j < k ? chainSpan(special, j, fewest, depth + 1) : null;
    if (!span) return null;
    min = span.min + sp.base;
    max = span.max + sp.base;
  } else if (sp.base < 0) {
    if (fewest === undefined) return null;
    min = max = fewest + sp.base + 1;
  } else min = max = sp.base;
  const range = typeof sp.range === 'number' && sp.range > 0 ? sp.range : 1;
  return { min, max: Math.min(max + range - 1, lmax) };
}

const CONTENT_KINDS = ['monster', 'object', 'trap'];
/** des.monster `align` values (m23). */
const CONTENT_ALIGNS = ['lawful', 'neutral', 'chaotic', 'noalign'];

/**
 * Shape problems of a LevelDef as [path, reason]; references to other defs are checked once
 * every mod has registered. Written for data from anywhere, so nothing is assumed about types.
 */
function levelDefIssues(d: LevelDef): [string, string][] {
  const out: [string, string][] = [];
  const symset: unknown = d.symset;
  if (symset !== undefined && (typeof symset !== 'string' || symset === ''))
    out.push(['symset', 'must be a symset id']);
  const dbd: unknown = d.doorwaysBlockDiagonal;
  if (dbd !== undefined && dbd !== true) out.push(['doorwaysBlockDiagonal', 'must be true']);
  const init: unknown = d.init;
  if (typeof init !== 'object' || init === null) out.push(['init', 'must be an object']);
  else {
    const fields = init as Record<string, unknown>;
    const { style, fg, bg } = fields;
    const bools = style === 'mines' ? ['smoothed', 'joined', 'walled', 'lit'] : ['lit'];
    if (style === 'solidfill' || style === 'mines') {
      if (typeof fg !== 'string' || fg === '') out.push(['init.fg', 'must be a terrain id']);
      if (style === 'mines' && bg !== undefined && (typeof bg !== 'string' || bg === ''))
        out.push(['init.bg', 'must be a terrain id']);
      for (const b of bools)
        if (fields[b] !== undefined && typeof fields[b] !== 'boolean')
          out.push([`init.${b}`, 'must be a boolean']);
    } else if (style === 'maze') {
      const width = (v: unknown): boolean =>
        Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 5;
      const cw = fields.corrwid;
      if (typeof cw === 'object' && cw !== null && !Array.isArray(cw)) {
        const { min, max } = cw as Record<string, unknown>;
        if (!width(min) || !width(max) || (min as number) > (max as number))
          out.push([
            'init.corrwid',
            'must be an integer 1..5 or { min, max } with 1 <= min <= max <= 5',
          ]);
      } else if (cw !== undefined && !width(cw))
        out.push(['init.corrwid', 'must be an integer 1..5']);
      if (fields.wallthick !== undefined && !width(fields.wallthick))
        out.push(['init.wallthick', 'must be an integer 1..5']);
      const de = fields.deadends;
      if (typeof de === 'object' && de !== null && !Array.isArray(de)) {
        const p = (de as Record<string, unknown>).percent;
        if (!Number.isInteger(p) || (p as number) < 0 || (p as number) > 100)
          out.push(['init.deadends', 'must be a boolean or { percent } with an integer 0..100']);
      } else if (de !== undefined && typeof de !== 'boolean')
        out.push(['init.deadends', 'must be a boolean']);
      if (fields.filler !== undefined && typeof fields.filler !== 'boolean')
        out.push(['init.filler', 'must be a boolean']);
      if (fields.filler === true)
        for (const k of ['corrwid', 'wallthick', 'deadends'])
          if (fields[k] !== undefined) out.push([`init.${k}`, 'is not used with filler']);
    } else if (style === 'mazegrid') {
      if (typeof bg !== 'string' || bg === '') out.push(['init.bg', 'must be a terrain id']);
    } else if (style !== 'rooms')
      out.push(['init.style', "must be 'rooms', 'solidfill', 'mines', 'maze' or 'mazegrid'"]);
  }
  out.push(...specialLevelIssues(d));
  for (const [prefix, list] of contentLists(d)) contentIssues(prefix, list, out);
  return out;
}

/** Shape problems of one `contents` list at `prefix`. */
function contentIssues(prefix: string, contents: unknown, out: [string, string][]): void {
  if (!Array.isArray(contents)) return void out.push([prefix, 'must be an array']);
  contents.forEach((c: unknown, i) => {
    const at = `${prefix}[${i}]`;
    if (typeof c !== 'object' || c === null) return void out.push([at, 'must be an object']);
    const {
      kind,
      id,
      class: cls,
      count,
      percent,
      x,
      y,
      peaceful,
      asleep,
      waiting,
      align,
    } = c as Record<string, unknown>;
    if (typeof kind !== 'string' || !CONTENT_KINDS.includes(kind))
      out.push([`${at}.kind`, `must be one of ${CONTENT_KINDS.join(', ')}`]);
    if (id !== undefined && (typeof id !== 'string' || id === ''))
      out.push([`${at}.id`, 'must be a def id']);
    if (cls !== undefined) {
      if (id !== undefined) out.push([`${at}.class`, 'give either id or class, not both']);
      else if (kind === 'trap') out.push([`${at}.class`, 'traps have no classes']);
      else if (kind === 'object' && !OBJECT_CLASSES.includes(cls as ObjectClass))
        out.push([`${at}.class`, `must be one of ${OBJECT_CLASSES.join(', ')}`]);
      else if (kind === 'monster' && (typeof cls !== 'string' || [...cls].length !== 1))
        out.push([`${at}.class`, 'must be one monster glyph character']);
    }
    const nat = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0;
    if (count !== undefined && !nat(count)) {
      const { min, max } = (typeof count === 'object' && count !== null ? count : {}) as Record<
        string,
        unknown
      >;
      if (!nat(min) || !nat(max) || (min as number) > (max as number))
        out.push([`${at}.count`, 'must be an integer >= 0 or { min, max } with 0 <= min <= max']);
    }
    if (percent !== undefined && (!nat(percent) || (percent as number) > 100))
      out.push([`${at}.percent`, 'must be an integer 0..100']);
    if ((x === undefined) !== (y === undefined))
      out.push([`${at}.${x === undefined ? 'x' : 'y'}`, 'give both x and y, or neither']);
    for (const [k, v] of [
      ['x', x],
      ['y', y],
    ] as const)
      if (v !== undefined && !Number.isInteger(v)) out.push([`${at}.${k}`, 'must be an integer']);
    if (peaceful !== undefined) {
      if (typeof peaceful !== 'boolean') out.push([`${at}.peaceful`, 'must be a boolean']);
      else if (kind !== 'monster') out.push([`${at}.peaceful`, 'only monsters can be peaceful']);
    }
    if (asleep !== undefined) {
      if (asleep !== true) out.push([`${at}.asleep`, 'must be true']);
      else if (kind !== 'monster') out.push([`${at}.asleep`, 'only monsters can be asleep']);
    }
    if (waiting !== undefined) {
      if (waiting !== true) out.push([`${at}.waiting`, 'must be true']);
      else if (kind !== 'monster') out.push([`${at}.waiting`, 'only monsters can wait']);
    }
    if (align !== undefined) {
      if (typeof align !== 'string' || !CONTENT_ALIGNS.includes(align))
        out.push([`${at}.align`, `must be one of ${CONTENT_ALIGNS.join(', ')}`]);
      else if (kind !== 'monster') out.push([`${at}.align`, 'only monsters have an align']);
    }
  });
}

/**
 * Root first, then breadth-first, each dungeon's children in registration order. Reports a
 * missing or second root, unknown `entry.from`, an entry below the bottom of its parent, a
 * `chain` that is not an always-made special level of the parent, and
 * dungeons that cannot be reached from the root (a loop).
 */
function orderDungeons(
  dungeons: ReadonlyMap<string, DungeonDef & { mod: string }>,
  issues: ModLoadIssue[],
): DungeonDef[] {
  if (dungeons.size === 0) return [DEFAULT_DUNGEON];
  const all = [...dungeons.values()];
  for (const d of all) {
    if (!d.entry) continue;
    const parent = dungeons.get(d.entry.from);
    if (!parent)
      issues.push({
        modId: d.mod,
        defId: d.id,
        path: 'entry.from',
        reason: `unknown dungeon '${d.entry.from}'`,
      });
    else if (d.entry.chain !== undefined) {
      // ref: src/dungeon.c level_range(): an absent chain level panics, so it must always exist
      const sp = (Array.isArray(parent.special) ? parent.special : []).find(
        (x) => x.id === d.entry?.chain,
      );
      if (!sp)
        issues.push({
          modId: d.mod,
          defId: d.id,
          path: 'entry.chain',
          reason: `'${d.entry.chain}' is not a special level of '${parent.id}'`,
        });
      else if ((sp.chance ?? 100) !== 100)
        issues.push({
          modId: d.mod,
          defId: d.id,
          path: 'entry.chain',
          reason: `special level '${sp.id}' must always exist (chance 100)`,
        });
      else if (sp.base > 0 && sp.base + d.entry.base < 1)
        issues.push({
          modId: d.mod,
          defId: d.id,
          path: 'entry.base',
          reason: `is above the top of '${parent.id}'`,
        });
      else if (
        sp.base > 0 &&
        parent.levels &&
        sp.base + (sp.range || 1) - 1 + d.entry.base > parent.levels.base
      )
        issues.push({
          modId: d.mod,
          defId: d.id,
          path: 'entry.base',
          reason: `is below the bottom of '${parent.id}'`,
        });
    } else if (parent.levels && d.entry.base > parent.levels.base)
      issues.push({
        modId: d.mod,
        defId: d.id,
        path: 'entry.base',
        reason: `is below the bottom of '${parent.id}'`,
      });
  }
  const roots = all.filter((d) => !d.entry);
  if (roots.length !== 1) {
    const d = roots[1] ?? all[0];
    issues.push({
      modId: d?.mod ?? '?',
      ...(d ? { defId: d.id } : {}),
      path: 'entry',
      reason: `exactly one dungeon must have no entry (found ${roots.length})`,
    });
    return all;
  }
  const order = [roots[0] as DungeonDef & { mod: string }];
  for (let q = 0; q < order.length; q++)
    for (const d of all) if (d.entry?.from === order[q]?.id && !order.includes(d)) order.push(d);
  for (const d of all)
    if (!order.includes(d) && dungeons.has(d.entry?.from ?? ''))
      issues.push({
        modId: d.mod,
        defId: d.id,
        path: 'entry.from',
        reason: 'not reachable from the root dungeon',
      });
  return order;
}

/** Throws a ModLoadError if any of `ids` is not a registered terrain. */
export function requireTerrains(
  registry: Registry,
  ids: readonly DefId[],
  requiredBy: string,
): void {
  const missing = ids.filter((id) => !registry.hasTerrain(id));
  if (missing.length > 0) {
    throw new ModLoadError(
      missing.map((id) => ({
        modId: requiredBy,
        defId: id,
        path: 'terrain',
        reason: 'required terrain is not registered',
      })),
    );
  }
}

const OPTION_KINDS: readonly OptionKind[] = ['bool', 'choice', 'set', 'text', 'int'];

/**
 * m33: an OptionDef's shape: its kind, `when`, the keys its kind takes (choices for choice and
 * set, distinct non-empty values; min/max for int; maxLength for text) and a default its own kind
 * keeps. Reports through `issue`; the def as kept (a set's default sorted), or null when broken.
 */
function optionDefIssues(
  d: OptionDef,
  issue: (path: string, reason: string) => void,
): OptionDef | null {
  const before = { n: 0 };
  const report = (path: string, reason: string): void => {
    before.n++;
    issue(path, reason);
  };
  if (typeof d.labelKey !== 'string' || d.labelKey === '')
    report('labelKey', 'must be a non-empty string');
  for (const k of ['helpKey', 'section'] as const)
    if (d[k] !== undefined && (typeof d[k] !== 'string' || d[k] === ''))
      report(k, 'must be a non-empty string');
  if (!OPTION_KINDS.includes(d.kind)) {
    report('kind', `must be one of ${OPTION_KINDS.join(', ')}`);
    return null;
  }
  if (d.when !== 'game' && d.when !== 'new') report('when', "must be 'game' or 'new'");
  const listed = d.kind === 'choice' || d.kind === 'set';
  const choices: unknown = d.choices;
  if (listed) {
    if (!Array.isArray(choices) || choices.length === 0)
      report('choices', 'must be a non-empty array');
    else {
      const seen = new Set<string>();
      (choices as unknown[]).forEach((c, i) => {
        const { value, labelKey } = (c ?? {}) as { value?: unknown; labelKey?: unknown };
        if (typeof value !== 'string' || value === '' || seen.has(value))
          report(`choices[${i}].value`, 'must be a distinct non-empty string');
        else seen.add(value);
        if (typeof labelKey !== 'string' || labelKey === '')
          report(`choices[${i}].labelKey`, 'must be a non-empty string');
      });
    }
  } else if (choices !== undefined) report('choices', `not allowed for kind '${d.kind}'`);
  for (const k of ['min', 'max'] as const) {
    const v: unknown = d[k];
    if (v === undefined) continue;
    if (d.kind !== 'int') report(k, `not allowed for kind '${d.kind}'`);
    else if (typeof v !== 'number' || !Number.isInteger(v)) report(k, 'must be an integer');
  }
  if (typeof d.min === 'number' && typeof d.max === 'number' && d.min > d.max)
    report('max', 'must be >= min');
  const ml: unknown = d.maxLength;
  if (ml !== undefined) {
    if (d.kind !== 'text') report('maxLength', `not allowed for kind '${d.kind}'`);
    else if (typeof ml !== 'number' || !Number.isInteger(ml) || ml < 1)
      report('maxLength', 'must be an integer >= 1');
  }
  if (d.normalize !== undefined && typeof d.normalize !== 'function')
    report('normalize', 'must be a function');
  if (d.changed !== undefined && typeof d.changed !== 'function')
    report('changed', 'must be a function');
  if (before.n > 0) return null;
  const kept = checkOptionValue(d, d.default);
  if (kept === null) {
    report('default', `is not a valid ${d.kind} value for this option`);
    return null;
  }
  return { ...d, default: kept };
}
