import { afterEach, describe, expect, it, vi } from 'vitest'
import { installDevPerfBufferTrim, trimPerformanceBuffer } from './dev-perf-buffer-trim'

describe('dev perf buffer trim', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('clears measures and marks', () => {
    const perf = { clearMeasures: vi.fn(), clearMarks: vi.fn() }
    trimPerformanceBuffer(perf)
    expect(perf.clearMeasures).toHaveBeenCalledOnce()
    expect(perf.clearMarks).toHaveBeenCalledOnce()
  })

  it('does nothing when disabled', () => {
    expect(installDevPerfBufferTrim(false)).toBeNull()
  })

  it('actually drops accumulated measures on an interval', () => {
    vi.useFakeTimers()
    const clearMeasures = vi.spyOn(performance, 'clearMeasures')
    const clearMarks = vi.spyOn(performance, 'clearMarks')
    const stop = installDevPerfBufferTrim(true, 1000)
    expect(stop).not.toBeNull()
    vi.advanceTimersByTime(3000)
    expect(clearMeasures).toHaveBeenCalledTimes(3)
    expect(clearMarks).toHaveBeenCalledTimes(3)
    stop?.()
    vi.advanceTimersByTime(3000)
    expect(clearMeasures).toHaveBeenCalledTimes(3)
  })
})
