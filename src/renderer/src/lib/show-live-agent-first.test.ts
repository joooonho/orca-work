import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentStatusEntry } from '../../../shared/agent-status-types'
import type * as RuntimeRpcClientModule from '@/runtime/runtime-rpc-client'
import type { Tab, TerminalTab } from '../../../shared/types'

const { callRuntimeRpc } = vi.hoisted(() => ({ callRuntimeRpc: vi.fn() }))
vi.mock('@/runtime/runtime-rpc-client', async (importOriginal) => ({
  ...(await importOriginal<typeof RuntimeRpcClientModule>()),
  callRuntimeRpc
}))

import { useAppStore } from '@/store'
import { activateShowingLiveAgentFirst } from './show-live-agent-first'

const WT = 'folder:work-1'
const LEAF = '11111111-1111-4111-8111-111111111111'
const initialState = useAppStore.getInitialState()

type Fixture = {
  id: string
  pty?: 'live' | 'gone' | 'slept'
  agent?: { updatedAt: number }
  launchAgent?: 'claude'
  contentType?: Tab['contentType']
}

function status(paneKey: string, updatedAt: number, extra: Partial<AgentStatusEntry> = {}) {
  return {
    paneKey,
    state: 'done',
    prompt: '',
    updatedAt,
    stateStartedAt: updatedAt,
    stateHistory: [],
    agentType: 'claude',
    worktreeId: WT,
    ...extra
  } as AgentStatusEntry
}

function open(fixtures: Fixture[], opts: { front: string; recent?: string[] }): void {
  const terminals = fixtures.filter((tab) => (tab.contentType ?? 'terminal') === 'terminal')
  const ptyId = (tab: Fixture) => `${WT}@@${tab.id}`
  useAppStore.setState(
    {
      ...initialState,
      activeWorktreeId: 'other',
      activeView: 'terminal',
      openFiles: fixtures
        .filter((tab) => tab.contentType === 'editor')
        .map((tab) => ({ id: tab.id, worktreeId: WT })) as never,
      tabsByWorktree: {
        [WT]: terminals.map(
          (tab, index) =>
            ({
              id: tab.id,
              ptyId: ptyId(tab),
              worktreeId: WT,
              title: tab.id,
              customTitle: null,
              color: null,
              sortOrder: index,
              createdAt: index,
              ...(tab.launchAgent ? { launchAgent: tab.launchAgent } : {})
            }) satisfies TerminalTab
        )
      },
      ptyIdsByTabId: Object.fromEntries(
        terminals.map((tab) => [tab.id, tab.pty === 'slept' ? [] : [ptyId(tab)]])
      ),
      goneTerminalPtyIds: Object.fromEntries(
        terminals.filter((tab) => tab.pty === 'gone').map((tab) => [ptyId(tab), true])
      ),
      agentStatusByPaneKey: Object.fromEntries(
        terminals.flatMap((tab) =>
          tab.agent ? [[`${tab.id}:${LEAF}`, status(`${tab.id}:${LEAF}`, tab.agent.updatedAt)]] : []
        )
      ),
      unifiedTabsByWorktree: {
        [WT]: fixtures.map(
          (tab, index) =>
            ({
              id: `u-${tab.id}`,
              entityId: tab.id,
              groupId: 'g',
              worktreeId: WT,
              contentType: tab.contentType ?? 'terminal',
              label: tab.id,
              customLabel: null,
              color: null,
              sortOrder: index,
              createdAt: index
            }) satisfies Tab
        )
      },
      groupsByWorktree: {
        [WT]: [
          {
            id: 'g',
            worktreeId: WT,
            activeTabId: `u-${opts.front}`,
            tabOrder: fixtures.map((tab) => `u-${tab.id}`),
            recentTabIds: (opts.recent ?? [opts.front]).map((id) => `u-${id}`)
          }
        ]
      },
      activeGroupIdByWorktree: { [WT]: 'g' },
      activeTabIdByWorktree: { [WT]: opts.front }
    },
    true
  )
}

function frontTab(): string | undefined {
  const state = useAppStore.getState()
  const group = state.groupsByWorktree[WT]?.[0]
  return state.unifiedTabsByWorktree[WT]?.find((tab) => tab.id === group?.activeTabId)?.entityId
}

/** Records what was in front at the moment the workspace became active, i.e. what the first render mounts. */
async function click(activate?: () => void): Promise<string | undefined> {
  let mountedFirst: string | undefined
  await activateShowingLiveAgentFirst(WT, () => {
    mountedFirst = frontTab()
    useAppStore.setState({ activeWorktreeId: WT })
    activate?.()
  })
  return mountedFirst
}

