// Touchstones and the other gray stones: rubbing an object on one (#rub, or applying it), and
// repricing the unpaid gems on the shop bills once a gem type is learned.
// ref: src/apply.c use_stone(), touchstone_ok(); src/shk.c gem_learned()
//
// The stone asks "What do you want to rub on the stone?" with a menu of her whole inventory
// (getobj()'s any_obj_ok; a known touchstone only suggests gold and unidentified gems, every item
// stays selectable). rub.ts and apply.ts offer the stones and pass the answer here.
import {
  NORMAL_SPEED,
  getPlayer,
  inventoryOf,
  shownId,
  sortedIds,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameState,
  type Json,
  type Msg,
  type Registry,
} from '@nh/core';
import { eshkOf } from './eshk';
import { TOUCHSTONE, isGraystone } from './gem';
import { invOption, prinv } from './itemactions';
import { useup } from './magic';
import { isFlimsy, objResists } from './material';
import { discover, setGemLearned } from './o_init';
import { COLOR_INDEX } from './objects';
import { usesKnown, xnameOf } from './objnam';
import { getCost } from './price';
import { P, hasProp } from './props';
import { raceIs, roleIs } from './urole';

const say = (ctx: Ctx, key: string, params?: Msg['params']): void =>
  ctx.emit({ type: 'msg', key, ...(params ? { params } : {}) });

/** The stone's menu in progress (the prompt's data). */
interface StoneData {
  tstone: EntityId;
}

/** Whether the prompt data is the stone's. */
export const isStoneData = (data: Json): boolean =>
  typeof data === 'object' &&
  data !== null &&
  typeof (data as { tstone?: unknown }).tstone === 'number';

const heroItem = (ctx: Pick<Ctx, 'state'>, id: unknown): Entity | null => {
  if (typeof id !== 'number') return null;
  const e = ctx.state.entities[String(id)];
  return e?.c.item?.carriedBy === ctx.state.playerId ? e : null;
};

/** ".pl" for a stack of more than one stone (C's plur(tstone->quan)). */
const plur = (e: Entity): string => ((e.c.item?.quantity ?? 1) > 1 ? '.pl' : '');

/**
 * The object type's colour as c_obj_colors[] words it ("blue"): its shown glyph's colour, so a
 * gem's randomized colour or a ring's shuffled one. ref: c_obj_colors[objects[otyp].oc_color]
 */
export function objColorWord(state: Readonly<GameState>, defs: Registry, def: DefId): Msg {
  const shown = shownId(state, def);
  const fg = defs.isAppearance(shown)
    ? defs.appearance(shown).glyph.fg
    : defs.isObject(def)
      ? defs.object(def).glyph.fg
      : undefined;
  return { key: `ctrap.color.${(fg !== undefined ? COLOR_INDEX[fg] : undefined) ?? 7}` };
}

/**
 * Rubbing on a gray stone: asks which object (her whole inventory). Takes no time; the answer
 * does the rub. ref: src/apply.c use_stone()
 */
export function useStone(ctx: Ctx, tstone: Entity, handler: DefId): number {
  ctx.ask(
    {
      id: 'rub-stone',
      kind: 'menu',
      key: `stone.what${plur(tstone)}`,
      cancellable: true,
      options: inventoryOf(ctx.state, ctx.state.playerId).map((e) => invOption(ctx, e)),
    },
    handler,
    { tstone: tstone.id } satisfies StoneData as unknown as Json,
  );
  return 0;
}

/** The answer to the stone's menu: rubs the chosen object (a cancel takes no time). */
export function answerStone(ctx: Ctx, value: Json, data: Json): number {
  if (!isStoneData(data)) return 0;
  const tstone = heroItem(ctx, (data as unknown as StoneData).tstone);
  const obj = heroItem(ctx, value);
  if (!tstone || !isGraystone(tstone.def) || !obj) return 0;
  return rubOnStone(ctx, tstone, obj);
}

/**
 * The object rubbed on the stone. Rubbing a lone stone on itself is refused. A cursed
 * touchstone shatters a gem or glass (not a gray stone) unless it resists (80%; an artifact
 * always). Blind, "scritch, scritch"; hallucinating, fractals. A gem on a touchstone that is
 * blessed, or uncursed for an Archeologist or a gnome, identifies both; otherwise glass
 * scratches, other gems and gemstone or mineral rings streak in their colour (on any other gray
 * stone they also scratch). Anything else goes by its material: cloth polishes, liquid wets,
 * wax and wood streak, gold and silver scratch and streak, flimsy things streak in their colour,
 * the rest scratch any gray stone but a touchstone. ref: src/apply.c use_stone()
 */
