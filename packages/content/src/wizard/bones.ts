import type { ActionDef, Ctx, PromptOption } from '@nh/core';
import { WIZ_BONES_KEYS, setWizBones, wizBones as toggles, type WizBonesKey } from '../bonesopt';

export const WIZ_BONES = 'wiz:bones';

const yesNo = (on: boolean): string => (on ? '@wiz.bones.yes' : '@wiz.bones.no');

/** One line per question with its answer ("Get bones? yes"). */
function options(ctx: Pick<Ctx, 'state'>): PromptOption[] {
  const now = toggles(ctx.state);
  return WIZ_BONES_KEYS.map((k) => ({
    value: k,
    key: 'wiz.bones.option',
    params: { q: `@wiz.bones.q.${k}`, v: yesNo(now[k]) },
  }));
}

const isKey = (v: unknown): v is WizBonesKey =>
  typeof v === 'string' && (WIZ_BONES_KEYS as readonly string[]).includes(v);

/**
 * Wizard mode's four bones questions, answered ahead: C asks "Save bones?" after a death,
 * "Bones file already exists.  Replace it?" when the level has a file, "Get bones?" while a
 * level is being made and "Unlink bones?" once its file is loaded, none of which the port can
 * ask at that point (in the middle of generation, after the end). A menu of the four answers
 * (yes, no, yes, yes at first); choosing one turns it over. Kept in content state through
 * content's setter (bonesopt.ts). Takes no time.
 * ref: src/end.c really_done(); src/bones.c savebones(), getbones()
 */
export const wizBones: ActionDef = {
  id: WIZ_BONES,
  labelKey: 'action.wiz:bones',
  handles: 'mod',
  offer: (_ctx, target) =>
    target.kind === 'self'
      ? [{ action: { type: 'mod', action: WIZ_BONES }, labelKey: 'action.wiz:bones' }]
      : [],
  perform(ctx) {
    ctx.ask(
      {
        id: 'wiz-bones',
        kind: 'menu',
        key: 'wiz.bones.prompt',
        cancellable: true,
        options: options(ctx),
      },
      WIZ_BONES,
      null,
    );
    return 0;
  },
  answer(ctx, value) {
    if (!isKey(value)) return 0;
    const on = !toggles(ctx.state)[value];
    setWizBones(ctx, value, on);
    ctx.emit({
      type: 'msg',
      key: 'wiz.bones.set',
      params: { q: `@wiz.bones.q.${value}`, v: yesNo(on) },
    });
    return 0;
  },
};
