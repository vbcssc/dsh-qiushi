#!/usr/bin/env node
/**
 * unit-crew.mjs — the dispatch tool's supervision, exercised for real.
 *
 * `check-patch.mjs` proves the generated document names the right module. This proves the
 * module does what the document claims, with a real Cordis context and a stand-in subagent
 * seam: what a worker actually experiences is a `report_step` tool bound to its own run,
 * and what the dispatcher actually returns is a verdict derived from that ledger.
 *
 * Checked:
 *   1. `dispatch_crew` registers with the two parameters a caller supplies;
 *   2. a worker that walks every step in order is reported ok, with its result passed through;
 *   3. a worker that skips ahead is REFUSED at the tool call, and the run is not credited;
 *   4. repeating a step is refused too, so a worker cannot double-report to fake progress;
 *   5. a `blocked` step stops the run, and the blocked reason reaches the dispatcher;
 *   6. a worker that stops early is reported failed with the count it reached;
 *   7. two workers in one call keep separate ledgers — one finishing does not credit the other;
 *   8. the step list is installed as a prompt section AND named in the worker's first message;
 *   9. an empty task list is rejected instead of returning a vacuous success.
 */

import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'

import * as Crew from '../src/crew.js'

const fromTools = createRequire(createRequire(import.meta.url).resolve('@deepseek-ai/dsh-tools'))
const { createScope, scopeOf } = await import(
  pathToFileURL(fromTools.resolve('@deepseek-ai/dsh-scope')).href)

let passed = 0
const failures = []
async function test(label, body) {
  try {
    await body()
    passed += 1
    process.stdout.write('PASS ' + label + '\n')
  } catch (error) {
    failures.push(label)
    process.stdout.write('FAIL ' + label + ' - ' + (error instanceof Error ? error.message : String(error)) + '\n')
  }
}

const STEPS = [
  { title: 'Read the target', description: 'Open the file and describe its current state.' },
  { title: 'Apply the change', description: 'Make the edit inside the write scope.' },
  { title: 'Verify', description: 'Re-read and confirm the change.' },
]

/**
 * Build a context whose `subagents` seam records what it was asked and lets a test drive
 * each worker's `report_step` calls.
 * @param behaviours - one function per task, given the report_step caller for that worker.
 * @returns the mounted context plus the captured activations.
 */
async function harness(behaviours) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt, {})

  const activations = []
  const sections = []
  const tools = new Map()

  ctx.provide('agents', {
    list: () => [],
    get: (id) => activations.find(entry => entry.childId === id)?.agent,
  })
  ctx.provide('subagents', {
    async startActivation(spec) {
      const index = activations.length
      // The caller reserves the id before calling, so the emitted Agent must carry it — that
      // reservation is what lets the tool file its ledger before this event fires.
      // A reserved id is honoured verbatim; the real spawn backend does the same. Using a
      // test-local id here instead would file the ledger under a key the Agent never has.
      const agent = makeWorkerAgent(ctx, index, spec.childId)
      const entry = { childId: agent.id, agent, spec }
      activations.push(entry)
      entry.behaviour = behaviours[index]
      // The real registry dispatches `agent/created` from INSIDE startActivation, before it
      // resolves. Emitting after the return would hide the very ordering bug this harness
      // exists to catch.
      await Promise.resolve()
      ctx.emit('agent/created', { agent, source: 'startup' })
      // A real worker finishes only AFTER it has done the work, so the result must not
      // resolve before the test drives `report_step`. Resolving it eagerly made the
      // dispatcher dispose the run immediately and the test then reported into a finished
      // ledger — the tool was right and the harness was lying.
      const done = Promise.withResolvers()
      entry.resolve = () => done.resolve({ stopReason: 'completed', output: [] })
      return {
        childId: agent.id,
        result: done.promise,
        dispose: async () => {},
      }
    },
  })
  ctx.provide('tools', {
    register(definition) {
      tools.set(definition.name, definition)
      return () => tools.delete(definition.name)
    },
  })

  await ctx.plugin({ name: 'crew-row', inject: [], apply: (inner) => Crew.apply(inner) })

  return { ctx, activations, tools, sections }
}

