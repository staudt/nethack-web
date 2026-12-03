// m33: the generic options sheet over core's OptionViews (any mod's options, labels from the mods'
// catalogs). Booleans toggle in place; a choice opens its list; a set opens the multi-select
// sheet; text uses the text prompt; an int gets a stepper. ref: src/options.c doset()
import type { DefId, Json, OptionView } from '@nh/core';
import type { MenuEntry } from './menu';

export interface OptionsSheetDeps {
  showText(title: string, entries: MenuEntry[], onClose?: () => void): void;
  askText(title: string, initial: string, maxLength: number): Promise<string | null>;
  /** The multi-select sheet: rows pre-checked as given; `done(null)` on Cancel. */
  checklist(
    title: string,
    rows: { label: string; checked: boolean }[],
    done: (checked: boolean[] | null) => void,
  ): void;
  t(key: string): string;
}

export interface OptionsSheetSpec {
  title: string;
  options: readonly OptionView[];
  /**
   * True at new game (the title's sheet): `when: 'new'` options are editable too. In a game they
   * are shown, not changed.
   */
  newGame: boolean;
  /** A changed value (sets sorted); the sheet shows it at once. */
  set(id: DefId, value: Json): void;
  onClose?: () => void;
}

/** A text prompt's longest answer when the option sets none. */
const TEXT_MAX = 255;

/** The value as the sheet shows it. */
export function optionValueText(
  o: OptionView,
  t: (key: string) => string,
  value = o.value,
): string {
  const label = (v: string): string => {
    const c = o.choices?.find((x) => x.value === v);
    return c ? t(c.labelKey) : v;
  };
  switch (o.kind) {
    case 'bool':
      return t(value === true ? 'ui.option.on' : 'ui.option.off');
    case 'choice':
      return label(String(value));
    case 'set': {
      const list = Array.isArray(value) ? value.map((v) => label(String(v))) : [];
      return list.length > 0 ? list.join(', ') : t('ui.option.none');
    }
    case 'text':
      return value === '' ? t('ui.option.none') : String(value);
    case 'int':
      return String(value);
  }
}

/** The options sheet: rows grouped by section (in first-seen order), each opening its editor. */
export function openOptionsSheet(d: OptionsSheetDeps, spec: OptionsSheetSpec): void {
  const views = spec.options.map((o) => ({ ...o }));
  const again = (): void => openOptionsSheet(d, { ...spec, options: views });
  const put = (o: OptionView, value: Json): void => {
    o.value = value;
    spec.set(o.id, value);
  };
  // the unsectioned first, without a heading; then the sections in first-seen order
  const sections: (string | undefined)[] = [undefined];
  for (const o of views) if (!sections.includes(o.section)) sections.push(o.section);
  const entries: MenuEntry[] = [];
  for (const sec of sections) {
    if (sec !== undefined) entries.push({ label: d.t(sec), heading: true, run: () => {} });
    for (const o of views.filter((v) => v.section === sec)) {
      const row = `${d.t(o.labelKey)}: ${optionValueText(o, d.t)}`;
      if (o.when === 'new' && !spec.newGame) {
        entries.push({ label: `${row} ${d.t('ui.option.newonly')}`, text: true, run: () => {} });
        continue;
      }
      entries.push({
        label: row,
        run: () => {
          if (o.kind === 'bool') {
            put(o, o.value !== true);
            again();
          } else editOption(d, o, put, again);
        },
      });
    }
  }
  if (views.length === 0)
    entries.push({ label: d.t('ui.option.empty'), text: true, run: () => {} });
  d.showText(spec.title, entries, spec.onClose);
}

/** The editor of one option; `back` reopens the sheet. */
function editOption(
  d: OptionsSheetDeps,
  o: OptionView,
  put: (o: OptionView, value: Json) => void,
  back: () => void,
): void {
  const title = d.t(o.labelKey);
  const help: MenuEntry[] =
    o.helpKey !== undefined ? [{ label: d.t(o.helpKey), text: true, run: () => {} }] : [];
  switch (o.kind) {
    case 'bool':
      return;
    case 'choice':
      d.showText(
        title,
        [
          ...help,
          ...(o.choices ?? []).map((c) => ({
            label: `${d.t(c.labelKey)}${c.value === o.value ? '  ✓' : ''}`,
            run: () => {
              if (c.value !== o.value) put(o, c.value);
              back();
            },
          })),
        ],
        back,
      );
      return;
    case 'set': {
      const choices = o.choices ?? [];
      const has = Array.isArray(o.value) ? o.value : [];
      d.checklist(
        title,
        choices.map((c) => ({ label: d.t(c.labelKey), checked: has.includes(c.value) })),
        (checked) => {
          if (checked) {
            const next = choices.filter((_, i) => checked[i] === true).map((c) => c.value);
            next.sort();
            if (JSON.stringify(next) !== JSON.stringify([...has].sort())) put(o, next);
          }
          back();
        },
      );
      return;
    }
    case 'text':
      void d.askText(title, String(o.value), o.maxLength ?? TEXT_MAX).then((text) => {
        if (text !== null && text !== o.value) put(o, text);
        back();
      });
      return;
    case 'int':
      stepper(d, o, typeof o.value === 'number' ? o.value : 0, put, back, help);
  }
}

/** An int's stepper: −, the value, +, type a number, and Set (Close leaves it as it was). */
function stepper(
  d: OptionsSheetDeps,
  o: OptionView,
  n: number,
  put: (o: OptionView, value: Json) => void,
  back: () => void,
  help: MenuEntry[],
): void {
  const lo = o.min ?? Number.MIN_SAFE_INTEGER;
  const hi = o.max ?? Number.MAX_SAFE_INTEGER;
  const clamp = (v: number): number => Math.min(hi, Math.max(lo, v));
  const show = (v: number): void => stepper(d, o, clamp(v), put, back, help);
  const range = o.min !== undefined && o.max !== undefined ? ` (${o.min}-${o.max})` : '';
  d.showText(
    d.t(o.labelKey),
    [
      ...help,
      { label: `${n}${range}`, text: true, run: () => {} },
      { label: `− ${d.t('ui.count.less')}`, run: () => show(n - 1) },
      { label: `+ ${d.t('ui.count.more')}`, run: () => show(n + 1) },
      {
        label: d.t('ui.option.type'),
        run: () => {
          void d.askText(d.t(o.labelKey), String(n), 16).then((text) => {
            const v = text === null ? NaN : Number(text);
            show(Number.isInteger(v) ? v : n);
          });
        },
      },
      {
        label: d.t('ui.option.set'),
        run: () => {
          if (n !== o.value) put(o, n);
          back();
        },
      },
    ],
    back,
  );
}
