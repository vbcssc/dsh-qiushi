#!/usr/bin/env node
/**
 * make-preset.mjs — the ONLY writer of this bundle's cordis.patch.yml.
 *
 * This bundle is `dsh-zcode` with one addition: a prompt row that mounts
 * `src/methodology.js`, carrying the 求是 methodology as one always-on section. The
 * composition itself is untouched — the named subagent rows stay enabled, the
 * delegation group keeps all six of its rows, and no Team row is added.
 *
 * ## Why this derives from `dsh-zcode` and not from `dsh-qiushi-team`
 *
 * The Team bundles in this family reach their delegation shape the hard way: they
 * gate the five `subagent*` rows, drop `zcode-subagent-return-guidance`, and replace
 * the persona's `# Delegation` body, because Team re-registers `send_message` /
 * `list_agents` / `interrupt_agent` itself and a duplicate registration throws at
 * load. Deriving this bundle from one of them would mean inverting all three steps.
 * Each inversion has to be proven, and each one leaves a place where a later upstream
 * change could produce a preset that looks de-Teamed but still carries a Team-shaped
 * constraint. Deriving from the base bundle instead adds the methodology section to a
 * composition that never had the Team shape, so "no Team tools, no Team discipline"
 * is what the parent already is rather than something this generator removes.
 *
 * ## Why the prose is shared with the other two bundles
 *
 * The methodology says how to decide what to do, never how to call a tool and never
 * how to hand work to another agent. That makes it true in all three presentations:
 * native tools here, Team delegation in `dsh-qiushi-team`, and `run_code` in
 * `dsh-qiushi-ptc-team`. It is kept in ONE authored file
 * (`dsh-qiushi-ptc-team/text/methodology.md`) and copied here at generation time;
 * `scripts/check-patch.mjs` fails when the copies differ, so an edit cannot land in
 * one bundle and be forgotten in the others.
 *
 * ## Why a prompt section instead of shipping the skill tree
 *
 * Upstream `qiushi-skill` ships ten skills plus two subagents. A skill is loaded on
 * demand: reaching one costs a tool call, a file read, and a context switch, and it
 * happens AFTER the model has already decided what to do. The five rules distilled
 * here — facts before judgment, the principal contradiction, one main target, the
 * practice loop, reviewing your own work — are decision rules, so they have to be
 * present before the decision, not retrievable after it. They fit in about 6 KB.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  PRESET as ZCODE_PRESET,
  render as renderZcode,
  standardPlugins,
  standardSource,
} from '../../dsh-zcode/scripts/make-preset.mjs'
import { topRows as layerTopRows } from '../../dsh-zcode/scripts/layers.mjs'

/**
 * The delegation facts this bundle inherits UNCHANGED, re-exported so a consumer does
 * not have to know which sibling defines them. `DISABLED_TOOLS` is the base bundle's
 * own list (schedule tooling only); it never contains a delegation row here.
 */
export { DISABLED_ROWS, DROPPED_TOP_ROWS, REMOVED_TOOL_NAMES, TEAM_TOOL_NAMES } from '../../dsh-zcode-team/scripts/make-preset.mjs'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const PRESET_PATH = join(ROOT, 'cordis.patch.yml')
/**
 * The persona prose this bundle ships, authored here rather than read from `dsh-zcode`.
 *
 * This bundle still imports `dsh-zcode`'s generator, but not its persona: `render()`
 * takes the text as an argument, so owning the text is independent of borrowing the
 * composition. The cost is real and intended — an edit to `dsh-zcode`'s persona no
 * longer reaches this preset, and a reader who wants both to say the same thing must
 * change both.
 */
export const PERSONA_FILE = join(ROOT, 'text', 'persona.md')

/**
 * The `# 委派` heading a composed persona must carry, and the heading that ends it.
 *
 * The Team bundles replace this section wholesale. They used to read `dsh-zcode`'s English
 * persona, whose anchors are `# Delegation` / `# Git` / an English approval sentence; this
 * bundle's persona is Chinese, so those constants cannot find its section and the swap
 * threw. Exported rather than duplicated there: one bundle authors the anchors the text
 * actually has.
 */
