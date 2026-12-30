import { afterEach, describe, expect, it, vi } from 'vitest'

const electronMocks = vi.hoisted(() => ({
  BrowserWindow: { fromId: vi.fn() },
  ipcMain: { on: vi.fn(), removeListener: vi.fn(), emit: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp'), isPackaged: false }
}))
vi.mock('electron', () => electronMocks)

import { getDefaultWorkspaceSession } from '../../shared/constants'
import { OrcaRuntimeService } from './orca-runtime'
import { SleepingTerminalHandles } from './sleeping-terminal-handles'

const WORKTREE_ID = 'repo-1::/tmp/worktree-a'
const TAB_ID = 'tab-1'
const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const PANE_KEY = `${TAB_ID}:${LEAF_ID}`
const WINDOW_ID = 1

function sync(
  runtime: OrcaRuntimeService,
  ptyId: string | null,
  sleeping: boolean,
  options: { includeLeaf?: boolean } = {}
): void {
  if (ptyId === null) {
    // Hibernation kills the PTY; its exit reaches main around the same graph sync.
    runtime.onPtyExit('pty-1', 0)
  }
  runtime.syncWindowGraph(WINDOW_ID, {
    tabs: [
      {
        tabId: TAB_ID,
        worktreeId: WORKTREE_ID,
        title: 'Claude',
        activeLeafId: LEAF_ID,
        layout: null
      }
    ],
    leaves:
      options.includeLeaf === false
        ? []
        : [{ tabId: TAB_ID, worktreeId: WORKTREE_ID, leafId: LEAF_ID, paneRuntimeId: 1, ptyId }],
    sleepingAgentPanes: sleeping ? [{ paneKey: PANE_KEY, worktreeId: WORKTREE_ID }] : []
  })
}

function createRuntime(resumeSleepingAgents = vi.fn()) {
  const writes: { ptyId: string; data: string }[] = []
  // Why: with a workspace session the renderer's graph is authoritative for terminal membership, as in the app.
  const runtime = new OrcaRuntimeService({
    getWorkspaceSession: () => getDefaultWorkspaceSession(),
    getAllWorktreeMeta: () => ({}),
    getRepos: () => [],
    getSettings: () => ({})
  } as never)
  runtime.setPtyController({
    write: (ptyId: string, data: string) => {
      writes.push({ ptyId, data })
      return true
    },
    kill: () => true
  } as never)
  runtime.setNotifier({ resumeSleepingAgents } as never)
  runtime.attachWindow(WINDOW_ID)
  electronMocks.BrowserWindow.fromId.mockReturnValue({ isDestroyed: () => false })
  return { runtime, writes, resumeSleepingAgents }
}

async function handleOf(runtime: OrcaRuntimeService): Promise<string> {
  const [terminal] = (await runtime.listTerminals()).terminals
  return terminal!.handle
}

afterEach(() => {
  electronMocks.BrowserWindow.fromId.mockReset()
  vi.useRealTimers()
})

describe('hibernated terminals keep their handle (35)', () => {
  it('keeps the handle of a sleeping pane, lists it as sleeping, and errors clearly on passive reads', async () => {
    const { runtime } = createRuntime()
    sync(runtime, 'pty-1', false)
    const handle = await handleOf(runtime)

    sync(runtime, null, true)

    const listed = (await runtime.listTerminals()).terminals
    expect(listed).toEqual([
      expect.objectContaining({ handle, sleeping: true, connected: false, ptyId: null })
    ])
    await expect(runtime.readTerminal(handle)).rejects.toMatchObject({
      code: 'terminal_sleeping',
      data: { handle, worktreeId: WORKTREE_ID }
    })
    expect(runtime.getTerminalPaneKey(handle)).toBe(PANE_KEY)
  })

  it('still lists the sleeper when its tab is unmounted and publishes no leaf', async () => {
    const { runtime } = createRuntime()
    sync(runtime, 'pty-1', false)
    const handle = await handleOf(runtime)

    sync(runtime, null, true, { includeLeaf: false })

    expect((await runtime.listTerminals()).terminals).toEqual([
      expect.objectContaining({ handle, sleeping: true, worktreeId: WORKTREE_ID })
    ])
  })

  it('does not keep the handle of a pane that exited without hibernating', async () => {
    const { runtime } = createRuntime()
    sync(runtime, 'pty-1', false)
    const handle = await handleOf(runtime)

    sync(runtime, null, false)

    await expect(runtime.readTerminal(handle)).rejects.toThrow('terminal_handle_stale')
  })

  it('wakes on send, re-binds the same handle, and writes only once the agent is idle', async () => {
    const { runtime, writes, resumeSleepingAgents } = createRuntime()
    sync(runtime, 'pty-1', false)
    const handle = await handleOf(runtime)
    sync(runtime, null, true)

    const send = runtime.sendTerminal(handle, { text: 'hello', enter: true })
    await vi.waitFor(() =>
      expect(resumeSleepingAgents).toHaveBeenCalledWith(WORKTREE_ID, { paneKey: PANE_KEY })
    )
    expect(writes).toEqual([])

    // The renderer resumes the agent in the same pane; its spawn pre-allocates the handle for the agent's env.
    expect(runtime.preAllocateHandleForPty('pty-2', PANE_KEY)).toBe(handle)
    sync(runtime, 'pty-2', false)
    expect(await handleOf(runtime)).toBe(handle)
    runtime.onPtyData('pty-2', '\x1b]0;Claude Code\x07', 10)
    runtime.onPtyData('pty-2', '\x1b]0;✳ Claude Code\x07', 11)

    await expect(send).resolves.toMatchObject({ handle, accepted: true })
    expect(writes.length).toBeGreaterThan(0)
    expect(writes.every((write) => write.ptyId === 'pty-2')).toBe(true)
  })

  it('gives a fresh handle to spawns in other panes', () => {
    const { runtime } = createRuntime()
    expect(runtime.createPreAllocatedTerminalHandle(PANE_KEY)).toMatch(/^term_/)
    expect(runtime.preAllocateHandleForPty('pty-9', null)).toMatch(/^term_/)
  })

  it('fails with a wake error instead of a stale handle when no window can wake it', async () => {
    const { runtime, resumeSleepingAgents } = createRuntime()
    sync(runtime, 'pty-1', false)
    const handle = await handleOf(runtime)
    sync(runtime, null, true)
    electronMocks.BrowserWindow.fromId.mockReturnValue(null)

    await expect(runtime.sendTerminal(handle, { text: 'x' })).rejects.toMatchObject({
      code: 'terminal_wake_unavailable'
    })
    expect(resumeSleepingAgents).not.toHaveBeenCalled()
  })

  it('wakes a sleeping receiver when a message is queued for it', async () => {
    const { runtime, resumeSleepingAgents } = createRuntime()
    sync(runtime, 'pty-1', false)
    const handle = await handleOf(runtime)
    sync(runtime, null, true)

    runtime.deliverPendingMessagesForHandle(handle)

    await vi.waitFor(() =>
      expect(resumeSleepingAgents).toHaveBeenCalledWith(WORKTREE_ID, { paneKey: PANE_KEY })
    )
  })
})

describe('SleepingTerminalHandles', () => {
  it('retires a handle only for a sleeping pane and hands it back once', () => {
    const handles = new SleepingTerminalHandles()
    expect(handles.retire('term_a', PANE_KEY)).toBe(false)
    handles.setSleepingPanes([{ paneKey: PANE_KEY, worktreeId: WORKTREE_ID }])
    expect(handles.retire('term_a', PANE_KEY, 5)).toBe(true)
    expect(handles.getForPane(PANE_KEY)).toMatchObject({ handle: 'term_a', sleptAt: 5 })
    expect(handles.takeForPane(PANE_KEY)).toBe('term_a')
    expect(handles.takeForPane(PANE_KEY)).toBeNull()
    expect(handles.get('term_a')).toBeNull()
  })

  it('drops a dormant handle whose pane was closed while asleep', () => {
    const handles = new SleepingTerminalHandles()
    handles.setSleepingPanes([{ paneKey: PANE_KEY, worktreeId: WORKTREE_ID }])
    handles.retire('term_a', PANE_KEY)
    handles.prune(new Set())
    expect(handles.get('term_a')).not.toBeNull()

    handles.setSleepingPanes([])
    handles.prune(new Set([PANE_KEY]))
    expect(handles.get('term_a')).not.toBeNull()
    handles.prune(new Set())
    expect(handles.get('term_a')).toBeNull()
  })
})