describe('activateShowingLiveAgentFirst', () => {
  beforeEach(() => {
    callRuntimeRpc.mockReset()
  })

  it('shows the running agent instead of a tab whose process died (PROJ-125)', async () => {
    open(
      [
        { id: 'dead', pty: 'gone' },
        { id: 'agent', agent: { updatedAt: 1 } }
      ],
      { front: 'dead' }
    )
    expect(await click()).toBe('agent')
    expect(frontTab()).toBe('agent')
    expect(useAppStore.getState().tabsByWorktree[WT]?.map((tab) => tab.id)).toEqual([
      'dead',
      'agent'
    ])
  })

  it('finds an agent that was launched but has not reported yet', async () => {
    open(
      [
        { id: 'dead', pty: 'gone' },
        { id: 'fresh', launchAgent: 'claude' }
      ],
      { front: 'dead' }
    )
    expect(await click()).toBe('fresh')
  })

  it.each<[string, Fixture]>([
    ['a running shell', { id: 'front' }],
    ['an editor', { id: 'front', contentType: 'editor' }]
  ])('leaves %s in front', async (_label, front) => {
    open([front, { id: 'agent', agent: { updatedAt: 1 } }], { front: 'front' })
    expect(await click()).toBe('front')
    expect(frontTab()).toBe('front')
  })

  it('does not pick a plain shell, a dead agent, or a slept agent', async () => {
    open(
      [
        { id: 'dead', pty: 'gone' },
        { id: 'shell' },
        { id: 'dead-agent', pty: 'gone', agent: { updatedAt: 9 } },
        { id: 'slept-agent', pty: 'slept', launchAgent: 'claude' }
      ],
      { front: 'dead' }
    )
    expect(await click()).toBe('dead')
  })

  it('prefers the agent the user viewed last, then the one that reported last', async () => {
    const tabs: Fixture[] = [
      { id: 'dead', pty: 'gone' },
      { id: 'viewed', agent: { updatedAt: 1 } },
      { id: 'older', agent: { updatedAt: 5 } },
      { id: 'newer', agent: { updatedAt: 9 } }
    ]
    open(tabs, { front: 'dead', recent: ['viewed', 'dead'] })
    expect(await click()).toBe('viewed')
    open(tabs, { front: 'dead' })
    expect(await click()).toBe('newer')
  })

  it('stays on the running agent when activation opens a slept session in a new tab', async () => {
    open(
      [
        { id: 'dead', pty: 'gone' },
        { id: 'agent', agent: { updatedAt: 1 } }
      ],
      { front: 'dead' }
    )
    await click(() => {
      const tab = useAppStore.getState().createTab(WT)
      useAppStore.getState().setActiveTab(tab.id)
    })
    expect(frontTab()).toBe('agent')
  })

  it('does not move the user when the workspace is already on screen', async () => {
    open(
      [
        { id: 'slept', pty: 'slept' },
        { id: 'agent', agent: { updatedAt: 1 } }
      ],
      {
        front: 'slept'
      }
    )
    useAppStore.setState({ activeWorktreeId: WT })
    expect(await click()).toBe('slept')
  })

  describe('an agent without a tab', () => {
    const addTabless = (): void =>
      useAppStore.setState({
        agentStatusByPaneKey: {
          [`lost:${LEAF}`]: status(`lost:${LEAF}`, 1, { terminalHandle: 'term_lost' })
        }
      })

    it('is given its tab before the dead one can mount', async () => {
      open([{ id: 'dead', pty: 'gone' }], { front: 'dead' })
      addTabless()
      const order: string[] = []
      callRuntimeRpc.mockImplementation(async () => {
        order.push('revealed')
      })
      await click(() => order.push('activated'))
      expect(callRuntimeRpc.mock.calls[0]?.slice(1, 3)).toEqual([
        'terminal.focus',
        { terminal: 'term_lost', navigation: 'host' }
      ])
      expect(order).toEqual(['revealed', 'activated'])
    })

    it('does not take over from a usable front tab', async () => {
      open([{ id: 'shell' }], { front: 'shell' })
      addTabless()
      await click()
      expect(callRuntimeRpc).not.toHaveBeenCalled()
    })

    it('does not stop the workspace from opening when it has already exited', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      open([{ id: 'dead', pty: 'gone' }], { front: 'dead' })
      addTabless()
      callRuntimeRpc.mockRejectedValue(new Error('terminal_exited'))
      expect(await click()).toBe('dead')
      warn.mockRestore()
    })
  })
})
