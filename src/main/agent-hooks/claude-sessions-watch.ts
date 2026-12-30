import { watch as fsWatch } from 'node:fs'
import { access } from 'node:fs/promises'
import { join } from 'node:path'
import {
  sessionLinkFingerprint,
  type ClaudeSessionLinkSource
} from '../../shared/claude-session-link'
import { claudeConfigDir } from '../../shared/claude-session-link-source'

/**
 * A generation number that changes whenever the link-relevant contents of
 * `<config>/sessions` change. Null while the folder is not being watched, so
 * callers fall back to a short cache TTL.
 */
export type SessionLinkGeneration = { current: () => number | null }

export type ClaudeSessionsWatch = SessionLinkGeneration & { close: () => void }

type TimerHandle = { unref?: () => void }

/** Swappable so tests drive folder events and timers by hand. */
export type ClaudeSessionsWatchDeps = {
  /** Starts watching; throws when the folder cannot be watched (e.g. it does not exist yet). */
  watch: (onChange: () => void, onError: () => void) => { close: () => void }
  /** Reads session files only (never `ps`) and digests the link fields; throws on read errors. */
  fingerprint: () => Promise<string>
  setTimer: (callback: () => void, ms: number) => TimerHandle
  clearTimer: (handle: TimerHandle) => void
}

// Why: Claude Code writes a session file in a few steps; one settle window collapses a burst into one re-read.
const DEBOUNCE_MS = 100
// Why: the folder may not exist until the first Claude session starts; check again periodically.
const RETRY_MS = 30_000

export function startClaudeSessionsWatch(
  deps: ClaudeSessionsWatchDeps,
  options: { debounceMs?: number; retryMs?: number } = {}
): ClaudeSessionsWatch {
  const debounceMs = options.debounceMs ?? DEBOUNCE_MS
  const retryMs = options.retryMs ?? RETRY_MS
  let generation: number | null = null
  let watcher: { close: () => void } | null = null
  let lastFingerprint: string | null = null
  let debounce: TimerHandle | null = null
  let retry: TimerHandle | null = null
  let pendingChange = false
  let reading = false
  let closed = false

  const unref = (handle: TimerHandle): TimerHandle => {
    handle.unref?.()
    return handle
  }

  const refreshFingerprint = async (): Promise<void> => {
    if (reading) {
      pendingChange = true
      return
    }
    reading = true
    pendingChange = false
    let next: string
    try {
      next = await deps.fingerprint()
    } catch {
      reading = false
      // Why: an unreadable or deleted folder cannot be trusted to report changes; fall back and re-watch later.
      if (!closed && generation !== null) {
        stopWatching()
        scheduleRetry()
      }
      return
    }
    reading = false
    if (closed || generation === null) {
      return
    }
    if (lastFingerprint !== null && next !== lastFingerprint) {
      generation += 1
    }
    lastFingerprint = next
    if (pendingChange) {
      scheduleRefresh()
    }
  }

  const scheduleRefresh = (): void => {
    if (debounce) {
      deps.clearTimer(debounce)
    }
    debounce = unref(
      deps.setTimer(() => {
        debounce = null
        void refreshFingerprint()
      }, debounceMs)
    )
  }

  const stopWatching = (): void => {
    watcher?.close()
    watcher = null
    generation = null
    lastFingerprint = null
    if (debounce) {
      deps.clearTimer(debounce)
      debounce = null
    }
  }

  const start = (): void => {
    retry = null
    if (closed) {
      return
    }
    try {
      watcher = deps.watch(scheduleRefresh, () => {
        stopWatching()
        scheduleRetry()
      })
    } catch {
      scheduleRetry()
      return
    }
    // Why: start a new generation series so links cached in short-TTL mode are not mistaken for watched ones.
    generation = 1
    void refreshFingerprint()
  }

  const scheduleRetry = (): void => {
    if (!closed && !retry) {
      retry = unref(deps.setTimer(start, retryMs))
    }
  }

  start()
  return {
    current: () => generation,
    close: () => {
      closed = true
      stopWatching()
      if (retry) {
        deps.clearTimer(retry)
        retry = null
      }
    }
  }
}

/** Watches the real `<config>/sessions` folder, reading files through the given link source. */
export function startRealClaudeSessionsWatch(
  source: ClaudeSessionLinkSource,
  sessionsDir: string = join(claudeConfigDir(), 'sessions')
): ClaudeSessionsWatch {
  return startClaudeSessionsWatch({
    watch: (onChange, onError) => {
      const watcher = fsWatch(sessionsDir, { persistent: false }, onChange)
      watcher.on('error', onError)
      return { close: () => watcher.close() }
    },
    fingerprint: async () => {
      // Why: listSessionFiles reads a missing folder as empty; a deleted folder must stop the watch instead.
      await access(sessionsDir)
      return sessionLinkFingerprint(await source.listSessionFiles())
    },
    setTimer: (callback, ms) => setTimeout(callback, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
  })
}
