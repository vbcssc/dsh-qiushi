#!/usr/bin/env node
/**
 * unit-python-guard.mjs — the detection rule, and the interception it depends on.
 *
 * Two halves. The pure half pins which commands count as running Python. The service half
 * is the one that matters: it drives the REAL tool pipeline and asserts that a denied call
 * never reaches the tool body. A denial that only renders a message is indistinguishable
 * from a hint, so the assertion counts actual executions.
 *
 * Two runtime facts shape this harness, both measured rather than assumed:
 *
 * 1. An Agent scope key is the Agent OBJECT, and createScope(ctx, agent) is how agent-loop
 *    makes it. ctx.tools.resolve({ agent }) views the registry through that same object, so
 *    a harness that invents a separate scope key gets an empty tool set.
 * 2. toolSet.view(scope) returns empty unless scope === context.agent, comparing object
 *    identity — not the scope key.
 *
 * The listener is installed on the AGENT scope. A listener on the preset scope never runs:
 * chainLayers(exec.agent) held only the agent own layer.
 */

import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools from '@deepseek-ai/dsh-tools'
import * as NativeToolExecutor from '@deepseek-ai/dsh-tool-executor-native'

import { BASH, PYTHON_TOOL, apply, denialFor, denyText, inspect, pythonCalled } from '../src/python-guard.js'

/** Resolve a package specifier from this project. */
function requireResolve(specifier) {
  return createRequire(import.meta.url).resolve(specifier)
}

const fromTools = createRequire(requireResolve('@deepseek-ai/dsh-tools'))
const { createScope, scopeOf, bindScopeParent } = await import(
  pathToFileURL(fromTools.resolve('@deepseek-ai/dsh-scope')).href,
)

let passed = 0
const failures = []

/**
 * Run one case and record it.
 * @param label - case name
 * @param body - assertions
 */
async function test(label, body) {
  try {
    await body()
    passed += 1
    process.stdout.write('PASS ' + label + '\n')
  } catch (error) {
    const line = 'FAIL ' + label + ' - ' + String(error.message).split('\n')[0]
    failures.push(line)
    process.stdout.write(line + '\n')
  }
}

/**
 * Build the composition: services, a preset scope holding bash, and one Agent scope.
 *
 * The Agent object doubles as its own scope key, which is what agent-loop does and what
 * resolve and view require.
 * @param options - whether to install the listener
 * @returns the context, the Agent, and a counter of real executions
 */
async function harness({ install }) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(Tools, {})
  // 0.2.2 moved execution out of the tools row; without a mounted executor every
  // assembly that reaches the tool table fails with ToolExecutorUnavailableError.
  await ctx.plugin(NativeToolExecutor)

  let preset
  await ctx.plugin(Object.assign((inner) => {
    preset = createScope(inner, { name: 'preset-under-test' })
  }, { inject: ['systemPrompt', 'tools'] }))
  const presetKey = scopeOf(preset.ctx)

  const counter = { executed: 0 }
  preset.ctx.tools.register({
    name: BASH,
    description: 'stand-in for the shipped bash tool',
    parameters: {
      type: 'object',
      properties: { command: { type: 'string' } },
      required: ['command'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: () => [{ type: 'text', text: 'ran' }],
    },
    execute: async () => { counter.executed += 1; return { ok: true } },
  })

  // The Agent scope key is the Agent object itself, as agent-loop binds it.
  const agent = { name: 'agent-under-test' }
  agent.ctx = createScope(ctx, agent).ctx
  bindScopeParent(agent, presetKey)

  if (install) agent.ctx.on('tools/pre-execute', inspect)

  const toolSet = await ctx.tools.resolve({ agent, signal: new AbortController().signal })

  /**
   * Dispatch one bash call the way the loop does.
   * @param command - the shell command the model asked for
   * @returns whether it was denied, and the model-facing text
   */
  const run = async (command) => {
    const batch = await ctx.tools.execute({
      calls: [{ type: 'tool-call', id: 'c1', name: BASH, arguments: JSON.stringify({ command }) }],
      signal: new AbortController().signal,
      agent,
      toolSet,
    })
    const result = batch.results[0].result
    const text = (result.content ?? []).map((block) => block.text ?? '').join('')
    return { denied: result.isError === true, text }
  }

  return { ctx, agent, counter, run }
}

// ---- the detection rule ----

await test('a bare interpreter is caught, with or without an extension', () => {
  assert.equal(pythonCalled('python x.py'), 'python')
  assert.equal(pythonCalled('python3 x.py'), 'python3')
  assert.equal(pythonCalled('python2 x.py'), 'python2')
  assert.equal(pythonCalled('python.exe x.py'), 'python.exe')
})

