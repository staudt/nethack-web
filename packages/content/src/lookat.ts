// The far look at a creature or at herself (m32): core's `PerceptionDef.lookAt` hook, which
// `describe()` asks for every creature shown as itself and for the hero ("tame kitten called
// Tibbles, leashed to you", "human valkyrie called Brunhilde, mounted on your pony"). Pure: it
// reads state only (no RNG, no events, no writes). Registered from index.ts; nothing imports it.
// ref: src/pager.c look_at_monster(), self_lookat(), mhidden_description(), lookat();
// src/do_name.c x_monnam() (ARTICLE_NONE, called), distant_monnam(), coyotename();
// src/vision.c howmonseen(); src/insight.c trap_predicament()
import {
  cellRules,
  getPlayer,
  heroOverlays,
  isVisible,
  itemShownId,
  itemsAt,
  trapAt,
  type Ctx,
  type Entity,
  type GameState,
  type ModApi,
  type Msg,
  type Params,
  type Registry,
  type Rng,
} from '@nh/core';
import { blockersOf } from './boulder';
import { clearPath } from './clearpath';
import { isMinion } from './emin';
import { digests, engulferOf, ustuckOf } from './engulfstate';
import { epriOf, priestname } from './epri';
import { eshkOf, shkName } from './eshk';
import { heroFemale, monFemale, monNameKey, pmNameKey } from './gender';
import { hidesUnder, ceilingHider, isHider, isUndetected } from './hidestate';
import {
  heroInvisible,
  cantSeeSelf,
  monInvisible,
  monVisible,
  seeInvisible,
  wormKnown,
} from './invis';
import { mleashed } from './leashstate';
import { isPool } from './liquid';
import { mappearance } from './mimicstate';
import { givenNameParam, mgivenname } from './mname';
import { isEel, sticks } from './mondata';
import { isCancelled, isFrozen, stratWaiting } from './mstate';
import {
  detectSenses,
  halluMonId,
  infraSees,
  saddleShown,
  telepathSenses,
  warnOfMonSenses,
  yMonnam,
} from './perception';
import { plname } from './plname';
import { P, hasExtrinsic, heroHas, heroXrayRange, warnOfMonFlags } from './props';
import { POISON_CLOUD } from './region';
import { roleMonId } from './roletab';
import { uSteed } from './steedstate';
import { surfaceKey } from './terrain';
import { isMtrapped, isPit, utrap } from './trapstate';
import { upolyOf } from './upoly';
import { urace, urole } from './urole';
import { isWormTail, wormHeadEntity } from './wormstate';
import { uball } from './ballstate';

/** The far look reads state only: a name helper that would draw from the RNG throws. */
const NO_RNG: Rng = new Proxy({} as Rng, {
  get() {
    throw new Error('lookAt must not use the RNG');
  },
});
type Look = Pick<Ctx, 'state' | 'defs' | 'cosmetic'>;
const lookCtx = (state: Readonly<GameState>, defs: Registry): Look => ({
  state: state as GameState,
  defs,
  cosmetic: NO_RNG,
});

const COYOTE = 'nh:coyote';
/** ref: src/do_name.c coynames[]: SIZE(coynames) */
const COYNAMES = 22;
const SHOPKEEPER = 'nh:shopkeeper';

const cellOf = (state: Readonly<GameState>, x: number, y: number): number =>
  y * (state.levels[state.currentLevel]?.width ?? 0) + x;

/**
 * x_monnam(mtmp, ARTICLE_NONE, NULL, 0, TRUE) as distant_monnam() calls it, without
 * hallucination (the far look gives no name then): "invisible saddled pony called Fred",
 * "Izchak", "Asidonhopo the invisible shopkeeper", "priest of Odin", "Medusa", "Gregory's ghost".
 * A monster mimicking a monster is named as its disguise (do_mappear). ref: src/do_name.c
 * x_monnam(), distant_monnam()
 */
