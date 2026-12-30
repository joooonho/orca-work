import type { CommandHandler } from '../dispatch'
import { getOptionalPositiveIntegerFlag, getOptionalStringFlag } from '../flags'
import { printResult } from '../format'
import { getRequiredWorktreeSelector } from '../selectors'
import { isDevCliInvocation, resolveCoordinatorTerminalHandle } from './orchestration'

type WorkerStartResult = {
  taskId: string
  dispatchId: string
  handle: string
  created: boolean
  delivery: { state: 'queued' | 'sent'; via: 'hook' | 'hook-or-terminal-input' | 'terminal-input' }
  messageId?: string
  taskBriefPath?: string
  warnings?: string[]
}

type WorkerReadResult = {
  handle: string
  dispatch: {
    id: string
    taskId: string
    status: string
    note: string | null
    noteAt: string | null
  } | null
} & (
  | {
      source: 'transcript'
      turns: {
        startedAt: string | null
        prompt: string | null
        entries: ({ kind: 'text'; text: string } | { kind: 'tool'; name: string; input: string })[]
      }[]
      lastError: { at: string | null; text: string } | null
      truncated: boolean
    }
  | { source: 'terminal'; screen: string }
  | { source: 'none'; reason: string }
)

function describeDelivery(delivery: WorkerStartResult['delivery']): string {
  switch (delivery.via) {
    case 'hook':
      return 'queued; the worker takes it when it is ready'
    case 'hook-or-terminal-input':
      return 'queued; this host has no waiter hook, so Orca may type it once the worker is idle'
    case 'terminal-input':
      return 'typed into the terminal'
  }
}

export function formatWorkerRead(result: WorkerReadResult): string {
  const lines = [`worker ${result.handle}`]
  if (result.dispatch) {
    const { id, taskId, status, note, noteAt } = result.dispatch
    lines.push(`task ${taskId} · dispatch ${id} [${status}]`)
    if (note) {
      lines.push(`note (${noteAt}): ${note}`)
    }
  } else {
    lines.push('no open dispatch')
  }
  switch (result.source) {
    case 'transcript':
      if (result.truncated) {
        lines.push('(earlier output left out; raise --turns or --max-chars)')
      }
      for (const turn of result.turns) {
        lines.push('', `── ${turn.startedAt ?? 'earlier'}${turn.prompt ? ` ${turn.prompt}` : ''}`)
        for (const entry of turn.entries) {
          lines.push(entry.kind === 'text' ? entry.text : `  [${entry.name}] ${entry.input}`)
        }
      }
      if (result.lastError) {
        lines.push('', `last error (${result.lastError.at ?? '?'}): ${result.lastError.text}`)
      }
      break
    case 'terminal':
      lines.push('', '── terminal screen (no transcript)', result.screen)
      break
    case 'none':
      lines.push('', `nothing to read: ${result.reason}`)
      break
  }
  return lines.join('\n')
}

export const ORCHESTRATION_WORKER_HANDLERS: Record<string, CommandHandler> = {
  'orchestration worker-start': async ({ flags, client, cwd, json }) => {
    const worktree = await getRequiredWorktreeSelector(flags, 'worktree', cwd, client)
    const from = await resolveCoordinatorTerminalHandle(flags, cwd, client)
    const result = await client.call<WorkerStartResult>('orchestration.workerStart', {
      worktree,
      task: getOptionalStringFlag(flags, 'task'),
      spec: getOptionalStringFlag(flags, 'spec'),
      taskTitle: getOptionalStringFlag(flags, 'task-title'),
      title: getOptionalStringFlag(flags, 'title'),
      from,
      devMode: isDevCliInvocation()
    })
    for (const warning of result.result.warnings ?? []) {
      // Why: stderr keeps --json stdout one parseable payload; the warning is also in result.warnings.
      process.stderr.write(`warning: ${warning}\n`)
    }
    printResult(
      result,
      json,
      (r) =>
        `${r.created ? 'Started' : 'Reused'} worker ${r.handle} for ${r.taskId} (${r.dispatchId}): ${describeDelivery(r.delivery)}`
    )
  },

  'orchestration worker-read': async ({ flags, client, json }) => {
    const result = await client.call<WorkerReadResult>('orchestration.workerRead', {
      task: getOptionalStringFlag(flags, 'task'),
      dispatch: getOptionalStringFlag(flags, 'dispatch'),
      terminal: getOptionalStringFlag(flags, 'terminal'),
      turns: getOptionalPositiveIntegerFlag(flags, 'turns'),
      maxChars: getOptionalPositiveIntegerFlag(flags, 'max-chars')
    })
    printResult(result, json, formatWorkerRead)
  }
}
