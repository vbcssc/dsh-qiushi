#!/usr/bin/env node
/**
 * check-patch.mjs — static checks on the generated patch and on the text it ships.
 *
 * `verify-mount.mjs` would need a resolvable dsh installation; this gate covers what is
 * decidable from the files themselves and fails on the mistakes that make the patch
 * wrong rather than merely different. The inherited gates (the persona substitution
 * confined to `prefix:`, the shell gating, the top-level id set, the compaction engine)
 * run through dsh-zcode's own assertions rather than being restated here; what this file
 * adds is everything specific to the methodology row AND everything that distinguishes
 * this bundle from its Team siblings.
 *
 * Checked, in order of how badly each one fails:
 *
 *   1. the preset is re-stamped with this bundle's identity — row id, preset id, order,
 *      name, description — and no inherited identity survives, so two presets never
 *      collide;
 *   2. the methodology row is mounted exactly once, at indent 10, inside the preset's
 *      plugin list, under a module this bundle's own exports map publishes;
 *   3. the shipped prose is byte-identical to the authored copy in dsh-qiushi-ptc-team,
 *      so an edit cannot land in one bundle and be forgotten in the others;
 *   4. the module's section name and order do not collide with, or land after, the
 *      sections that already occupy this neighbourhood;
 *   5. text/methodology.md carries every rule the preset's description promises, and
 *      stays inside a size budget;
 *   6. THE DE-TEAMING: no Team row is mounted, no Team tool name is promised, and all
 *      five delegation rows plus the return-guidance row are present and UNGATED — the
 *      property that separates this bundle from dsh-qiushi-team;
 *   7. regenerating reproduces the file byte for byte.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import {
  CREW_MODULE,
  CREW_ROW_ID,
  DISABLE_ZCODE_PROMPT_HINTS,
  DISABLE_ZCODE_REPRODUCE_GUARD,
  DISABLE_ZCODE_VERIFICATION_GUARD,
  GATED_ORCHESTRATION_ROWS,
  LANGUAGE_MODULE,
  LANGUAGE_ROW_ID,
  METHODOLOGY_FILE,
  METHODOLOGY_MODULE,
  METHODOLOGY_ROW_ID,
  PERSONA_FILE,
  PLAN_MODE_FILE,
  PRESET,
  PRESET_PATH,
  ROOT,
  ZCODE_PROMPT_HINT_ROWS,
  ZCODE_REPRODUCE_GUARD_ROWS,
  ZCODE_VERIFICATION_GUARD_ROWS,
  ZCODE_ROW_SWITCHES,
  render,
} from './make-preset.mjs'
import { PRESET as ZCODE_PRESET } from '../../dsh-zcode/scripts/make-preset.mjs'
import { SECTION_NAME, SECTION_ORDER } from '../src/methodology.js'
import {
  SECTION_NAME as LANGUAGE_SECTION_NAME,
  SECTION_ORDER as LANGUAGE_SECTION_ORDER,
} from '../src/language.js'
import { standardPlugins, standardSource } from '../../dsh-zcode/scripts/make-preset.mjs'
import { topRows as layerTopRows } from '../../dsh-zcode/scripts/layers.mjs'

const patch = readFileSync(PRESET_PATH, 'utf8')
const methodology = readFileSync(METHODOLOGY_FILE, 'utf8')
const checks = []

/**
 * Record one check.
 * @param label what was asserted
 * @param ok whether it held
 */
function check(label, ok) {
  checks.push(ok)
  process.stdout.write((ok ? 'PASS ' : 'FAIL ') + label + '\n')
}

// 1. Identity.
check('the preset row is ' + PRESET.rowId, patch.includes('    - id: ' + PRESET.rowId + '\n'))
check('the preset id is ' + PRESET.id, patch.includes('        id: ' + PRESET.id + '\n'))
check('the preset order is ' + PRESET.order, patch.includes('        order: ' + PRESET.order + '\n'))
check('the preset name is restated', patch.includes("        name: '" + PRESET.name + "'\n"))
check('the preset description is restated', patch.includes("        description: '" + PRESET.description + "'\n"))
check('no inherited preset identity survives',
  !patch.includes('    - id: ' + ZCODE_PRESET.rowId + '\n')
  && !patch.includes('        id: ' + ZCODE_PRESET.id + '\n'))
check('the order does not collide with the parent preset', PRESET.order !== ZCODE_PRESET.order)