await test('an absolute or relative interpreter path is caught', () => {
  assert.equal(pythonCalled('/e/software/miniconda3/python.exe x.py'), '/e/software/miniconda3/python.exe')
  assert.equal(pythonCalled('C:\\Python313\\python3.exe x.py'), 'C:\\Python313\\python3.exe')
  assert.equal(pythonCalled('./venv/bin/python x.py'), './venv/bin/python')
})

await test('an interpreter later in a compound command is caught', () => {
  assert.equal(pythonCalled('ls -la && python x.py'), 'python')
  assert.equal(pythonCalled('npm test; python3 build.py'), 'python3')
  assert.equal(pythonCalled('cat a.txt | python proc.py'), 'python')
})

await test('assignments and wrappers before the interpreter are skipped', () => {
  assert.equal(pythonCalled('FOO=1 python x.py'), 'python')
  assert.equal(pythonCalled('sudo python x.py'), 'python')
  assert.equal(pythonCalled('env PYTHONPATH=/x python y.py'), 'python')
})

await test('mentioning Python without running it is not a call', () => {
  assert.equal(pythonCalled('grep python README.md'), undefined, 'an argument is not a program')
  assert.equal(pythonCalled('pip install requests'), undefined, 'pip is not python')
  assert.equal(pythonCalled('cat x.py'), undefined, 'a script file is data here')
  assert.equal(pythonCalled('which python3'), undefined)
  assert.equal(pythonCalled('ls /e/software/miniconda3/'), undefined)
  assert.equal(pythonCalled('npm test'), undefined)
  assert.equal(pythonCalled(''), undefined)
  assert.equal(pythonCalled(undefined), undefined)
})

await test('the Windows py launcher is deliberately allowed', () => {
  assert.equal(pythonCalled('py -3 x.py'), undefined,
    'this profile has no py launcher, so blocking it would only create noise')
})

await test('a versioned name that is not an interpreter is left alone', () => {
  assert.equal(pythonCalled('python3.13 x.py'), undefined,
    'only the bare names and their .exe forms are known interpreters')
})

// ---- the denial text ----

await test('the denial names the replacement and why it is safer', () => {
  const text = denyText('python3')
  assert.ok(text.includes(PYTHON_TOOL), 'a denial must name what to use instead')
  assert.ok(/stdin/i.test(text), 'it must say why the replacement avoids the quoting layer')
  assert.ok(/workdir/i.test(text), 'it must say the replacement keeps the familiar options')
})

await test('a preset can supply its own denial wording', () => {
  const mine = 'bash 在这里不跑 Python，请改用 python_run。'
  const denial = denialFor({ message: mine })
  assert.equal(denial('python3'), mine, 'the configured text must be used verbatim')
})

await test('omitting the message keeps the built-in English denial', () => {
  assert.equal(denialFor({})('python'), denyText('python'), 'default must not change')
  assert.equal(denialFor(undefined)('python'), denyText('python'), 'no config at all must not change it')
  assert.equal(denialFor({ message: '   ' })('python'), denyText('python'), 'blank text must not blank the denial')
})

// ---- the interception, against the real pipeline ----

await test('without the listener a python command reaches the tool body', async () => {
  const { counter, run } = await harness({ install: false })
  const outcome = await run('python x.py')
  assert.equal(outcome.denied, false, 'nothing should deny it here')
  assert.equal(counter.executed, 1, 'the body must actually run')
})

await test('with the listener a python command is denied before the body runs', async () => {
  const { counter, run } = await harness({ install: true })
  const outcome = await run('python x.py')
  assert.equal(outcome.denied, true, 'the call must fail')
  assert.ok(outcome.text.includes(PYTHON_TOOL), 'the model must be pointed at python_run')
  assert.equal(counter.executed, 0, 'a denied call must never reach the tool body')
})

await test('with the listener an ordinary command still runs', async () => {
  const { counter, run } = await harness({ install: true })
  const outcome = await run('ls -la')
  assert.equal(outcome.denied, false, 'the guard must not block unrelated work')
  assert.equal(counter.executed, 1, 'the body must run')
})

await test('a mention of python in an argument still runs', async () => {
  const { counter, run } = await harness({ install: true })
  const outcome = await run('grep python README.md')
  assert.equal(outcome.denied, false)
  assert.equal(counter.executed, 1)
})

