import { startSpan } from '../observability/tracer'
import { summarizeRecentSubprocessSpawns } from './main-thread-churn-probe'

// Why: a stall is under-measured by at most one tick, so 100ms keeps "over 1s" honest at ten trivial wakeups a second.
const TICK_MS = 100
const STALL_THRESHOLD_MS = 1_000
// Why: the spawn burst behind a stall can end a few loop turns before the turn that hangs.
const SPAWN_LOOKBACK_MS = 5_000
// Why: after a wake the late timer can fire before Electron delivers suspend/resume, so wait for them before believing a stall.
const POWER_EVENT_GRACE_MS = 5_000
const RECORD_WINDOW_MS = 10 * 60_000
const MAX_RECORDS_PER_WINDOW = 10

type PowerEventSource = {
  on(event: 'suspend' | 'resume', listener: () => void): unknown
  off(event: 'suspend' | 'resume', listener: () => void): unknown
}

/**
 * Always-on record of main-thread stalls over 1s: a `main_thread.stall` span in
 * `main.trace.ndjson` with when it began, how long it lasted, and which kinds of
 * subprocess were being started. Command kinds only, never arguments.
 */
export function startMainThreadStallRecorder(options: {
  powerEvents: PowerEventSource
}): () => void {
  let lastTickAt = performance.now()
  let lastCpu = process.cpuUsage()
  let suspended = false
  let suppressed = 0
  let recordedAt: number[] = []
  const pending = new Set<ReturnType<typeof setTimeout>>()

  const discardPending = (): void => {
    for (const timer of pending) {
      clearTimeout(timer)
    }
    pending.clear()
  }
  const onSuspend = (): void => {
    suspended = true
    discardPending()
  }
  const onResume = (): void => {
    suspended = false
    discardPending()
    lastTickAt = performance.now()
  }

  const record = (stall: { startMs: number; endMs: number }, detail: object): void => {
    const now = performance.now()
    recordedAt = recordedAt.filter((at) => now - at < RECORD_WINDOW_MS)
    if (recordedAt.length >= MAX_RECORDS_PER_WINDOW) {
      suppressed++
      return
    }
    recordedAt.push(now)
    startSpan('main_thread.stall', {
      measured: stall,
      attributes: { kind: 'main_thread', ...detail, 'stall.suppressed_before': suppressed }
    }).end()
    suppressed = 0
  }

  const timer = setInterval(() => {
    const now = performance.now()
    const lateMs = now - lastTickAt - TICK_MS
    const cpu = process.cpuUsage()
    const cpuMs = (cpu.user + cpu.system - lastCpu.user - lastCpu.system) / 1000
    lastTickAt = now
    lastCpu = cpu
    if (suspended || lateMs < STALL_THRESHOLD_MS) {
      return
    }
    const endMs = Date.now()
    const stall = { startMs: endMs - lateMs, endMs }
    const detail = {
      // Process-wide: near zero means it was waiting (disk, antivirus, throttling), not computing.
      'stall.cpu_ms': Math.round(cpuMs),
      'stall.recent_subprocesses': summarizeRecentSubprocessSpawns(now - lateMs - SPAWN_LOOKBACK_MS)
    }
    const confirm = setTimeout(() => {
      pending.delete(confirm)
      record(stall, detail)
    }, POWER_EVENT_GRACE_MS)
    confirm.unref?.()
    pending.add(confirm)
  }, TICK_MS)
  timer.unref?.()
  options.powerEvents.on('suspend', onSuspend)
  options.powerEvents.on('resume', onResume)

  return () => {
    clearInterval(timer)
    discardPending()
    options.powerEvents.off('suspend', onSuspend)
    options.powerEvents.off('resume', onResume)
  }
}
