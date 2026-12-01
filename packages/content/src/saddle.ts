// Saddles and the monsters that wear them: which monsters can wear one, who can ride one, a saddle
// put on a monster, and the steed that changes shape under her. ref: src/steed.c steeds[],
// can_saddle(), can_ride(), put_saddle_on_mon(), poly_steed()
//
// Low in the module graph: breakarm.ts, newcham.ts, dog.ts and the wizard's genesis use it, and
// steed.ts sits above them all. Applying a saddle and taking one off are saddling.ts.
import type { Ctx, Entity, EntityId, MonsterDef } from '@nh/core';
import {
  amorphous,
  humanoid,
  isBig,
  isFlyer,
  isSwimmer,
  isWhirlyDef,
  noncorporeal,
  verysmall,
} from './mondata';
import { addToInventory, mksobj, setWornSaddle, wornSaddle } from './items';
import { heroForm } from './upoly';
import { raceMonId } from './race';
import { uinwater } from './uwater';
import { dismountSteed, isSteed, steedStateRw } from './steedstate';
import { monNam, yMonnam } from './perception';
import { msgParam } from './mname';

/**
 * The monster classes that might be ridden: quadrupeds, unicorns, angels, centaurs, dragons and
 * jabberwocks. ref: src/steed.c steeds[] (S_QUADRUPED, S_UNICORN, S_ANGEL, S_CENTAUR, S_DRAGON,
 * S_JABBERWOCK)
 */
export const STEED_CLASSES: readonly string[] = ['q', 'u', 'A', 'C', 'D', 'J'];

const SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gigantic'];

/**
 * Whether a monster of this kind can wear a saddle: of a steed class, medium or bigger, not
 * humanoid (centaurs excepted), and solid. ref: src/steed.c can_saddle()
 */
export function canSaddle(def: MonsterDef): boolean {
  const ch = def.glyph.ch;
  return (
    STEED_CLASSES.includes(ch) &&
    SIZES.indexOf(def.size) >= SIZES.indexOf('medium') &&
    (!humanoid(def) || ch === 'C') &&
    !amorphous(def) &&
    !noncorporeal(def) &&
    !isWhirlyDef(def) &&
    !def.flags.includes('unsolid')
  );
}

/** gy.youmonst.data: her form, else her race's monster. */
function heroDef(ctx: Pick<Ctx, 'state' | 'defs'>): MonsterDef {
  return heroForm(ctx) ?? ctx.defs.monster(raceMonId(ctx.state));
}

/**
 * Whether she can ride this monster (the caller also checks canSaddle()): it is tame, she is a
 * humanoid neither tiny nor big, and under water only a swimmer will do. ref: src/steed.c
 * can_ride()
 */
export function canRide(ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity): boolean {
  const you = heroDef(ctx);
  return (
    (mon.c.monster?.tame ?? 0) > 0 &&
    humanoid(you) &&
    !verysmall(you) &&
    !isBig(you) &&
    (!uinwater(ctx) || isSwimmer(ctx.defs.monster(mon.def)))
  );
}

const SADDLE = 'nh:saddle';

/**
 * Puts a saddle on the monster: `saddle` (already out of anyone's inventory) or, when null, a new
 * fully identified one. Nothing happens if the monster cannot wear one or already does (the
 * callers check first: C calls impossible() for a saddle that would be orphaned).
 * ref: src/steed.c put_saddle_on_mon(): mksobj(SADDLE, TRUE, FALSE), fully_identify_obj(),
 * mpickobj(), W_SADDLE
 */
export function putSaddleOnMon(ctx: Ctx, saddle: EntityId | null, monId: EntityId): void {
  const mon = ctx.state.entities[String(monId)];
  if (!mon?.c.monster || !canSaddle(ctx.defs.monster(mon.def)) || wornSaddle(ctx.state, monId))
    return;
  let id = saddle;
  if (id === null) {
    if (!ctx.defs.isObject(SADDLE)) return;
    id = mksobj(ctx, ctx.defs.object(SADDLE), { init: true });
    const it = ctx.state.entities[String(id)]?.c.item;
    if (it) it.known = { buc: true, spe: true };
  }
  const worn = addToInventory(ctx, monId, id);
  setWornSaddle(ctx, worn, monId);
}

/**
 * The steed has taken on a new shape (newcham(), after mon_break_armor()): if it can no longer
 * wear a saddle or be ridden she falls off (mon_break_armor() has normally thrown her already),
 * else "You adjust yourself in the saddle on your new horse." ("your pony" when the shape is the
 * same, "Dobbin" for a named one); its flying and swimming are learned anew. Riding blocks her
 * Stealth unless she flies (stealth.ts works that out when asked: C's steed_vs_stealth()).
 * ref: src/steed.c poly_steed()
 */
export function polySteed(ctx: Ctx, steed: Entity, oldDef: string): void {
  const def = ctx.defs.monster(steed.def);
  if (!canSaddle(def) || !canRide(ctx, steed)) {
    dismountSteed(ctx, 'fell');
    return;
  }
  // x_monnam(steed, ARTICLE_YOUR, NULL, SUPPRESS_SADDLE, FALSE) with "your " -> "your new "
  const base = monNam(ctx, steed, { suppressSaddle: true });
  const mon =
    oldDef !== steed.def && base.startsWith('@') && base !== '@pronoun.it'
      ? msgParam({ key: 'mon.your_new', params: { mon: base } }, true)
      : yMonnam(ctx, steed);
  ctx.emit({ type: 'msg', key: 'steed.adjust', params: { mon } });
  const st = steedStateRw(ctx);
  if (st && isSteed(ctx.state, steed.id)) {
    if (isFlyer(def)) st.flyer = true;
    else delete st.flyer;
    if (isSwimmer(def)) st.swimmer = true;
    else delete st.swimmer;
  }
}