export function rubOnStone(ctx: Ctx, tstone: Entity, obj: Entity): number {
  const it = obj.c.item;
  const ts = tstone.c.item;
  if (!it || !ts) return 0;
  const hero = getPlayer(ctx.state);
  const def = ctx.defs.object(obj.def);
  const touchstone = tstone.def === TOUCHSTONE;

  if (obj.id === tstone.id && it.quantity === 1) {
    say(ctx, 'stone.itself', { item: xnameOf(ctx.state, ctx.defs, obj) });
    return 0;
  }

  if (
    touchstone &&
    ts.buc === 'cursed' &&
    def.class === 'gem' &&
    !isGraystone(obj.def) &&
    !objResists(ctx, obj, 80, 100)
  ) {
    if (hasProp(hero, P.BLINDED)) say(ctx, 'stone.feel_shatter');
    else if (hasProp(hero, P.HALLUC)) say(ctx, 'stone.pretty_shards');
    else
      say(ctx, it.quantity > 1 ? 'stone.shatters_one' : 'stone.shatters', {
        item: xnameOf(ctx.state, ctx.defs, obj),
      });
    useup(ctx, obj.id);
    return NORMAL_SPEED;
  }

  if (hasProp(hero, P.BLINDED)) {
    say(ctx, 'stone.scritch');
    return NORMAL_SPEED;
  } else if (hasProp(hero, P.HALLUC)) {
    say(ctx, 'stone.fractals');
    return NORMAL_SPEED;
  }

  let doScratch = false;
  let streak: Msg | null = null;
  // prevent non-gemstone rings from being treated like gems
  const oclass =
    def.class === 'ring' && def.material !== 'gemstone' && def.material !== 'mineral'
      ? null
      : def.class;

  if (oclass === 'gem' || oclass === 'ring') {
    if (!touchstone) doScratch = true;
    else if (
      oclass === 'gem' &&
      (ts.buc === 'blessed' ||
        (ts.buc !== 'cursed' && (roleIs(ctx.state, 'archeologist') || raceIs(ctx.state, 'gnome'))))
    ) {
      discover(ctx, TOUCHSTONE);
      discover(ctx, obj.def);
      prinv(ctx, obj);
      return NORMAL_SPEED;
    } else if (def.material === 'glass') {
      // either a ring or the touchstone was not effective
      doScratch = true;
    }
    if (!(touchstone && def.material === 'glass'))
      streak = objColorWord(ctx.state, ctx.defs, obj.def);
  } else {
    switch (def.material) {
      case 'cloth':
        say(ctx, `stone.polished${plur(tstone)}`, { item: xnameOf(ctx.state, ctx.defs, tstone) });
        return NORMAL_SPEED;
      case 'liquid':
        // note: not "whetstone"
        if (usesKnown(def) && !it.known.spe) say(ctx, 'stone.wetstone');
        else
          say(ctx, `stone.wetter${plur(tstone)}`, { item: xnameOf(ctx.state, ctx.defs, tstone) });
        return NORMAL_SPEED;
      case 'wax':
        streak = { key: 'stone.color.waxy' }; // okay even if not touchstone
        break;
      case 'wood':
        streak = { key: 'stone.color.wooden' }; // okay even if not touchstone
        break;
      case 'gold':
        doScratch = true; // scratching and streaks
        streak = { key: 'stone.color.golden' };
        break;
      case 'silver':
        doScratch = true; // scratching and streaks
        streak = { key: 'stone.color.silvery' };
        break;
      default:
        // objects passing the is_flimsy() test will not scratch a stone; they leave streaks on
        // non-touchstones and touchstones alike
        if (isFlimsy(def)) streak = objColorWord(ctx.state, ctx.defs, obj.def);
        else doScratch = !touchstone;
    }
  }

  if (doScratch)
    say(
      ctx,
      `stone.scratch${streak ? '_color' : ''}${plur(tstone)}`,
      streak ? { color: streak } : {},
    );
  else if (streak) say(ctx, `stone.streaks${plur(tstone)}`, { color: streak });
  else say(ctx, 'stone.scritch');
  return NORMAL_SPEED;
}

/**
 * A gem type was learned: the unpaid gems of that type (or every gem, for `def` null: C's
 * STRANGE_OBJECT) on the bills of the shopkeepers on her level are repriced, since a shopkeeper
 * charges an unidentified piece of glass as a real gem. ref: src/shk.c gem_learned()
 */
export function gemLearned(ctx: Pick<Ctx, 'state' | 'defs'>, def: DefId | null): void {
  for (const id of sortedIds(ctx.state)) {
    const shk = ctx.state.entities[String(id)];
    if (!shk?.c.monster || shk.c.pos?.level !== ctx.state.currentLevel) continue;
    const e = eshkOf(ctx, id);
    if (!e || e.bill.length === 0) continue;
    for (const bp of e.bill) {
      if (bp.useup) continue; // find_oid() finds no used-up object
      const obj = ctx.state.entities[String(bp.oid)];
      if (!obj?.c.item) continue;
      if (def !== null ? obj.def === def : ctx.defs.object(obj.def).class === 'gem')
        bp.price = getCost(ctx.state, ctx.defs, obj, e);
    }
  }
}

/** Hands gem_learned() to o_init.ts's discover(). */
export function registerStone(): void {
  setGemLearned(gemLearned);
}