export const DELEGATION_HEADING = '# 委派'
/** The heading that closes the delegation section. */
export const PERSONA_NEXT_HEADING = '# Git'
/**
 * A sentence inside the delegation section that every variant carries unchanged.
 *
 * It marks where the per-variant body ends and the shared approval rule begins, so a
 * replacement body is spliced in front of it instead of after the section's last line.
 */
export const APPROVAL_ANCHOR = '对于难以撤回或面向外部的操作'

/**
 * Compose a persona from this bundle's text with a replacement delegation body.
 *
 * Same operation as `dsh-zcode-team`'s `replaceDelegationSection`, re-based on the Chinese
 * persona: the heading, the next heading, and the retained tail are all this bundle's own
 * text, so a variant supplies only the body that differs.
 * @param body - the replacement delegation prose, without the heading and without the
 *   approval paragraph (that one is carried through verbatim).
 * @returns the persona with its delegation section replaced.
 * @throws when the body is empty, repeats the heading or the approval paragraph, or when
 *   any anchor is missing or the fold-back differs.
 */
export function composePersona(persona, body) {
  const replacement = body.replace(/\s+$/, '')
  if (replacement.trim().length === 0) throw new Error('the replacement delegation body is empty')
  if (replacement.startsWith(DELEGATION_HEADING + '\n') || replacement === DELEGATION_HEADING) {
    throw new Error('the replacement delegation body must not repeat the "' + DELEGATION_HEADING + '" heading')
  }
  if (replacement.includes(APPROVAL_ANCHOR)) {
    throw new Error('the replacement delegation body must not restate the approval paragraph; it is carried through')
  }
  const start = persona.indexOf(DELEGATION_HEADING + '\n')
  if (start === -1) throw new Error('persona has no "' + DELEGATION_HEADING + '" heading')
  const end = persona.indexOf(PERSONA_NEXT_HEADING + '\n', start)
  if (end === -1) throw new Error('persona has no "' + PERSONA_NEXT_HEADING + '" heading after "' + DELEGATION_HEADING + '"')

  const original = persona.slice(start, end)
  const heading = original.slice(0, original.indexOf('\n\n') + 2)
  const tailAt = original.indexOf(APPROVAL_ANCHOR)
  if (tailAt === -1) {
    throw new Error('"' + APPROVAL_ANCHOR + '" not found inside the "' + DELEGATION_HEADING + '" section; '
      + 'the authored persona changed layout and the retained tail must be re-derived, not assumed')
  }
  const tail = original.slice(tailAt)
  const swapped = heading + replacement + '\n\n' + tail
  const next = persona.slice(0, start) + swapped + persona.slice(end)
  // Fold back: restoring the original section must recover the input exactly.
  if (next.replace(swapped, original) !== persona) {
    throw new Error('delegation replacement touched bytes outside the section body')
  }
  return next
}

/** The methodology prose this bundle ships, authored here. */
export const METHODOLOGY_FILE = join(ROOT, 'text', 'methodology.md')
/**
 * The plan-mode prompt, authored here in Chinese.
 *
 * Upstream ships this section in English inside `standard.patch.yml`; the generator
 * restates the whole row, so this file is the only copy that reaches the preset.
 */
export const PLAN_MODE_FILE = join(ROOT, 'text', 'plan-mode.md')

/** Preset identity this bundle contributes. */
export const PRESET = {
  rowId: 'preset-qiushi',
  id: 'qiushi',
  // One past the base preset, so the picker lists the derived mode after its parent.
  order: ZCODE_PRESET.order + 1,
  name: '求是模式',
  description: 'ZCode 模式 + 求是方法论：实事求是、主要矛盾、集中兵力、实践循环、自我批评五条规则常驻提示词；原生工具列表与具名子代理，不含任何 Team 工具或 Team 纪律。',
}

/** The prompt row this bundle contributes, and the id that makes it legible in the patch. */
export const METHODOLOGY_MODULE = 'dsh-qiushi/methodology'
export const METHODOLOGY_ROW_ID = 'qiushi-methodology'

/** The crew dispatcher row this bundle adds, and its module path. */
export const CREW_MODULE = 'dsh-qiushi/crew'

/** Row id of the python tool this bundle adds beside `tool-bash`. */
export const PYTHON_ROW_ID = 'tool-python'

/** Module the python tool row mounts. */
export const PYTHON_MODULE = 'dsh-tool-python'