/** A stand-in worker Agent whose ctx records prompt sections and tool registrations. */
function makeWorkerAgent(ctx, index, reservedId) {
  const id = reservedId ?? 'worker-' + index
  const local = { sections: [], tools: new Map() }
  const agent = {
    id,
    session: { header: {} },
    ctx: {
      systemPrompt: {
        section(entry) { local.sections.push(entry) },
      },
      tools: {
        register(definition) { local.tools.set(definition.name, definition); return () => {} },
      },
    },
  }
  agent.local = local
  return agent
}

/** Run the registered dispatch tool with the given arguments. */
async function callDispatch(tools, args, opts = {}) {
  const definition = tools.get('dispatch_crew')
  assert.ok(definition !== undefined, 'dispatch_crew was not registered')
  return await definition.execute(
    { tasks: args.tasks ?? [{ name: 'w', prompt: 'do it' }], steps: args.steps ?? STEPS },
    { agent: opts.agent ?? { id: 'lead' }, signal: new AbortController().signal },
  )
}

await test('dispatch_crew registers with tasks and steps', async () => {
  const { tools } = await harness([])
  const definition = tools.get('dispatch_crew')
  assert.ok(definition !== undefined)
  // defineTool converts author-facing specs into JSON Schema, so the registered parameters are
  // an object schema whose `properties` carry the two argument names.
  assert.deepEqual(Object.keys(definition.parameters.properties).sort(), ['steps', 'tasks'])
  assert.deepEqual(definition.parameters.required.sort(), ['steps', 'tasks'])
  assert.equal(definition.parameters.type, 'object')
})

await test('a worker that walks every step in order is ok, and its result passes through', async () => {
  const { ctx, activations, tools } = await harness([
    (report) => {
      report({ step: 1, status: 'done', note: 'read it' })
      report({ step: 2, status: 'done', note: 'changed it' })
      report({ step: 3, status: 'done', note: 'verified', result: { ok: true } })
    },
  ])
  // Drive each worker's reports after the tool has bound its ledger.
  const run = callDispatch(tools, {})
  await new Promise(resolve => setTimeout(resolve, 10))
  for (const [index, entry] of activations.entries()) {
    const report = entry.agent.local.tools.get(Crew.STEP_TOOL)
    assert.ok(report !== undefined, 'worker ' + index + ' got no report_step tool')
    await entry.behaviour(report.execute)
  }
  for (const entry of activations) entry.resolve()
  const value = await run
  assert.equal(value.workers.length, 1)
  assert.equal(value.workers[0].ok, true, JSON.stringify(value.workers[0]))
  assert.equal(value.workers[0].stepsDone, 3)
  assert.deepEqual(value.workers[0].result, { ok: true })
})

await test('skipping ahead is refused at the call, and the run is not credited', async () => {
  const { activations, tools } = await harness([
    async (report) => {
      const refusal = await report({ step: 2, status: 'done', note: 'jumped' })
      // The refusal must name what was expected, so the worker can correct itself.
      assert.match(String(refusal), /期望第 1 步/)
    },
  ])
  const run = callDispatch(tools, {})
  await new Promise(resolve => setTimeout(resolve, 10))
  for (const entry of activations) {
    await entry.behaviour(entry.agent.local.tools.get(Crew.STEP_TOOL).execute)
    entry.resolve()
  }
  const value = await run
  assert.equal(value.workers[0].ok, false)
  assert.equal(value.workers[0].stepsDone, 0, 'a refused step must not count')
})

await test('repeating a step is refused, so progress cannot be faked', async () => {
  const { activations, tools } = await harness([
    async (report) => {
      await report({ step: 1, status: 'done', note: 'first' })
      const again = await report({ step: 1, status: 'done', note: 'again' })
      assert.match(String(again), /已经报过/)
    },
  ])
  const run = callDispatch(tools, {})
  await new Promise(resolve => setTimeout(resolve, 10))
  for (const entry of activations) {
    await entry.behaviour(entry.agent.local.tools.get(Crew.STEP_TOOL).execute)
    entry.resolve()
  }
  const value = await run
  assert.equal(value.workers[0].stepsDone, 1, 'the repeat must not add a step')
})

