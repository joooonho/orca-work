import type { OrchestrationPermissionAnswers } from '../../../shared/types'
import type { ClaudeStartupDialog } from './claude-startup-dialog'

export type WorkerReportKind =
  | 'errored'
  | 'finished-silent'
  | 'waiting-human'
  | 'start-blocked'
  | 'never-ready'
  | 'exited'
  | 'lost'

/** The open dispatch a watched pane works on. */
export type WatchedDispatch = {
  dispatchId: string
  taskId: string
  workerHandle: string
  workerPaneKey: string
}

export type WorkerReport = {
  kind: WorkerReportKind
  dispatch: WatchedDispatch
  /** The turn or wait this report is about; with dispatch and kind it makes the once-only key. */
  turnKey: string
  error?: string
  lastAssistantMessage?: string
  /** Usage-limit reset time as Claude worded it. */
  resetsAt?: string
  toolName?: string
  toolUseId?: string
  toolInputPreview?: string
  /** Set when Orca holds the prompt for the coordinator to answer (PR-5), until permissionExpiresAt. */
  permissionRequestId?: string
  permissionExpiresAt?: number
  permissionAnswerMode?: OrchestrationPermissionAnswers
  exitCode?: number
  /** The dialog a just-started worker is stuck on (start-blocked). */
  startupDialog?: ClaudeStartupDialog
}
