import { describe, expect, it, vi } from 'vitest'
import {
  resolveClaudeSessionLink,
  sessionLinkFingerprint,
  type ClaudeSessionFile,
  type ClaudeSessionLinkSource
} from '../../shared/claude-session-link'
import { makePaneKey } from '../../shared/stable-pane-id'
import { startClaudeSessionsWatch, type ClaudeSessionsWatchDeps } from './claude-sessions-watch'
import { createHookPaneAttributionResolver } from './hook-pane-attribution'

// The 2026-11-17 assistant session: daemon pid 63296, handed over by screen pid 45460.
const ASSISTANT_PANE = makePaneKey('tab-assistant', '11111111-1111-4111-8111-111111111111')
const OPENAPI_PANE = makePaneKey('tab-openapi', '22222222-2222-4222-8222-222222222222')
const SCREEN: ClaudeSessionFile = {
  pid: 45460,
  sessionId: '5328cc9a',
  kind: 'interactive',
  jobId: null,
  parkedJobId: '0a0b0c0d',
  procStart: null
}
const HOSTED: ClaudeSessionFile = {
  pid: 63296,
  sessionId: '0a0b0c0d-3e13',
  kind: 'bg',
  jobId: '0a0b0c0d',
  parkedJobId: null,
  procStart: null
}

/** A fake ~/.claude: counts session-folder reads and `ps` calls (alive check + env read). */
function countingSource(initial: ClaudeSessionFile[]) {
  const counts = { listSessionFiles: 0, ps: 0 }
  let files = initial
  const source: ClaudeSessionLinkSource = {
    listSessionFiles: async () => {
      counts.listSessionFiles += 1
      return files
    },
    readContinuedIn: async () => null,
    isProcessAlive: async (pid) => {
      counts.ps += 1
      return files.some((file) => file.pid === pid)
    },
    readProcessOrcaEnv: async (pid) => {
      counts.ps += 1
      return pid === 45460
        ? { ORCA_PANE_KEY: ASSISTANT_PANE, ORCA_WORKTREE_ID: 'folder:assistant' }
        : null
    }
  }
  return { source, counts, setFiles: (next: ClaudeSessionFile[]) => (files = next) }
}

/** The watch with a hand-fired folder event and hand-run debounce timer. */
function manualWatch(fingerprint: () => string) {
  let onChange: () => void = () => {}
  let pending: (() => void) | null = null
  const deps: ClaudeSessionsWatchDeps = {
    watch: (change) => {
      onChange = change
      return { close: () => {} }
    },
    fingerprint: async () => fingerprint(),
    setTimer: (callback) => {
      pending = callback
      return {}
    },
    clearTimer: () => {
      pending = null
    }
  }
  const watch = startClaudeSessionsWatch(deps)
  return {
    watch,
    folderEvent: () => onChange(),
    settle: async () => {
      const run = pending
      pending = null
      run?.()
      await new Promise((resolve) => setImmediate(resolve))
    }
  }
}

function harness(files: ClaudeSessionFile[] = [SCREEN, HOSTED]) {
  let clock = 0
  const fake = countingSource(files)
  let current = files
  const folder = manualWatch(() => sessionLinkFingerprint(current))
  const resolveSessionLink = vi.fn((sessionId: string) =>
    resolveClaudeSessionLink(fake.source, { sessionId })
  )
  const resolver = createHookPaneAttributionResolver(
    {
      listLocalWorkspaces: async () => [],
      listAgentPaneKeys: async () => [],
      resolveSessionLink,
      sessionLinkGeneration: folder.watch
    },
    () => clock
  )
  const hook = () =>
    resolver({
      source: 'claude',
      paneKey: OPENAPI_PANE,
      worktreeId: 'folder:openapi',
      cwd: '/vault',
      sessionId: HOSTED.sessionId
    })
  return {
    hook,
    resolveSessionLink,
    counts: fake.counts,
    advance: (ms: number) => (clock += ms),
    /** Rewrites the folder: the files change, then a burst of events arrives and settles. */
    changeFolder: async (next: ClaudeSessionFile[], events = 1) => {
      current = next
      fake.setFiles(next)
      for (let i = 0; i < events; i += 1) {
        folder.folderEvent()
      }
      await folder.settle()
    },
    ready: () => new Promise((resolve) => setImmediate(resolve))
  }
}

describe('session link cache invalidated by the sessions folder', () => {
  it('re-resolves on the next hook after the folder changes, once per burst', async () => {
    const h = harness()
    await h.ready()
    await expect(h.hook()).resolves.toMatchObject({ kind: 'reattribute', paneKey: ASSISTANT_PANE })
    await h.hook()
    expect(h.resolveSessionLink).toHaveBeenCalledTimes(1)

    // The screen-side claude exits and Claude Code deletes its session file.
    await h.changeFolder([HOSTED], 6)
    await expect(h.hook()).resolves.not.toMatchObject({ paneKey: ASSISTANT_PANE })
    await h.hook()
    expect(h.resolveSessionLink).toHaveBeenCalledTimes(2)
  })
})

