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
    return `已拒绝：本次运行已在第 ${ledger.blocked.step} 步停下（${ledger.blocked.reason}）。不要再继续。`
  }
  if (step !== expected) {
    // Both directions are refused, and the message names the truth so the worker can act:
    // a skipped step means it must go back, a repeated one means it already reported.
    const hint = step < expected
      ? `第 ${step} 步已经报过`
      : `第 ${expected} 步还没有报`
    return `已拒绝：期望第 ${expected} 步，收到第 ${step} 步 —— ${hint}。请先上报第 ${expected} 步。`
  }
  if (status === 'blocked') {
    const reason = typeof args.note === 'string' && args.note.trim().length > 0
      ? args.note.trim()
      : '未给理由'
    ledger.blocked = { step, reason }
    ledger.walked.push({ step, status, note: reason })
    return `第 ${step} 步已记为 blocked。本次运行停止；不要再上报任何内容。`
  }

  ledger.completed = step
  const note = typeof args.note === 'string' ? args.note.trim() : ''
  ledger.walked.push({ step, status: 'done', note })
  if (note.length > 0) ledger.notes.push({ step, note })

  if (step === ledger.steps.length) {
    ledger.result = args.result
    return `第 ${step} 步已记为 done。那是最后一步 —— 停止工作，结束你这一轮。`
  }
  return `第 ${step} 步已记为 done。下一步：第 ${step + 1} 步 —— ${ledger.steps[step].title}`
}

/**
 * Describe the procedure a worker must follow, as the prompt section it receives.
 * @param steps - the ordered step list from the dispatch call.
 * @returns the section text.
 */
function procedureText(steps) {
  const lines = [
    '## 本次派工的流程',
    '',
    `按顺序走完这 ${steps.length} 个步骤。每走完一步，调用 \`${STEP_TOOL}\`，带上该步的`,
    '编号、`status: "done"` 和一条如实的 `note`。如果提交的不是「下一步」，这次调用',
    '会被拒绝，所以边做边报，不要攒到最后。',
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
    '最后一步的调用要带 `result`，',
    '符合给你的 schema。无法完成的步骤报成 `status: "blocked"` 并写明理由 ——',
    '绝不跳过，绝不编造。',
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
      '## 写范围',
      '',
      `只修改 \`${task.writeScope.trim()}\` 之下的路径。如果这项工作需要在它之外做改动，`,
      '把它报成一个 blocked 步骤，而不是直接改。',
      '',
    )
  }
  lines.push(
    '## 流程',
    '',
    `你有 ${steps.length} 个步骤要按顺序走。每走完一步，调用 \`${STEP_TOOL}\`，带上该步的`,
    '编号。除非提交的正好是下一步，调用会被拒绝，所以不要攒着一次报。',
    '',
    '完整流程也在你的 system prompt 里。开始之前先在那里读一遍。',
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
          '上报你所领流程中某一步已完成。每走完一步就按顺序调用一次。',
        parameters: {
          step: { type: 'integer', required: true, description: '从 1 开始的步骤编号，必须正好是下一步。' },
          status: { type: 'string', enum: ['done', 'blocked'], required: true, description: 'done，或 blocked 并写明理由。' },
          note: { type: 'string', description: '你实际做了什么、看到了什么。写事实，不写计划。' },
          result: { type: 'json', description: '只在最后一步：结构化结果。' },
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
      '把一个任务列表当作受监督的工作组运行。每个工作者收到同一份有序步骤清单，'
      + '必须通过 `report_step` 逐步上报，其结果会对照该清单校验后才算完成。'
      + '适用于若干件事要遵循同一套流程；只有一件事时用普通的 subagent 调用。',
    parameters: {
      tasks: {
        type: 'array',
        required: true,
        description: '每个工作者对应一项。每项会成为一个独立的代理。',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            name: { type: 'string', required: true, description: '这个工作者的简短标签。' },
            prompt: { type: 'string', required: true, description: '这个工作者收到的任务文本。' },
            writeScope: { type: 'string', description: '建议性的路径前缀，这个工作者可以修改的范围。' },
          },
        },
      },
      steps: {
        type: 'array',
        required: true,
        description: '每个工作者都必须走完并上报的有序流程。',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            title: { type: 'string', required: true, description: '一行步骤标题。' },
            description: { type: 'string', description: '这一步要求什么。' },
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
        throw new Error('dispatch_crew：这次调用没有调用方代理；它必须由一个 Agent 发起')
      }
      const tasks = args.tasks
      const steps = args.steps
      if (!Array.isArray(tasks) || tasks.length === 0) {
        throw new Error('dispatch_crew：tasks 必须是非空数组')
      }
      if (!Array.isArray(steps) || steps.length === 0) {
        throw new Error('dispatch_crew：steps 必须是非空数组')
      }
      if (tasks.length > MAX_WORKERS) {
        throw new Error(`dispatch_crew：${tasks.length} 个任务超过了 ${MAX_WORKERS} 的上限；请拆分工作`)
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
              problem: '工作者运行失败：' + (outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)),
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
            return { ...base, ok: false, problem: '流程安装失败：' + ledger.installError }
          }
          if (ledger.blocked !== undefined) {
            return { ...base, ok: false, problem: `在第 ${ledger.blocked.step} 步 blocked：${ledger.blocked.reason}` }
          }
          if (ledger.completed < steps.length) {
            return {
              ...base,
              ok: false,
              problem: `走完 ${steps.length} 步中的第 ${ledger.completed} 步就停下了；流程没有完成`,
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
    const head = `${worker.ok ? 'OK  ' : 'FAIL'} ${worker.name} —— ${worker.stepsDone}/${worker.stepsTotal} 步`
    return worker.problem === undefined ? head : `${head}\n     ${worker.problem}`
  })
  const failed = (value?.workers ?? []).filter(worker => !worker.ok).length
  return [
    `dispatch_crew：${rows.length} 个工作者中有 ${rows.length - failed} 个走完了流程`,
    '',
    ...rows,
  ].join('\n')
}