await test('a blocked step stops the run and its reason reaches the dispatcher', async () => {
  const { activations, tools } = await harness([
    async (report) => {
      await report({ step: 1, status: 'done', note: 'read it' })
      await report({ step: 2, status: 'blocked', note: 'file does not exist' })
      const after = await report({ step: 3, status: 'done', note: 'ignored' })
      assert.match(String(after), /已在第 2 步停下/)
    },
  ])
  const run = callDispatch(tools, {})
  await new Promise(resolve => setTimeout(resolve, 10))
  for (const entry of activations) {
    await entry.behaviour(entry.agent.local.tools.get(Crew.STEP_TOOL).execute)
    entry.resolve()
  }
  const value = await run
  assert.equal(value.workers[0].ok, false)
  assert.match(value.workers[0].problem, /在第 2 步 blocked/)
  assert.match(value.workers[0].problem, /does not exist/)
})

await test('stopping early is reported failed with the count reached', async () => {
  const { activations, tools } = await harness([
    (report) => { report({ step: 1, status: 'done', note: 'only one' }) },
  ])
  const run = callDispatch(tools, {})
  await new Promise(resolve => setTimeout(resolve, 10))
  for (const entry of activations) {
    await entry.behaviour(entry.agent.local.tools.get(Crew.STEP_TOOL).execute)
    entry.resolve()
  }
  const value = await run
  assert.equal(value.workers[0].ok, false)
  assert.equal(value.workers[0].stepsDone, 1)
  assert.match(value.workers[0].problem, /走完 3 步中的第 1 步就停下了/)
})

await test('two workers keep separate ledgers', async () => {
  const { activations, tools } = await harness([
    (report) => {
      report({ step: 1, status: 'done', note: 'a1' })
      report({ step: 2, status: 'done', note: 'a2' })
      report({ step: 3, status: 'done', note: 'a3' })
    },
    (report) => { report({ step: 1, status: 'done', note: 'b1' }) },
  ])
  const run = callDispatch(tools, {
    tasks: [{ name: 'alpha', prompt: 'a' }, { name: 'beta', prompt: 'b' }],
  })
  await new Promise(resolve => setTimeout(resolve, 10))
  for (const entry of activations) {
    await entry.behaviour(entry.agent.local.tools.get(Crew.STEP_TOOL).execute)
    entry.resolve()
  }
  const value = await run
  const byName = Object.fromEntries(value.workers.map(worker => [worker.name, worker]))
  assert.equal(byName.alpha.ok, true)
  assert.equal(byName.beta.ok, false, 'alpha finishing must not credit beta')
  assert.equal(byName.beta.stepsDone, 1)
})

await test('the step list is installed as a section and named in the first message', async () => {
  const { activations, tools } = await harness([
    (report) => {
      for (const [index, step] of STEPS.entries()) {
        report({ step: index + 1, status: 'done', note: step.title })
      }
    },
  ])
  const run = callDispatch(tools, {})
  await new Promise(resolve => setTimeout(resolve, 10))
  for (const entry of activations) {
    await entry.behaviour(entry.agent.local.tools.get(Crew.STEP_TOOL).execute)
    entry.resolve()
  }
  await run
  const [entry] = activations
  const section = entry.agent.local.sections.find(candidate => candidate.name === Crew.SECTION_NAME)
  assert.ok(section !== undefined, 'the procedure section was not installed')
  for (const step of STEPS) {
    assert.ok(section.text.includes(step.title), 'section omits step title: ' + step.title)
  }
  assert.equal(section.interpolate, false)
  assert.equal(entry.spec.request, undefined, 'the activation spec is flat in dsh 0.3')
  assert.ok(entry.spec.parent !== undefined, 'the activation carries the caller as parent')
  const prompt = entry.spec.prompt.map(block => block.text).join('\n')
  // The split is deliberate: the TASK lives in the first message, the PROCEDURE lives in the
  // section. Asserting a step title here would demand it be duplicated in both places.
  assert.match(prompt, /do it/, 'the first message must carry the task text')
  assert.ok(prompt.includes(Crew.STEP_TOOL), 'the first message must name the reporting tool')
  assert.ok(!prompt.includes('Apply the change'), 'the step list belongs in the section, not duplicated in the message')
})

await test('an empty task list is rejected', async () => {
  const { tools } = await harness([])
  await assert.rejects(
    () => callDispatch(tools, { tasks: [] }),
    /tasks 必须是非空数组/,
  )
})

process.stdout.write('\n' + passed + ' passed, ' + failures.length + ' failed\n')
if (failures.length > 0) process.exitCode = 1
