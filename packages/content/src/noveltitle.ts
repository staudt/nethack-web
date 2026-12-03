// The novel (SPE_NOVEL, 3.6's tribute): its Discworld titles and each novel's index into them
// (C's `obj->novelidx`, kept in `modData.nh.novelidx` by item id; a bones file carries it,
// bonestab.ts `entity`). A leaf (core only): mkobj, naming and the tribute read it.
// ref: src/do_name.c sir_Terry_novels[], noveltitle(); include/obj.h novelidx
import {
  inventoryOf,
  type Ctx,
  type DefId,
  type Entity,
  type EntityId,
  type GameState,
  type Json,
  type Rng,
} from '@nh/core';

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

/** The() as lookup_novel() needs it: "The " unless the name starts with it or looks proper. */
function theTitle(str: string): string {
  // ref: src/objnam.c the() (no CapitalMon() or named-fruit checks: titles are neither)
  if (/^the /i.test(str)) return `T${str.slice(1)}`;
  let insertThe = false;
  const c = str.charAt(0);
  if (c < 'A' || c > 'Z') insertThe = true;
  else {
    // some objects have capitalized adjectives in their names
    const sp = str.lastIndexOf(' ');
    const at = sp >= 0 ? sp : str.lastIndexOf('-');
    const next = at >= 0 ? str.charAt(at + 1) : '';
    if (at >= 0 && (next < 'A' || next > 'Z')) insertThe = !str.includes("'");
    else if (at >= 0 && str.indexOf(' ') < at) {
      // it needs an article if the name contains "of" (before any " named "/" called ")
      const lc = str.toLowerCase();
      const of = lc.indexOf(' of ');
      let named = lc.indexOf(' named ');
      const called = lc.indexOf(' called ');
      if (called >= 0 && (named < 0 || called < named)) named = called;
      if (of >= 0 && (named < 0 || of < named)) insertThe = true;
    }
  }
  return insertThe ? `The ${str}` : str;
}

/**
 * The canonical title for a name she gave (variant spellings accepted: "The Color of Magic",
 * "Sorcery", "Masquerade", "The Amazing Maurice", "Thud") with its index; a name that is no title
 * gives the novel's own title when `idx` is one, else null. ref: src/do_name.c lookup_novel()
 */
export function lookupNovel(lookname: string, idx: number): { title: string; idx: number } | null {
  const eq = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  const nvl = (i: number): string => SIR_TERRY_NOVELS[i] as string;
  let name = lookname;
  if (eq(theTitle(name), 'The Color of Magic')) name = nvl(0);
  else if (eq(name, 'Sorcery')) name = nvl(4);
  else if (eq(name, 'Masquerade')) name = nvl(17);
  else if (eq(theTitle(name), 'The Amazing Maurice')) name = nvl(27);
  else if (eq(name, 'Thud')) name = nvl(33);
  for (let k = 0; k < SIR_TERRY_NOVELS.length; k++)
    if (eq(name, nvl(k)) || eq(theTitle(name), nvl(k))) return { title: nvl(k), idx: k };
  // name not found; if novelidx is already set, override the name
  return idx >= 0 && idx < SIR_TERRY_NOVELS.length ? { title: nvl(idx), idx } : null;
}

/**
 * A novel soaked or cancelled into a blank spellbook (the caller changed its type): its index
 * and title go. ref: src/zap.c blank_novel() (the weight is computed, not stored)
 */
export function blankNovel(ctx: Pick<Ctx, 'state'>, obj: Entity): void {
  const nh = ctx.state.modData['nh'];
  const t = isObj(nh) ? nh['novelidx'] : undefined;
  if (isObj(t)) delete t[String(obj.id)];
  if (obj.c.item) delete obj.c.item.name; // free_oname()
}

/** The first novel in her pack. ref: src/invent.c u_have_novel() */
export function uHaveNovel(state: Readonly<GameState>): Entity | null {
  return inventoryOf(state, state.playerId).find((e) => e.def === NOVEL) ?? null;
}