function lookName(ctx: Look, mon: Entity): string | Msg {
  const { state, defs } = ctx;
  const ap = mappearance(ctx, mon.id);
  const mappear = ap?.type === 'monster';
  const invis = monInvisible(ctx, mon) && engulferOf(state) !== mon.id;
  // priests and minions: priestname() with its "the" dropped (the plain forms have none here);
  // distant_monnam()'s far high priest on the Astral Plane is priestname()'s own rule
  if ((epriOf(ctx, mon.id) || isMinion(state, mon.id)) && !mappear)
    return priestname(ctx, mon, { hallu: null, invis, female: monFemale(ctx, mon) });
  const pm =
    ap?.type === 'monster'
      ? `@${pmNameKey(ap.id, monFemale(ctx, mon) ? 1 : 0)}`
      : `@${monNameKey(ctx, mon)}`;
  const eshk = eshkOf(ctx, mon.id);
  if (eshk && !mappear) {
    if (mon.def === SHOPKEEPER && !invis) return shkName(eshk);
    return {
      key: 'look.shk_as',
      params: {
        name: shkName(eshk),
        mon: invis ? { key: 'look.invisible', params: { mon: pm } } : pm,
      },
    };
  }
  const given = mgivenname(state, mon.id);
  let name: string | Msg;
  if (given !== null && given !== '')
    name =
      mon.def === 'nh:ghost'
        ? { key: 'mname.ghost', params: { name: givenNameParam(given) } }
        : { key: 'look.called', params: { mon: pm, name: givenNameParam(given) } };
  else if (defs.monster(mon.def).flags.includes('pname') && !mappear) name = `=@${mon.def}`;
  else name = pm;
  if (saddleShown(ctx, mon)) name = { key: 'mon.saddled', params: { mon: name } };
  if (invis) name = { key: 'look.invisible', params: { mon: name } };
  return name;
}

/** ref: src/do_name.c coyotename(): "coyote - Carnivorous Vulgaris" */
function coyoteName(ctx: Look, mon: Entity): Msg {
  const i = isCancelled(ctx, mon.id) ? COYNAMES - 1 : mon.id % (COYNAMES - 1);
  return { key: 'look.coyote', params: { mon: lookName(ctx, mon), latin: `@look.coyote.${i}` } };
}

/** A visible region (a gas cloud) on the cell. ref: src/region.c visible_region_at() */
function regionAt(state: Readonly<GameState>, defs: Registry, x: number, y: number): Msg | null {
  const ov = heroOverlays(defs, state, state.currentLevel).get(cellOf(state, x, y));
  if (!ov) return null;
  return { key: ov.id === POISON_CLOUD ? 'look.in_poison' : 'look.in_vapor' };
}

/**
 * ", mimicking a closed door", ", hiding under a dagger", ", hiding on the ceiling", ", in a
 * cloud of poison gas" (MHID_PREFIX | MHID_ARTICLE | MHID_REGION; a monster disguise is not
 * shown: no MHID_ALTMON): the disguise or hiding place, and the cloud. The disguised object is
 * the one it pretends to be (C reads the remembered glyph there).
 * ref: src/pager.c mhidden_description()
 */
