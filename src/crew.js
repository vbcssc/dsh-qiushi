/**
 * `dispatch_crew` — run a list of tasks as a supervised crew, each worker bound to a
 * caller-specified step sequence it must walk and report.
 *
 * ## Why this bundle ships its own orchestrator
 *
 * Upstream `dsh-tool-workflow` delegates through `workflow-ptc`, which calls
 * `subagents.startActivation` with a prompt and nothing else. Its `agent()` options are a
 * closed whitelist (`label`/`phase`/`schema`/`provider`/`model`), so a script CANNOT hand a
 * worker a required procedure — the engine never sees one. Orchestration is therefore
 * possible upstream, but supervised orchestration is not, and supervision is the point
 * here: "do these steps in this order, prove each one, and hand back a checked result".
 *
 * So this row owns the fan-out itself and adds the two things the official path cannot:
 *
 *   1. every worker receives the step list as a prompt section plus a `report_step` tool
 *      registered in its OWN scope, so the procedure is a tool contract rather than prose
 *      the model may drift from;
 *   2. the run is checked after the fact — a worker that skipped a step, went backwards,
 *      or never finished is reported as failed instead of being averaged into a cheerful
 *      summary.
 *
 * ## The worker's preset
 *
 * Workers are started with no `agentPreset`, so each joins the CALLER's composition
 * (`subagent/src/child-agent.ts`: `selectedPreset ?? composedPreset(parent)`). That is the
 * intended behaviour for this bundle: a crew member is the same kind of agent as its
 * dispatcher, so it reads the same discipline and has the same tools. Nothing here needs
 * to name a preset, and that is why this row works in any qiushi presentation.
 *
 * ## Why the listener is global
 *
 * `agent/created` is dispatched through `scopeTarget(agent, agent)`, so the routing key is
 * the AGENT OBJECT itself, and an agent's ctx is `createScope(loopCtx, agent)` — keyed by
 * that same object with no parent binding. A listener mounted on this preset's scope is
 * never on that ancestor chain and would never fire; the shipped listeners of this event
 * subscribe globally for exactly that reason. The cost of global reach is that this row
 * sees every agent in the process, which is why the ownership gate below is load-bearing:
 * install only into an agent whose session this run is currently waiting on.
 *
 * @module dsh-qiushi/crew
 */

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'qiushi-crew'
export const inject = ['agents', 'subagents', 'tools', 'systemPrompt']

/** Prompt section carrying the crew procedure; shared with the tool's own guidance. */
export const SECTION_NAME = 'qiushi:crew-flow'
export const SECTION_ORDER = -390

/** The procedure prose injected into every crew member. */
export const FLOW_TEXT = readFileSync(new URL('../text/crew-flow.md', import.meta.url), 'utf8')

/** Tool a worker calls after each step. Registered only inside a crew member's scope. */
export const STEP_TOOL = 'report_step'

/** Default ceiling on how many workers one call may start. */
export const MAX_WORKERS = 8

/**
 * The per-run ledger one worker writes into through `report_step`.
 *
 * A plain closure object rather than a service: it lives exactly as long as the dispatch
 * that created it, and disposing the dispatch drops it with the scope.
 */
function createLedger(steps) {
  return {
    /** Highest step number accepted so far; 0 means nothing reported yet. */
    completed: 0,
    /** Worker-reported notes, in acceptance order. */
    notes: [],
    /** The structured result, present only after the final step reported `done`. */
    result: undefined,
    /** Why the run stopped early, when a step reported `blocked`. */
    blocked: undefined,
    /** Steps in the order the worker walked them, for the after-the-fact check. */
    walked: [],
    steps,
  }
}

/**
 * Validate one `report_step` call against the ledger and record it.
 *
 * The ordering rule is the whole reason this tool exists: a step is accepted only when it
 * is exactly the next one. Anything else is refused with a message naming what was
 * expected, so a drifting worker is corrected mid-run instead of at the end.
 * @param ledger - the run this worker belongs to.
 * @param args - the worker's `report_step` arguments.
 * @returns the tool result shown to the worker.
 * @throws never; refusals are returned as text so the worker can correct itself.
 */
function recordStep(ledger, args) {
  const step = args.step
  const status = args.status
  const expected = ledger.completed + 1

  if (ledger.blocked !== undefined) {
    return `refused: this run already stopped at step ${ledger.blocked.step} (${ledger.blocked.reason}). Do not continue.`
  }
  if (step !== expected) {
    // Both directions are refused, and the message names the truth so the worker can act:
    // a skipped step means it must go back, a repeated one means it already reported.
    const hint = step < expected
      ? `step ${step} was already reported`
      : `step ${expected} has not been reported yet`
    return `refused: expected step ${expected}, got ${step} — ${hint}. Report step ${expected} first.`
  }
  if (status === 'blocked') {
    const reason = typeof args.note === 'string' && args.note.trim().length > 0
      ? args.note.trim()
      : 'no reason given'
    ledger.blocked = { step, reason }
    ledger.walked.push({ step, status, note: reason })
    return `recorded step ${step} as blocked. The run is stopped; report nothing further.`
  }

  ledger.completed = step
  const note = typeof args.note === 'string' ? args.note.trim() : ''
  ledger.walked.push({ step, status: 'done', note })
  if (note.length > 0) ledger.notes.push({ step, note })

  if (step === ledger.steps.length) {
    ledger.result = args.result
    return `recorded step ${step} as done. That was the last step — stop working and end your turn.`
  }
  return `recorded step ${step} as done. Next: step ${step + 1} — ${ledger.steps[step].title}`
}

