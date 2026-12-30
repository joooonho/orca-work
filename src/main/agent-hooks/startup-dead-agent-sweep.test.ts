import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SleepingAgentSessionRecord } from '../../shared/agent-session-resume'
import { makePaneKey } from '../../shared/stable-pane-id'
import { AgentHookServer } from './server'
import { StartupDeadAgentSweep, type StartupDeadAgentSweepDeps } from './startup-dead-agent-sweep'

const LEAF = '11111111-1111-4111-8111-111111111111'
const OTHER_LEAF = '22222222-2222-4222-8222-222222222222'
const PANE = makePaneKey('tab-1', LEAF)
const WORKTREE = 'repo-1::/work/sandbox'
const PTY = `${WORKTREE}@@aaaaaaaa`

type LocalSession = ReturnType<StartupDeadAgentSweepDeps['localSession']>

function savedSession(overrides: Partial<LocalSession> = {}, ptyId: string = PTY): LocalSession {
  return {
    tabsByWorktree: {
      [WORKTREE]: [{ id: 'tab-1', ptyId, worktreeId: WORKTREE }]
    } as unknown as LocalSession['tabsByWorktree'],
    terminalLayoutsByTabId: {
      'tab-1': {
        root: { type: 'leaf', leafId: LEAF },
        activeLeafId: LEAF,
        expandedLeafId: null,
        ptyIdsByLeafId: { [LEAF]: ptyId }
      }
    },
    ...overrides
  }
}

function sleepingRecord(
  overrides: Partial<SleepingAgentSessionRecord>
): LocalSession['sleepingAgentSessionsByPaneKey'] {
  return {
    [PANE]: {
      paneKey: PANE,
      tabId: 'tab-1',
      worktreeId: WORKTREE,
      agent: 'claude',
      providerSession: { key: 'session_id', id: 'session-1' },
      prompt: 'count',
      state: 'done',
      capturedAt: 1,
      updatedAt: 1,
      origin: 'worktree-sleep',
      ...overrides
    }
  }
}