function mhiddenDescription(
  ctx: Look,
  mon: Entity,
  x: number,
  y: number,
): { hidden: Msg | null; region: Msg | null } {
  const { state, defs } = ctx;
  const out: Msg[] = [];
  const ap = mappearance(ctx, mon.id);
  const def = defs.monster(mon.def);
  if (ap && ap.type !== 'monster') {
    const shown = ap.type === 'object' ? (state.appearances[ap.id] ?? ap.id) : ap.id;
    out.push({ key: 'look.mimicking', params: { what: `@${shown}` } });
  } else if (!ap && isUndetected(ctx, mon.id)) {
    const level = state.levels[state.currentLevel];
    if (hidesUnder(def)) {
      const top = itemsAt(defs, state, state.currentLevel, x, y)[0];
      if (!top) out.push({ key: 'look.hiding_under_something' });
      else
        out.push({
          key: (top.c.item?.quantity ?? 1) === 1 ? 'look.hiding_under' : 'look.hiding_under_some',
          params: { what: `@${itemShownId(defs, state, top)}` },
        });
    } else if (isHider(def)) {
      out.push(
        ceilingHider(def) || !level
          ? { key: 'look.hiding_ceiling' }
          : { key: 'look.hiding_on', params: { surface: surfaceKey(ctx, level, x, y) } },
      );
    } else if (isEel(def) && level && isPool(ctx, level, x, y))
      out.push({ key: 'look.hiding_water' });
    else out.push({ key: 'look.hiding' });
  }
  return { hidden: out[0] ?? null, region: regionAt(state, defs, x, y) };
}

/**
 * How she perceives it, when other than by plain sight alone: " [seen: normal vision,
 * telepathy]". ref: src/vision.c howmonseen(), src/pager.c look_at_monster() (monbuf)
 */
function seenSuffix(ctx: Look, mon: Entity): Msg | null {
  const { state, defs } = ctx;
  const mp = mon.c.pos;
  const hp = getPlayer(state).c.pos;
  const level = state.levels[state.currentLevel];
  if (!mp || !hp || !level) return null;
  const cansee = isVisible(state, cellOf(state, mp.x, mp.y));
  const couldsee =
    cansee &&
    clearPath(
      level,
      cellRules(level, defs).opaque,
      hp.x,
      hp.y,
      mp.x,
      mp.y,
      blockersOf(ctx, level.id),
    );
  const minvis = monInvisible(ctx, mon);
  const useemon = (cansee || wormKnown(ctx, mon)) && monVisible(ctx, mon);
  const xray = heroXrayRange(state);
  const dist2 = (mp.x - hp.x) ** 2 + (mp.y - hp.y) ** 2;
  const how: (string | Msg)[] = [];
  const normal = (wormKnown(ctx, mon) || couldsee) && monVisible(ctx, mon) && !minvis;
  if (normal) how.push('@look.how.normal');
  if (useemon && minvis) how.push('@look.how.see_invisible');
  if ((!minvis || seeInvisible(state)) && infraSees(state, defs, mon))
    how.push('@look.how.infravision');
  if (telepathSenses(state, defs, mon)) how.push('@look.how.telepathy');
  if (useemon && xray > 0 && dist2 <= xray * xray) how.push('@look.how.astral');
  if (detectSenses(state, defs, mon)) how.push('@look.how.detection');
  if (warnOfMonSenses(state, defs, mon)) {
    const flags = defs.monster(mon.def).flags;
    const warned = warnOfMonFlags(state);
    const kind = (['human', 'elf', 'orc', 'demon'] as const).find(
      (f) => warned.includes(f) && flags.includes(f),
    );
    how.push({
      key: 'look.how.warned',
      params: { whom: kind ? `@look.whom.${kind}` : `@${monNameKey(ctx, mon)}` },
    });
  }
  if (how.length === 0 || (how.length === 1 && normal)) return null;
  return seenMsg(how);
}

/** " [seen: a, b, c]" from up to seven ways. */
function seenMsg(how: readonly (string | Msg)[]): Msg {
  const params: Params = {};
  for (let i = 0; i < 7; i++) {
    const h = how[i];
    params[`s${i}`] =
      h === undefined ? '' : i === 0 ? h : { key: 'look.seen_more', params: { how: h } };
  }
  return { key: 'look.seen', params };
}

/** A suffix slot of the line, '' when absent. */
const slot = (m: Msg | null | undefined): string | Msg => m ?? '';