/**
 * Whether the python tool row is gated off in the rendered patch.
 *
 * The guard row is no longer inserted at all. It existed to steer bash calls to the
 * python tool, and its denial message named that tool; with the tool gated off the
 * message would point at a name that resolves to nothing, so the row is dropped
 * rather than left disabled. The tool row stays in the file, disabled, so a profile
 * that wants Python back flips one value instead of re-deriving where the row belongs.
 */
export const PYTHON_DISABLED = 'true'
export const CREW_ROW_ID = 'qiushi-crew'

/**
 * Switch: gate the inherited `dsh-zcode-mode` rows that only ADD PROMPT TEXT.
 *
 * Each of these contributes hints and nudge lines; none of them blocks or rewrites a tool
 * call. Turning this off makes the model more loosely guided — it hears fewer reminders —
 * but every tool still behaves identically and nothing fails.
 *
 * OFF in this bundle — the rows stay mounted. These correct measured defects rather than
 * add a house style: `shell-hint` rewrites a bash-section sentence the renderer
 * contradicts, `observed-write-hint` supplies the half of the `write` refusal the
 * shipped sentence omits, and `edit-notfound-hint` turns a refusal into a locatable
 * diff. `situation` carries the only statement that bash is mounted and pwsh is not.
 * See `dsh-zcode/docs/zcode-mode-plugins.md` for the measurement behind each row.
 *
 * The two guard switches below are on; this one is not. The distinction is that a guard can
 * refuse to end a turn, while a hint only adds text — so turning a guard off removes an
 * obstacle, and turning a hint off removes a correction.
 *
 * Separate from the guard switches below because the consequences differ in kind: a prompt
 * hint that is switched off costs guidance, while a guard that is switched off costs
 * enforcement.
 */
export const DISABLE_ZCODE_PROMPT_HINTS = false

/**
 * Rows the switch above gates when it is on.
 *
 * `zcode-record-nudge` is deliberately included even though this bundle's own rows are
 * appended after it: the anchor is matched by row id and name, so gating it does not move
 * the insertion point.
 */
export const ZCODE_PROMPT_HINT_ROWS = [
  'zcode-situation',
  'zcode-subagent-return-guidance',
  'zcode-read-dedup',
  'zcode-observed-write-hint',
  'zcode-edit-notfound-hint',
  'zcode-shell-hint',
  'zcode-record-nudge',
]

/**
 * Switch: gate the inherited `zcode-verification-guard` row — the turn-boundary check that
 * a turn which edited files also completed a shell command exiting 0.
 *
 * OFF in this bundle, by the user's decision of 2026-11-27, alongside
 * {@link DISABLE_ZCODE_REPRODUCE_GUARD}. This one was kept on through three rounds of the
 * same decision and turned off last, so the reasoning that argued for keeping it is worth
 * recording rather than losing: it never produced a false positive here, every real change
 * can supply the command it asks for, and it is the only harness-level check against a
 * turn reporting completion without running anything — the persona states that rule, but a
 * prompt cannot enforce it.
 *
 * Turning it off is therefore a real loss, not a correction of a defect. What it costs is
 * not that verification stops happening; it is that nothing notices when it does not.
 * If a later session reports work as done with no command behind it, this switch is the
 * first place to look.
 */
export const DISABLE_ZCODE_VERIFICATION_GUARD = true

/** Rows the verification switch gates when it is on. */
export const ZCODE_VERIFICATION_GUARD_ROWS = [
  'zcode-verification-guard',
]

/**
 * Switch: gate the inherited `zcode-reproduce-guard` row — the turn-boundary check that a
 * turn which edited source also watched something fail first.
 *
 * OFF in this bundle, by the user's decision of 2026-11-27. The guard keys "source" off the
 * file extension (`.c` and `.h` are in `SOURCE_EXTENSIONS`), so in embedded work every
 * edit to a probe file counts as a fix. A real session was steered after three edits that
 * were explicitly new diagnostic code — `ppp4_cgact_read`/`ppp4_cgact_set` helpers and an
 * experiment that removes an action — which is the opposite of what the guard exists to
 * catch. It offers an escape ("say it is not a fix"), but that escape asks the model to
 * classify its own work as not-a-change, and new diagnostic code genuinely is a change.
 *
 * There is also a causal inversion specific to this work: a probe's purpose is to *produce*
 * an observable failure (removing the `CGACT=0` action so nothing happens), while the guard
 * demands a failure be seen *before* the edit. On that class of work the order is backwards
 * by construction.
 *
 * No false positive was ever observed on `verification-guard`, which is why it stays on.
 */
