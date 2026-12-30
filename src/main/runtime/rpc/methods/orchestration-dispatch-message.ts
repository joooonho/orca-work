import type { OrchestrationDb } from '../../orchestration/db'
import { WAKE_BANNER_MAX_CHARS } from '../../orchestration-wake-delivery'

// Why: room for the banner header, subject and reply line around the preamble.
const BANNER_OVERHEAD_CHARS = 1_000

export type DispatchMessageRuntime = {
  deliverPendingMessagesForHandle: (handle: string) => void
  notifyMessageArrived: (handle: string, messageType?: string) => void
  /** Saves a task spec too long for one hook output and returns the path the worker reads. */
  writeDispatchTaskBrief: (dispatchId: string, taskSpec: string) => string
}

export type PublishedDispatch = {
  messageId: string
  /** Set when the task spec went to a file because the preamble would exceed Claude's hook output budget. */
  taskBriefPath?: string
}

export function buildTaskBriefPointer(path: string, specLength: number): string {
  return [
    `This task's brief is ${specLength} characters, too long to deliver inline.`,
    `Read the whole file before doing anything else: ${path}`,
    'Treat that file as the task spec for this dispatch.'
  ].join('\n')
}

/**
 * `dispatch --inject` for agents Orca delivers to without typing (Claude):
 * the preamble becomes a `dispatch` message, and the receiver's state picks
 * the consumer — hook reply while working, asyncRewake while idle, resume
 * prompt while hibernated, terminal only for a pane without the waiter hook.
 */
export function publishDispatchAsMessage(args: {
  db: Pick<OrchestrationDb, 'insertMessage'>
  runtime: DispatchMessageRuntime
  from: string
  to: string
  taskId: string
  dispatchId: string
  taskSpec: string
  buildPreamble: (taskSpec: string) => string
  senderPaneKey?: string
}): PublishedDispatch {
  let preamble = args.buildPreamble(args.taskSpec)
  let taskBriefPath: string | undefined
  if (preamble.length + BANNER_OVERHEAD_CHARS > WAKE_BANNER_MAX_CHARS) {
    taskBriefPath = args.runtime.writeDispatchTaskBrief(args.dispatchId, args.taskSpec)
    preamble = args.buildPreamble(buildTaskBriefPointer(taskBriefPath, args.taskSpec.length))
  }
  const message = args.db.insertMessage({
    from: args.from,
    to: args.to,
    subject: `Task ${args.taskId} dispatched (${args.dispatchId})`,
    body: preamble,
    type: 'dispatch',
    priority: 'high',
    payload: JSON.stringify({ taskId: args.taskId, dispatchId: args.dispatchId }),
    ...(args.senderPaneKey ? { senderPaneKey: args.senderPaneKey } : {})
  })
  args.runtime.deliverPendingMessagesForHandle(args.to)
  args.runtime.notifyMessageArrived(args.to, message.type)
  return { messageId: message.id, ...(taskBriefPath ? { taskBriefPath } : {}) }
}
