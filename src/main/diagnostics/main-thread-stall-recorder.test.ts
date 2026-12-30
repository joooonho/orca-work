import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { _resetTracerForTests, setActiveSink } from '../observability/tracer'
import {
  MAIN_THREAD_DIAGNOSTICS_ENV,
  _resetRecentSubprocessSpawnsForTests,
  recordSubprocessSpawn
} from './main-thread-churn-probe'
import { startMainThreadStallRecorder } from './main-thread-stall-recorder'

const START = Date.UTC(2026, 11, 23, 9, 0, 0)

type StallRecord = {
  name: string
  startTimeUnixNano: string
  durationMs: number
  attributes: Record<string, unknown>
}

let records: StallRecord[]
let powerEvents: EventEmitter
let stop: () => void

/** Move the clocks without running timers, which is what a blocked main thread looks like. */
function block(ms: number): void {
  vi.setSystemTime(Date.now() + ms)
}

beforeEach(() => {
  vi.stubEnv(MAIN_THREAD_DIAGNOSTICS_ENV, '')
  vi.useFakeTimers({
    now: START,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date']
  })
  vi.spyOn(performance, 'now').mockImplementation(() => Date.now() - START)
  records = []
  setActiveSink({
    push: (record) => records.push(record as StallRecord),
    flush: () => {},
    close: () => {}
  })
  _resetRecentSubprocessSpawnsForTests()
  powerEvents = new EventEmitter()
  stop = startMainThreadStallRecorder({ powerEvents })
})

afterEach(() => {
  stop()
  _resetTracerForTests()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('startMainThreadStallRecorder', () => {
  it('records start, duration and recent subprocess kinds without arguments', async () => {
    await vi.advanceTimersByTimeAsync(1_000)
    for (let i = 0; i < 30; i++) {
      recordSubprocessSpawn('git', ['-C', '/secret/path', 'worktree', 'list'], 20)
    }
    recordSubprocessSpawn('gh', ['--repo', 'owner/private', 'pr', 'view'], 5)
    block(3_000)
    await vi.advanceTimersByTimeAsync(6_000)

    expect(records).toHaveLength(1)
    const [stall] = records
    expect(stall.name).toBe('main_thread.stall')
    expect(stall.durationMs).toBeGreaterThanOrEqual(2_900)
    expect(stall.durationMs).toBeLessThanOrEqual(3_000)
    const startedAt = Number(BigInt(stall.startTimeUnixNano) / 1_000_000n) - START
    expect(startedAt).toBeGreaterThanOrEqual(1_000)
    expect(startedAt).toBeLessThanOrEqual(1_100)
    expect(stall.attributes['stall.recent_subprocesses']).toEqual({
      'git worktree': { count: 30, blockMs: 600 },
      'gh pr': { count: 1, blockMs: 5 }
    })
    expect(JSON.stringify(stall)).not.toMatch(/secret|private/)
  })

  it('ignores short delays', async () => {
    for (let i = 0; i < 20; i++) {
      block(900)
      await vi.advanceTimersByTimeAsync(200)
    }
    await vi.advanceTimersByTimeAsync(6_000)
    expect(records).toEqual([])
  })

  it('ignores sleep announced before the machine stops', async () => {
    powerEvents.emit('suspend')
    block(3_600_000)
    await vi.advanceTimersByTimeAsync(200)
    powerEvents.emit('resume')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(records).toEqual([])
  })

  it('ignores sleep whose resume event arrives after the late timer', async () => {
    block(3_600_000)
    await vi.advanceTimersByTimeAsync(500)
    powerEvents.emit('resume')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(records).toEqual([])
  })

  it('still records stalls after a resume', async () => {
    powerEvents.emit('suspend')
    powerEvents.emit('resume')
    await vi.advanceTimersByTimeAsync(1_000)
    block(2_000)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(records).toHaveLength(1)
  })

  it('caps records per window and reports how many were dropped', async () => {
    for (let i = 0; i < 15; i++) {
      block(1_500)
      await vi.advanceTimersByTimeAsync(200)
    }
    await vi.advanceTimersByTimeAsync(6_000)
    expect(records).toHaveLength(10)

    await vi.advanceTimersByTimeAsync(600_000)
    block(1_500)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(records).toHaveLength(11)
    expect(records[10].attributes['stall.suppressed_before']).toBe(5)
  })

  it('stops recording and removes its power listeners', async () => {
    stop()
    block(5_000)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(records).toEqual([])
    expect(powerEvents.listenerCount('suspend') + powerEvents.listenerCount('resume')).toBe(0)
  })
})
