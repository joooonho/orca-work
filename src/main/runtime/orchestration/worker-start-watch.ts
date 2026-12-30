import { findClaudeStartupDialog } from './claude-startup-dialog'
import type { WatchedDispatch, WorkerReport } from './worker-report'

// Why (59 §3.5): Claude takes about a minute to start; three cover a loaded machine.
export const WORKER_START_TIMEOUT_MS = 180_000

export type WorkerStartWatchDeps = {
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
  isDispatchOpen: (dispatchId: string) => boolean
  readScreen: (workerHandle: string) => Promise<string[]>
  report: (report: WorkerReport) => void
  log?: (message: string) => void
}

type Starting = { dispatch: WatchedDispatch; timer: ReturnType<typeof setTimeout> | null }

/**
 * Follows a worker `worker-start` handed a task before its waiter hook registered. Until it
 * registers nothing may be typed into its terminal (it may show a dialog, or a human may be
 * typing); a worker that never registers is reported once.
 */
export class WorkerStartWatch {
  private readonly startingByPaneKey = new Map<string, Starting>()
  private readonly setTimer: NonNullable<WorkerStartWatchDeps['setTimer']>
  private readonly clearTimer: NonNullable<WorkerStartWatchDeps['clearTimer']>

  constructor(private readonly deps: WorkerStartWatchDeps) {
    this.setTimer =
      deps.setTimer ??
      ((callback, ms) => {
        const timer = setTimeout(callback, ms)
        timer.unref?.()
        return timer
      })
    this.clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer))
  }

  begin(dispatch: WatchedDispatch): void {
    this.forgetPane(dispatch.workerPaneKey)
    const starting: Starting = { dispatch, timer: null }
    starting.timer = this.setTimer(() => {
      starting.timer = null
      void this.expire(starting)
    }, WORKER_START_TIMEOUT_MS)
    this.startingByPaneKey.set(dispatch.workerPaneKey, starting)
  }

  /** Stays true after the report while the dispatch is open: a late start still takes the task through its hook. */
  holdsTerminalInput(paneKey: string): boolean {
    const starting = this.startingByPaneKey.get(paneKey)
    if (!starting) {
      return false
    }
    if (this.deps.isDispatchOpen(starting.dispatch.dispatchId)) {
      return true
    }
    // Why: once the coordinator closed the task, the pane may run another agent that takes typed messages.
    this.forgetPane(paneKey)
    return false
  }

  /** The pane's waiter registered (or it exited); messages reach it on their own from here. */
  forgetPane(paneKey: string): void {
    const starting = this.startingByPaneKey.get(paneKey)
    if (!starting) {
      return
    }
    if (starting.timer) {
      this.clearTimer(starting.timer)
    }
    this.startingByPaneKey.delete(paneKey)
  }

  dispose(): void {
    // Why: deleting the current entry is safe while iterating a Map.
    for (const paneKey of this.startingByPaneKey.keys()) {
      this.forgetPane(paneKey)
    }
  }

  private async expire(starting: Starting): Promise<void> {
    const { dispatch } = starting
    let screen: string[] = []
    try {
      screen = await this.deps.readScreen(dispatch.workerHandle)
    } catch (err) {
      this.deps.log?.(
        `[worker-start] could not read ${dispatch.workerHandle}'s screen: ${String(err)}`
      )
    }
    // Why: it may have registered, exited or been closed by the coordinator during the read.
    if (
      this.startingByPaneKey.get(dispatch.workerPaneKey) !== starting ||
      !this.deps.isDispatchOpen(dispatch.dispatchId)
    ) {
      return
    }
    const dialog = findClaudeStartupDialog(screen)
    this.deps.report({
      kind: dialog ? 'start-blocked' : 'never-ready',
      dispatch,
      turnKey: 'start',
      ...(dialog ? { startupDialog: dialog } : {})
    })
  }
}
