/**
 * `dsh-qiushi/methodology` — the 求是 methodology as one prompt section.
 *
 * Behaviourally identical to `dsh-qiushi-team/methodology` and
 * `dsh-qiushi-ptc-team/methodology`, and deliberately so: the prose says how to
 * decide what to do and never how to call a tool, so one text serves every
 * presentation in this family. Only the module path and the section's ownership
 * differ.
 *
 * ## Why a section at order -400 instead of appending to the persona
 *
 * The methodology is a FRAME: it says how to decide what to do. The persona that
 * follows says how to do it. A frame read after the rules it frames arrives as a
 * correction — which is the failure `dsh-zcode-ptc/lead` documents for the calling
 * convention, and it lands the same way here. So this section sits after
 * `zcode-ptc-lead` (-500) when that row is mounted, and before the persona
 * (`DEPLOYMENT_PERSONA_PREFIX`, 0) either way, while `HARNESS_IDENTITY` (-1000)
 * keeps the very first word.
 *
 * ## Why a plain section and not the assembly waterfall
 *
 * This row only ADDS text; it does not rewrite what another row contributed.
 * `section()` is scope-aware on its own, so the `system-prompt/assemble` waterfall
 * that `zcode-shell-hint` needs (a same-layer re-registration throws) would cost a
 * full assembly copy for no benefit.
 *
 * @module dsh-qiushi/methodology
 */

import { readFileSync } from 'node:fs'

export const name = 'qiushi-methodology'

/** The one registry this row reads. */
export const inject = ['systemPrompt']

/** Section name; unique within the preset's layer, so no sibling can collide with it. */
export const SECTION_NAME = 'qiushi:methodology'

/**
 * Placement: after the PTC lead (-500) when that row is mounted, before the persona at 0.
 *
 * Written as a number rather than derived from a named slot because the harness has no
 * slot between `HARNESS_IDENTITY` and `DEPLOYMENT_PERSONA_PREFIX`; the two neighbours are
 * pinned in `scripts/check-patch.mjs` so a harness that renumbers either one fails the
 * gate instead of silently moving this frame behind the persona.
 */
export const SECTION_ORDER = -400

/** The methodology prose, read once at module load. */
export const SECTION_TEXT = readFileSync(new URL('../text/methodology.md', import.meta.url), 'utf8').trim()

/**
 * Register the frame for the mounting scope.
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
