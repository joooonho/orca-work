import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { OptionalString } from '../schemas'
import type { OrcaRuntimeService } from '../../orca-runtime'
import type { DispatchContextRow } from '../../orchestration/types'
import {
  summarizeTranscriptTail,
  type TranscriptTailSummary
} from '../../claude-transcript-tail-summary'

const WorkerReadParams = z
  .object({
    task: OptionalString,
    dispatch: OptionalString,
    terminal: OptionalString,
    turns: z.number().int().min(1).max(50).default(3),
    maxChars: z.number().int().min(200).max(100_000).default(6_000)
  })
  .superRefine((params, ctx) => {
    if ([params.task, params.dispatch, params.terminal].filter(Boolean).length !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Pass exactly one of --task, --dispatch or --terminal.'
      })
    }
  })
type WorkerReadParams = z.infer<typeof WorkerReadParams>

export type WorkerReadResult = {
  handle: string
  dispatch: {
    id: string
    taskId: string
    status: string
    note: string | null
    noteAt: string | null
  } | null
} & (
  | ({ source: 'transcript' } & TranscriptTailSummary)
  | { source: 'terminal'; screen: string }
  | { source: 'none'; reason: string }
)

function findWorker(
  runtime: OrcaRuntimeService,
  params: WorkerReadParams
): { handle: string; dispatch: DispatchContextRow | null } {
  const db = runtime.getOrchestrationDb()
  if (params.terminal) {
    return {
      handle: params.terminal,
      dispatch: db.getActiveDispatchForTerminal(params.terminal) ?? null
    }
  }
  const dispatch = params.dispatch
    ? db.getDispatchContextById(params.dispatch)
    : db.getDispatchContext(params.task!)
  if (!dispatch?.assignee_handle) {
    throw new Error(
      params.dispatch
        ? `Dispatch not found: ${params.dispatch}`
        : `Task ${params.task} was never dispatched`
    )
  }
  return { handle: dispatch.assignee_handle, dispatch }
}

async function readWorker(
  runtime: OrcaRuntimeService,
  params: WorkerReadParams
): Promise<WorkerReadResult> {
  const { handle, dispatch } = findWorker(runtime, params)
  const worker = {
    handle,
    dispatch: dispatch && {
      id: dispatch.id,
      taskId: dispatch.task_id,
      status: dispatch.status,
      note: dispatch.progress_note,
      noteAt: dispatch.progress_note_at
    }
  }
  const transcriptPath = runtime.getWorkerTranscriptPath(handle)
  if (transcriptPath) {
    try {
      const summary = await summarizeTranscriptTail(transcriptPath, params)
      if (summary.turns.length > 0) {
        return { ...worker, source: 'transcript', ...summary }
      }
    } catch {
      // Unreadable (moved or removed): the terminal below still shows the worker.
    }
  }
  try {
    const { tail } = await runtime.readTerminal(handle)
    return { ...worker, source: 'terminal', screen: tail.join('\n').slice(-params.maxChars) }
  } catch (err) {
    // Why: looking at a sleeping or closed worker must neither wake it nor hide its dispatch and note.
    return { ...worker, source: 'none', reason: err instanceof Error ? err.message : String(err) }
  }
}

/** `orca orchestration worker-read` (59 §3.5): what a worker has been doing, without touching it. */
export const ORCHESTRATION_WORKER_READ_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'orchestration.workerRead',
    params: WorkerReadParams,
    handler: (params, { runtime }) => readWorker(runtime, params)
  })
]
