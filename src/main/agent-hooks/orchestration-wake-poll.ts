import type { ClaudeHookWatchFields } from './hook-body-fields'

// Why: an idle Claude session only starts a turn on human input, unless an
// `asyncRewake` hook exits 2. Orca installs one waiter hook (Stop,
// UserPromptSubmit, SessionStart) that long-polls here; answering the poll with
// a banner wakes the agent without typing into a prompt a human may be editing.
export const ORCHESTRATION_WAKE_POLL_PATHNAME = '/orchestration/wake'

// Why: short enough that a restarted Orca (new port/token in the endpoint file)
// is picked up on the waiter's next loop; long enough to stay cheap while idle.
export const ORCHESTRATION_WAKE_POLL_WINDOW_MS = 50_000

/** The poll window ended with nothing to deliver; the waiter polls again. */
export const WAKE_POLL_REPOLL_STATUS = 204
/** A newer waiter took this pane, or the pane is not ours; the waiter exits quietly. */
export const WAKE_POLL_RELEASE_STATUS = 409
/** Messages follow in the body; the waiter prints them and exits 2. */
export const WAKE_POLL_DELIVER_STATUS = 200
/** This Orca is shutting down (often to restart); the waiter re-reads the endpoint and re-attaches for a while. */
export const WAKE_POLL_RECONNECT_STATUS = 503

/** Runtime side of idle wake: hands queued messages to polls and confirms them from UPS prompts. */
export type OrchestrationWakeListener = {
  onPollOpened: (paneKey: string) => void
  onClaudeHook: (
    event: {
      paneKey: string
      hookEventName: string
      prompt: string | null
      transcriptPath: string | null
    } & Partial<ClaudeHookWatchFields>
  ) => void
}

export type WakePollResponder = {
  respond: (status: number, body?: string) => void
  /** Registers a callback for the client hanging up before we answered. */
  onClose: (callback: () => void) => void
}

type OpenPoll = {
  responder: WakePollResponder
  timer: ReturnType<typeof setTimeout>
  answered: boolean
}

export type OrchestrationWakePollsOptions = {
  windowMs?: number
  /** Called after a poll opens so the runtime can hand it queued messages at once. */
  onPollOpened?: (paneKey: string) => void
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
}

/**
 * One open long-poll per pane, plus which Claude session has ever polled.
 * Why the registration: a pane whose session polled has the waiter hook, so
 * Orca must never type into it; a pane that never polled (older hook config
 * from another Orca build) keeps the terminal fallback so nothing is lost.
 */
export class OrchestrationWakePolls {
  private readonly openByPaneKey = new Map<string, OpenPoll>()
  private readonly registeredSessionByPaneKey = new Map<string, string>()
  private readonly windowMs: number
  private readonly onPollOpened: ((paneKey: string) => void) | null
  private readonly setTimer: NonNullable<OrchestrationWakePollsOptions['setTimer']>
  private readonly clearTimer: NonNullable<OrchestrationWakePollsOptions['clearTimer']>

  constructor(options: OrchestrationWakePollsOptions = {}) {
    this.windowMs = options.windowMs ?? ORCHESTRATION_WAKE_POLL_WINDOW_MS
    this.onPollOpened = options.onPollOpened ?? null
    this.setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms))
    this.clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer))
  }

  open(paneKey: string, sessionId: string | null, responder: WakePollResponder): void {
    if (this.isNestedSession(paneKey, sessionId)) {
      // Why: a `claude -p` run inside the worker inherits its pane; its waiter must not unseat the live main waiter.
      try {
        responder.respond(WAKE_POLL_RELEASE_STATUS)
      } catch {
        // The nested waiter already hung up.
      }
      return
    }
    // Why: Claude starts a fresh waiter on every Stop/UPS without reaping the old one; keep only the newest.
    this.answer(paneKey, WAKE_POLL_RELEASE_STATUS)
    this.registeredSessionByPaneKey.set(paneKey, sessionId ?? '')
    const poll: OpenPoll = {
      responder,
      answered: false,
      timer: this.setTimer(() => {
        if (this.openByPaneKey.get(paneKey) === poll) {
          this.answer(paneKey, WAKE_POLL_REPOLL_STATUS)
        }
      }, this.windowMs)
    }
    this.openByPaneKey.set(paneKey, poll)
    responder.onClose(() => {
      if (this.openByPaneKey.get(paneKey) === poll && !poll.answered) {
        this.clearTimer(poll.timer)
        this.openByPaneKey.delete(paneKey)
      }
    })
    this.onPollOpened?.(paneKey)
  }

  hasOpenPoll(paneKey: string): boolean {
    return this.openByPaneKey.has(paneKey)
  }

  /** Answer the pane's open poll with a banner. False when no waiter is listening. */
  deliver(paneKey: string, banner: string): boolean {
    return this.answer(paneKey, WAKE_POLL_DELIVER_STATUS, banner)
  }

  isRegistered(paneKey: string): boolean {
    return this.registeredSessionByPaneKey.has(paneKey)
  }

  /** The Claude session whose waiter registered this pane; null when none did (or it gave no id). */
  registeredSession(paneKey: string): string | null {
    return this.registeredSessionByPaneKey.get(paneKey) || null
  }

  /** A hook from a different session means the pane now runs a session that never polled. */
  observeSession(paneKey: string, sessionId: string | null): void {
    const registered = this.registeredSessionByPaneKey.get(paneKey)
    if (registered === undefined || !sessionId || !registered || registered === sessionId) {
      return
    }
    if (this.isNestedSession(paneKey, sessionId)) {
      return
    }
    this.registeredSessionByPaneKey.delete(paneKey)
    this.answer(paneKey, WAKE_POLL_RELEASE_STATUS)
  }

  /**
   * Another session posting while the registered session's waiter still polls is a
   * nested session (a `claude -p` the main session runs), not a replacement: an
   * exiting claude signals its waiter, so a replaced session has no open poll.
   */
  private isNestedSession(paneKey: string, sessionId: string | null): boolean {
    const registered = this.registeredSessionByPaneKey.get(paneKey)
    return Boolean(
      sessionId && registered && registered !== sessionId && this.openByPaneKey.has(paneKey)
    )
  }

  forgetPane(paneKey: string): void {
    this.registeredSessionByPaneKey.delete(paneKey)
    this.answer(paneKey, WAKE_POLL_RELEASE_STATUS)
  }

  /** Shutdown: tell waiters to re-attach, so an idle session keeps its waiter across an Orca restart. */
  closeAll(): void {
    // Why: answer() deletes the current entry, which Map iteration tolerates.
    for (const paneKey of this.openByPaneKey.keys()) {
      this.answer(paneKey, WAKE_POLL_RECONNECT_STATUS)
    }
    this.registeredSessionByPaneKey.clear()
  }

  private answer(paneKey: string, status: number, body?: string): boolean {
    const poll = this.openByPaneKey.get(paneKey)
    if (!poll) {
      return false
    }
    this.openByPaneKey.delete(paneKey)
    this.clearTimer(poll.timer)
    poll.answered = true
    try {
      poll.responder.respond(status, body)
      return true
    } catch {
      return false
    }
  }
}
