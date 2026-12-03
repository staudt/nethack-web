// The novel (SPE_NOVEL, 3.6's tribute): its Discworld titles and each novel's index into them
// (C's `obj->novelidx`, kept in `modData.nh.novelidx` by item id; a bones file carries it,
// bonestab.ts `entity`). A leaf (core only): mkobj, naming and the tribute read it.
// ref: src/do_name.c sir_Terry_novels[], noveltitle(); include/obj.h novelidx
import type { Ctx, DefId, EntityId, GameState, Json, Rng } from '@nh/core';

/** ref: include/objects.h SPE_NOVEL ("novel", "paperback") */
export const NOVEL: DefId = 'nh:novel';

/**
 * Discworld novel titles, in the order that they were published (lookup_novel()'s variant
 * spellings index into it). ref: src/do_name.c sir_Terry_novels[]
 */
export const SIR_TERRY_NOVELS: readonly string[] = [
  'The Colour of Magic',
  'The Light Fantastic',
  'Equal Rites',
  'Mort',
  'Sourcery',
  'Wyrd Sisters',
  'Pyramids',
  'Guards! Guards!',
  'Eric',
  'Moving Pictures',
  'Reaper Man',
  'Witches Abroad',
  'Small Gods',
  'Lords and Ladies',
  'Men at Arms',
  'Soul Music',
  'Interesting Times',
  'Maskerade',
  'Feet of Clay',
  'Hogfather',
  'Jingo',
  'The Last Continent',
  'Carpe Jugulum',
  'The Fifth Elephant',
  'The Truth',
  'Thief of Time',
  'The Last Hero',
  'The Amazing Maurice and His Educated Rodents',
  'Night Watch',
  'The Wee Free Men',
  'Monstrous Regiment',
  'A Hat Full of Sky',
  'Going Postal',
  'Thud!',
  'Wintersmith',
  'Making Money',
  'Unseen Academicals',
  'I Shall Wear Midnight',
  'Snuff',
  'Raising Steam',
  "The Shepherd's Crown",
];

/**
 * A title: always draws `rn2(k)`; a novel with an index (0..k-1) keeps its own, one with -1
 * ("none of the above") takes the drawn one. Returns the title and the index now held.
 * ref: src/do_name.c noveltitle()
 */
export function noveltitle(rng: Rng, novidx: number): { title: string; idx: number } {
  const k = SIR_TERRY_NOVELS.length;
  let j = rng.rn2(k);
  let idx = novidx;
  if (idx === -1) idx = j;
  else if (idx >= 0 && idx < k) j = idx;
  return { title: SIR_TERRY_NOVELS[j] as string, idx };
}

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

/** A novel's `novelidx`, or -1 when none is recorded. */
export function novelIdx(state: Readonly<GameState>, id: EntityId): number {
  const nh = state.modData['nh'];
  const t = isObj(nh) ? nh['novelidx'] : undefined;
  const v = isObj(t) ? t[String(id)] : undefined;
  return typeof v === 'number' ? v : -1;
}

/** Records a novel's `novelidx`. */
export function setNovelIdx(ctx: Pick<Ctx, 'state'>, id: EntityId, idx: number): void {
  let nh = ctx.state.modData['nh'];
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  let t = nh['novelidx'];
  if (!isObj(t)) {
    t = {};
    nh['novelidx'] = t;
  }
  t[String(id)] = idx;
}
