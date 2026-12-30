import { describe, expect, it, vi } from 'vitest'
import type { AppState } from '@/store'
import { createTestStore, makeTab } from '@/store/slices/store-test-helpers'
import { parseWorkspaceSession } from '../../../shared/workspace-session-schema'
import { getDefaultWorkspaceSession } from '../../../shared/constants'
import type { SleepingAgentSessionRecord } from '../../../shared/agent-session-resume'
import { buildSanitizedTabsByWorktree } from './workspace-session'
import { findConversationToReopen } from './pane-agent-conversation'
import { resumeSleepingAgentSessionsForWorktree } from './resume-sleeping-agent-session'
import { wakeSleepingAgentsForWorktreeInBackground } from './wake-sleeping-agents-in-background'
import { useAppStore } from '@/store'

const WT = 'repo::/wt'
const LEAF = '11111111-1111-4111-8111-111111111111'
const PANE = `tab-1:${LEAF}`
const PTY = `${WT}@@dead`

function openStore() {
  const store = createTestStore()
  store.setState({
    tabsByWorktree: { [WT]: [makeTab({ id: 'tab-1', worktreeId: WT, ptyId: PTY })] },
    ptyIdsByTabId: { 'tab-1': [PTY] },
    terminalLayoutsByTabId: {
      'tab-1': {
        root: { type: 'leaf', leafId: LEAF },
        activeLeafId: LEAF,
        expandedLeafId: null,
        ptyIdsByLeafId: { [LEAF]: PTY }
      }
    }
  } as Partial<AppState>)
  const report = (
    state: 'working' | 'done',
    sessionId: string,
    routing: { connectionId?: string } = {},
    paneKey = PANE
  ): void =>
    store
      .getState()
      .setAgentStatus(
        paneKey,
        { state, prompt: 'p', agentType: 'claude' },
        'Claude',
        undefined,
        { tabId: paneKey.split(':')[0], worktreeId: WT, ...routing },
        { providerSession: { key: 'session_id', id: sessionId } }
      )
  const daemonDied = (): void => store.setState({ goneTerminalPtyIds: { [PTY]: true } })
  const toReopen = () => findConversationToReopen(store.getState(), WT, PANE)
  return { store, report, daemonDied, toReopen }
}