describe('session link cache lifetime', () => {
  it('keeps a link for ten minutes of hooks while the folder is unchanged', async () => {
    const h = harness()
    await h.ready()
    for (let second = 0; second < 599; second += 1) {
      await h.hook()
      h.advance(1000)
    }
    expect(h.resolveSessionLink).toHaveBeenCalledTimes(1)
  })

  it('re-resolves after the ten-minute safety cap even without a folder change', async () => {
    const h = harness()
    await h.ready()
    await h.hook()
    h.advance(10 * 60_000 + 1)
    await h.hook()
    expect(h.resolveSessionLink).toHaveBeenCalledTimes(2)
  })

  it('falls back to a five-second cache when the folder cannot be watched', async () => {
    let clock = 0
    const resolveSessionLink = vi.fn(async () =>
      resolveClaudeSessionLink(countingSource([SCREEN, HOSTED]).source, {
        sessionId: HOSTED.sessionId
      })
    )
    const resolver = createHookPaneAttributionResolver(
      {
        listLocalWorkspaces: async () => [],
        listAgentPaneKeys: async () => [],
        resolveSessionLink,
        sessionLinkGeneration: { current: () => null }
      },
      () => clock
    )
    const args = {
      source: 'claude',
      paneKey: OPENAPI_PANE,
      worktreeId: 'folder:openapi',
      cwd: '/vault',
      sessionId: HOSTED.sessionId
    }
    await resolver(args)
    clock = 4_000
    await resolver(args)
    clock = 6_000
    await resolver(args)
    expect(resolveSessionLink).toHaveBeenCalledTimes(2)
  })
})

describe('cached link failures', () => {
  it('re-resolves a hook that beat its session file once the file appears', async () => {
    // The daemon process ran ~4.8s before writing its session file (63296: procStart 07:13:47, file 07:13:51.76).
    const h = harness([SCREEN])
    await h.ready()
    await expect(h.hook()).resolves.not.toMatchObject({ kind: 'reattribute' })
    h.advance(60_000)
    await h.hook()
    expect(h.resolveSessionLink).toHaveBeenCalledTimes(1)
    await h.changeFolder([SCREEN, HOSTED])
    await expect(h.hook()).resolves.toMatchObject({ kind: 'reattribute', paneKey: ASSISTANT_PANE })
    expect(h.resolveSessionLink).toHaveBeenCalledTimes(2)
  })

  it('keeps a no-handoff failure until the folder changes', async () => {
    const h = harness([HOSTED])
    await h.ready()
    await h.hook()
    h.advance(5 * 60_000)
    await h.hook()
    expect(h.resolveSessionLink).toHaveBeenCalledTimes(1)
    await h.changeFolder([SCREEN, HOSTED])
    await expect(h.hook()).resolves.toMatchObject({ paneKey: ASSISTANT_PANE })
  })

  it('retries ps-dependent failures after five seconds even while watched', async () => {
    let psFails = true
    let clock = 0
    const source = countingSource([SCREEN, HOSTED]).source
    const flakyPs: ClaudeSessionLinkSource = {
      ...source,
      isProcessAlive: async (pid, procStart) => !psFails && source.isProcessAlive(pid, procStart)
    }
    const folder = manualWatch(() => 'unchanged')
    await new Promise((resolve) => setImmediate(resolve))
    const resolveSessionLink = vi.fn((sessionId: string) =>
      resolveClaudeSessionLink(flakyPs, { sessionId })
    )
    const resolver = createHookPaneAttributionResolver(
      {
        listLocalWorkspaces: async () => [],
        listAgentPaneKeys: async () => [],
        resolveSessionLink,
        sessionLinkGeneration: folder.watch
      },
      () => clock
    )
    const args = {
      source: 'claude',
      paneKey: OPENAPI_PANE,
      worktreeId: 'folder:openapi',
      cwd: '/vault',
      sessionId: HOSTED.sessionId
    }
    await resolver(args)
    clock = 3_000
    await resolver(args)
    expect(resolveSessionLink).toHaveBeenCalledTimes(1)
    psFails = false
    clock = 6_000
    await expect(resolver(args)).resolves.toMatchObject({ paneKey: ASSISTANT_PANE })
    clock = 6 * 60_000
    await resolver(args)
    expect(resolveSessionLink).toHaveBeenCalledTimes(2)
  })
})
