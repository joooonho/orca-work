export type WorktreeScanRun<T> = {
  /** Resolves when the scan itself begins, so callers can time the scan and not the queue. */
  started: Promise<void>
  result: Promise<T>
  /** Move a queued background scan ahead because a caller now waits for it. */
  expedite: () => void
}

type QueuedScan = { background: boolean; start: () => void }

/** A run that never queues: a cached value, or a scan that needs no slot. */
export function startedWorktreeScan<T>(result: Promise<T>): WorktreeScanRun<T> {
  return { started: Promise.resolve(), result, expedite: () => {} }
}

/** Bounds how many scans start together. Scans a caller waits for go before background refreshes. */
export class WorktreeScanSlots {
  private active = 0
  private queue: QueuedScan[] = []

  constructor(
    private readonly limit: number,
    /** A scan running longer than this gives up its slot, so hung repos cannot block the rest. */
    private readonly maxHoldMs: number
  ) {}

  run<T>(scan: () => Promise<T>, options: { background: boolean }): WorktreeScanRun<T> {
    let markStarted = (): void => {}
    const started = new Promise<void>((resolve) => {
      markStarted = resolve
    })
    let queued: QueuedScan | null = null
    const result = new Promise<T>((resolve, reject) => {
      const start = (): void => {
        this.active += 1
        let released = false
        const release = (): void => {
          if (released) {
            return
          }
          released = true
          clearTimeout(holdTimer)
          this.active -= 1
          this.startNext()
        }
        const holdTimer = setTimeout(release, this.maxHoldMs)
        holdTimer.unref?.()
        markStarted()
        // Why: the async wrapper turns a synchronous throw into a rejection, so the slot is always returned.
        void (async () => scan())().then(resolve, reject).finally(release)
      }
      if (this.active < this.limit) {
        start()
      } else {
        queued = { background: options.background, start }
        this.queue.push(queued)
      }
    })
    return {
      started,
      result,
      expedite: () => {
        if (queued) {
          queued.background = false
        }
      }
    }
  }

  private startNext(): void {
    if (this.active >= this.limit || this.queue.length === 0) {
      return
    }
    const awaited = this.queue.findIndex((entry) => !entry.background)
    this.queue.splice(Math.max(awaited, 0), 1)[0].start()
  }
}
