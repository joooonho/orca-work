import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electronMocks = vi.hoisted(() => ({
  BrowserWindow: { fromId: vi.fn() },
  ipcMain: { on: vi.fn(), removeListener: vi.fn(), emit: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp'), isPackaged: false }
}))
vi.mock('electron', () => electronMocks)

import { getDefaultWorkspaceSession } from '../../shared/constants'
import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'
import { readOrcaReport } from './orchestration/orca-reports'
import { WORKER_START_TIMEOUT_MS } from './orchestration/worker-start-watch'

const WORKTREE_ID = 'repo-1::/tmp/worktree-a'
const TAB_ID = 'tab-1'
const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const PANE_KEY = `${TAB_ID}:${LEAF_ID}`

/** A Claude pane that idles at its prompt but whose waiter hook has not polled yet. */
async function setup() {
  let registered = false
  const write = vi.fn(() => true)
  const deliver = vi.fn(() => true)
  const runtime = new OrcaRuntimeService(
    {
      getWorkspaceSession: () => getDefaultWorkspaceSession(),
      getAllWorktreeMeta: () => ({}),
      getRepos: () => [],
      getSettings: () => ({})
    } as never,
    undefined,
    { getAgentStatusSnapshot: () => [] }
  )
  const db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  runtime.setPtyController({
    write,
    kill: () => true,
    getForegroundProcess: async () => null
  } as never)
  runtime.attachWindow(1)
  electronMocks.BrowserWindow.fromId.mockReturnValue({ isDestroyed: () => false })
  const listener = runtime.attachOrchestrationWakePolls({
    isRegistered: () => registered,
    hasOpenPoll: () => registered,
    deliver,
    registeredSession: () => null
  })
  runtime.syncWindowGraph(1, {
    tabs: [
      {
        tabId: TAB_ID,
        worktreeId: WORKTREE_ID,
        title: '✳ Claude Code',
        activeLeafId: LEAF_ID,
        layout: null
      }
    ],
    leaves: [
      { tabId: TAB_ID, worktreeId: WORKTREE_ID, leafId: LEAF_ID, paneRuntimeId: 1, ptyId: 'pty-1' }
    ]
  })
  const worker = (await runtime.listTerminals()).terminals[0]!.handle
  const task = db.createTask({ spec: 'build' })
  const ctx = db.createDispatchContext(task.id, worker, PANE_KEY, { coordinatorHandle: 'term_pm' })
  const publish = () => {
    db.insertMessage({ from: 'term_pm', to: worker, subject: 'Task', type: 'dispatch' })
    runtime.onPtyData('pty-1', '\x1b]0;✳ Claude Code\x07', Date.now())
    runtime.deliverPendingMessagesForHandle(worker)
  }
  const watch = () =>
    runtime.watchWorkerStart({
      dispatchId: ctx.id,
      taskId: task.id,
      workerHandle: worker,
      workerPaneKey: PANE_KEY
    })
  const register = () => {
    registered = true
    listener.onPollOpened(PANE_KEY)
  }
  const reports = () =>
    db
      .getAllMessages('term_pm', 50)
      .map((message) => readOrcaReport(message)?.kind)
      .filter(Boolean)
  return { write, deliver, publish, watch, register, reports }
}

describe('worker-start through the runtime (59 PR-4)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    electronMocks.BrowserWindow.fromId.mockReset()
    vi.useRealTimers()
  })

  it('without the start watch, an unregistered Claude pane still gets terminal input', async () => {
    const { write, publish } = await setup()
    publish()
    expect(write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(write).toHaveBeenCalled()
  })

  it('never types into a watched worker and reports it once when it is not ready in time', async () => {
    const { write, publish, watch, reports } = await setup()
    watch()
    publish()
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS - 1_000)
    expect(reports()).toEqual([])
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS)
    expect(reports()).toEqual(['never-ready'])
    expect(write).not.toHaveBeenCalled()
  })

  it('hands the task to the waiter hook when it registers, even after the report', async () => {
    const { write, deliver, publish, watch, register, reports } = await setup()
    watch()
    publish()
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS)
    register()
    expect(deliver).toHaveBeenCalledWith(PANE_KEY, expect.stringContaining('Task'))
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS)
    expect(reports()).toEqual(['never-ready'])
    expect(write).not.toHaveBeenCalled()
  })
})

