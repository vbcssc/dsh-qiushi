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
  GATED_ORCHESTRATION_ROWS,
  METHODOLOGY_FILE,
  METHODOLOGY_MODULE,
  METHODOLOGY_ROW_ID,
  METHODOLOGY_SOURCE,
  PRESET,
  PRESET_PATH,
  ROOT,
  render,
} from './make-preset.mjs'
import { PRESET as ZCODE_PRESET } from '../../dsh-zcode/scripts/make-preset.mjs'
import { SECTION_NAME, SECTION_ORDER } from '../src/methodology.js'
import { standardPlugins, standardSource } from '../../dsh-zcode/scripts/make-preset.mjs'
import { delegationRows as layerDelegationRows, topRows as layerTopRows } from '../../dsh-zcode/scripts/layers.mjs'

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

// 3. The copies of the prose.
check('text/methodology.md is byte-identical to the authored copy',
  methodology === readFileSync(METHODOLOGY_SOURCE, 'utf8'))
check('the authored copy lives in a sibling bundle',
  METHODOLOGY_SOURCE.includes('dsh-qiushi-ptc-team'))

// 4. Placement of the prompt section.
check('the section name is namespaced', SECTION_NAME.startsWith('qiushi:'))
check('the section renders before the persona', SECTION_ORDER < 0)
check('the section renders after the PTC lead', SECTION_ORDER > -500)
check('the section order is not a value another row already uses',
  !patch.includes('order: ' + SECTION_ORDER + '\n'))

// 4b. The crew row and the orchestration rows it replaces.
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
check('no orchestration row other than the declared two is gated',
  (patch.match(/^ {16}disabled: true$/gm) ?? []).length === GATED_ORCHESTRATION_ROWS.length)
// The gate must not have eaten the rows it sits between.
for (const id of ['tool-subagent-control', 'tool-subagent', 'tool-subagent-fork',
  'tool-subagent-zcode-explore', 'tool-subagent-zcode-general']) {
  const at = patch.indexOf('              - id: ' + id + '\n')
  check('delegation row "' + id + '" survives ungated',
    at !== -1 && !/\n {16}disabled: true\n/.test(patch.slice(at, at + 220)))
}

// 5. The text itself.
const required = [
  ['facts before judgment', /Facts before judgment/],
  ['the three kinds of statement', /Verified/],
  ['the stated unknown', /Not known/],
  ['the principal contradiction', /principal contradiction/i],
  ['its root test', /Root/],
  ['one main target', /One main target/],
  ['the practice loop', /practice loop/i],
  ['the stop condition', /stop condition/i],
  ['reviewing your own work', /Reviewing your own work/],
  ['the review table', /must fix/],
  ['method routing', /Choosing a method/],
  ['no mechanical invocation', /Never run a method for the appearance of rigour/],
  ['the user outranks it', /A direct instruction from the user outranks this section/],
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
  'tool-subagent-zcode-explore',
  'tool-subagent-zcode-general',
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
const personaPrefix = patch.match(/personaPrefix: '([\s\S]*?)'\n {16}\S/)?.[1] ?? patch
check('the persona keeps the base delegation body',
  patch.includes('Two named subagents are available in addition to the generic'))
check('the persona does NOT carry the Team delegation body',
  !patch.includes('hand it to the Agent Team'))
check('the persona does not promise spawn_teammate', !patch.includes('spawn_teammate({'))

// 7. Idempotence.
const { repo, file } = standardSource()
const sourceText = readFileSync(file, 'utf8')
const args = {
  plugins: standardPlugins(sourceText),
  persona: readFileSync(new URL('../../dsh-zcode/text/persona.md', import.meta.url), 'utf8'),
  delegationRows: layerDelegationRows(),
  topRows: layerTopRows(),
  sourceText,
  sourceFile: file,
  repo,
}
check('regenerating reproduces the file byte for byte', render(args) === patch)

const failed = checks.filter(ok => !ok).length
process.stdout.write('\n' + (checks.length - failed) + ' passed, ' + failed + ' failed\n')
if (failed > 0) process.exitCode = 1
