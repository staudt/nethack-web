// Fleeing monsters. ref: src/monmove.c monflee(), distfleeck(), dochug() ("fleeing monsters might
// regain courage"), src/mon.c m_calcdistress() (the fleetim countdown)
//
// MonsterComponent is core's, so the content mod keeps `mflee` and `mfleetim` in
// `modData.nh.mflee`: an entry `{ [monsterId]: fleetim }` exists exactly while the monster flees;
// 0 means an untimed flight.
import {
  inventoryOf,
  sortedIds,
  type Ctx,
  type Entity,
  type EntityId,
  type Json,
  type ModApi,
  type Msg,
} from '@nh/core';
import { couldseeMon } from './apparxy';
import { artiOf, bareArtifactName } from './artistate';
import { unaware } from './aware';
import { artifactLight } from './burnstate';
import { deaf } from './deafstate';
import { xnameOf } from './objnam';
import { ustuck } from './hackmove';
import { releaseHero } from './engulf';
import { heroSees } from './mongear';
import { monNam } from './perception';
import { mcansee, mspecUsed, setMspecUsed } from './mstate';

const GREMLIN = 'nh:gremlin';

type Table = { [k: string]: Json };

const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

function table(ctx: Pick<Ctx, 'state'>, create: boolean): Table | null {
  const md = ctx.state.modData;
  let root = md['nh'];
  if (!isObj(root)) {
    if (!create) return null;
    root = {};
    md['nh'] = root;
  }
  let t = root['mflee'];
  if (!isObj(t)) {
    if (!create) return null;
    t = {};
    root['mflee'] = t;
  }
  return t;
}

/** `mtmp->mflee` */
export function isFleeing(ctx: Pick<Ctx, 'state'>, id: EntityId): boolean {
  const t = table(ctx, false);
  return t !== null && typeof t[String(id)] === 'number';
}

/** `mtmp->mfleetim` (0 when the flight is untimed or the monster is not fleeing) */
export function fleeTime(ctx: Pick<Ctx, 'state'>, id: EntityId): number {
  const v = table(ctx, false)?.[String(id)];
  return typeof v === 'number' ? v : 0;
}

/** `mtmp->mfleetim /= 2` for a timed flight. ref: src/dogmove.c dog_eat() */
export function halveFleeTime(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = table(ctx, false);
  const v = t?.[String(id)];
  if (t && typeof v === 'number' && v > 1) t[String(id)] = Math.trunc(v / 2);
}

/** `mtmp->mflee = 0` (and mfleetim = 0) */
export function stopFleeing(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const t = table(ctx, false);
  if (t) delete t[String(id)];
}

/** ref: src/monmove.c mon_track_clear(): "ignore recently-stepped spaces when made to flee" */
function monTrackClear(ctx: Pick<Ctx, 'state'>, id: EntityId): void {
  const nh = ctx.state.modData['nh'];
  const all = isObj(nh) ? nh['mtrack'] : undefined;
  if (isObj(all)) delete all[String(id)];
}

const VROCK = 'nh:vrock';

type VrockCloud = (ctx: Ctx, x: number, y: number, byHero: boolean) => void;
let vrockCloud: VrockCloud | null = null;

/** gascloud.ts hands down create_gas_cloud(x, y, 5, 8) (it sits above this module). */
export function setVrockCloud(fn: VrockCloud): void {
  vrockCloud = fn;
}

/** Her shining wielded weapon (Sunsword) or suit (gold dragon armor), weapon first. */
function heroLightSource(ctx: Pick<Ctx, 'state'>): Entity | null {
  const inv = inventoryOf(ctx.state, ctx.state.playerId).filter(artifactLight);
  return (
    inv.find((o) => o.c.item?.equipped === 'weapon') ??
    inv.find((o) => o.c.item?.equipped === 'body') ??
    null
  );
}

/**
 * A gremlin that can see, in her line of sight, flees her shining Sunsword or gold dragon armor
 * (only hers: not a monster's nor a gold dragon's, as C's FIXME says; her invisibility does not
 * matter). ref: src/monmove.c flees_light()
 */
export function fleesLight(ctx: Ctx, mon: Entity): boolean {
  return (
    mon.def === GREMLIN &&
    heroLightSource(ctx) !== null &&
    mcansee(ctx, mon.id) &&
    couldseeMon(ctx, mon)
  );
}

