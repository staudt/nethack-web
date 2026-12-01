// Zombies made and stirred: the kinds whose corpses rise as zombies, the monsters (and the hero's
// forms) whose kills make zombies, and the buried zombies woken sooner by what passes over them
// (the hero's tread, grounded monsters, a pushed boulder's rumble, a heavy object landing, a loud
// noise). The `nh:zombify_mon` timer itself (a corpse rising as its zombie form) is revive.ts's.
// ref: src/mon.c zombie_maker(), zombie_form(); src/hack.c disturb_buried_zombies(),
// impact_disturbs_zombies()
//
// Low in the module graph (core, the buried table, the cancellation flag, weights): the walk,
// monster movement, boulders, drops, throws, kicks and wake_nearto() call it, and corpses.ts reads
// zombie_form() for start_corpse_timeout().
import type { Ctx, DefId, Entity, MonsterDef } from '@nh/core';
import { buriedOn } from './buriedstate';
import { weight } from './items';
import { isFlimsy } from './material';
import { isCancelled } from './mstate';

/** ref: src/timeout.c timeout_funcs[] ZOMBIFY_MON (the handler: revive.ts zombifyMon()) */
export const ZOMBIFY_MON = 'nh:zombify_mon';

/**
 * The zombie a corpse of `def` rises as, or null (zombies, ghouls and skeletons stay as they
 * are; kinds without one). ref: src/mon.c zombie_form()
 */
export function zombieForm(ctx: Pick<Ctx, 'defs'>, def: Readonly<MonsterDef>): DefId | null {
  let z: DefId | null = null;
  switch (def.glyph.ch) {
    case 'Z': // when already a zombie/ghoul/skeleton, will stay as is
      return null;
    case 'k':
      z = 'nh:kobold_zombie';
      break;
    case 'o':
      z = 'nh:orc_zombie';
      break;
    case 'H':
      z = def.id === 'nh:ettin' ? 'nh:ettin_zombie' : 'nh:giant_zombie';
      break;
    case '@':
    case 'K':
      z = def.flags.includes('elf') ? 'nh:elf_zombie' : 'nh:human_zombie';
      break;
    case 'h':
      if (def.flags.includes('dwarf')) z = 'nh:dwarf_zombie';
      break;
    case 'G':
      z = 'nh:gnome_zombie';
      break;
  }
  return z !== null && ctx.defs.isMonster(z) ? z : null;
}

/**
 * Its kills rise as zombies: an uncancelled zombie (not a ghoul or skeleton) or lich.
 * ref: src/mon.c zombie_maker()
 */
export function zombieMakerDef(def: Readonly<MonsterDef>, cancelled: boolean): boolean {
  if (cancelled) return false;
  switch (def.glyph.ch) {
    case 'Z':
      // Z-class monsters that aren't actually zombies go here
      return def.id !== 'nh:ghoul' && def.id !== 'nh:skeleton';
    case 'L':
      return true; // all liches will create zombies as well
  }
  return false;
}

/** zombie_maker(mon). */
export const zombieMaker = (ctx: Pick<Ctx, 'state' | 'defs'>, mon: Entity): boolean =>
  zombieMakerDef(ctx.defs.monster(mon.def), isCancelled(ctx, mon.id));

/**
 * The buried corpses within one square of (x, y) on the hero's level that are waiting to rise as
 * zombies have their wait cut to two thirds (at least 1 turn), newest buried first. Cheap when
 * nothing waits: one look at the timer list. ref: src/hack.c disturb_buried_zombies()
 */
export function disturbBuriedZombies(
  ctx: Pick<Ctx, 'state' | 'schedule'>,
  x: number,
  y: number,
): void {
  const timers = ctx.state.timers;
  if (!timers.some((t) => t.kind === ZOMBIFY_MON)) return;
  for (const b of buriedOn(ctx.state, ctx.state.currentLevel)) {
    if (b.x < x - 1 || b.x > x + 1 || b.y < y - 1 || b.y > y + 1) continue;
    if (ctx.state.entities[String(b.id)]?.def !== 'nh:corpse') continue;
    const i = ctx.state.timers.findIndex(
      (t) => t.kind === ZOMBIFY_MON && (t.data as { id?: unknown } | null)?.id === b.id,
    );
    const t = ctx.state.timers[i];
    if (!t) continue;
    // t = stop_timer(ZOMBIFY_MON, obj); start_timer(max(1, t * 2 / 3), ...)
    const left = t.at - ctx.state.turn;
    ctx.state.timers.splice(i, 1);
    ctx.schedule(Math.max(1, Math.trunc((left * 2) / 3)), ZOMBIFY_MON, { id: b.id });
  }
}

/**
 * An object landing at (x, y) of the hero's level stirs the buried zombies around it unless it
 * makes no noticeable impact (lighter than 10, or 100 when it is not `violent`, or flimsy). Call
 * it with the object as it lands, before it merges into a pile there.
 * ref: src/hack.c impact_disturbs_zombies()
 */
export function impactDisturbsZombies(
  ctx: Ctx,
  obj: Entity,
  x: number,
  y: number,
  violent: boolean,
): void {
  // if object won't make a noticeable impact, let buried zombies rest
  if (weight(ctx.defs, obj, ctx.state) < (violent ? 10 : 100)) return;
  if (isFlimsy(ctx.defs.object(obj.def))) return;
  disturbBuriedZombies(ctx, x, y);
}