export const DISABLE_ZCODE_REPRODUCE_GUARD = true

/** Rows the reproduce switch gates when it is on. */
export const ZCODE_REPRODUCE_GUARD_ROWS = [
  'zcode-reproduce-guard',
]

/**
 * Every inherited row this bundle can gate, and the switch that decides it.
 *
 * One table rather than two code paths: the insertion below has to be identical for both,
 * and a row listed in neither switch must fail loudly instead of being silently skipped.
 */
export const ZCODE_ROW_SWITCHES = [
  { rows: ZCODE_PROMPT_HINT_ROWS, enabled: () => DISABLE_ZCODE_PROMPT_HINTS, label: 'prompt hints' },
  {
    rows: ZCODE_VERIFICATION_GUARD_ROWS,
    enabled: () => DISABLE_ZCODE_VERIFICATION_GUARD,
    label: 'verification guard',
  },
  {
    rows: ZCODE_REPRODUCE_GUARD_ROWS,
    enabled: () => DISABLE_ZCODE_REPRODUCE_GUARD,
    label: 'reproduce guard',
  },
]

/**
 * Upstream orchestration rows this bundle gates.
 *
 * `dsh-qiushi` ships them enabled, inherited from `dsh-zcode`. They are gated here because
 * this bundle now has its own orchestrator, and the two do not compose: upstream
 * `workflow-ptc` starts workers with a prompt alone, so a caller cannot attach a required
 * procedure to them, while `dispatch_crew` exists precisely to attach one and verify it.
 * Leaving both mounted would give the model two fan-out tools whose guarantees differ, and
 * nothing in either result would say which one ran.
 */
export const GATED_ORCHESTRATION_ROWS = [
  'workflow-ptc',
  'tool-workflow',
]

/**
 * Rows this bundle turns off outright.
 *
 * `tool-fs-search` registers both `glob` and `grep` from one plugin whose config has no
 * per-tool switch, so gating the row is the only way to remove them. `code_search`
 * (`dsh-code-search`, a profile bundle rather than a preset row) is unaffected and stays
 * the way this preset reads code.
 */
export const GATED_TOOL_ROWS = [
  'tool-fs-search',
]

/**
 * The row this bundle's own row follows.
 *
 * `zcode-record-nudge` is the last row the base bundle appends, so anchoring there puts
 * the addition at the end of the preset's plugin list instead of somewhere a later
 * base-bundle row could push it above.
 */
const BASE_LAST_ROW_ANCHOR = [
  '          - id: zcode-record-nudge',
  "            name: 'dsh-zcode-mode/record-nudge'",
].join('\n')

/**
 * Verify the methodology prose is present and non-empty.
 *
 * This bundle AUTHORS its own methodology text (it is the Chinese translation, and no
 * sibling ships it), so there is nothing to copy in from elsewhere. The check stays so a
 * truncated or deleted file fails the generator instead of producing a preset with an
 * empty prompt section.
 * @returns the bytes of the authored text
 * @throws when the file is missing or empty
 */
export function requireMethodology() {
  const prose = readFileSync(METHODOLOGY_FILE, 'utf8')
  if (prose.trim().length === 0) throw new Error('the authored methodology file is empty: ' + METHODOLOGY_FILE)
  return Buffer.byteLength(prose)
}

/**
 * Read the authored plan-mode prose, failing loud when it is missing or empty.
 *
 * A missing file must not silently leave upstream's English text in place, and an empty
 * one must not produce a plan-mode row with no instructions.
 * @returns the prose, without the trailing newline the block scalar adds back.
 * @throws when the file is missing or empty
 */
export function requirePlanModeSection() {
  const prose = readFileSync(PLAN_MODE_FILE, 'utf8')
  if (prose.trim().length === 0) throw new Error('the authored plan-mode file is empty: ' + PLAN_MODE_FILE)
  return prose
}

