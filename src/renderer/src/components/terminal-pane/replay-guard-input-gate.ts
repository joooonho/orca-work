import type { Terminal } from '@xterm/xterm'
import { recordRendererCrashBreadcrumb } from '@/lib/crash-breadcrumb-recorder'
import { isMouseReportInput } from '@/lib/pane-manager/terminal-mouse-report-input'
import { subscribeToTerminalUserInput } from './terminal-user-input-signal'

// Why this gate exists: the replay guard used to drop every onData emission,
// so a visible snapshot restore (tab/Work reveal, ~2s follow-up restore) ate
// the user's typing with no trace. xterm's core flags each emission it
// generated from real input (keys, IME, paste) via onUserInput, fired
// synchronously right before the matching onData; parser auto-replies never
// carry it. Real input therefore passes straight through, in typing order,
// while auto-replies to replayed queries stay dropped.
//
// Failure direction: anything not positively flagged as user input is dropped,
// i.e. a misclassification degrades to the historical drop-everything guard and
// never leaks a replay reply into the shell.

const SUMMARY_DELAY_MS = 1_000

export type ReplayGuardInputGate = {
  /** Call first for every onData emission; true means drop it. */
  shouldDrop: (data: string) => boolean
  dispose: () => void
}

type ReplayGuardInputCounts = {
  userInputForwarded: number
  userInputChars: number
  autoRepliesDropped: number
  mouseReportsDropped: number
  unclassifiedDropped: number
}

const emptyCounts = (): ReplayGuardInputCounts => ({
  userInputForwarded: 0,
  userInputChars: 0,
  autoRepliesDropped: 0,
  mouseReportsDropped: 0,
  unclassifiedDropped: 0
})

export function createReplayGuardInputGate(options: {
  terminal: Terminal
  paneId: number
  isReplaying: () => boolean
  summaryDelayMs?: number
}): ReplayGuardInputGate {
  let userInputPending = false
  let disposed = false
  const userInputSubscription = subscribeToTerminalUserInput(options.terminal, () => {
    userInputPending = true
    // Why: onData follows synchronously; clearing on the next microtask keeps a
    // flag whose onData never arrived from blessing a later auto-reply.
    queueMicrotask(() => {
      userInputPending = false
    })
  })

  let counts = emptyCounts()
  let summaryTimer: ReturnType<typeof setTimeout> | null = null
  const flushSummary = (): void => {
    if (summaryTimer !== null) {
      clearTimeout(summaryTimer)
      summaryTimer = null
    }
    const flushed = counts
    counts = emptyCounts()
    // Why: auto-reply drops alone are the guard working as designed; only record
    // when user input was involved so the trace counts what this gate changed.
    if (
      flushed.userInputForwarded === 0 &&
      flushed.mouseReportsDropped === 0 &&
      flushed.unclassifiedDropped === 0
    ) {
      return
    }
    recordRendererCrashBreadcrumb('terminal_replay_guard_input', {
      paneId: options.paneId,
      ...flushed
    })
  }
  const count = (key: keyof ReplayGuardInputCounts, amount = 1): void => {
    counts[key] += amount
    // Why batch: one breadcrumb IPC per keystroke during a long replay would flood the trace.
    if (summaryTimer === null && !disposed) {
      summaryTimer = setTimeout(flushSummary, options.summaryDelayMs ?? SUMMARY_DELAY_MS)
    }
  }

  return {
    shouldDrop: (data) => {
      const wasUserInput = userInputPending
      userInputPending = false
      if (!options.isReplaying()) {
        return false
      }
      if (userInputSubscription === null) {
        // Internal signal unavailable (xterm reshaped): cannot tell typing from replies.
        count('unclassifiedDropped')
        return true
      }
      if (!wasUserInput) {
        count('autoRepliesDropped')
        return true
      }
      if (isMouseReportInput(data)) {
        // Why: coordinates refer to a frame being rewritten, and replayed scrollback
        // can transiently enable mouse tracking for a shell that never asked for it.
        count('mouseReportsDropped')
        return true
      }
      count('userInputForwarded')
      count('userInputChars', data.length)
      return false
    },
    dispose: () => {
      if (disposed) {
        return
      }
      disposed = true
      userInputSubscription?.dispose()
      flushSummary()
    }
  }
}