/** A Claude terminal in a worktree the window has not opened: a PTY record without a pane. */
async function setupBackground() {
  const deliver = vi.fn(() => true)
  const runtime = new OrcaRuntimeService(
    {
      getWorkspaceSession: () => getDefaultWorkspaceSession(),
      getAllWorktreeMeta: () => ({}),
      getRepos: () => [],
      getSettings: () => ({})
    } as never,
    undefined,
    { getAgentStatusSnapshot: () => [] }
  )
  const db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    getForegroundProcess: async () => null
  } as never)
  let registered = false
  const listener = runtime.attachOrchestrationWakePolls({
    isRegistered: () => registered,
    hasOpenPoll: () => registered,
    deliver,
    registeredSession: () => null
  })
  runtime.registerPty('pty-bg', WORKTREE_ID, null, { tabId: TAB_ID, leafId: LEAF_ID })
  const worker = (await runtime.listTerminals()).terminals[0]!.handle
  const send = () => {
    db.insertMessage({ from: 'term_pm', to: worker, subject: 'Task', type: 'dispatch' })
    runtime.deliverPendingMessagesForHandle(worker)
  }
  const idle = () => runtime.onPtyData('pty-bg', '\x1b]0;✳ Claude Code\x07', Date.now())
  const register = () => {
    registered = true
    listener.onPollOpened(PANE_KEY)
  }
  const reports = async () => {
    const task = db.createTask({ spec: 'build' })
    const ctx = db.createDispatchContext(task.id, worker, PANE_KEY, {
      coordinatorHandle: 'term_pm'
    })
    runtime.watchWorkerStart({
      dispatchId: ctx.id,
      taskId: task.id,
      workerHandle: worker,
      workerPaneKey: PANE_KEY
    })
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS)
    return db.getAllMessages('term_pm', 50).map((message) => readOrcaReport(message)?.kind)
  }
  const print = (data: string) => runtime.onPtyData('pty-bg', data, Date.now())
  return { deliver, send, idle, register, reports, print }
}

describe('a worker whose worktree is not open in the window (59 PR-4)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  it('hands over the task when the waiter registers after the idle title', async () => {
    const { deliver, send, idle, register } = await setupBackground()
    send()
    idle()
    register()
    expect(deliver).toHaveBeenCalledWith(PANE_KEY, expect.stringContaining('Task'))
  })

  it('waits out a working title and hands over once it turns idle', async () => {
    const { deliver, send, idle, register, print } = await setupBackground()
    print('\x1b]0;⠋ Claude Code\x07')
    send()
    register()
    expect(deliver).not.toHaveBeenCalled()
    idle()
    expect(deliver).toHaveBeenCalledOnce()
  })

  it('hands a follow-up to the resting worker at once', async () => {
    const { deliver, send, idle, register } = await setupBackground()
    register()
    idle()
    expect(deliver).not.toHaveBeenCalled()
    send()
    expect(deliver).toHaveBeenCalledOnce()
  })

  it('reports the trust dialog as start-blocked though the cursor rests on its first choice', async () => {
    const { print, reports } = await setupBackground()
    // Claude Code 2.1.355, as captured: words placed by column, then the cursor moved up four rows.
    print(
      '\x1b[2GTrust\x1b[8Gthis\x1b[13Gfolder?\r\r\n\r\r\n\x1b[2G/tmp/new-repo\r\r\n\r\r\n' +
        '\x1b[2G❯\x1b[4GNo,\x1b[8Gexit\r\r\n' +
        '\x1b[4GYes,\x1b[9GI\x1b[11Gtrust\x1b[17Gthis\x1b[22Gfolder\r\r\n\r\r\n' +
        '\x1b[2Genter\x1b[8Gto\x1b[11Gconfirm\x1b[19G·\x1b[21Gesc\x1b[25Gto\x1b[28Gcancel\r\r\n' +
        '\x1b[1C\x1b[4A'
    )
    expect(await reports()).toEqual(['start-blocked'])
  })
})

type Session = { terminalHandle?: string; paneKey?: string }