/**
 * Describe the procedure a worker must follow, as the prompt section it receives.
 * @param steps - the ordered step list from the dispatch call.
 * @returns the section text.
 */
function procedureText(steps) {
  const lines = [
    '## The procedure for this dispatch',
    '',
    `Walk these ${steps.length} steps in order. After EACH one, call \`${STEP_TOOL}\` with that`,
    'step number, `status: "done"`, and a factual `note`. The call is refused if it is not',
    'the next step, so report as you go rather than at the end.',
    '',
  ]
  for (const [index, step] of steps.entries()) {
    lines.push(`**${index + 1}. ${step.title}**`)
    if (typeof step.description === 'string' && step.description.trim().length > 0) {
      lines.push('', step.description.trim())
    }
    lines.push('')
  }
  lines.push(
    `The last step's call carries \`result\``,
    'matching the schema you were given. A step you cannot complete is reported as',
    '`status: "blocked"` with the reason — never skipped and never faked.',
  )
  return lines.join('\n')
}

/**
 * Compose the message one worker starts with.
 *
 * The step list is ALSO installed as a prompt section by the scope listener. Both copies
 * are deliberate: the section is a standing contract the model keeps in view, while this
 * message states the task itself. Neither alone is enough — a section without the task is
 * an abstract procedure, and a task without the section is prose the model can drift from.
 * @param task - the dispatch entry for this worker.
 * @param steps - the ordered procedure.
 * @returns the worker's initial prompt text.
 */
function taskPrompt(task, steps) {
  const lines = [task.prompt.trim(), '']
  if (typeof task.writeScope === 'string' && task.writeScope.trim().length > 0) {
    lines.push(
      '## Write scope',
      '',
      `Only modify paths under \`${task.writeScope.trim()}\`. If the work needs a change outside it,`,
      'report that as a blocked step instead of making the change.',
      '',
    )
  }
  lines.push(
    '## Procedure',
    '',
    `You have ${steps.length} steps to walk in order. After each one, call \`${STEP_TOOL}\` with that`,
    'step number. The call is refused unless it is exactly the next step, so do not batch them.',
    '',
    'The full procedure is also in your system prompt. Read it there before starting.',
  )
  return lines.join('\n')
}

/**
 * Mount the dispatch tool.
 * @param ctx - the preset scope's plugin context.
 */
