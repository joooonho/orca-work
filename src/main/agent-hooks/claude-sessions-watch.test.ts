import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRealClaudeSessionLinkSource } from '../../shared/claude-session-link-source'
import {
  startClaudeSessionsWatch,
  startRealClaudeSessionsWatch,
  type ClaudeSessionsWatchDeps
} from './claude-sessions-watch'

/** Fake folder watch and timers: tests fire folder events and run timers by hand. */
function fakeWatch(options: { failStarts?: number } = {}) {
  let failStarts = options.failStarts ?? 0
  let fingerprint = 'v1'
  const timers = new Map<number, { callback: () => void; ms: number }>()
  let nextTimer = 1
  const state = {
    onChange: null as (() => void) | null,
    onError: null as (() => void) | null,
    starts: 0,
    closes: 0,
    fingerprintReads: 0,
    failReads: false
  }
  const deps: ClaudeSessionsWatchDeps = {
    watch: (onChange, onError) => {
      state.starts += 1
      if (failStarts > 0) {
        failStarts -= 1
        throw new Error('ENOENT')
      }
      state.onChange = onChange
      state.onError = onError
      return { close: () => (state.closes += 1) }
    },
    fingerprint: async () => {
      state.fingerprintReads += 1
      if (state.failReads) {
        throw new Error('ENOENT')
      }
      return fingerprint
    },
    setTimer: (callback, ms) => {
      const id = nextTimer++
      timers.set(id, { callback, ms })
      return { id } as never
    },
    clearTimer: (handle) => {
      timers.delete((handle as unknown as { id: number }).id)
    }
  }
  const runTimers = async (ms: number): Promise<void> => {
    for (const [id, timer] of timers) {
      if (timer.ms === ms) {
        timers.delete(id)
        timer.callback()
      }
    }
    await new Promise((resolve) => setImmediate(resolve))
  }
  return {
    deps,
    state,
    runTimers,
    setFingerprint: (value: string) => (fingerprint = value),
    pendingTimers: () => [...timers.values()].map((timer) => timer.ms)
  }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

describe('startClaudeSessionsWatch', () => {
  it('bumps the generation once per burst, and only when link fields changed', async () => {
    const fake = fakeWatch()
    const watch = startClaudeSessionsWatch(fake.deps, { debounceMs: 100 })
    await settle()
    expect(watch.current()).toBe(1)

    // busy/idle rewrites: events arrive but the link fingerprint is unchanged.
    for (let i = 0; i < 5; i += 1) {
      fake.state.onChange?.()
    }
    await fake.runTimers(100)
    expect(watch.current()).toBe(1)

    // A screen-side session file disappears: five events, one re-read, one bump.
    fake.setFingerprint('v2')
    for (let i = 0; i < 5; i += 1) {
      fake.state.onChange?.()
    }
    expect(fake.pendingTimers()).toEqual([100])
    await fake.runTimers(100)
    expect(watch.current()).toBe(2)
    expect(fake.state.fingerprintReads).toBe(3)
  })

  it('reports no generation and retries when the folder cannot be watched yet', async () => {
    const fake = fakeWatch({ failStarts: 1 })
    const watch = startClaudeSessionsWatch(fake.deps, { retryMs: 30_000 })
    expect(watch.current()).toBeNull()
    expect(fake.pendingTimers()).toEqual([30_000])
    // The folder appears later.
    await fake.runTimers(30_000)
    expect(fake.state.starts).toBe(2)
    expect(watch.current()).toBe(1)
  })

  it('falls back and re-watches after a watch error or an unreadable folder', async () => {
    const fake = fakeWatch()
    const watch = startClaudeSessionsWatch(fake.deps, { debounceMs: 100, retryMs: 30_000 })
    await settle()
    fake.state.onError?.()
    expect(watch.current()).toBeNull()
    expect(fake.state.closes).toBe(1)
    await fake.runTimers(30_000)
    expect(watch.current()).toBe(1)

    fake.state.failReads = true
    fake.state.onChange?.()
    await fake.runTimers(100)
    expect(watch.current()).toBeNull()
    expect(fake.pendingTimers()).toEqual([30_000])
  })

  it('closes the watch and stops retrying', async () => {
    const fake = fakeWatch({ failStarts: 1 })
    const watch = startClaudeSessionsWatch(fake.deps)
    watch.close()
    expect(fake.pendingTimers()).toEqual([])
    expect(watch.current()).toBeNull()
  })
})

describe.skipIf(process.platform === 'win32')('startRealClaudeSessionsWatch', () => {
  let dir: string | null = null
  afterEach(() => {
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
    }
    dir = null
  })

  it('bumps on a new session file but not on a status-only rewrite', async () => {
    dir = mkdtempSync(join(tmpdir(), 'claude-sessions-watch-'))
    const sessions = join(dir, 'sessions')
    mkdirSync(sessions)
    const file = join(sessions, '45460.json')
    writeFileSync(file, '{"pid":45460,"sessionId":"a","kind":"interactive","status":"idle"}')
    const watch = startRealClaudeSessionsWatch(createRealClaudeSessionLinkSource(dir), sessions)
    try {
      await vi.waitFor(() => expect(watch.current()).toBe(1))
      writeFileSync(file, '{"pid":45460,"sessionId":"a","kind":"interactive","status":"busy"}')
      await new Promise((resolve) => setTimeout(resolve, 400))
      expect(watch.current()).toBe(1)
      writeFileSync(
        join(sessions, '63296.json'),
        '{"pid":63296,"sessionId":"b","kind":"bg","jobId":"b"}'
      )
      await vi.waitFor(() => expect(watch.current()).toBe(2), { timeout: 3000 })
    } finally {
      watch.close()
    }
  })
})