/**
 * look_at_monster() for a creature she sees (a long worm's tail is described as its worm's):
 * "tail of a long worm", "tame kitten called Tibbles, leashed to you", "peaceful watchman",
 * "jackal, asleep, trapped in a bear trap". Null while she hallucinates (C's `accurate` is false:
 * no prefix, and the random name is the shown def already). Not ported: monhealthdescr() (empty
 * in C), the trap becoming seen (C's `t->tseen = 1`: the hook cannot write; a trap a monster is
 * caught in within her sight is already seen, as mintrap() shows it).
 */
export function lookAtMonster(state: Readonly<GameState>, defs: Registry, e: Entity): Msg | null {
  if (heroHas(state, P.HALLUC)) return null;
  const ctx = lookCtx(state, defs);
  const mon = wormHeadEntity(state, e);
  if (!mon.c.monster || !defs.isMonster(mon.def)) return null;
  const at = e.c.pos;
  const mp = mon.c.pos;
  if (!at || !mp) return null;
  let what: string | Msg = mon.def === COYOTE ? coyoteName(ctx, mon) : lookName(ctx, mon);
  const tame = (mon.c.monster.tame ?? 0) > 0;
  if (tame) what = { key: 'look.tame', params: { mon: what } };
  else if (mon.c.monster.peaceful) what = { key: 'look.peaceful', params: { mon: what } };
  if (isWormTail(e) && mon !== e)
    what = { key: eshkOf(ctx, mon.id) ? 'look.tail_shk' : 'look.tail', params: { mon: what } };
  // u.ustuck: swallowed (or engulfed), else held, or holding it when her form sticks
  let hold: Msg | null = null;
  if (engulferOf(state) === mon.id)
    hold = { key: digests(defs.monster(mon.def)) ? 'look.swallowing' : 'look.engulfing' };
  else if (ustuckOf(state) === mon.id) {
    const form = upolyOf(state)?.form;
    const sticky = form !== undefined && defs.isMonster(form) && sticks(defs.monster(form));
    hold = { key: sticky ? 'look.being_held' : 'look.holding' };
  }
  const move: Msg | null = isFrozen(ctx, mon.id)
    ? { key: 'look.cant_move' }
    : mon.c.monster.asleep
      ? { key: 'look.asleep' }
      : stratWaiting(ctx, mon.id)
        ? { key: 'look.meditating' }
        : null;
  const leash: Msg | null = mleashed(ctx, mon.id) ? { key: 'look.leashed' } : null;
  let trap: Msg | null = null;
  const level = state.levels[mp.level];
  if (isMtrapped(ctx, mon.id) && level && isVisible(state, cellOf(state, mp.x, mp.y))) {
    const t = trapAt(level, mp.x, mp.y);
    if (t && (t.def === 'nh:bear_trap' || isPit(t.def) || t.def === 'nh:web'))
      trap = { key: 'look.trapped', params: { trap: `@${t.def}` } };
  }
  // the hiding or mimicking piece is at the square looked at (C's mhidden_description() uses the
  // monster's own: "FIXME: <x,y> isn't right when looking at long worm tails")
  const hidden = mhiddenDescription(ctx, mon, mp.x, mp.y);
  return {
    key: 'look.mon',
    params: {
      what,
      hold: slot(hold),
      move: slot(move),
      leash: slot(leash),
      trap: slot(trap),
      hidden: slot(hidden.hidden),
      region: slot(hidden.region),
      seen: slot(seenSuffix(ctx, mon)),
    },
  };
}

/**
 * self_lookat() and lookat()'s own " [seen: ...]": "invisible human valkyrie called Brunhilde,
 * mounted on your pony, trapped in a bear trap". Also while she hallucinates (her own glyph is
 * not disguised; her steed then has a random name, the one the map draws).
 * ", chained to a heavy iron ball" while punished. Not ported: hiding (no u.uundetected),
 * mimicking as a form (no U_AP_TYPE).
 */
