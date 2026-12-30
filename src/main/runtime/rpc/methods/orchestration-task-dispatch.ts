import type { OrcaRuntimeService } from '../../orca-runtime'
import type { DispatchContextRow, TaskRow } from '../../orchestration/types'
import { buildDispatchPreamble } from '../../orchestration/preamble'
import { publishDispatchAsMessage, type PublishedDispatch } from './orchestration-dispatch-message'
import { collectDispatchWorkWarnings } from './orchestration-work-mismatch'

export type DispatchedTask = {
  ctx: DispatchContextRow
  preamble: string
  injected: boolean
  /** Set when the preamble went out as a message instead of terminal input. */
  injectedAs: PublishedDispatch | null
  warnings: string[]
}

/** Assigns a ready task to a terminal and, with `inject`, hands it the preamble. */
export async function dispatchReadyTask(
  runtime: OrcaRuntimeService,
  args: {
    task: TaskRow
    to: string
    from?: string
    inject: boolean
    asMessage: boolean
    devMode?: boolean
    /** Runs once the dispatch row exists, before anything is handed over. */
    onDispatched?: (ctx: DispatchContextRow) => void
  }
): Promise<DispatchedTask> {
  const { task, to, from } = args
  const db = runtime.getOrchestrationDb()
  // Why: injecting the preamble into a bare shell dumps it as shell commands (gibberish), so require a detected agent first.
  if (args.inject && !args.asMessage) {
    // Why (35): a hibernated worker is woken first; its agent then counts as detected.
    await runtime.wakeSleepingTerminalIfNeeded(to)
    const hasAgent = await runtime.isTerminalRunningAgent(to)
    if (!hasAgent) {
      throw new Error(
        `Cannot dispatch --inject to terminal ${to}: no recognized agent detected. ` +
          'Start an agent CLI (e.g. claude, codex, gemini, droid, cursor) in the terminal first, ' +
          'or dispatch without --inject and send the prompt manually.'
      )
    }
  }

  const ctx = db.createDispatchContext(task.id, to, runtime.getTerminalPaneKey(to) ?? undefined, {
    // Why (59 PR-2): Orca's worker reports go to whoever handed the work out.
    coordinatorHandle: from ?? task.created_by_terminal_handle
  })
  args.onDispatched?.(ctx)

  // Why: built after ctx so dispatchId is the real ctx.id, tying the worker's reports to this dispatch, not just the task.
  const buildPreamble = (taskSpec: string): string =>
    buildDispatchPreamble({
      taskId: task.id,
      dispatchId: ctx.id,
      taskSpec,
      coordinatorHandle: from ?? 'coordinator',
      workerHandle: to,
      devMode: args.devMode,
      cliCommand: runtime.getTerminalOrchestrationCliCommand(to)
    })
  const preamble = buildPreamble(task.spec)

  let injectedAs: PublishedDispatch | null = null
  if (args.inject && args.asMessage) {
    injectedAs = publishDispatchAsMessage({
      db,
      runtime,
      from: from ?? 'coordinator',
      to,
      taskId: task.id,
      dispatchId: ctx.id,
      taskSpec: task.spec,
      buildPreamble,
      senderPaneKey: from ? (runtime.getTerminalPaneKey(from) ?? undefined) : undefined
    })
  } else if (args.inject) {
    try {
      await runtime.sendTerminalAgentPrompt(to, preamble)
    } catch (err) {
      db.failDispatch(ctx.id, err instanceof Error ? err.message : String(err))
      throw err
    }
  }

  const warnings = await collectDispatchWorkWarnings(runtime, {
    to,
    from,
    creator: task.created_by_terminal_handle
  })
  return { ctx, preamble, injected: args.inject, injectedAs, warnings }
}