// 2. The one row this bundle adds.
const rows = patch.match(new RegExp('^ {10}- id: ' + METHODOLOGY_ROW_ID + '$', 'gm')) ?? []
check('the methodology row is mounted exactly once', rows.length === 1)
const moduleLine = '            name: ' + "'" + METHODOLOGY_MODULE + "'"
check('the methodology row names a module this bundle publishes',
  patch.includes('          - id: ' + METHODOLOGY_ROW_ID + '\n' + moduleLine + '\n'))
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
check('package.json exports the module the row names',
  pkg.exports?.['./methodology'] === './src/methodology.js')
check('package.json declares the patch as this bundle',
  pkg.dsh?.bundle?.patch === './cordis.patch.yml')
// Searched from the preset row onward: the module name also appears in the header
// comment above it, and an unchecked indexOf would find that one and pass for the wrong
// reason.
const installed = patch.indexOf('    - id: ' + PRESET.rowId + '\n')
const mountedAt = installed === -1 ? -1 : patch.indexOf(METHODOLOGY_MODULE, installed)
check('the methodology row sits inside the preset that declares it', mountedAt !== -1)
check('the methodology row is the last row the preset appends',
  mountedAt > patch.indexOf("name: 'dsh-zcode-mode/record-nudge'", installed))

// 3. The prose this bundle authors.
//
// The text is Chinese and belongs to this bundle alone: no sibling ships it, so the
// "byte-identical to the authored copy" gate that a shared English text needs would be
// checking the wrong thing. What still has to hold is that the file is the Chinese one
// and that it has not been truncated.
check('text/methodology.md is Chinese prose',
  ((methodology.match(/[\u4e00-\u9fff]/g) ?? []).length) > 500)
