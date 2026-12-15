/**
 * qiushi-python-guard — keep Python out of the bash tool once python_run is on the list.
 *
 * bash can run Python, and that route costs a quoting layer: a heredoc or a -c string
 * passes through the shell before the interpreter sees it, so a program containing quotes,
 * dollar signs or backslashes is mangled — and the failure often does not show in the exit
 * code. python_run reads its program from stdin, so nothing is re-interpreted on the way in.
 * This row steers calls to the tool built for them.
 *
 * ## Where the listener must live
 *
 * In the AGENT scope, not the preset scope this row mounts from. Two measured facts force
 * that: an Agent scope key is the Agent object itself, and agent-loop binds it with
 * createScope(loopCtx, this) without a parent chain to the preset. The tools/pre-execute
 * waterfall is routed by exec.agent, and ctx.tools.guard() reads chainLayers(exec.agent) —
 * measured to hold only the agent own layer, so a guard registered on the preset never ran.
 * This row therefore listens for agent/created and installs per Agent, the shape
 * dsh-agent-team-tools uses.
 *
 * ## What it deliberately does not do
 *
 * - It never throws. A row that throws during activation takes the WHOLE preset down and
 *   blocks every new session; a denial is not worth that.
 * - It never reads scopeOf. That reads a module-unique Symbol, and a plugin with its own
 *   node_modules can resolve a different copy of dsh-scope than the runtime does, so the
 *   read comes back undefined.
 * - It only inspects the FIRST word of each command segment. grep python, pip install,
 *   cat x.py and which python3 all mention Python without running it.
 *
 * ## Known gaps
 *
 * Matching the executed program cannot see through another program: bash -c "python x.py",
 * cmd //c python x.py and xargs python all start with the wrapper. Closing those needs a
 * shell parser, and a partial one would report success it cannot deliver. This row guides the
 * habit; it is not a security boundary.
 *
 * @module dsh-qiushi/python-guard
 */

/** Cordis plugin name. */
export const name = 'qiushi-python-guard'

/** Host services this plugin reads at activation. */
export const inject = ['agents']

/** The tool this row polices, and the tool it points at. */
export const BASH = 'bash'
export const PYTHON_TOOL = 'python_run'

/** A program name that runs Python. */
const INTERPRETER = /^(python|python2|python3)(\.exe)?$/i

/** The same names as the last path segment, for an absolute or relative invocation. */
const PATH_INTERPRETER = /(^|[\/\\])(python|python2|python3)(\.exe)?$/i

/**
 * Where one command ends and the next begins.
 *
 * Deliberately excludes the inside of quotes: splitting there would break
 * python -c "a; b" into pieces whose first word is no longer the interpreter.
 */
const SEPARATOR = /[;&|\n()]/

/** Words that precede a command without being it. */
const PREFIX = /^(env|sudo|command|time|nohup|exec|then|do|else)$/

/**
 * The Python interpreter a command runs, if any.
 *
 * Reads only the first word of each segment, after skipping FOO=bar assignments and
 * wrappers like sudo, so a mention of Python in an argument never matches.
 * @param command - the raw bash command string
 * @returns the matched program name, or undefined when the command runs no Python
 */
export function pythonCalled(command) {
  if (typeof command !== 'string' || command === '') return undefined
  for (const segment of command.split(SEPARATOR)) {
    const words = segment.trim().split(/\s+/).filter(word => word !== '')
    let index = 0
    while (index < words.length) {
      const word = words[index]
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) { index += 1; continue }
      if (PREFIX.test(word)) { index += 1; continue }
      break
    }
    const head = words[index]
    if (head === undefined) continue
    const bare = head.replace(/^['"]|['"]$/g, '')
    if (INTERPRETER.test(bare) || PATH_INTERPRETER.test(bare)) return bare
  }
  return undefined
}

/**
 * What the model reads instead of running the command.
 *
 * Names the replacement and why it is better, because a denial that only forbids leaves the
 * model to guess — and the obvious guess is another shell route.
 * @param program - the matched interpreter
 * @returns the model-facing denial reason
 */
export function denyText(program) {
  return 'bash does not run Python here — that route passes the program through the shell, so quotes, dollar signs and backslashes inside it are rewritten before the interpreter sees them, and the failure often carries no exit code. '
    + 'Use ' + PYTHON_TOOL + ' with a code string: it reads the whole program from stdin, so nothing is re-interpreted, and it accepts workdir and timeoutMs like bash.'
}

/**
 * Resolve the text one preset shows when it denies a bash Python call.
 *
 * The preset owns the language: a Chinese preset passes its own wording and its
 * model never sees an English denial. Omitting `message` keeps the default above,
 * so every existing row is unchanged.
 * @param config - the row config; `message` is optional.
 * @returns a function mapping the matched interpreter to the denial text.
 */
export function denialFor(config) {
  const message = config?.message
  if (typeof message !== 'string' || message.trim().length === 0) return denyText
  return () => message
}

/**
 * The pre-execute listener for one Agent.
 *
 * Any failure falls through to next(): an inspector that cannot decide must not block work
 * it does not understand.
 * @param exec - the pending call
 * @param next - delegates to the rest of the waterfall
 * @returns the decision for this call
 */
export async function inspect(exec, next) {
  return await inspectWith(denyText, exec, next)
}

/**
 * The listener body with an injectable denial text.
 *
 * Kept separate from `inspect` so the exported default stays a stable two-argument
 * waterfall listener while a preset can supply its own wording.
 * @param denial - maps the matched interpreter to the model-facing text.
 * @param exec - the pending call.
 * @param next - delegates to the rest of the waterfall.
 * @returns the decision for this call.
 */
export async function inspectWith(denial, exec, next) {
  try {
    if (exec?.name !== BASH) return await next()
    const program = pythonCalled(exec.arguments?.command)
    if (program === undefined) return await next()
    return { kind: 'deny', reason: denial(program) }
  } catch {
    return await next()
  }
}

/**
 * Install the listener for every Agent this row serves.
 * @param ctx - the plugin context
 */
export function apply(ctx, config = {}) {
  const denial = denialFor(config)
  const installed = new Map()

  /**
   * Attach to one Agent, once.
   * @param agent - the Agent to police
   */
  const maybeInstall = (agent) => {
    if (agent === undefined || agent === null) return
    if (installed.has(agent)) return
    const scoped = agent.ctx
    if (scoped === undefined) return
    try {
      installed.set(agent, scoped.on('tools/pre-execute', (exec, next) => inspectWith(denial, exec, next)))
    } catch {
      // A row that cannot attach is a missing guard, not a broken preset.
    }
  }

  // Agents that already exist when the preset mounts, then every later one.
  for (const agent of ctx.agents?.list?.() ?? []) maybeInstall(agent)
  ctx.on('agent/created', ({ agent }) => { maybeInstall(agent) })
  ctx.on('agent/disposed', ({ agent }) => {
    installed.get(agent)?.()
    installed.delete(agent)
  })
  ctx.effect(() => () => {
    for (const dispose of installed.values()) dispose()
    installed.clear()
  }, 'qiushi-python-guard.listeners()')
}
