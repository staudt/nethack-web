// The candy bar's wrapper: its index in `spe`, drawn when the bar is made (a leaf: items.ts,
// objnam.ts and shirt.ts read it).
// ref: src/read.c candy_wrappers[], candy_wrapper_text(), assign_candy_wrapper()
import type { DefId, ItemComponent, Rng } from '@nh/core';

export const CANDY_BAR: DefId = 'nh:candy_bar';

/** The length of C's candy_wrappers[] (shirt.en.ts `candy.wrapper.N` holds the text, [0] blank). */
export const CANDY_WRAPPERS = 13;

/** Gives a candy bar its wrapper, skipping the blank [0]. ref: src/read.c assign_candy_wrapper() */
export function assignCandyWrapper(rng: Rng, it: ItemComponent): void {
  it.spe = 1 + rng.rn2(CANDY_WRAPPERS - 1);
}

/**
 * The message key of the wrapper's text, or null when it is blank (spe 0, as a wish for a
 * "+0 candy bar" can make it). ref: src/read.c candy_wrapper_text() (the modulo is C's)
 */
export function candyWrapperKey(it: Pick<ItemComponent, 'spe'>): string | null {
  const i = ((it.spe % CANDY_WRAPPERS) + CANDY_WRAPPERS) % CANDY_WRAPPERS;
  return i === 0 ? null : `candy.wrapper.${i}`;
}
