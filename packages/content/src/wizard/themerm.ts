import type { ActionDef, Ctx, PromptOption } from '@nh/core';
import { THEMEROOMS, THEMEROOM_FILLS, type ThemermChoice } from '../themetable';

export const WIZ_THEMERM = 'wiz:themerm';

const say = (ctx: Ctx, key: string, name?: string): void =>
  ctx.emit({ type: 'msg', key, ...(name !== undefined && { params: { name } }) });

/** The menu: no theme, then every themed room, then every fill, by its themerms.lua name. */
function options(): PromptOption[] {
  return [
    { value: 'none', key: 'wiz.themerm.none' },
    ...THEMEROOMS.map((e, i) => ({
      value: `room:${i}`,
      key: 'wiz.themerm.room',
      params: { name: e.name },
    })),
    ...THEMEROOM_FILLS.map((e, i) => ({
      value: `fill:${i}`,
      key: 'wiz.themerm.fill',
      params: { name: e.name },
    })),
  ];
}

/**
 * C's THEMERM and THEMERMFILL environment variables in wizard mode: asks for a themed room or a
 * themed fill by name (or none) for the next new levels of the Dungeons of Doom, kept in
 * `modData.nh.themerm` (a room and a fill may both be chosen; "none" forgets both). A room is
 * then made in half of the room passes when eligible (else the plain room); a fill alone makes
 * the plain room or the default room with that fill. Takes no time.
 * ref: src/nhlua.c nhl_get_debug_themerm_name(); dat/themerms.lua themerooms_generate()
 */
export const wizThemerm: ActionDef = {
  id: WIZ_THEMERM,
  labelKey: 'action.wiz:themerm',
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: WIZ_THEMERM }, labelKey: 'action.wiz:themerm' }]
      : [],
  perform(ctx) {
    ctx.ask(
      {
        id: 'wiz-themerm',
        kind: 'menu',
        key: 'wiz.themerm.prompt',
        cancellable: true,
        options: options(),
      },
      WIZ_THEMERM,
      null,
    );
    return 0;
  },
  answer(ctx, value) {
    if (typeof value !== 'string') return 0;
    const nh = (ctx.state.modData['nh'] ??= {}) as { themerm?: ThemermChoice };
    if (value === 'none') {
      delete nh.themerm;
      say(ctx, 'wiz.themerm.cleared');
      return 0;
    }
    const m = /^(room|fill):(\d+)$/.exec(value);
    const entry = m && (m[1] === 'room' ? THEMEROOMS : THEMEROOM_FILLS)[Number(m[2])];
    if (!m || !entry) return 0;
    const choice: ThemermChoice = { ...nh.themerm };
    if (m[1] === 'room') choice.room = entry.name;
    else choice.fill = entry.name;
    nh.themerm = choice;
    say(ctx, m[1] === 'room' ? 'wiz.themerm.room_set' : 'wiz.themerm.fill_set', entry.name);
    return 0;
  },
};
