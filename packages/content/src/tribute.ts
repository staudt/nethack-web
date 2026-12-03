// The 3.6 tribute to Sir Terry Pratchett: reading a Discworld novel shows one of its passages
// (none repeated until all were shown) and Death quotes the books. The text is the generated
// tributetxt.ts (`pnpm convert:tribute`); the passage tracking is C's `svc.context.novel`, kept
// in `modData.nh.novel` (bonestab `game`), shared by the novels and Death as in C.
// ref: src/files.c choose_passage(), read_tribute(), Death_quote(); include/context.h
// novel_tracking
import type { Ctx, EntityId, Json } from '@nh/core';
import { TRIBUTE, type TributeTitle } from './tributetxt';

/** ref: src/files.c MAXPASSAGES (SIZE(svc.context.novel.pasg)) */
const MAXPASSAGES = 30;

/**
 * Death_quote()'s book id: C passes 1 ("chance of oid #1 being a novel is negligible"); no
 * entity has this one.
 */
const DEATH_OID = -1;

interface NovelTracking {
  /** the novel of the previous passage selection (its entity id) */
  id: number;
  /** the number of passage indices available in `pasg` */
  count: number;
  /** pasg[0..count-1] are passage numbers */
  pasg: number[];
}

type Table = { [k: string]: Json };
const isObj = (v: unknown): v is Table => v !== null && typeof v === 'object' && !Array.isArray(v);

function tracking(ctx: Pick<Ctx, 'state'>): NovelTracking {
  let nh = ctx.state.modData['nh'];
  if (!isObj(nh)) {
    nh = {};
    ctx.state.modData['nh'] = nh;
  }
  const t = nh['novel'];
  if (isObj(t) && Array.isArray(t['pasg'])) return t as unknown as NovelTracking;
  const fresh: NovelTracking = { id: 0, count: 0, pasg: [] };
  nh['novel'] = fresh as unknown as Json;
  return fresh;
}

/**
 * A random passage that hasn't been chosen yet; once all have been chosen (or for a different
 * book), the tracking is reset to make all passages available again, a random 30 of them when
 * there are more. ref: src/files.c choose_passage()
 */
function choosePassage(ctx: Pick<Ctx, 'state' | 'rng'>, passagecnt: number, oid: number): number {
  if (passagecnt < 1) return 0;
  const nv = tracking(ctx);
  if (oid !== nv.id || nv.count === 0) {
    nv.id = oid;
    nv.pasg = [];
    if (passagecnt <= MAXPASSAGES) {
      // collect all of the N indices
      nv.count = passagecnt;
      for (let i = 0; i < passagecnt; i++) nv.pasg.push(i + 1);
    } else {
      // collect MAXPASSAGES of the N indices
      nv.count = MAXPASSAGES;
      let range = passagecnt;
      let limit = MAXPASSAGES;
      for (let i = 0; i < passagecnt; i++, range--)
        if (range > 0 && ctx.rng.rn2(range) < limit) {
          nv.pasg.push(i + 1);
          limit--;
        }
    }
  }
  const idx = ctx.rng.rn2(nv.count);
  const res = nv.pasg[idx] ?? 0;
  // move the last slot's passage index into the slot just used and reduce the number of
  // passages available
  nv.count--;
  nv.pasg[idx] = nv.pasg[nv.count] ?? 0;
  nv.pasg.length = nv.count;
  return res;
}

/** The section's title, compared as strcmpi() does. */
function findTitle(section: string, title: string): TributeTitle | null {
  const t = title.toLowerCase();
  return TRIBUTE[section.toLowerCase()]?.find((b) => b.title.toLowerCase() === t) ?? null;
}

/** The chosen passage's text, or null (no such title or passage). */
function passageOf(
  ctx: Pick<Ctx, 'state' | 'rng'>,
  section: string,
  title: string,
  oid: number,
): { text: string; n: number } | null {
  const book = findTitle(section, title);
  if (!book) return null;
  const n = choosePassage(ctx, book.count, oid);
  const text = n > 0 ? book.passages[n - 1] : null;
  return typeof text === 'string' ? { text, n } : null;
}

/**
 * Reads a passage of `title` in a text window, its attribution line ("[Mort, by Terry
 * Pratchett; passage #3]") then going to the message log; "It seems to be an incomprehensible
 * foreign translation of "X"!" when there is none. True when she read something.
 * ref: src/files.c read_tribute() (the window case, `tribpassage` 0)
 */
export function readTribute(ctx: Ctx, section: string, title: string, oid: EntityId): boolean {
  const p = passageOf(ctx, section, title, oid);
  const lines = p ? p.text.split('\n') : [];
  // the last non-empty line (an empty passage is not grasped)
  let lastline = '';
  for (const l of lines) if (l) lastline = l;
  if (!p || !lastline) {
    ctx.emit({ type: 'msg', key: 'tribute.foreign', params: { title: `=${title}` } });
    return false;
  }
  ctx.emit({
    type: 'list',
    titleKey: 'tribute.title',
    items: lines.map((line) => ({ key: 'tribute.line', params: { line } })),
  });
  // put the final attribution line into message history, analogous to the summary line from
  // long quest messages (constructed if necessary)
  let summary = lastline.includes('[')
    ? lastline.replace(/[ \t]+/g, ' ').trim() // mungspaces(): remove leading spaces
    : `[${title}, by Terry Pratchett]`;
  const close = summary.lastIndexOf(']');
  if (close >= 0) summary = `${summary.slice(0, close)}; passage #${p.n}]`;
  ctx.emit({ type: 'msg', key: 'tribute.line', params: { line: summary } });
  return true;
}

/** One of Death's quotes (its first line), or null. ref: src/files.c Death_quote() */
export function deathQuote(ctx: Pick<Ctx, 'state' | 'rng'>): string | null {
  const p = passageOf(ctx, 'Death', 'Death Quotes', DEATH_OID);
  // read_tribute()'s one-line buffer: the passage's first line
  const line = p ? (p.text.split('\n')[0] ?? '') : '';
  return line || null;
}

/** u.uevent.read_tribute: she has read a novel (the achievement and bonus come once). */
export function readTributeDone(ctx: Pick<Ctx, 'state'>): boolean {
  const nh = ctx.state.modData['nh'];
  return isObj(nh) && nh['readTribute'] === true;
}

export function setReadTribute(ctx: Pick<Ctx, 'state'>): void {
  const nh = (ctx.state.modData['nh'] ??= {}) as Table;
  nh['readTribute'] = true;
}

/** svc.context.tribute's bits: a bookstore got its novel; Death noticed hers. */
export type TributeFlag = 'bookstock' | 'deathnotice';

export function tributeFlag(ctx: Pick<Ctx, 'state'>, f: TributeFlag): boolean {
  const nh = ctx.state.modData['nh'];
  const t = isObj(nh) ? nh['tribute'] : undefined;
  return isObj(t) && t[f] === true;
}

export function setTributeFlag(ctx: Pick<Ctx, 'state'>, f: TributeFlag): void {
  const nh = (ctx.state.modData['nh'] ??= {}) as Table;
  const t = isObj(nh['tribute']) ? nh['tribute'] : (nh['tribute'] = {});
  t[f] = true;
}