/**
 * Re-stamp the preset identity onto the inherited render.
 *
 * Line-anchored so a layout change upstream fails loudly instead of leaving two presets
 * sharing one id, which would make one of them unselectable. order is re-stamped too:
 * every bundle in the zcode family inherits 6 from dsh-zcode, so leaving it alone would
 * put this preset in a tie with its parent in the picker's sort.
 * @param text - the inherited render.
 * @returns the same patch under this bundle's identity.
 * @throws when any identity line is not found verbatim.
 */
export function renamePreset(text) {
  const substitutions = [
    ['    - id: ' + ZCODE_PRESET.rowId + '\n', '    - id: ' + PRESET.rowId + '\n'],
    ['        id: ' + ZCODE_PRESET.id + '\n', '        id: ' + PRESET.id + '\n'],
    ['        order: ' + ZCODE_PRESET.order + '\n', '        order: ' + PRESET.order + '\n'],
    ["        name: '" + ZCODE_PRESET.name + "'\n", "        name: '" + PRESET.name + "'\n"],
    ["        description: '" + ZCODE_PRESET.description + "'\n", "        description: '" + PRESET.description + "'\n"],
  ]
  let out = text
  for (const [from, to] of substitutions) {
    if (!out.includes(from)) {
      throw new Error('preset identity line not found in the inherited render: ' + JSON.stringify(from))
    }
    out = out.replace(from, to)
  }
  return out
}

/**
 * Replace the plan-mode prompt section with this bundle's Chinese text.
 *
 * Upstream ships that section in English inside `standard.patch.yml`, and the bundle-patch
 * format has no inheritance, so the whole row is restated here by the generator. The
 * replacement is located by the `section: |` block under the `plan-mode` row and spans to
 * the first line shallower than the block — the prose contains blank lines, so a regex
 * over the whole body would have to guess where it ends.
 *
 * Fold-back removes exactly the inserted block and must recover the input: that is the
 * proof the replacement reached nothing outside the block scalar.
 * @param text - the rendered patch.
 * @returns the patch with the plan-mode body in Chinese.
 * @throws when the row or its section is missing, or the fold-back differs.
 */
export function swapPlanModeSection(text) {
  const rowAt = text.indexOf('              - id: plan-mode\n')
  if (rowAt === -1) throw new Error('plan-mode row not found at indent 14')
  if (text.indexOf('              - id: plan-mode\n', rowAt + 1) !== -1) {
    throw new Error('plan-mode row appears more than once')
  }
  const sectionAt = text.indexOf('                  section: |\n', rowAt)
  if (sectionAt === -1) throw new Error('plan-mode section block not found under its row')
  const bodyStart = sectionAt + '                  section: |\n'.length
  // The body indent is the indent of its first non-blank line, not a guessed constant:
  // upstream ships indent 20 here, and hardcoding 22 made this function treat the whole
  // English body as "not the block", insert the Chinese text above it, and leave both in
  // the file while the fold-back still passed against an empty original.
  const firstLineEnd = text.indexOf('\n', bodyStart)
  const firstLine = text.slice(bodyStart, firstLineEnd === -1 ? text.length : firstLineEnd)
  if (firstLine.trim() === '') throw new Error('plan-mode section body is empty')
  const bodyIndent = ' '.repeat(firstLine.length - firstLine.trimStart().length)
  // End of the block scalar: the first non-blank line indented less than the body.
  let cursor = bodyStart
  let bodyEnd = bodyStart
  while (cursor < text.length) {
    const eol = text.indexOf('\n', cursor)
    const lineEnd = eol === -1 ? text.length : eol
    const line = text.slice(cursor, lineEnd)
    if (line.trim() !== '' && !line.startsWith(bodyIndent)) break
    bodyEnd = eol === -1 ? text.length : eol + 1
    cursor = eol === -1 ? text.length : eol + 1
  }
  const original = text.slice(bodyStart, bodyEnd)
  if (original.trim() === '') throw new Error('plan-mode section body extracted as empty')
  const replacement = requirePlanModeSection()
    .replace(/\s+$/, '')
    .split('\n')
    .map(line => (line.length > 0 ? bodyIndent + line : ''))
    .join('\n') + '\n'
  const patched = text.slice(0, bodyStart) + replacement + text.slice(bodyEnd)
  if (patched.replace(replacement, original) !== text) {
    throw new Error('plan-mode swap touched bytes outside the section block')
  }
  // The English body must be gone: a swap that leaves it behind reads as "translated"
  // while the model still receives upstream's prose.
  const swappedBody = patched.slice(bodyStart, bodyStart + replacement.length)
  const rest = patched.slice(0, bodyStart) + patched.slice(bodyStart + replacement.length)
  if (rest.includes(original.trim().split('\n')[0])) {
    throw new Error('plan-mode English body survives the swap')
  }
  if (swappedBody !== replacement) throw new Error('plan-mode replacement did not land at the body')
  return patched
}