describe('startup sweep of agents that died while the app was closed (54, G)', () => {
  let userDataPath: string
  let server: AgentHookServer

  beforeEach(() => {
    userDataPath = mkdtempSync(join(tmpdir(), 'orca-dead-agent-sweep-'))
    server = new AgentHookServer()
  })

  afterEach(() => {
    server.stop()
    rmSync(userDataPath, { recursive: true, force: true })
  })

  const statusFilePath = (): string => join(userDataPath, 'agent-hooks', 'last-status.json')

  async function startWithSavedStatus(entry: Record<string, unknown> = {}): Promise<void> {
    mkdirSync(join(userDataPath, 'agent-hooks'), { recursive: true })
    const at = Date.now() - 60_000
    writeFileSync(
      statusFilePath(),
      JSON.stringify({
        version: 2,
        entries: {
          [PANE]: {
            paneKey: PANE,
            tabId: 'tab-1',
            worktreeId: WORKTREE,
            connectionId: null,
            receivedAt: at,
            stateStartedAt: at,
            payload: { state: 'done', prompt: 'count', agentType: 'claude' },
            ...entry
          }
        }
      })
    )
    await server.start({ env: 'production', userDataPath })
  }

  function makeSweep(overrides: Partial<StartupDeadAgentSweepDeps> = {}): StartupDeadAgentSweep {
    return new StartupDeadAgentSweep({
      listLivePtyIds: async () => new Set(),
      hydratedStatuses: () => server.getHydratedStatuses(),
      localSession: () => savedSession(),
      remoteSessions: () => [],
      isRemoteWorktree: () => false,
      dropDeadAgentStatuses: (paneKeys) => server.dropDeadAgentStatuses(paneKeys),
      ...overrides
    })
  }

  async function remainingPaneKeys(
    overrides: Partial<StartupDeadAgentSweepDeps> = {}
  ): Promise<string[]> {
    const sweep = makeSweep(overrides)
    sweep.onStatusesHydrated()
    await sweep.onDaemonReady()
    return server.getStatusSnapshot().map((entry) => entry.paneKey)
  }

  it('drops the row and its last-status entry when the daemon no longer runs the PTY', async () => {
    await startWithSavedStatus()
    const onClear = vi.fn()
    server.setPaneStatusClearListener(onClear)

    expect(await remainingPaneKeys()).toEqual([])
    expect(onClear).toHaveBeenCalledWith({ paneKey: PANE, agentGone: true })
    server.flushStatusPersistSync()
    expect(JSON.parse(readFileSync(statusFilePath(), 'utf8')).entries).toEqual({})
  })

  it('drops it when the daemon became ready before the statuses were hydrated', async () => {
    const sweep = makeSweep()
    await sweep.onDaemonReady()
    await startWithSavedStatus()
    expect(server.getStatusSnapshot()).toHaveLength(1)
    sweep.onStatusesHydrated()
    expect(server.getStatusSnapshot()).toEqual([])
  })

  it('drops a status whose tab is no longer saved', async () => {
    await startWithSavedStatus()
    expect(
      await remainingPaneKeys({
        localSession: () => ({ tabsByWorktree: {}, terminalLayoutsByTabId: {} })
      })
    ).toEqual([])
  })

  it('drops a dead WSL agent: its PTY belonged to the local daemon', async () => {
    await startWithSavedStatus({ connectionId: 'wsl:Ubuntu' })
    expect(await remainingPaneKeys()).toEqual([])
  })

  it('keeps an agent that outlived an app-only restart', async () => {
    await startWithSavedStatus()
    expect(await remainingPaneKeys({ listLivePtyIds: async () => new Set([PTY]) })).toEqual([PANE])
  })

  it('keeps everything when the PTY list is unknown rather than empty', async () => {
    await startWithSavedStatus()
    expect(await remainingPaneKeys({ listLivePtyIds: async () => null })).toEqual([PANE])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(
      await remainingPaneKeys({ listLivePtyIds: () => Promise.reject(new Error('no daemon')) })
    ).toEqual([PANE])
    warn.mockRestore()
  })

  it('keeps everything until the daemon answers', async () => {
    await startWithSavedStatus()
    makeSweep().onStatusesHydrated()
    expect(server.getStatusSnapshot()).toHaveLength(1)
  })

  it('keeps a sleeping agent, which has no process by design', async () => {
    await startWithSavedStatus()
    expect(
      await remainingPaneKeys({
        localSession: () => savedSession({ sleepingAgentSessionsByPaneKey: sleepingRecord({}) })
      })
    ).toEqual([PANE])
  })

  it.each(['live', 'quit'] as const)(
    'keeps an agent the app is about to reopen from its %s record',
    async (origin) => {
      await startWithSavedStatus({
        payload: { state: 'working', prompt: 'count', agentType: 'claude' }
      })
      expect(
        await remainingPaneKeys({
          localSession: () =>
            savedSession({
              sleepingAgentSessionsByPaneKey: sleepingRecord({ origin, state: 'working' })
            })
        })
      ).toEqual([PANE])
    }
  )

  it('keeps SSH agents, stamped or not', async () => {
    await startWithSavedStatus({ connectionId: 'ssh-a' })
    expect(await remainingPaneKeys()).toEqual([PANE])
    server.stop()
    server = new AgentHookServer()
    await startWithSavedStatus()
    expect(await remainingPaneKeys({ isRemoteWorktree: (id) => id === WORKTREE })).toEqual([PANE])
    expect(
      await remainingPaneKeys({ localSession: () => savedSession({}, 'ssh:ssh-a@@pty-1') })
    ).toEqual([PANE])
  })

  it('keeps agents of a paired runtime', async () => {
    await startWithSavedStatus()
    expect(
      await remainingPaneKeys({ localSession: () => savedSession({}, 'remote:env-1@@term_1') })
    ).toEqual([PANE])
    expect(
      await remainingPaneKeys({
        localSession: () => ({ tabsByWorktree: {}, terminalLayoutsByTabId: {} }),
        remoteSessions: () => [savedSession()]
      })
    ).toEqual([PANE])
  })

  it('keeps a pane that may own a live PTY the saved session does not know', async () => {
    await startWithSavedStatus()
    const unclaimed = async (): Promise<Set<string>> => new Set([`${WORKTREE}@@bbbbbbbb`])
    expect(await remainingPaneKeys({ listLivePtyIds: unclaimed })).toEqual([PANE])
    const elsewhere = async (): Promise<Set<string>> =>
      new Set(['repo-2::/other@@bbbbbbbb', 'folder:f-1@@cccccccc'])
    expect(await remainingPaneKeys({ listLivePtyIds: elsewhere })).toEqual([])
  })

  it('judges each split by its own PTY', async () => {
    await startWithSavedStatus()
    const sibling = `${WORKTREE}@@cccccccc`
    const split = savedSession()
    split.terminalLayoutsByTabId['tab-1'].ptyIdsByLeafId = { [LEAF]: PTY, [OTHER_LEAF]: sibling }
    split.tabsByWorktree[WORKTREE][0].ptyId = sibling
    expect(
      await remainingPaneKeys({
        localSession: () => split,
        listLivePtyIds: async () => new Set([sibling])
      })
    ).toEqual([])
  })

  it('keeps a status the pane reported in this run', async () => {
    await startWithSavedStatus()
    server.ingestTerminalStatus({
      paneKey: PANE,
      tabId: 'tab-1',
      worktreeId: WORKTREE,
      payload: { state: 'working', prompt: 'again', agentType: 'claude' }
    })
    expect(await remainingPaneKeys()).toEqual([PANE])
  })
})
