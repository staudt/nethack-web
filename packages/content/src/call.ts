// Naming: #name / #call. "What do you want to name?" offers a monster (do_mgivenname(): a
// given name, mname.ts), C's two inventory entries: a particular object (do_oname(): its own
// name, which can make an artifact) and the type of an object (docall(): "potion called X"), and
// the level's annotation (#annotate's prompt). A monster she can spot also offers "Name <mon>"
// (C's there_cmd_menu() "Name"/"Rename"). ref: src/do_name.c docallcmd() 'm', 'i', 'o' and 'a',
// do_mgivenname(), alreadynamed(), do_oname(), name_ok(), name_from_player(), docall(),
// objtyp_is_callable(), call_ok(); the names show in xname() as "dagger named X" and "potion
// called X" (objnam.ts).
import { deaf } from './deafstate';
import { ebonesOf } from './bonesopt';
import { bumpConduct } from './conduct';
import {
  getPlayer,
  inventoryOf,
  type ActionDef,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type Json,
  type ObjectDef,
  type Pos,
} from '@nh/core';
import { isMinion } from './emin';
import { engulferOf } from './engulfstate';
import { epriOf } from './epri';
import { eshkOf } from './eshk';
import { polyGender } from './gender';
import { askPosition, positionAnswer } from './getpos';
import { isUndetected } from './hidestate';
import { mhe, mhis } from './pronoun';
import { mappearance } from './mimicstate';
import { christenMonst, mgivenname } from './mname';
import { isRider } from './mondata';
import { askAnnotation } from './overview';
import { canSpotMon, monNam, sensemon } from './perception';
import { plname } from './plname';
import { P, hasProp } from './props';
import { animalSound, monSound } from './questmon';
import { helpless } from './shk';
import { mAt } from './wormstate';
import { uSteed } from './steedstate';
import { onameObj, restrictName } from './artiname';
import { PL_PSIZ, artifactName, existArtifact } from './artistate';
import { wipeoutText } from './engr';
import { invOption } from './itemactions';
import { nhData } from './items';
import { isKnown } from './o_init';
import { NOVEL } from './noveltitle';
import { xnameOf } from './objnam';

/** Classes whose unidentified types can be called (the ones our data has with descriptions). */
const CALLABLE: readonly ObjectDef['class'][] = [
  'potion',
  'scroll',
  'weapon',
  'armor',
  'ring',
  'amulet',
  'wand',
  'spellbook',
  'gem',
];

/**
 * Whether the type can be given a name. ref: src/do_name.c objtyp_is_callable(): it has a
 * description (an appearance or `descKey`) and is not identified yet, or it already has a name
 * (so it can be renamed or cleared even after it is identified, as call_ok() allows); never
 * either Amulet of Yendor.
 */
function callable(ctx: Pick<Ctx, 'state' | 'defs'>, def: ObjectDef): boolean {
  // "the Amulet doesn't like being called names": calling a real and a fake one distinct names
  // would tell which is which
  if (def.id === 'nh:amulet_of_yendor' || def.id === 'nh:fake_amulet_of_yendor') return false;
  if (nhData(ctx).called?.[def.id] !== undefined) return true;
  if (!CALLABLE.includes(def.class)) return false;
  const described = def.descKey !== undefined || ctx.state.appearances[def.id] !== undefined;
  return described && !isKnown(ctx.state, ctx.defs, def);
}

/** The callable stacks in the hero's inventory, one per type. */
function candidates(ctx: Ctx): Entity[] {
  const seen = new Set<string>();
  return inventoryOf(ctx.state, ctx.state.playerId).filter((e) => {
    if (seen.has(e.def) || !callable(ctx, ctx.defs.object(e.def))) return false;
    seen.add(e.def);
    return true;
  });
}

/**
 * The name as NetHack stores it: whitespace runs collapse to one space and the ends are trimmed
 * (mungspaces()), then it is cut to PL_PSIZ - 1 characters; null for an empty answer or Escape
 * (cancel). A leading '@' is dropped because message parameters starting with it are read as
 * message keys. ref: src/do_name.c name_from_player()
 */