/**
 * Append this bundle's methodology row after the last row the base bundle appends.
 *
 * The fold-back removes exactly the appended text and must recover the input, which is
 * the whole proof that the addition reached nothing else.
 * @param text - the inherited render, already re-stamped.
 * @returns the patch with one more indent-10 row.
 * @throws when the anchor is missing, appears twice, or the fold-back differs.
 */
/**
 * Add the python tool row right after `tool-bash`.
 *
 * `python_run` reads its program from stdin, so a model that needs Python does not have to
 * thread a heredoc through a shell quoting layer — the failure mode that makes
 * `bash -c "python -c \"...\""` go wrong in ways the exit code does not show. Placing it
 * beside `tool-bash` keeps the two execution tools together in the list.
 *
 * The row mounts `dsh-tool-python` from the profile, not this bundle: the package ships its
 * own `dist/` and is linked into the profile, exactly like the shipped tool rows.
 * @param text - the rendered patch.
 * @returns the patch with the python row added.
 * @throws when the `tool-bash` row is missing, appears twice, or the fold-back differs.
 */
export function appendPythonRow(text) {
  // Idempotent: a bundle whose parent already added this row must not add it twice.
  if (text.includes(PYTHON_ROW_MARK)) return text
  const at = text.indexOf(BASH_ROW_ANCHOR)
  if (at === -1) throw new Error('tool-bash row anchor not found in the inherited render')
  if (text.indexOf(BASH_ROW_ANCHOR, at + 1) !== -1) throw new Error('tool-bash row anchor appears more than once')
  const appended = [
    '          - id: ' + PYTHON_ROW_ID,
    "            name: '" + PYTHON_MODULE + "'",
    '            disabled: ' + PYTHON_DISABLED,
  ].join('\n')
  const cut = at + BASH_ROW_ANCHOR.length
  const patched = text.slice(0, cut) + '\n' + appended + text.slice(cut)
  // Fold back: removing exactly the insertion must recover the input byte for byte.
  if (patched.replace('\n' + appended, '') !== text) {
    throw new Error('python row addition touched bytes outside the appended row')
  }
  return patched
}

/** The `tool-bash` row the python row is inserted after. */
const PYTHON_ROW_MARK = '          - id: tool-python'

const BASH_ROW_ANCHOR = [
  '          - id: tool-bash',
  "            name: '@deepseek-ai/dsh-tool-bash'",
  '            disabled: false',
].join('\n')

export function appendMethodologyRow(text) {
  const at = text.indexOf(BASE_LAST_ROW_ANCHOR)
  if (at === -1) throw new Error('record-nudge row anchor not found in the inherited render')
  if (text.indexOf(BASE_LAST_ROW_ANCHOR, at + 1) !== -1) throw new Error('record-nudge row anchor appears more than once')
  const appended = [
    '          - id: ' + METHODOLOGY_ROW_ID,
    "            name: '" + METHODOLOGY_MODULE + "'",
    '          - id: ' + CREW_ROW_ID,
    "            name: '" + CREW_MODULE + "'",
  ].join('\n')
  const cut = at + BASE_LAST_ROW_ANCHOR.length
  const patched = text.slice(0, cut) + '\n' + appended + text.slice(cut)
  // Fold back: removing exactly the insertion must recover the input byte for byte.
  if (patched.replace('\n' + appended, '') !== text) {
    throw new Error('own-row addition touched bytes outside the appended rows')
  }
  return patched
}