await test('every python spelling is denied and none reaches the body', async () => {
  const { counter, run } = await harness({ install: true })
  for (const command of ['python x.py', 'python3 -c x', 'python2 y', 'ls && python3 z']) {
    const outcome = await run(command)
    assert.equal(outcome.denied, true, command + ' must be denied')
  }
  assert.equal(counter.executed, 0, 'none of them may reach the body')
})

await test('an absent command is not a python call', async () => {
  let reached = false
  const next = async () => { reached = true; return { kind: 'allow' } }
  const decision = await inspect({ name: BASH, arguments: undefined }, next)
  assert.equal(decision.kind, 'allow', 'nothing to inspect is not a denial')
  assert.equal(reached, true, 'next() must be reached')
})

await test('a call that throws while being read is still allowed', async () => {
  // Reaching the catch branch needs the read itself to fail, not merely to come back empty.
  // A getter is the honest way to model that: the arguments object exists but reading it
  // raises. The guard must let the call through rather than fail the pipeline.
  let reached = false
  const next = async () => { reached = true; return { kind: 'allow' } }
  const exploding = { name: BASH }
  Object.defineProperty(exploding, 'arguments', {
    get() { throw new Error('unreadable') },
    enumerable: true,
  })
  const decision = await inspect(exploding, next)
  assert.equal(decision.kind, 'allow', 'an unreadable call must not be denied')
  assert.equal(reached, true, 'next() must be reached even when the read throws')
})

await test('a non-bash call is passed straight through', async () => {
  let reached = false
  const next = async () => { reached = true; return { kind: 'allow' } }
  const decision = await inspect({ name: 'read_file', arguments: { command: 'python x.py' } }, next)
  assert.equal(decision.kind, 'allow')
  assert.equal(reached, true)
})

// ---- apply() wiring ----
//
// The pipeline tests above register the listener themselves, so they would keep passing if
// apply() stopped attaching it. These cases drive apply() instead, with a stub context that
// records what it does to each Agent.

/**
 * An Agent stand-in that records its own listeners.
 * @param name - label for failure messages
 * @returns the agent and the listeners attached to its scope
 */
function fakeAgent(name) {
  const listeners = []
  return {
    agent: {
      name,
      ctx: {
        on: (event, fn) => { listeners.push({ event, fn }); return () => { listeners.pop() } },
      },
    },
    listeners,
  }
}

/**
 * A context stand-in that records the lifecycle subscriptions apply() installs.
 * @param agents - the roster apply() sees at mount time
 * @returns the context and a lookup for its handlers
 */
function fakeCtx(agents) {
  const handlers = new Map()
  const cleanups = []
  return {
    ctx: {
      agents: { list: () => agents },
      on: (event, fn) => { handlers.set(event, fn); return () => handlers.delete(event) },
      effect: (fn) => { cleanups.push(fn()) },
    },
    handlers,
    cleanups,
  }
}

await test('apply attaches the listener to Agents that already exist', async () => {
  const first = fakeAgent('one')
  const { ctx } = fakeCtx([first.agent])
  apply(ctx)
  assert.equal(first.listeners.length, 1, 'the existing Agent must be policed')
  assert.equal(first.listeners[0].event, 'tools/pre-execute')
})

await test('apply attaches to every Agent created later', async () => {
  const { ctx, handlers } = fakeCtx([])
  apply(ctx)
  const later = fakeAgent('later')
  handlers.get('agent/created')({ agent: later.agent })
  assert.equal(later.listeners.length, 1, 'a new Agent must be policed too')
})

await test('a second event for the same Agent does not double-install', async () => {
  const { ctx, handlers } = fakeCtx([])
  apply(ctx)
  const one = fakeAgent('one')
  const created = handlers.get('agent/created')
  created({ agent: one.agent })
  created({ agent: one.agent })
  assert.equal(one.listeners.length, 1, 'the listener must be installed once')
})

await test('a disposed Agent loses its listener', async () => {
  const { ctx, handlers } = fakeCtx([])
  apply(ctx)
  const one = fakeAgent('one')
  handlers.get('agent/created')({ agent: one.agent })
  handlers.get('agent/disposed')({ agent: one.agent })
  assert.equal(one.listeners.length, 0, 'the disposer must be called on disposal')
})

await test('apply never throws on a malformed Agent', async () => {
  const { ctx, handlers } = fakeCtx([undefined, null, { name: 'no-ctx' }])
  assert.doesNotThrow(() => apply(ctx), 'a bad roster entry must not break the preset')
  assert.doesNotThrow(() => handlers.get('agent/created')({ agent: { ctx: {} } }))
})

process.stdout.write('\n' + passed + ' passed, ' + failures.length + ' failed\n')
if (failures.length > 0) process.exitCode = 1
