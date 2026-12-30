import type { OrchestrationHeldMessagesPayload } from '../../shared/orchestration-held-messages'

const REFRESH_INTERVAL_MS = 5_000

type HeldMessagesTrackerDeps = {
  /** Messages still waiting for an agent in the handle's pane (0 once delivered or re-hibernated). */
  countHeld: (handle: string) => number
  paneKeyForHandle: (handle: string) => string | null
  publish: (payload: OrchestrationHeldMessagesPayload) => void
  refreshIntervalMs?: number
}

/**
 * Tells the renderer which panes hold mail after a resume that never started (52·53) or
 * after hook/wake delivery gave up on it (59), and
 * retracts the notice once a relaunched agent takes it. Polls only while something is held,
 * because delivery can complete through several paths (waiter hook, idle title, terminal).
 */
export class OrchestrationHeldMessagesTracker {
  private readonly heldByHandle = new Map<
    string,
    { paneKey: string; count: number; resumeFailed: boolean }
  >()
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(private readonly deps: HeldMessagesTrackerDeps) {}

  trackUnconfirmedResume(handle: string, count: number): void {
    this.track(handle, count, true)
  }

  /** Messages automatic delivery gave up on after its retries (59 §3.1); they leave once `check` reads them. */
  trackDeliveryCapped(handle: string, count: number): void {
    this.track(handle, count, this.heldByHandle.get(handle)?.resumeFailed ?? false)
  }

  refresh(): void {
    for (const [handle, held] of this.heldByHandle) {
      const count = this.deps.countHeld(handle)
      if (count === held.count) {
        continue
      }
      if (count <= 0) {
        this.heldByHandle.delete(handle)
        this.deps.publish({ paneKey: held.paneKey, heldMessageCount: 0, resumeFailed: false })
        continue
      }
      held.count = count
      this.deps.publish({
        paneKey: held.paneKey,
        heldMessageCount: count,
        resumeFailed: held.resumeFailed
      })
    }
    if (this.heldByHandle.size === 0) {
      this.stopTimer()
    }
  }

  dispose(): void {
    this.heldByHandle.clear()
    this.stopTimer()
  }

  private track(handle: string, count: number, resumeFailed: boolean): void {
    const paneKey = this.deps.paneKeyForHandle(handle)
    if (!paneKey || count <= 0) {
      return
    }
    this.heldByHandle.set(handle, { paneKey, count, resumeFailed })
    this.deps.publish({ paneKey, heldMessageCount: count, resumeFailed })
    this.ensureTimer()
  }

  private ensureTimer(): void {
    if (this.timer) {
      return
    }
    this.timer = setInterval(
      () => this.refresh(),
      this.deps.refreshIntervalMs ?? REFRESH_INTERVAL_MS
    )
    // Why: a held notice must never keep the app process alive on quit.
    this.timer.unref?.()
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}
