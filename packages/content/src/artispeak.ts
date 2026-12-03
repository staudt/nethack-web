// Talking artifacts. ref: src/artifact.c arti_speak(); src/apply.c doapply(); src/wield.c
// ready_weapon()
import { NORMAL_SPEED, type Ctx, type Entity, type Json } from '@nh/core';
import { artiOf } from './artistate';
import { bcsign } from './items';
import { xnameOf } from './objnam';
import { getrumor } from './rumors';

/**
 * A speaking artifact (SPFX_SPEAK: the Magic Mirror of Merlin, the Master Key of Thievery)
 * whispers a rumor, true when blessed, false when cursed, either when uncursed (cookie-only lines
 * left out); "The Magic Mirror of Merlin whispers:" then the line in quotes (no deafness check:
 * C's verbalize() has none). Returns whether it spoke (C's ECMD_TIME: the action takes a turn).
 * ref: src/artifact.c arti_speak()
 */
export function artiSpeak(ctx: Ctx, obj: Entity): boolean {
  const oart = artiOf(obj);
  // is this a speaking artifact?
  if (!oart?.spfx.includes('speak')) return false; // nothing happened
  const truth = bcsign(obj.c.item?.buc ?? 'uncursed') as -1 | 0 | 1;
  const line = getrumor(ctx, truth, true, ctx) || 'NetHack rumors file closed for renovation.';
  ctx.emit({
    type: 'msg',
    key: 'arti.whispers',
    params: { item: xnameOf(ctx.state, ctx.defs, obj) },
  });
  ctx.emit({ type: 'msg', key: 'arti.speaks', params: { line } });
  return true;
}

/**
 * doapply()'s end: an artifact that speaks whispers once the applying is done (no question left
 * pending), which takes a turn. ref: src/apply.c doapply(): `res |= arti_speak(obj)`
 */
export function speakAfter(ctx: Ctx, id: Json | undefined, res: number): number {
  if (ctx.state.pendingPrompt) return res; // still asking: it speaks when the questions end
  const obj = ctx.state.entities[String(id)];
  if (!obj?.c.item || !artiSpeak(ctx, obj)) return res;
  return res || NORMAL_SPEED;
}

/**
 * Marks a pending question's data as asked by #apply (the lock tool's questions go to their own
 * handler, which lets the tool speak when they end: `speakAfter()` for `applied` data).
 */
export function markApplied(pp: { data: Json }): void {
  if (pp.data && typeof pp.data === 'object' && !Array.isArray(pp.data))
    (pp.data as { [k: string]: Json })['applied'] = true;
}

/** The question's data was marked by `markApplied()`. */
export const wasApplied = (data: Json): boolean =>
  !!data && typeof data === 'object' && !Array.isArray(data) && data['applied'] === true;