describe('reopening a conversation cut off by the app or the daemon (68)', () => {
  it('reopens a finished turn, which leaves no sleeping record', () => {
    const { store, report, daemonDied, toReopen } = openStore()
    report('working', 's1')
    report('done', 's1')
    expect(store.getState().sleepingAgentSessionsByPaneKey).toEqual({})
    // The process is still there, so there is nothing to reopen.
    expect(toReopen()).toBeNull()
    daemonDied()
    expect(toReopen()).toMatchObject({ agent: 'claude', providerSession: { id: 's1' } })
  })

  it('reopens the last session after /clear', () => {
    const { report, daemonDied, toReopen } = openStore()
    report('done', 's1')
    report('working', 's2')
    report('done', 's2')
    daemonDied()
    expect(toReopen()?.providerSession.id).toBe('s2')
  })

  it('does not reopen once the agent exited to its shell', () => {
    const { store, report, daemonDied, toReopen } = openStore()
    report('done', 's1')
    store.getState().forgetPaneAgentConversation(PANE)
    daemonDied()
    expect(toReopen()).toBeNull()
  })

  it('keeps the conversation when only its status row is dropped, as the startup sweep does', () => {
    const { store, report, daemonDied, toReopen } = openStore()
    report('done', 's1')
    store.getState().dropAgentStatus(PANE)
    daemonDied()
    expect(toReopen()?.providerSession.id).toBe('s1')
  })

  it('goes away with its tab', () => {
    const { store, report } = openStore()
    report('done', 's1')
    store.getState().closeTab('tab-1')
    expect(JSON.stringify(store.getState().tabsByWorktree)).not.toContain('s1')
  })

  it('does not note remote panes, whose process cannot be proven gone', () => {
    const { store, report } = openStore()
    report('done', 's1', { connectionId: 'ssh-1' })
    expect(store.getState().tabsByWorktree[WT]?.[0]?.agentConversationByLeafId).toBeUndefined()
  })

  it('writes nothing when the same session reports again', () => {
    const { store, report } = openStore()
    report('working', 's1')
    const before = store.getState().tabsByWorktree
    report('done', 's1')
    expect(store.getState().tabsByWorktree).toBe(before)
  })

  it('survives a save and reload, and a damaged entry costs only itself', () => {
    const { store, report } = openStore()
    report('done', 's1')
    const reload = (tabs: unknown) =>
      parseWorkspaceSession({
        ...getDefaultWorkspaceSession(),
        tabsByWorktree: JSON.parse(JSON.stringify(tabs))
      })
    const saved = buildSanitizedTabsByWorktree(store.getState().tabsByWorktree)
    const good = reload(saved)
    expect(good.ok && good.value.tabsByWorktree[WT]?.[0]?.agentConversationByLeafId).toMatchObject({
      [LEAF]: { agent: 'claude', providerSession: { id: 's1' } }
    })
    const bad = reload({
      [WT]: [{ ...saved[WT]![0], agentConversationByLeafId: { [LEAF]: { agent: 'nope' } } }]
    })
    expect(bad.ok && bad.value.tabsByWorktree[WT]?.map((tab) => tab.id)).toEqual(['tab-1'])
  })

  describe('never opens one conversation twice', () => {
    const OTHER = `tab-2:${LEAF}`
    const withOther = (ptyGone: boolean) => {
      const opened = openStore()
      const otherPty = `${WT}@@other`
      opened.store.setState((s) => ({
        tabsByWorktree: {
          [WT]: [
            ...s.tabsByWorktree[WT]!,
            makeTab({ id: 'tab-2', worktreeId: WT, ptyId: otherPty })
          ]
        },
        ptyIdsByTabId: { ...s.ptyIdsByTabId, 'tab-2': [otherPty] }
      }))
      opened.report('done', 's1')
      opened.report('done', 's1', {}, OTHER)
      opened.store.setState({
        goneTerminalPtyIds: { [PTY]: true, ...(ptyGone ? { [otherPty]: true as const } : {}) }
      })
      return opened
    }

    it('when it runs in another tab, even one that has not reported since', () => {
      const { store, toReopen } = withOther(false)
      expect(toReopen()).toBeNull()
      store.getState().dropAgentStatus(OTHER)
      expect(toReopen()).toBeNull()
    })

    it('but does when the other tab is dead too, and then not from that one', () => {
      const { store, toReopen } = withOther(true)
      expect(toReopen()?.providerSession.id).toBe('s1')
      store.getState().updateTabPtyId('tab-1', PTY)
      expect(findConversationToReopen(store.getState(), WT, OTHER)).toBeNull()
    })

    it('when a sleeping record or a queued launch will open it', () => {
      const { store, toReopen } = withOther(true)
      const providerSession = { key: 'session_id' as const, id: 's1' }
      store.setState({
        sleepingAgentSessionsByPaneKey: {
          [OTHER]: {
            paneKey: OTHER,
            agent: 'claude',
            providerSession
          } as SleepingAgentSessionRecord
        }
      })
      expect(toReopen()).toBeNull()
      store.setState({
        sleepingAgentSessionsByPaneKey: {},
        pendingStartupByTabId: {
          'tab-2': { command: 'x', launchAgent: 'claude', resumeProviderSession: providerSession }
        }
      })
      expect(toReopen()).toBeNull()
    })
  })

  it('starts nothing when a workspace is opened or woken from a phone', () => {
    const { store, report, daemonDied } = openStore()
    report('done', 's1')
    daemonDied()
    useAppStore.setState({ ...store.getState(), activeWorktreeId: WT }, true)
    const dispatch = vi.fn()
    vi.stubGlobal('window', { ...globalThis.window, dispatchEvent: dispatch })
    try {
      const before = useAppStore.getState().tabsByWorktree
      expect(resumeSleepingAgentSessionsForWorktree(WT)).toBe(0)
      wakeSleepingAgentsForWorktreeInBackground(WT)
      expect(dispatch).not.toHaveBeenCalled()
      expect(useAppStore.getState().tabsByWorktree).toBe(before)
      expect(useAppStore.getState().pendingStartupByTabId).toEqual({})
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