export function apply(ctx) {
  /**
   * Ledgers keyed by the RESERVED child id.
   *
   * Keyed by id rather than by Agent because the id exists before the Agent does, which is
   * the only ordering that leaves room to file the ledger before `agent/created` fires.
   */
  const pending = new Map()

  const installInto = (agent) => {
    const ledger = pending.get(agent.id)
    if (ledger === undefined) return
    try {
      agent.ctx.systemPrompt.section({
        name: SECTION_NAME,
        order: SECTION_ORDER,
        interpolate: false,
        text: procedureText(ledger.steps),
      })
      agent.ctx.tools.register(defineTool({
        name: STEP_TOOL,
        description:
          'Report one completed step of your assigned procedure. Call after each step, in order.',
        parameters: {
          step: { type: 'integer', required: true, description: '1-based step number, exactly the next one.' },
          status: { type: 'string', enum: ['done', 'blocked'], required: true, description: 'done, or blocked with the reason.' },
          note: { type: 'string', description: 'What you actually did or saw. Facts, not plans.' },
          result: { type: 'json', description: 'Only on the final step: the structured result.' },
        },
        output: {
          schema: { type: 'string' },
          render: (_args, value) => [{ type: 'text', text: String(value) }],
        },
        execute: (args) => recordStep(ledger, args),
      }))
    } catch (error) {
      // A scope that already started rejects registration. Record it so the run reports the
      // worker as unsupervised instead of silently treating it as compliant.
      ledger.installError = error instanceof Error ? error.message : String(error)
    }
  }

  // Global on purpose — see the module JSDoc. The ledger lookup is the ownership gate.
  ctx.on('agent/created', ({ agent }) => { installInto(agent) }, { global: true })

  ctx.tools.register(defineTool({
    name: 'dispatch_crew',
    description:
      'Run a list of tasks as supervised workers. Every worker receives the same ordered '
      + 'step list, must report each step through `report_step`, and its result is checked '
      + 'against that list before it counts as done. Use when several pieces should follow '
      + 'one procedure; use a plain subagent call for a single piece.',
    parameters: {
      tasks: {
        type: 'array',
        required: true,
        description: 'One entry per worker. Each becomes a separate agent.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: { type: 'string', required: true, description: 'Short label for this worker.' },
            prompt: { type: 'string', required: true, description: 'The task text this worker receives.' },
            writeScope: { type: 'string', description: 'Advisory path prefix this worker may modify.' },
          },
        },
      },
      steps: {
        type: 'array',
        required: true,
        description: 'The ordered procedure every worker must walk and report.',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            title: { type: 'string', required: true, description: 'One-line step title.' },
            description: { type: 'string', description: 'What this step requires.' },
          },
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          workers: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                name: { type: 'string' },
                ok: { type: 'boolean' },
                stepsDone: { type: 'integer' },
                stepsTotal: { type: 'integer' },
                problem: { type: 'string' },
                result: { type: 'json' },
              },
            },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: renderSummary(value) }],
    },
    async execute(args, exec) {
      const caller = exec.agent
      if (caller === undefined) {
        throw new Error('dispatch_crew: this call has no calling agent; it must be invoked by an Agent')
      }
      const tasks = args.tasks
      const steps = args.steps
      if (!Array.isArray(tasks) || tasks.length === 0) {
        throw new Error('dispatch_crew: tasks must be a non-empty array')
      }
      if (!Array.isArray(steps) || steps.length === 0) {
        throw new Error('dispatch_crew: steps must be a non-empty array')
      }
      if (tasks.length > MAX_WORKERS) {
        throw new Error(`dispatch_crew: ${tasks.length} tasks exceeds the ceiling of ${MAX_WORKERS}; split the work`)
      }

      const settled = await Promise.allSettled(tasks.map(async (task) => {
        const ledger = createLedger(steps)
        // The identity is RESERVED before the child exists, and the ledger is filed under it
        // in the same synchronous span. That ordering is required, not tidy: the registry
        // dispatches `agent/created` from inside `startActivation`, so a ledger filed after
        // it returns is already too late and the procedure would never be installed. Reserving
        // the id is what makes the pre-filing possible.
        const childId = randomUUID()
        pending.set(childId, ledger)
        // `writeScope` is advisory here, not a `cwd`: the seam's `cwd` selects the child's
        // DIRECTORY, while the scope is a path PREFIX inside the caller's directory. Sending
        // it as `cwd` would move the worker somewhere it cannot see its files.
        const activation = await ctx.subagents.startActivation({
          childId,
          provider: 'spawn',
          label: task.name,
          delivery: 'caller',
          signal: exec.signal,
          request: {
            prompt: [{ type: 'text', text: taskPrompt(task, steps) }],
            parent: caller,
          },
        })
        try {
          await activation.result
        } finally {
          pending.delete(childId)
          await activation.dispose()
        }
        return { name: task.name, ledger }
      }))

      return {
        workers: settled.map((outcome, index) => {
          const taskName = tasks[index].name
          if (outcome.status === 'rejected') {
            return {
              name: taskName,
              ok: false,
              stepsDone: 0,
              stepsTotal: steps.length,
              problem: 'worker failed to run: ' + (outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)),
            }
          }
          const { ledger } = outcome.value
          const base = {
            name: outcome.value.name,
            stepsDone: ledger.completed,
            stepsTotal: steps.length,
            ...ledger.result === undefined ? {} : { result: ledger.result },
          }
          if (ledger.installError !== undefined) {
            return { ...base, ok: false, problem: 'procedure could not be installed: ' + ledger.installError }
          }
          if (ledger.blocked !== undefined) {
            return { ...base, ok: false, problem: `blocked at step ${ledger.blocked.step}: ${ledger.blocked.reason}` }
          }
          if (ledger.completed < steps.length) {
            return {
              ...base,
              ok: false,
              problem: `stopped after step ${ledger.completed} of ${steps.length}; the procedure was not completed`,
            }
          }
          return { ...base, ok: true }
        }),
      }
    },
  }))
}

/**
 * Render the run summary the model reads.
 * @param value - the tool result value.
 * @returns plain text, one line per worker.
 */
function renderSummary(value) {
  const rows = (value?.workers ?? []).map((worker) => {
    const head = `${worker.ok ? 'OK  ' : 'FAIL'} ${worker.name} — ${worker.stepsDone}/${worker.stepsTotal} steps`
    return worker.problem === undefined ? head : `${head}\n     ${worker.problem}`
  })
  const failed = (value?.workers ?? []).filter(worker => !worker.ok).length
  return [
    `dispatch_crew: ${rows.length - failed} of ${rows.length} worker(s) completed the procedure`,
    '',
    ...rows,
  ].join('\n')
}