/**
 * Insert `disabled: true` under the `name:` of each given row.
 *
 * Offsets are recorded against the ORIGINAL text and folded back by offset. A
 * `String.replace` fold-back cannot work here: the gate text is identical for every row, so
 * removing it would consume the first occurrence twice and report a stray edit. That is the
 * defect `dsh-zcode-team`'s `disableDelegationRows` carries, which is why it is not reused.
 * @param text - the rendered patch.
 * @param ids - row ids to gate.
 * @param what - what these rows are, for the error messages.
 * @returns the patch with every listed row gated.
 * @throws when a row is missing, appears twice, or already carries a gate.
 */
function gateRows(text, ids, what) {
  const inserts = []
  for (const id of ids) {
    // Indent is read off the match, not assumed: the orchestration rows sit at 14 as
    // children of the workflow group, while the inherited dsh-zcode-mode rows sit at 10
    // under the preset's own plugin list. A fixed 14 silently skipped every zcode row.
    const pattern = new RegExp('^( +)- id: ' + id + '\\n( +)name: [^\\n]*\\n', 'gm')
    const matches = [...text.matchAll(pattern)]
    if (matches.length === 0) {
      throw new Error(what + ' row `' + id + '` not found in its id/name form')
    }
    if (matches.length !== 1) {
      throw new Error(what + ' row `' + id + '` appears ' + matches.length + ' times; expected one')
    }
    const match = matches[0]
    const nameIndent = match[2]
    const at = match.index + match[0].length
    const gateLine = nameIndent + 'disabled: true\n'
    if (text.startsWith(nameIndent + 'disabled:', at)) {
      throw new Error(what + ' row `' + id + '` already carries a gate; set it there instead')
    }
    inserts.push({ at, gate: gateLine })
  }
  let patched = text
  for (const { at, gate } of [...inserts].sort((a, b) => b.at - a.at)) {
    patched = patched.slice(0, at) + gate + patched.slice(at)
  }
  let folded = patched
  for (const { at, gate } of [...inserts].sort((a, b) => a.at - b.at)) {
    if (folded.slice(at, at + gate.length) !== gate) {
      throw new Error(what + ' gate did not land at its recorded offset')
    }
    folded = folded.slice(0, at) + folded.slice(at + gate.length)
  }
  if (folded !== text) throw new Error(what + ' gates touched bytes outside the gated rows')
  return patched
}

/**
 * Gate {@link GATED_ORCHESTRATION_ROWS} and {@link GATED_TOOL_ROWS}, plus the inherited
 * rows either switch turns off.
 *
 * Three independent switches: {@link DISABLE_ZCODE_PROMPT_HINTS} gates rows that only add
 * prompt text, and the two guard switches gate one turn-boundary guard each. This bundle
 * switches all of them except `verification-guard`, so the default render gates the
 * orchestration rows plus the nine inherited `dsh-zcode-mode` rows it turns off.
 * @param text - the rendered patch.
 * @returns the patch with every gated row carrying `disabled: true`.
 * @throws when a row is missing, appears twice, or two switches claim the same row.
 */
export function gateOrchestrationRows(text) {
  const byId = new Map(GATED_ORCHESTRATION_ROWS.map(id => [id, 'orchestration']))
  let patched = gateRows(text, GATED_ORCHESTRATION_ROWS, 'orchestration')
  patched = gateRows(patched, GATED_TOOL_ROWS, 'tool')
  for (const { rows, enabled, label } of ZCODE_ROW_SWITCHES) {
    for (const id of rows) {
      const owner = byId.get(id)
      if (owner !== undefined) {
        throw new Error('row `' + id + '` is gated by both ' + owner + ' and ' + label + '; keep one owner')
      }
      byId.set(id, label)
    }
    if (!enabled()) continue
    patched = gateRows(patched, rows, label)
  }
  return patched
}

/**
 * Say in the generated header what this bundle adds, and what it deliberately lacks.
 *
 * The inherited header explains the delegation gates and the dropped row of the TEAM
 * family; nothing there mentions a methodology section, and a reader of the generated
 * file would otherwise see a row named qiushi-methodology with no explanation of where
 * its text came from. The second paragraph exists because this bundle is the one member
 * of the family whose heading does not say "Team", and a reader comparing patches will
 * look for the gates.
 * @param text - the rendered patch.
 * @returns the patch with extra header lines.
 * @throws when the anchor sentence is not found verbatim, or the note did not land.
 */
