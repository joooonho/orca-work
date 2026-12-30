import { describe, expect, it } from 'vitest'
import {
  resolveClaudeSessionLink,
  sessionLinkFingerprint,
  type ClaudeSessionFile,
  type ClaudeSessionLinkSource
} from '../../shared/claude-session-link'
import { makePaneKey } from '../../shared/stable-pane-id'
import { startClaudeSessionsWatch } from './claude-sessions-watch'
import { createHookPaneAttributionResolver } from './hook-pane-attribution'

const SESSIONS = 10
const HOOKS_PER_SECOND = 5
const SECONDS = 60
// Why: Claude Code rewrites a session file on each busy/idle change; assume one such rewrite every 2s.
const STATUS_REWRITE_EVERY_MS = 2_000

const files: ClaudeSessionFile[] = Array.from({ length: SESSIONS }, (_, i) => [
  {
    pid: 1000 + i,
    sessionId: `screen-${i}`,
    kind: 'interactive',
    jobId: null,
    parkedJobId: `job-${i}`,
    procStart: null
  },
  {
    pid: 2000 + i,
    sessionId: `hosted-${i}`,
    kind: 'bg',
    jobId: `job-${i}`,
    parkedJobId: null,
    procStart: null
  }
]).flat()

async function simulate(watched: boolean) {
  const counts = { listSessionFiles: 0, ps: 0, generationBumps: 0 }
  const source: ClaudeSessionLinkSource = {
    listSessionFiles: async () => {
      counts.listSessionFiles += 1
      return files
    },
    readContinuedIn: async () => null,
    isProcessAlive: async () => {
      counts.ps += 1
      return true
    },
    readProcessOrcaEnv: async (pid) => {
      counts.ps += 1
      return {
        ORCA_PANE_KEY: makePaneKey(`tab-${pid}`, '11111111-1111-4111-8111-111111111111'),
        ORCA_WORKTREE_ID: `folder:${pid}`
      }
    }
  }
  let onFolderEvent: () => void = () => {}
  let debounced: (() => void) | null = null
  const watch = watched
    ? startClaudeSessionsWatch({
        watch: (onChange) => {
          onFolderEvent = onChange
          return { close: () => {} }
        },
        // The real watch fingerprints through the same listSessionFiles, so it is counted too.
        fingerprint: async () => sessionLinkFingerprint(await source.listSessionFiles()),
        setTimer: (callback) => {
          debounced = callback
          return {}
        },
        clearTimer: () => {
          debounced = null
        }
      })
    : null
  await new Promise((resolve) => setImmediate(resolve))
  let clock = 0
  const resolver = createHookPaneAttributionResolver(
    {
      listLocalWorkspaces: async () => [],
      listAgentPaneKeys: async () => [],
      resolveSessionLink: (sessionId) => resolveClaudeSessionLink(source, { sessionId }),
      isKnownPaneKey: async () => true,
      ...(watch ? { sessionLinkGeneration: watch } : {})
    },
    () => clock
  )
  const startGeneration = watch?.current()
  const stepMs = 1000 / (HOOKS_PER_SECOND * SESSIONS)
  let nextRewrite = STATUS_REWRITE_EVERY_MS
  for (let tick = 0; tick < HOOKS_PER_SECOND * SESSIONS * SECONDS; tick += 1) {
    clock = tick * stepMs
    if (watch && clock >= nextRewrite) {
      nextRewrite += STATUS_REWRITE_EVERY_MS
      onFolderEvent()
      onFolderEvent()
      // Why: assigned inside the fake timer callback, which TS cannot see from this loop.
      const run = debounced as (() => void) | null
      debounced = null
      run?.()
      await new Promise((resolve) => setImmediate(resolve))
    }
    await resolver({
      source: 'claude',
      paneKey: makePaneKey('tab-openapi', '22222222-2222-4222-8222-222222222222'),
      worktreeId: 'folder:openapi',
      cwd: '/vault',
      sessionId: `hosted-${tick % SESSIONS}`
    })
  }
  counts.generationBumps = watch ? (watch.current() ?? 0) - (startGeneration ?? 0) : 0
  return counts
}

describe('session link cost: 10 daemon sessions, 5 hooks/s each, 60s', () => {
  it('reads the sessions folder and calls ps far less once the folder is watched', async () => {
    const before = await simulate(false)
    const after = await simulate(true)
    // Before: every session re-resolves whenever its 5s cache expires (12 times a minute).
    expect(before).toEqual({ listSessionFiles: 120, ps: 240, generationBumps: 0 })
    // After: one resolve per session; 29 status-rewrite bursts cost one fingerprint read each and bump nothing.
    expect(after).toEqual({ listSessionFiles: 10 + 1 + 29, ps: 20, generationBumps: 0 })
  })
})
