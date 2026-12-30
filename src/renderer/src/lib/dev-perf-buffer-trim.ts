// Why: in dev builds React's "Components ⚛" performance track calls
// performance.measure for every component render. The entries are never
// cleared, so the renderer's performance buffer grows forever (~1.1KB native
// memory each; 1.8M entries were observed in a 2.6GB renderer). Nothing in the
// app reads these entries, so periodically dropping them is safe.
export const DEV_PERF_BUFFER_TRIM_INTERVAL_MS = 30_000

type PerfLike = Pick<Performance, 'clearMeasures' | 'clearMarks'>

export function trimPerformanceBuffer(perf: PerfLike | undefined = globalThis.performance): void {
  try {
    perf?.clearMeasures?.()
    perf?.clearMarks?.()
  } catch {
    // Best-effort only.
  }
}

export function installDevPerfBufferTrim(
  enabled: boolean,
  intervalMs: number = DEV_PERF_BUFFER_TRIM_INTERVAL_MS
): (() => void) | null {
  if (!enabled) {
    return null
  }
  const handle = setInterval(() => trimPerformanceBuffer(), intervalMs)
  return () => clearInterval(handle)
}