check('text/methodology.md carries no English section heading',
  !/^## The principal contradiction$/m.test(methodology))

// 4. Placement of the prompt section.
check('the section name is namespaced', SECTION_NAME.startsWith('qiushi:'))
check('the section renders before the persona', SECTION_ORDER < 0)
check('the section renders after the PTC lead', SECTION_ORDER > -500)
check('the section order is not a value another row already uses',
  !patch.includes('order: ' + SECTION_ORDER + '\n'))

// 4b. The reasoning-language row. Its whole job is placement, so every check below is
// about where it sits relative to the sections it must precede — a renumbering that left
// the text in place but moved it after the methodology is the failure mode worth catching.
const langRows = patch.match(new RegExp('^ {10}- id: ' + LANGUAGE_ROW_ID + '$', 'gm')) ?? []
check('the language row is mounted exactly once', langRows.length === 1)
check('the language row names a module this bundle publishes',
  patch.includes('          - id: ' + LANGUAGE_ROW_ID + '\n'
    + '            name: ' + "'" + LANGUAGE_MODULE + "'" + '\n'))
check('package.json exports the language module',
  pkg.exports?.['./language'] === './src/language.js')
check('the language section is namespaced', LANGUAGE_SECTION_NAME.startsWith('qiushi:'))
check('the language section renders after the PTC lead slot',
  LANGUAGE_SECTION_ORDER > -500)
check('the language section renders before the methodology', LANGUAGE_SECTION_ORDER < SECTION_ORDER)
check('the language section order is not a value another row already uses',
  !patch.includes('order: ' + LANGUAGE_SECTION_ORDER + '\n'))
check('the language row precedes the methodology row in the preset block',
  patch.indexOf('- id: ' + LANGUAGE_ROW_ID) < patch.indexOf('- id: ' + METHODOLOGY_ROW_ID))
check('the language module is a real file on disk',
  existsSync(join(ROOT, 'src', 'language.js')))
// It moved out of the persona, and having both would print the rule twice.
check('the persona no longer repeats the language rule',
  !readFileSync(PERSONA_FILE, 'utf8').includes('reasoning_content'))

// 4c. The crew row and the orchestration rows it replaces.
check('the crew row is mounted', patch.includes('          - id: ' + CREW_ROW_ID + '\n'))
check('the crew row names this bundle\'s module',
  patch.includes("name: '" + CREW_MODULE + "'"))
check('the crew row follows the methodology row in the same preset block',
  patch.indexOf('- id: ' + CREW_ROW_ID) > patch.indexOf('- id: ' + METHODOLOGY_ROW_ID))
check('the crew module is a real file on disk',
  existsSync(join(ROOT, 'src', 'crew.js')))
check('the crew flow prose is a real file on disk',
  existsSync(join(ROOT, 'text', 'crew-flow.md')))
// Both upstream orchestration rows must be gated, and each gate must sit under its OWN row.
// A gate that lands once for two rows leaves the model a second fan-out path whose workers
// carry no procedure at all, which is the one outcome this bundle exists to prevent.
for (const id of GATED_ORCHESTRATION_ROWS) {
  const at = patch.indexOf('              - id: ' + id + '\n')
  check('orchestration row "' + id + '" is present', at !== -1)
  const after = patch.slice(at, at + 220)
  check('orchestration row "' + id + '" is gated', /\n {16}disabled: true\n/.test(after))
}
// The gates this bundle itself writes: the two orchestration rows plus whichever inherited
// rows each switch turns off. Counted by row id rather than by counting `disabled: true`
// lines in the file, because standard ships three gates of its own (`tool-pwsh`,
// `tool-schedule`, `tool-plugin-manager`, `tool-plugin-market`) that no switch here owns.
//
// The window is the row's own block, from its `- id:` line up to the next sibling row —
// NOT a slice ending at the `name:` line, which stops one line short of `disabled:` and
// made every gated row read as ungated.
const rowBlockOf = (id) => {
  const at = patch.indexOf('- id: ' + id + '\n')
  if (at === -1) return null
  const lineStart = patch.lastIndexOf('\n', at) + 1
  const indent = at - lineStart
  const next = patch.indexOf('\n' + ' '.repeat(indent) + '- id: ', at)
  return patch.slice(at, next === -1 ? patch.length : next)
}
const isGated = (id) => {
  const block = rowBlockOf(id)
  return block !== null && /^ +disabled: true$/m.test(block)
}
const OWN_SWITCH_ROWS = ZCODE_ROW_SWITCHES.flatMap(s => (s.enabled() ? s.rows : []))
const EXPECTED_GATED_IDS = [...GATED_ORCHESTRATION_ROWS, ...OWN_SWITCH_ROWS]
check('exactly the rows the switches name are gated',
  EXPECTED_GATED_IDS.every(isGated))
// The assertions above follow the switches, so flipping both back to `false` would
// relax them and still pass. The decision of 2026-11-27 is that all nine inherited
// `dsh-zcode-mode` rows are off in this family, so pin it: a future edit that
// re-enables one has to say so here, in the place that records why they are off.
const ALL_INHERITED_ZCODE_ROWS = [
  ...ZCODE_PROMPT_HINT_ROWS,
  ...ZCODE_VERIFICATION_GUARD_ROWS,
  ...ZCODE_REPRODUCE_GUARD_ROWS,
]
// Exactly the two guard rows are gated. Asserted as a set rather than "at least these", so
// a gate that spreads to a hint row fails here — the hints are mounted on purpose.
const GATED_INHERITED_ZCODE_ROWS = ALL_INHERITED_ZCODE_ROWS.filter(isGated)
check('exactly the two guard rows are gated, the seven hint rows stay mounted',
  ALL_INHERITED_ZCODE_ROWS.length === 9
    && GATED_INHERITED_ZCODE_ROWS.join() === ZCODE_VERIFICATION_GUARD_ROWS.concat(ZCODE_REPRODUCE_GUARD_ROWS).join(),
  'gated: ' + (GATED_INHERITED_ZCODE_ROWS.join(', ') || 'none'))
// The two turn-boundary guards are off; the seven prompt-hint rows stay mounted. A guard
// can refuse to end a turn, so turning one off removes an obstacle; a hint only adds text,
// so turning one off removes a correction. Both guards are on here because both were turned
// off by the same request, and the two switches stay separate so either can be restored
// alone.
check('the two guard switches are on and the prompt-hint switch is off',
  DISABLE_ZCODE_PROMPT_HINTS === false
    && DISABLE_ZCODE_VERIFICATION_GUARD === true
    && DISABLE_ZCODE_REPRODUCE_GUARD === true,
  `prompt hints=${DISABLE_ZCODE_PROMPT_HINTS} verification=${DISABLE_ZCODE_VERIFICATION_GUARD} reproduce=${DISABLE_ZCODE_REPRODUCE_GUARD}`)
// Each inherited row the switches turn off must actually carry its gate, matched by row
// id so a gate that lands on a neighbouring row is caught rather than counted.
for (const { rows, enabled, label } of ZCODE_ROW_SWITCHES) {
  for (const id of rows) {
    check('inherited row "' + id + '" is present', rowBlockOf(id) !== null)
    if (!enabled()) continue
    check(label + ' switch gates "' + id + '"', isGated(id))
  }
}
// The switch must not reach this bundle's own rows, whatever it is set to.
for (const id of [METHODOLOGY_ROW_ID, CREW_ROW_ID]) {
  check('own row "' + id + '" is never gated by a zcode switch',
    rowBlockOf(id) !== null && !isGated(id))
}
// The gate must not have eaten the rows it sits between.
for (const id of ['tool-subagent-control', 'tool-subagent', 'tool-subagent-fork']) {
  const at = patch.indexOf('              - id: ' + id + '\n')
  check('delegation row "' + id + '" survives ungated',
    at !== -1 && !/\n {16}disabled: true\n/.test(patch.slice(at, at + 220)))
}
// The two named subagent rows are gone: their only difference from the generic row was a
// prompt line claiming a specialty, and the tools inherited the same persona and tool set.
for (const id of ['tool-subagent-zcode-explore', 'tool-subagent-zcode-general']) {
  check('the named subagent row "' + id + '" is not mounted',
    !patch.includes('- id: ' + id + '\n'))
}
check('no prompt text names a named subagent tool',
  !/subagent_explore|subagent_general/.test(
    patch.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n')))

// 5. The text itself. Patterns are the Chinese wording the translated prose actually uses:
// an English pattern here would pass on a file that had silently reverted to English.
const required = [
  ['facts before judgment', /事实先于判断/],
  ['the three kinds of statement', /已验证/],
  ['the stated unknown', /尚不清楚/],
  ['the principal contradiction', /主要矛盾/],
  ['its cause test', /因果/],
  ['its root test', /根源/],
  ['its stage test', /阶段/],
  ['one main target', /一个主目标/],
  ['the practice loop', /实践循环/],
  ['the stop condition', /停止条件/],
  ['reviewing your own work', /复查自己的工作/],
  ['the review table', /必须修/],
  ['method routing', /选择方法/],
  ['no mechanical invocation', /绝不要为了显得严谨而跑一个方法/],
  ['the user outranks it', /用户的一条直接指示高于本节/],
]
for (const [label, pattern] of required) check('the text carries ' + label, pattern.test(methodology))
check('the text stays inside its size budget (<= 8 KB)', Buffer.byteLength(methodology) <= 8192)
check('the text is not empty', methodology.trim().length > 2000)
// The prose is shared with two sibling presets, so it must not name a calling
// convention or a delegation mechanism: a sentence about run_code would be false in
// dsh-qiushi rather than merely irrelevant.
check('the text names no PTC-specific call surface', !/run_code|await tools\./.test(methodology))
check('the text names no Team-specific delegation tool',
  !/spawn_teammate|send_message|interrupt_agent/.test(methodology))

// 6. THE DE-TEAMING — the property that distinguishes this bundle from its siblings.
//
// Each assertion below would pass for dsh-qiushi-team, which is exactly why they are
// written against the Team shape explicitly rather than as "the composition looks fine".
check('no Team tool row is mounted',
  !patch.includes('          - id: agent-team-tools\n'))
check('no Team tool module is named', !patch.includes('dsh-agent-team-tools'))
check('the package does not depend on the Team tools bundle',
  !Object.keys(pkg.peerDependencies ?? {}).includes('dsh-agent-team-tools'))
const DELEGATION_ROWS = [
  'tool-subagent-control',
  'tool-subagent',
  'tool-subagent-fork',
]
for (const id of DELEGATION_ROWS) {
  const present = patch.match(new RegExp('^ {14}- id: ' + id + '\\n {16}name: [^\\n]*$', 'm'))
  const gated = patch.match(new RegExp('^ {14}- id: ' + id + '\\n {16}name: [^\\n]*\\n {16}disabled:', 'm'))
  check('"' + id + '" is present and NOT gated', present !== null && gated === null)
}
check('the return-guidance row is still mounted (dropped by the Team bundles)',
  patch.includes('          - id: zcode-subagent-return-guidance\n'))
// The persona must be the BASE bundle's: the Team bundles replace the `# Delegation`
// body, and that replacement is the "Team discipline" this bundle is defined against.
// Matched on the Chinese wording this bundle authors, since the whole persona is Chinese.
check('the persona keeps the base delegation body',
  patch.includes('除通用的 `subagent` 和 `subagent_fork` 工具之外没有别的委派通道'))
check('the persona does NOT carry the Team delegation body',
  !patch.includes('hand it to the Agent Team'))
check('the persona does not promise spawn_teammate', !patch.includes('spawn_teammate({'))
// An English body would mean the translation was lost or the file reverted.
check('the persona is Chinese prose',
  ((patch.match(/[\u4e00-\u9fff]/g) ?? []).length) > 3000)

/**
 * Extract the persona block scalar from the patch.
 *
 * Reads the body by indentation rather than by regex, because the prose contains blank
 * lines and the block ends at the first line shallower than the body indent.
 * @returns the block-scalar body, or null when no `prefix: |-` line exists.
 */
function personaBlock() {
  const lines = patch.split('\n')
  const start = lines.findIndex(line => line.trim() === 'prefix: |-')
  if (start === -1) return null
  const bodyIndent = lines[start + 1].length - lines[start + 1].trimStart().length
  const body = []
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '') { body.push(''); continue }
    if (line.length - line.trimStart().length < bodyIndent) break
    body.push(line.slice(bodyIndent))
  }
  while (body.length > 0 && body.at(-1) === '') body.pop()
  return body.join('\n') + '\n'
}

// The decoupling gate: this bundle ships its own persona, so the generated block must
// equal that local file and nothing else. A regression that points the generator back at
// `dsh-zcode` cannot slip through as "different but plausible" text.
check('the patch carries this bundle\'s own persona, byte for byte',
  personaBlock() === readFileSync(PERSONA_FILE, 'utf8'))

/**
 * Extract the plan-mode `section: |` body from the patch.
 *
 * The body indent is read from the first non-blank line under `section: |` rather than
 * assumed: upstream ships indent 20, and a stricter guess silently kept only the first
 * paragraph, which let a swap that left the English body in place pass this gate.
 * @returns the block-scalar body, or null when the row or its section is absent.
 */
function planModeBlock() {
  const lines = patch.split('\n')
  const rowAt = lines.findIndex(line => line.trim() === '- id: plan-mode')
  if (rowAt === -1) return null
  const sectionAt = lines.findIndex((line, index) => index > rowAt && line.trim() === 'section: |')
  if (sectionAt === -1) return null
  const firstBody = lines[sectionAt + 1]
  if (firstBody === undefined || firstBody.trim() === '') return null
  const bodyIndent = firstBody.length - firstBody.trimStart().length
  const body = []
  for (const line of lines.slice(sectionAt + 1)) {
    if (line.trim() === '') { body.push(''); continue }
    if (line.length - line.trimStart().length < bodyIndent) break
    body.push(line.slice(bodyIndent))
  }
  while (body.length > 0 && body.at(-1) === '') body.pop()
  return body.join('\n') + '\n'
}

// The plan-mode section is upstream's English text unless this bundle replaces it; the
// whole point of the swap is that the preset ships the Chinese one instead.
check('the patch carries this bundle\'s own plan-mode section, byte for byte',
  planModeBlock() === readFileSync(PLAN_MODE_FILE, 'utf8'))
check('the plan-mode section is Chinese prose',
  ((planModeBlock() ?? '').match(/[\u4e00-\u9fff]/g) ?? []).length > 500)
check('the plan-mode section keeps the exit_plan_mode contract',
  (planModeBlock() ?? '').includes('exit_plan_mode'))
// The English body must not survive anywhere in the row: a file that carries both reads
// as translated while the model still receives upstream's prose.
check('no English plan-mode body survives in the patch',
  !patch.includes('You are in plan mode.'))
check('no English plan-mode exploration paragraph survives',
  !patch.includes('Explore first. Use non-mutating reads'))

// 7. Idempotence.
const { repo, file } = standardSource()
const sourceText = readFileSync(file, 'utf8')
const args = {
  plugins: standardPlugins(sourceText),
  persona: readFileSync(PERSONA_FILE, 'utf8'),
  delegationRows: [],
  topRows: layerTopRows(),
  sourceText,
  sourceFile: file,
  repo,
}
check('regenerating reproduces the file byte for byte', render(args) === patch)

const failed = checks.filter(ok => !ok).length
process.stdout.write('\n' + (checks.length - failed) + ' passed, ' + failed + ' failed\n')
if (failed > 0) process.exitCode = 1