export function selfLookat(state: Readonly<GameState>, defs: Registry): Msg {
  const ctx = lookCtx(state, defs);
  const hero = getPlayer(state);
  const u = upolyOf(state);
  const blind = heroHas(state, P.BLINDED);
  const senseself = hasExtrinsic(hero, P.TELEPAT) || heroHas(state, P.DETECT_MONSTERS);
  // include race with role unless polymorphed
  const role = u
    ? `@${pmNameKey(u.form, u.mfemale ? 1 : 0)}`
    : `@${pmNameKey(roleMonId(urole(state)), heroFemale(state) ? 1 : 0)}`;
  let kind: string | Msg = u
    ? role
    : { key: 'look.race_role', params: { race: `@race.${urace(state)}.adj`, role } };
  // being blinded may hide invisibility from self
  if (heroInvisible(state) && (senseself || !blind))
    kind = { key: 'look.invisible', params: { mon: kind } };
  const what: Msg = { key: 'look.called', params: { mon: kind, name: plname(ctx) } };
  const steed = uSteed(state);
  let mounted: Msg | null = null;
  if (steed) {
    const name =
      heroHas(state, P.HALLUC) && state.gameOver === null
        ? (steed.c.monster?.tame ?? 0) > 0
          ? { key: 'mon.your', params: { mon: `@${halluMonId(state, defs, steed.id)}` } }
          : `@${halluMonId(state, defs, steed.id)}`
        : yMonnam(ctx, steed);
    mounted = { key: 'look.mounted', params: { mon: name } };
  }
  const hp = hero.c.pos;
  const region = hp ? regionAt(state, defs, hp.x, hp.y) : null;
  return {
    key: 'look.self',
    params: {
      what,
      steed: slot(mounted),
      region: slot(region),
      ball: slot(
        uball(state) ? { key: 'look.chained_to', params: { item: '@nh:heavy_iron_ball' } } : null,
      ),
      trap: slot(trapPredicament(ctx)),
      seen: slot(selfSeen(state, blind)),
    },
  };
}

/**
 * ", trapped in a bear trap", ", sinking into lava", ", stuck in the floor", ", tethered to
 * something buried". ref: src/insight.c trap_predicament()
 */
function trapPredicament(ctx: Look): Msg | null {
  const ut = utrap(ctx);
  const p = getPlayer(ctx.state).c.pos;
  const level = p ? ctx.state.levels[p.level] : undefined;
  if (!ut || !p || !level) return null;
  if (ut.type === 'buriedball') return { key: 'look.tethered' };
  if (ut.type === 'lava') return { key: 'look.sinking' };
  if (ut.type === 'infloor')
    return { key: 'look.stuck_in', params: { surface: surfaceKey(ctx, level, p.x, p.y) } };
  const t = trapAt(level, p.x, p.y);
  return t ? { key: 'look.trapped', params: { trap: `@${t.def}` } } : null;
}

/**
 * lookat()'s " [seen: infravision, telepathy, monster detection]" for herself: only when she
 * cannot see herself normally (Invisible), is not blind and not swallowed. ref: src/pager.c
 * lookat()
 */
function selfSeen(state: Readonly<GameState>, blind: boolean): Msg | null {
  if (!cantSeeSelf(state) || blind || engulferOf(state) !== null) return null;
  const how: string[] = [];
  if (heroHas(state, P.INFRAVISION)) how.push('@look.how.infravision');
  if (hasExtrinsic(getPlayer(state), P.TELEPAT)) how.push('@look.how.telepathy');
  if (heroHas(state, P.DETECT_MONSTERS)) how.push('@look.how.detection');
  return how.length ? seenMsg(how) : null;
}

/** The far look's hook: herself, or a creature shown as itself. */
export function lookAt(state: Readonly<GameState>, defs: Registry, e: Entity): Msg | null {
  if (e.id === state.playerId) return selfLookat(state, defs);
  return lookAtMonster(state, defs, e);
}

export function registerLookAt(api: ModApi): void {
  api.definePerception({ id: 'nh:lookat', lookAt });
}