/** "The gremlin flees from the painful light of Sunsword." and its variants. ref: monflee() */
function fleesLightMsg(ctx: Ctx, mon: Entity): void {
  const m = monNam(ctx, mon);
  if (unaware(ctx)) {
    // tell the player even if the hero is unconscious
    ctx.emit({ type: 'msg', key: 'mon.frightened', params: { mon: m } });
  } else if (ctx.rng.rn2(10) || deaf(ctx.state)) {
    const src = heroLightSource(ctx);
    const a = artiOf(src);
    const lsrc: Msg | string = a
      ? `=${bareArtifactName(a)}`
      : {
          key: 'mon.light_src_your',
          params: { item: src ? xnameOf(ctx.state, ctx.defs, src) : '' },
        };
    ctx.emit({ type: 'msg', key: 'mon.flees_painful_light', params: { mon: m, src: lsrc } });
  } else {
    ctx.emit({ type: 'msg', key: 'mon.bright_light' }); // verbalize()
  }
}

/**
 * Makes the monster flee for `fleetime` turns (0 = until it recovers on its own).
 * ref: src/monmove.c monflee(). `first` leaves an existing flight alone; `fleemsg` announces it
 * ("The jackal turns to flee.") when the hero sees the monster. A vrock that starts fleeing
 * releases a cloud of 5 squares dealing 8 (then not again for 75..99 turns), her fault unless
 * `monMoving` (C's context.mon_moving: during a monster's move). A gremlin fleeing her light
 * says so (flees_light(): "flees from the painful light"). Not ported: immobile monsters ("seems
 * to flinch").
 */
export function monflee(
  ctx: Ctx,
  id: EntityId,
  fleetime: number,
  first: boolean,
  fleemsg: boolean,
  monMoving = false,
): void {
  const mon = ctx.state.entities[String(id)];
  if (!mon?.c.monster) return;
  if (ustuck(ctx) === id) releaseHero(ctx, id); // expels/unstuck
  const t = table(ctx, true);
  if (!t) return;
  const key = String(id);
  const flee = typeof t[key] === 'number';
  if (!first || !flee) {
    let tim = typeof t[key] === 'number' ? (t[key] as number) : 0;
    if (!fleetime) {
      tim = 0; // don't lose untimed scare
    } else if (!flee || tim) {
      fleetime += tim;
      // ensure monster flees long enough to visibly stop fighting
      if (fleetime === 1) fleetime++;
      tim = Math.min(fleetime, 127);
    }
    if (!flee && fleemsg && mon.c.pos && heroSees(ctx, mon.c.pos)) {
      if (fleesLight(ctx, mon)) fleesLightMsg(ctx, mon);
      else ctx.emit({ type: 'msg', key: 'mon.turns_to_flee', params: { mon: monNam(ctx, mon) } });
    }
    if (
      mon.def === VROCK &&
      !mspecUsed(ctx, id) &&
      vrockCloud &&
      mon.c.pos?.level === ctx.state.currentLevel
    ) {
      setMspecUsed(ctx, id, 75 + ctx.rng.rn2(25));
      vrockCloud(ctx, mon.c.pos.x, mon.c.pos.y, !monMoving);
    }
    t[key] = tim; // mflee = 1
  }
  monTrackClear(ctx, id);
}

/**
 * A fleeing monster may regain courage: untimed flight, full hit points, 1 in 25.
 * ref: src/monmove.c dochug() "fleeing monsters might regain courage"
 */
export function regainCourage(ctx: Ctx, id: EntityId): void {
  const mon = ctx.state.entities[String(id)];
  const hp = mon?.c.hp;
  if (isFleeing(ctx, id) && fleeTime(ctx, id) === 0 && hp && hp.cur === hp.max) {
    if (ctx.rng.rn2(25) === 0) stopFleeing(ctx, id);
  }
}

/**
 * The flight timers count down once a turn; at 0 the monster stops fleeing. Entries of monsters
 * that no longer exist are dropped.
 * ref: src/mon.c m_calcdistress(): `if (mtmp->mfleetim && !--mtmp->mfleetim) mtmp->mflee = 0;`
 */
export function registerMonflee(api: ModApi): void {
  api.on('endOfTurn', (ctx) => {
    const t = table(ctx, false);
    if (!t) return;
    for (const id of sortedIds(ctx.state)) {
      const v = t[String(id)];
      if (typeof v !== 'number' || v === 0) continue;
      if (v - 1 === 0) delete t[String(id)];
      else t[String(id)] = v - 1;
    }
    // forget the dead
    for (const key of Object.keys(t).sort()) {
      if (!ctx.state.entities[key]?.c.monster) delete t[key];
    }
  });
}
