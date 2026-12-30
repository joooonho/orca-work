import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { OptionalBoolean, OptionalString, requiredString } from '../schemas'
import type { OrcaRuntimeService } from '../../orca-runtime'
import type { TaskRow } from '../../orchestration/types'
import { selectResidentWorker } from '../../orchestration/worker-selection'
import { dispatchReadyTask } from './orchestration-task-dispatch'

const WorkerStartParams = z
  .object({
    worktree: requiredString('Missing --worktree'),
    task: OptionalString,
    spec: OptionalString,
    taskTitle: OptionalString,
    title: OptionalString,
    from: OptionalString,
    devMode: OptionalBoolean
  })
  .superRefine((params, ctx) => {
    if (Boolean(params.task) === Boolean(params.spec)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Pass exactly one of --task or --spec.'
      })
    }
    if (params.task && params.taskTitle) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: '--task-title goes with --spec.' })
    }
  })
type WorkerStartParams = z.infer<typeof WorkerStartParams>

/**
 * How the task travels. `queued` is not a receipt: the worker takes it at its next hook, or, on a
 * host without the waiter hook, Orca may type it once the agent idles.
 */
export type WorkerStartDelivery =
  | { state: 'queued'; via: 'hook' | 'hook-or-terminal-input' }
  | { state: 'sent'; via: 'terminal-input' }

export type WorkerStartResult = {
  taskId: string
  dispatchId: string
  handle: string
  created: boolean
  delivery: WorkerStartDelivery
  messageId?: string
  taskBriefPath?: string
  warnings?: string[]
}

class WorkerBusyError extends Error {
  readonly code = 'worker_busy'
  constructor(readonly data: { handle: string; taskId: string; dispatchId: string }) {
    super(
      `Worker ${data.handle} still has open task ${data.taskId}. Wait for it, send it a follow-up with ` +
        '`orchestration send`, or close that task with `orchestration task-update --status completed|failed` and start again.'
    )
    this.name = 'WorkerBusyError'
  }
}

class WorkerUnidentifiedError extends Error {
  readonly code = 'worker_unidentified'
  constructor(readonly data: { handles: string[] }) {
    super(
      `This worktree has a terminal that may run its worker (${data.handles.join(', ')}), but Orca cannot identify it ` +
        '(a session kept across an app restart, say), so no second agent was started. Open the worktree once in the ' +
        'Orca window and run worker-start again. If the error stays, look at that terminal with `terminal read` and ' +
        'close it with `terminal close` when nothing in it is needed.'
    )
    this.name = 'WorkerUnidentifiedError'
  }
}

function findOpenDispatch(runtime: OrcaRuntimeService, handle: string) {
  const db = runtime.getOrchestrationDb()
  const paneKey = runtime.getTerminalPaneKey(handle)
  return (
    db.getActiveDispatchForTerminal(handle) ??
    (paneKey ? db.findActiveDispatchesForPane(paneKey)[0] : undefined)
  )
}

function requireReadyTask(runtime: OrcaRuntimeService, taskId: string): TaskRow {
  const task = runtime.getOrchestrationDb().getTask(taskId)
  if (!task) {
    throw new Error(`Task not found: ${taskId}`)
  }
  if (task.status !== 'ready') {
    throw new Error(`Task ${taskId} is ${task.status}; only ready tasks can be dispatched`)
  }
  return task
}

async function startWorker(
  runtime: OrcaRuntimeService,
  params: WorkerStartParams
): Promise<WorkerStartResult> {
  const db = runtime.getOrchestrationDb()
  // Why: refuse before a terminal opens or a task row is left behind.
  const existingTask = params.task ? requireReadyTask(runtime, params.task) : null
  const { worktreeId, installsWaiterHook, candidates } = await runtime.listWorkerCandidates(
    params.worktree
  )
  const selection = selectResidentWorker(candidates, params.from ?? null)
  const resident = selection.kind === 'worker' ? selection.worker : null
  const suspects = selection.kind === 'unidentified' ? selection.terminals : []
  for (const { handle } of resident ? [resident] : suspects) {
    const open = findOpenDispatch(runtime, handle)
    if (open) {
      throw new WorkerBusyError({ handle, taskId: open.task_id, dispatchId: open.id })
    }
  }
  if (suspects.length > 0) {
    throw new WorkerUnidentifiedError({ handles: suspects.map(({ handle }) => handle) })
  }
  const handle =
    resident?.handle ??
    (
      await runtime.createTerminal(`id:${worktreeId}`, {
        command: 'claude',
        ...(params.title ? { title: params.title } : {})
      })
    ).handle
  const asMessage = resident ? resident.takesMessages : true
  const awaitsRegistration = !resident || resident.sleeping || !resident.registered
  const task =
    existingTask ??
    db.createTask({
      spec: params.spec!,
      taskTitle: params.taskTitle,
      createdByTerminalHandle: params.from
    })
  const { ctx, injectedAs, warnings } = await dispatchReadyTask(runtime, {
    task,
    to: handle,
    from: params.from,
    inject: true,
    asMessage,
    devMode: params.devMode,
    onDispatched: ({ id }) => {
      const workerPaneKey = runtime.getTerminalPaneKey(handle)
      if (asMessage && installsWaiterHook && awaitsRegistration && workerPaneKey) {
        runtime.watchWorkerStart({
          dispatchId: id,
          taskId: task.id,
          workerHandle: handle,
          workerPaneKey
        })
      }
    }
  })
  return {
    taskId: task.id,
    dispatchId: ctx.id,
    handle,
    created: !resident,
    delivery: injectedAs
      ? { state: 'queued', via: installsWaiterHook ? 'hook' : 'hook-or-terminal-input' }
      : { state: 'sent', via: 'terminal-input' },
    ...injectedAs,
    ...(warnings.length > 0 ? { warnings } : {})
  }
}

// Why: two starts racing on one worktree would each see no worker and open two terminals.
const startsInFlight = new WeakMap<OrcaRuntimeService, Map<string, Promise<unknown>>>()

async function startWorkerInTurn(
  runtime: OrcaRuntimeService,
  params: WorkerStartParams
): Promise<WorkerStartResult> {
  const worktreeId = await runtime.resolveWorkerWorktreeId(params.worktree)
  const inFlight = startsInFlight.get(runtime) ?? new Map<string, Promise<unknown>>()
  startsInFlight.set(runtime, inFlight)
  const previous = inFlight.get(worktreeId) ?? Promise.resolve()
  const start = previous.catch(() => {}).then(() => startWorker(runtime, params))
  inFlight.set(worktreeId, start)
  try {
    return await start
  } finally {
    if (inFlight.get(worktreeId) === start) {
      inFlight.delete(worktreeId)
    }
  }
}

/** `orca orchestration worker-start` (59 §3.5): one command from task to a worker that has it queued. */
export const ORCHESTRATION_WORKER_START_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'orchestration.workerStart',
    params: WorkerStartParams,
    handler: (params, { runtime }) => startWorkerInTurn(runtime, params)
  })
]