/** The runtime right after an app restart: the daemon still runs the session, nothing is known about it. */
function setupRestarted(session: Session, foreground: string | null = 'claude') {
  const deliver = vi.fn(() => true)
  const write = vi.fn(() => true)
  const runtime = new OrcaRuntimeService(
    {
      getWorkspaceSession: () => getDefaultWorkspaceSession(),
      getAllWorktreeMeta: () => ({}),
      getWorktreeMeta: () => undefined,
      getRepos: () => [],
      getSettings: () => ({})
    } as never,
    undefined,
    { getAgentStatusSnapshot: () => [] }
  )
  const db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  const ptyId = `${WORKTREE_ID}@@1`
  runtime.setPtyController({
    write,
    kill: () => true,
    // Why: Claude's binary is named after its version until its command line is resolved.
    getForegroundProcess: async () => (foreground === 'claude' ? '2.1.355' : foreground),
    confirmForegroundProcess: async () => foreground,
    listProcesses: async () => [{ id: ptyId, cwd: '/tmp/worktree-a', title: 'shell', ...session }]
  } as never)
  let registered = false
  const listener = runtime.attachOrchestrationWakePolls({
    isRegistered: () => registered,
    hasOpenPoll: () => registered,
    deliver,
    registeredSession: () => null
  })
  vi.spyOn(
    runtime as unknown as { resolveTerminalWorkspaceLaunchScope: () => Promise<unknown> },
    'resolveTerminalWorkspaceLaunchScope'
  ).mockResolvedValue({ id: WORKTREE_ID, path: '/tmp/worktree-a', connectionId: null })
  const poll = async () => {
    registered = true
    listener.onPollOpened(PANE_KEY)
    await vi.waitFor(() => expect(runtime.getTerminalPaneKey('term_kept')).toBe(PANE_KEY))
  }
  return { runtime, db, deliver, write, poll, ptyId }
}

describe('a worker kept by the daemon across an app restart (59 PR-4)', () => {
  const KEPT = { terminalHandle: 'term_kept', paneKey: PANE_KEY }

  it('wakes with a message once its waiter polls again, though nothing listed terminals', async () => {
    const { db, deliver, write, poll } = setupRestarted(KEPT)
    db.insertMessage({ from: 'term_w', to: 'term_kept', subject: 'Report', type: 'worker_done' })
    await poll()
    await vi.waitFor(() =>
      expect(deliver).toHaveBeenCalledWith(PANE_KEY, expect.stringContaining('Report'))
    )
    expect(write).not.toHaveBeenCalled()
  })

  it('is recognised as the resident Claude', async () => {
    const { runtime, poll } = setupRestarted(KEPT)
    await poll()
    const { candidates } = await runtime.listWorkerCandidates(`id:${WORKTREE_ID}`)
    expect(candidates).toMatchObject([
      { handle: 'term_kept', agent: 'running', takesMessages: true, paneKnown: true }
    ])
  })

  it('is left unidentified, without an error, when an older daemon sends no pane key', async () => {
    const { runtime } = setupRestarted({ terminalHandle: 'term_kept' })
    const { candidates } = await runtime.listWorkerCandidates(`id:${WORKTREE_ID}`)
    expect(candidates).toMatchObject([{ handle: 'term_kept', agent: 'running', paneKnown: false }])
  })

  it('is no worker once only its shell is left, with or without a pane key', async () => {
    for (const session of [KEPT, { terminalHandle: 'term_kept' }]) {
      const { runtime } = setupRestarted(session, 'zsh')
      const { candidates } = await runtime.listWorkerCandidates(`id:${WORKTREE_ID}`)
      expect(candidates).toMatchObject([{ agent: 'none' }])
    }
  })

  it('does not take a pane key a live terminal already owns, nor a malformed one', async () => {
    const taken = setupRestarted(KEPT)
    taken.runtime.registerPty('pty-owner', WORKTREE_ID, null, { tabId: TAB_ID, leafId: LEAF_ID })
    vi.spyOn(
      taken.runtime as unknown as { leafExistsForPty: (ptyId: string) => boolean },
      'leafExistsForPty'
    ).mockImplementation((ptyId) => ptyId === 'pty-owner')
    await taken.runtime.listTerminals()
    expect(taken.runtime.getTerminalPaneKey('term_kept')).toBeNull()

    const malformed = setupRestarted({ terminalHandle: 'term_kept', paneKey: 'nonsense' })
    await malformed.runtime.listTerminals()
    expect(malformed.runtime.getTerminalPaneKey('term_kept')).toBeNull()
  })

  it('keeps the handle its agent was given when a window attaches to the session', async () => {
    const { runtime, ptyId } = setupRestarted({ terminalHandle: 'term_given' })
    await runtime.listTerminals()
    runtime.registerPreAllocatedHandleForPty(ptyId, 'term_minted', { reattached: true })
    expect((await runtime.listTerminals()).terminals[0]!.handle).toBe('term_given')
  })
})
