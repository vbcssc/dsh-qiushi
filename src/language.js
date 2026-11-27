/**
 * `dsh-qiushi/language` — the reasoning-language rule as its own prompt section.
 *
 * One sentence, placed ahead of every other section this preset contributes.
 *
 * ## Why it is not the persona's first sentence
 *
 * The persona sits at `DEPLOYMENT_PERSONA_PREFIX` (0). `qiushi:methodology` reads
 * before it at -400 on purpose: the frame that says how to decide has to arrive
 * before the rules that say how to act, or it reads as a correction. A sentence
 * prepended to the persona therefore lands AFTER the methodology and the crew
 * procedure — measured order was identity, methodology, crew, persona — which is
 * three sections too late for a rule about how every one of them is to be read.
 *
 * ## Why -450 and not something smaller
 *
 * `HARNESS_IDENTITY` owns -1000 and keeps the first word; the PTC lead slot is -500.
 * This bundle mounts no PTC lead, but the family's siblings do, and -450 sits after
 * that slot and before the methodology without colliding with either. A smaller
 * number would silently jump the lead when a sibling composition is reused.
 *
 * ## Why a section and not the assembly waterfall
 *
 * This row only ADDS text; it rewrites nothing another row contributed. `section()`
 * is scope-aware on its own, so the waterfall `zcode-shell-hint` needs (a same-layer
 * re-registration throws) would cost a full assembly copy for no benefit.
 *
 * @module dsh-qiushi/language
 */

export const name = 'qiushi-language'

/** The one registry this row writes to. */
export const inject = ['systemPrompt']

/** Section name; unique within the preset's layer, so no sibling can collide with it. */
export const SECTION_NAME = 'qiushi:language'

/**
 * Placement: after the PTC lead slot (-500), before the methodology (-400).
 *
 * Written as a number because the harness has no named slot between `HARNESS_IDENTITY`
 * and `DEPLOYMENT_PERSONA_PREFIX`; `scripts/check-patch.mjs` pins the neighbours, so a
 * harness that renumbers either one fails the gate instead of silently moving this rule
 * behind them.
 */
export const SECTION_ORDER = -450

/**
 * The rule itself.
 *
 * It is registered with `interpolate: false`: the text names a provider field
 * (`reasoning_content`) and is plain prose otherwise, but an unstripped `${` or a stray
 * `{{` in a future edit would otherwise either fail assembly loudly or print literally.
 */
export const SECTION_TEXT = '你接下来所有思考过程、思维链、中间推理步骤，必须全程使用中文，禁止使用英文。'
  + 'reasoning_content 内部全部中文。'

/**
 * Register the rule for the mounting scope.
 * @param ctx - the plugin context; its scope decides which preset is affected
 */
export function apply(ctx) {
  ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: SECTION_ORDER,
    interpolate: false,
    text: SECTION_TEXT,
  })
}