export function annotateHeader(text) {
  const anchor = '# must be restated here.\n'
  if (!text.includes(anchor)) throw new Error('header anchor sentence not found in render output')
  const note = [
    '#',
    '# This bundle mounts two of its own rows after the last base row:',
    '#',
    '#   qiushi-methodology   (dsh-qiushi/methodology)   prompt section, order -400',
    '#   qiushi-crew          (dsh-qiushi/crew)          the dispatch_crew tool',
    '#',
    '# All prompt prose in this bundle is Chinese: text/persona.md and',
    '# text/methodology.md are authored here, in Chinese, and text/crew-flow.md likewise.',
    '# No sibling bundle ships this text, so none of it is copied in at generation time.',
    '#',
    '# The persona text is this bundle\'s own text/persona.md. It is NOT read from',
    '# dsh-zcode: the generator borrows that bundle\'s composition, not its prose, so an',
    '# upstream persona edit does not reach this preset.',
    '#',
    '# The methodology text is likewise this bundle\'s own. It is NOT a copy of',
    '# dsh-qiushi-ptc-team\'s English text: that bundle and the two Team presets share an',
    '# English methodology, while this one carries its own Chinese translation.',
    '#',
    '# Unlike dsh-qiushi-team / dsh-qiushi-ptc-team, this preset adds NO Team row:',
    '# delegation is the base bundle\'s generic subagent and subagent_fork rows rather than',
    '# spawn_teammate.',
    '#',
    '# The two named subagent rows (subagent_explore / subagent_general) are dropped too.',
    '# They were plain `tool-subagent` rows whose only difference from the generic',
    '# `subagent` row was a prompt line claiming each had a specialty; the tools themselves',
    '# inherited the same persona and the same full tool set, so the split told the caller',
    '# nothing the brief does not. `delegationRows: []` omits them and leaves the rest of',
    '# the delegation group untouched.',
    '#',
    '# The two upstream orchestration rows ARE gated (see GATED_ORCHESTRATION_ROWS):',
    '# `workflow-ptc` starts each worker with a prompt alone, so a caller cannot attach a',
    '# required procedure to it and nothing verifies that one was followed. `qiushi-crew`',
    '# exists to do exactly that, and two fan-out tools with different guarantees would',
    '# leave the model choosing between them on cost rather than on suitability.',
    '# A crew member inherits the CALLER\'s preset, which is intended: it is the same kind',
    '# of agent as its dispatcher and reads the same methodology.',
    '#',
    '# Two switches in scripts/make-preset.mjs gate the inherited dsh-zcode-mode rows:',
    ...ZCODE_ROW_SWITCHES.map(({ rows, enabled, label }) =>
      '#   ' + (enabled() ? 'ON ' : 'off') + '  ' + label + ': ' + rows.join(', ')),
  ].join('\n')
  const patched = text.replace(anchor, anchor + note + '\n')
  if (patched === text) throw new Error('header annotation did not land')
  return patched
}

/**
 * Render the bundle patch.
 * @param args - the derived child list, persona, source text, and its location.
 * @returns the complete patch file text.
 */
export function render(args) {
  return annotateHeader(swapPlanModeSection(renamePreset(gateOrchestrationRows(appendMethodologyRow(appendPythonRow(renderZcode(args)))))))
}

const isMain = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(import.meta.filename)
if (isMain) {
  const bytes = requireMethodology()
  const { repo, file } = standardSource()
  const sourceText = readFileSync(file, 'utf8')
  // zcode's own rows, forwarded unchanged: this bundle adds one row and gates none, so
  // its insertion input is the base bundle's, not standard's.
  // `delegationRows: []` drops the two named subagent rows; an empty list is a documented
  // no-op in dsh-zcode's insertDelegationRows, which leaves the rest of the group intact.
  const args = {
    plugins: standardPlugins(sourceText),
    persona: readFileSync(PERSONA_FILE, 'utf8'),
    delegationRows: [],
    topRows: layerTopRows(),
    sourceText,
    sourceFile: file,
    repo,
  }
  const out = render(args)
  writeFileSync(PRESET_PATH, out)
  if (render(args) !== out) process.stdout.write('WARNING: generator is not byte-idempotent\n')
  process.stdout.write('verified text/methodology.md (' + bytes + ' bytes) and wrote cordis.patch.yml ('
    + out.length + ' chars) from ' + file + '\n')
}