function nameFromPlayer(value: Json): string | null {
  if (typeof value !== 'string' || value === '') return null;
  return value
    .replace(/[\t\n ]+/g, ' ')
    .trim()
    .slice(0, PL_PSIZ - 1)
    .replace(/^[@{]+/, '')
    .trim();
}

/**
 * What the prompt chain carries (null: the type pick, `item`: the type's name, `type`: the name
 * of a type trycall.ts asked about after a use).
 */
type CallData =
  | { item: number }
  | { type: DefId }
  | { step: 'what' }
  | { step: 'obj' }
  | { oname: number }
  | { step: 'mpos' }
  | { mname: number };

const ask = (ctx: Ctx, prompt: Parameters<Ctx['ask']>[0], data: CallData | null): void =>
  ctx.ask(prompt, 'nh:call', data as unknown as Json);

/** The hero's object with this id, or null. */
function carried(ctx: Ctx, value: Json): Entity | null {
  const e = typeof value === 'number' ? ctx.state.entities[String(value)] : undefined;
  return e?.c.item && e.c.item.carriedBy === ctx.state.playerId ? e : null;
}

/**
 * The objects that can be named, likely ones first: anything but gold; artifacts are listed last
 * (GETOBJ_DOWNPLAY: naming them fails; every object is seen here, dknown).
 * ref: src/do_name.c name_ok()
 */
function nameables(ctx: Ctx): Entity[] {
  const inv = inventoryOf(ctx.state, ctx.state.playerId).filter(
    (e) => ctx.defs.object(e.def).class !== 'coin',
  );
  return [
    ...inv.filter((e) => e.c.item?.artifact === undefined),
    ...inv.filter((e) => e.c.item?.artifact !== undefined),
  ];
}

/** ref: docallcmd() case 'o': getobj("call", call_ok), then docall() */
function pickType(ctx: Ctx): void {
  const list = candidates(ctx);
  if (list.length === 0) {
    ctx.emit({ type: 'msg', key: 'call.nothing' });
    return;
  }
  ask(
    ctx,
    {
      id: 'call-pick',
      kind: 'menu',
      key: 'call.pick',
      cancellable: true,
      options: list.map((e) => invOption(ctx, e)),
    },
    null,
  );
}

/** ref: docallcmd() case 'i': getobj("name", name_ok), then do_oname() */
function pickObject(ctx: Ctx): void {
  const list = nameables(ctx);
  if (list.length === 0) {
    ctx.emit({ type: 'msg', key: 'name.nothing' });
    return;
  }
  ask(
    ctx,
    {
      id: 'name-pick',
      kind: 'menu',
      key: 'name.pick',
      cancellable: true,
      options: list.map((e) => invOption(ctx, e)),
    },
    { step: 'obj' },
  );
}

/**
 * do_oname()'s question: "What do you want to name this elven dagger?" ("these" for a stack),
 * with the object's xname(). The current name is not offered as a default answer (C does that
 * only with EDIT_GETLIN, off by default). ref: src/do_name.c do_oname(), safe_oname()
 */
function askObjectName(ctx: Ctx, obj: Entity): void {
  const plural = (obj.c.item?.quantity ?? 1) > 1;
  ask(
    ctx,
    {
      id: 'name-text',
      kind: 'text',
      key: plural ? 'name.prompt.plural' : 'name.prompt',
      params: { item: xnameOf(ctx.state, ctx.defs, obj) },
      maxLength: PL_PSIZ,
    },
    { oname: obj.id },
  );
}

/**
 * Names one object: an artifact resists; an artifact name the object may not have (restricted,
 * or that artifact already exists) makes the hand slip and scuff one or two letters of it
 * ("While engraving, your hand slips." / "You engrave: "Stimg"."), and the object gets the
 * scuffed name; the right name on the right type makes the artifact (canonical capitalisation;
 * found and known); an all-blank name removes the name. The slip's count comes from the
 * cosmetic rng, as C's rnd_on_display_rng(2), and its letters from the game rng, as C's
 * wipeout_text(). The slip breaks illiterate conduct (no livelog). ref: src/do_name.c do_oname()
 */
function doOname(ctx: Ctx, obj: Entity, name: string): void {
  const it = obj.c.item;
  if (!it) return;
  if (it.artifact !== undefined) {
    // this used to give "The artifact seems to resist the attempt." but resisting is definite
    ctx.emit({
      type: 'msg',
      key: it.name ? 'name.resists' : 'name.resists_artifact',
      params: it.name ? { name: `=${it.name}` } : {},
    });
    return;
  }
  let buf = name;
  // relax restrictions over proper capitalization for artifacts
  const a = artifactName(buf, true);
  if (a && (restrictName(ctx, obj, a.name) || existArtifact(ctx.state, obj.def, a.name))) {
    // substitute canonical spelling before slippage; for "the Foo of Bar", only scuff "Foo of
    // Bar" (it must eventually change a nonspace: the name is a valid artifact name)
    const the = /^the /i.exec(a.name)?.[0] ?? '';
    let rest = a.name.slice(the.length);
    const orig = rest;
    do rest = wipeoutText(ctx.rng, rest, ctx.cosmetic.rnd(2), 0);
    while (rest === orig);
    buf = the + rest;
    ctx.emit({ type: 'msg', key: 'name.slips' });
    ctx.emit({ type: 'msg', key: 'name.engrave', params: { text: `=${buf}` } });
    // violate illiteracy conduct since hero attempted to write a valid artifact name
    bumpConduct(ctx, 'literate');
  } else if (a && a.base === obj.def) {
    // naming will change it into an artifact so use canonical capitalization (Sting or Orcrist)
    buf = a.name;
  }
  onameObj(ctx, obj, buf.replace(/^@+/, ''), 'named', true);
}

// ---------------------------------------------------------------------------------------------
// naming a monster

/** "beautiful", "handsome", "ugly"... by her Charisma. ref: src/apply.c beautiful() */
function beautiful(ctx: Ctx): string {
  const cha = getPlayer(ctx.state).c.attributes?.cha ?? 10;
  const female = polyGender(ctx.state) === 1;
  const w =
    cha >= 25
      ? 'sublime'
      : cha >= 19
        ? 'splendorous'
        : cha >= 16
          ? female
            ? 'beautiful'
            : 'handsome'
          : cha >= 14
            ? female
              ? 'winsome'
              : 'amiable'
            : cha >= 11
              ? 'cute'
              : cha >= 9
                ? 'plain'
                : cha >= 6
                  ? 'homely'
                  : cha >= 4
                    ? 'ugly'
                    : 'hideous';
  return `@beautiful.${w}`;
}

/** The monster on (x, y) of her level, or null. */
function monsterAt(ctx: Ctx, p: Pos): Entity | null {
  const level = getPlayer(ctx.state).c.pos?.level;
  return level === undefined ? null : mAt(ctx.state, level, p.x, p.y);
}

/**
 * The monster she can name on `p`: one she senses, or sees there unhidden and undisguised as an
 * object or furniture (canSpotMon() covers the invisible); the one that swallowed her, on any
 * square around her. ref: do_mgivenname()
 */
function nameableAt(ctx: Ctx, p: Pos): Entity | null {
  const mon = monsterAt(ctx, p);
  if (mon) {
    if (sensemon(ctx, mon)) return mon;
    const ap = mappearance(ctx, mon.id)?.type;
    if (canSpotMon(ctx, mon) && !isUndetected(ctx, mon.id) && ap !== 'object' && ap !== 'furniture')
      return mon;
    return null;
  }
  const engulfer = engulferOf(ctx.state);
  const hp = getPlayer(ctx.state).c.pos;
  if (engulfer !== null && hp && Math.max(Math.abs(p.x - hp.x), Math.abs(p.y - hp.y)) === 1)
    return ctx.state.entities[String(engulfer)] ?? null;
  return null;
}

/** Her steed when she can spot it: the monster her own square names. ref: do_mgivenname() */
function spottedSteed(ctx: Ctx): Entity | null {
  const steed = uSteed(ctx.state);
  return steed && canSpotMon(ctx, steed) ? steed : null;
}

/**
 * #name on a square: herself, her steed when she rides one she can spot, else "This beautiful
 * creature is called Brunhilde and cannot be renamed."; "I see no monster there.", else "What do
 * you want to call the newt?". ref: src/do_name.c do_mgivenname()
 */
function mgivennameAt(ctx: Ctx, p: Pos): void {
  const hp = getPlayer(ctx.state).c.pos;
  const here = !!hp && hp.x === p.x && hp.y === p.y;
  const steed = here ? spottedSteed(ctx) : null;
  if (here && !steed) {
    ctx.emit({
      type: 'msg',
      key: 'mname.self',
      params: { adj: beautiful(ctx), name: plname(ctx) },
    });
    return;
  }
  const mon = steed ?? nameableAt(ctx, p);
  if (!mon) {
    ctx.emit({ type: 'msg', key: 'mname.none' });
    return;
  }
  ask(
    ctx,
    {
      id: 'mname-text',
      kind: 'text',
      key: 'mname.prompt',
      params: { mon: monNam(ctx, mon) },
      maxLength: PL_PSIZ,
    },
    { mname: mon.id },
  );
}

/** Case-insensitive, ignoring spaces, '-' and '_'. ref: src/hacklib.c fuzzymatch() */
const fuzzy = (a: string, b: string): boolean => {
  const f = (s: string): string => s.replace(/[ \-_]/g, '').toLowerCase();
  return f(a) === f(b);
};

/**
 * The name she gave matches the monster's own, or is empty (an attempt to erase it): the reply
 * instead of the refusal. Only names the content knows the text of are compared (a given name, a
 * shopkeeper's), not kind names. ref: src/do_name.c alreadynamed()
 */
function alreadynamed(ctx: Ctx, mon: Entity, name: string): boolean {
  const mnam = monNam(ctx, mon);
  const given = mgivenname(ctx.state, mon.id);
  const eshk = eshkOf(ctx, mon.id);
  const def = ctx.defs.monster(mon.def);
  if (name === '') {
    const nameNotTitle = given !== null || def.flags.includes('pname') || eshk !== null;
    ctx.emit({
      type: 'msg',
      key: nameNotTitle ? 'mname.keep_name' : 'mname.keep_title',
      params: { mon: mnam, his: isRider(def) ? '@pronoun.its' : mhis(ctx, mon) },
    });
    return true;
  }
  const own =
    typeof given === 'string' ? given : eshk ? eshk.shknam.replace(/^[^A-Za-z]/, '') : null;
  if (own !== null && fuzzy(name, own)) {
    if (isRider(def)) ctx.emit({ type: 'msg', key: 'mname.already_rider', params: { mon: mnam } });
    else
      ctx.emit({
        type: 'msg',
        key: 'mname.already',
        params: {
          he: mhe(ctx, mon),
          mon: mnam,
        },
      });
    return true;
  }
  if (mon.def === 'nh:juiblex' && name.toLowerCase() === 'jubilex') {
    ctx.emit({ type: 'msg', key: 'mname.jubilex', params: { mon: mnam, name: `=${name}` } });
    return true;
  }
  return false;
}

/**
 * Names the monster, unless it refuses: uniques ("doesn't like being called names!"), a
 * shopkeeper who can speak ("I'm Izchak, not Fred."), priests, minions, other shopkeepers,
 * ghosts and a dead hero's risen self (EBONES) ("will not accept the name").
 * ref: src/do_name.c do_mgivenname()
 */
function nameMonster(ctx: Ctx, id: EntityId, name: string): void {
  const mon = ctx.state.entities[String(id)];
  if (!mon?.c.monster) return;
  const def = ctx.defs.monster(mon.def);
  const mnam = (): string => monNam(ctx, mon);
  const priest = epriOf(ctx, id) !== null;
  const eshk = eshkOf(ctx, id);
  if (def.genFlags.includes('uniq') && !priest) {
    if (!alreadynamed(ctx, mon, name))
      ctx.emit({ type: 'msg', key: 'mname.uniq', params: { mon: mnam() } });
  } else if (
    eshk &&
    !(deaf(ctx.state) || helpless(ctx, id) || animalSound(monSound(ctx, def, id)))
  ) {
    if (!alreadynamed(ctx, mon, name))
      ctx.emit({
        type: 'msg',
        key: 'mname.shk',
        params: { shk: `=${eshk.shknam.replace(/^[^A-Za-z]/, '')}`, name: `=${name}` },
      });
  } else if (
    priest ||
    isMinion(ctx.state, id) ||
    eshk ||
    mon.def === 'nh:ghost' ||
    ebonesOf(ctx.state, id) !== null
  ) {
    if (!alreadynamed(ctx, mon, name))
      ctx.emit({ type: 'msg', key: 'mname.refuse', params: { mon: mnam(), name: `=${name}` } });
  } else christenMonst(ctx, id, name);
}

/**
 * "Name the newt" on a monster she can spot (not while hallucinating); riding, "Name the saddled
 * pony" on herself (C's getpos() on her own square).
 */
export const mnameAction: ActionDef = {
  id: 'nh:mname',
  labelKey: 'action.nh:mname',
  handles: 'mod',
  offer(ctx, target) {
    if (hasProp(getPlayer(ctx.state), P.HALLUC)) return [];
    let mon: Entity | null;
    let at: Pos;
    if (target.kind === 'self') {
      const hp = getPlayer(ctx.state).c.pos;
      mon = spottedSteed(ctx as Ctx);
      if (!hp || !mon) return [];
      at = hp;
    } else if (target.kind === 'cell') {
      mon = monsterAt(ctx as Ctx, target.pos);
      if (!mon || !nameableAt(ctx as Ctx, target.pos)) return [];
      at = target.pos;
    } else return [];
    return [
      {
        action: { type: 'mod', action: 'nh:mname', args: { x: at.x, y: at.y } },
        labelKey:
          mgivenname(ctx.state, mon.id) === null ? 'action.nh:mname' : 'action.nh:mname.rename',
        params: { mon: monNam(ctx, mon) },
      },
    ];
  },
  perform(ctx, action) {
    const a = action.type === 'mod' ? (action.args as { x?: unknown; y?: unknown }) : undefined;
    if (hasProp(getPlayer(ctx.state), P.HALLUC)) {
      ctx.emit({ type: 'msg', key: 'mname.hallu' });
      return 0;
    }
    if (typeof a?.x === 'number' && typeof a.y === 'number') mgivennameAt(ctx, { x: a.x, y: a.y });
    return 0;
  },
};

export const callAction: ActionDef = {
  id: 'nh:call',
  labelKey: 'action.nh:call',
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: 'nh:call' }, labelKey: 'action.nh:call' }]
      : [],
  // ref: docallcmd(): "What do you want to name?" (a monster, the two inventory entries when she
  // carries something, the level)
  perform(ctx) {
    const inv = inventoryOf(ctx.state, ctx.state.playerId).length > 0;
    ask(
      ctx,
      {
        id: 'call-what',
        kind: 'menu',
        key: 'call.what',
        cancellable: true,
        options: [
          { value: 'm', key: 'call.what.monster', letter: 'm' },
          ...(inv
            ? [
                { value: 'i', key: 'call.what.object', letter: 'i' },
                { value: 'o', key: 'call.what.type', letter: 'o' },
              ]
            : []),
          { value: 'a', key: 'call.what.level', letter: 'a' },
        ],
      },
      { step: 'what' },
    );
    return 0;
  },
  answer(ctx, value, raw) {
    const data = raw as unknown as CallData | null;
    if (data === null) {
      // the type's item was chosen: ask for the name
      const e = carried(ctx, value);
      if (!e?.c.item || !callable(ctx, ctx.defs.object(e.def))) return 0;
      // ref: docall_xname(): the name as for one item, "Call a ruby potion:"
      const one: Entity = { ...e, c: { ...e.c, item: { ...e.c.item, quantity: 1 } } };
      ask(
        ctx,
        {
          id: 'call-name',
          kind: 'text',
          key: 'call.prompt',
          params: { item: xnameOf(ctx.state, ctx.defs, one, { noPoison: true }) },
          maxLength: PL_PSIZ,
        },
        { item: e.id },
      );
      return 0;
    }
    if ('step' in data) {
      if (data.step === 'what') {
        if (value === 'i') pickObject(ctx);
        else if (value === 'o') pickType(ctx);
        else if (value === 'a') askAnnotation(ctx);
        else if (value === 'm') {
          // ref: do_mgivenname()
          if (hasProp(getPlayer(ctx.state), P.HALLUC))
            ctx.emit({ type: 'msg', key: 'mname.hallu' });
          else askPosition(ctx, 'mname.pick', 'nh:call', { step: 'mpos' });
        }
        return 0;
      }
      if (data.step === 'mpos') {
        const p = positionAnswer(value);
        if (p) mgivennameAt(ctx, p);
        return 0;
      }
      const e = carried(ctx, value);
      // do_oname(): "Do this now because there's no point in even asking for a name"
      if (e?.def === NOVEL) {
        const known = isKnown(ctx.state, ctx.defs, NOVEL);
        ctx.emit({
          type: 'msg',
          key: 'name.novel_published',
          params: { item: known ? '@nh:novel' : '@nh:novel.desc' },
        });
      } else if (e && ctx.defs.object(e.def).class !== 'coin') askObjectName(ctx, e);
      return 0;
    }
    // ref: name_from_player(): an empty answer (or Escape) cancels; blanks only remove the name
    const name = nameFromPlayer(value);
    if (name === null) return 0;
    if ('mname' in data) {
      nameMonster(ctx, data.mname, name);
      return 0;
    }
    if ('oname' in data) {
      const e = carried(ctx, data.oname);
      if (e) doOname(ctx, e, name);
      return 0;
    }
    let defId: DefId;
    if ('type' in data) {
      // ref: docall() from trycall(): the type was neither known nor called when asked
      if (!ctx.defs.isObject(data.type)) return 0;
      defId = data.type;
    } else {
      const e = ctx.state.entities[String(data.item)];
      if (!e) return 0;
      defId = e.def;
    }
    const nh = nhData(ctx);
    if (name === '') {
      if (nh.called) delete nh.called[defId];
    } else {
      (nh.called ??= {})[defId] = name;
    }
    return 0;
  },
};

export const CALL_ACTIONS: readonly ActionDef[] = [callAction, mnameAction];
