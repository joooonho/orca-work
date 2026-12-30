import { describe, expect, it } from 'vitest'
import type { RetainedAgentEntry } from '@/store/slices/agent-status'
import { createTestStore } from '@/store/slices/store-test-helpers'
import { getAgentRowDotState, getAgentRowStatusNotice } from '@/lib/agent-row-display-state'
import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import { makePaneKey } from '../../../../shared/stable-pane-id'
import type { TerminalTab } from '../../../../shared/types'
import { buildWorktreeAgentRows } from './worktree-agent-rows'
import { summarizeAgentIdentities, summarizeAgents } from './worktree-card-agent-summary'
import {
  selectExitedAgentPaneKeysForWorktree,
  selectHeldMessageCountsForWorktree
} from './worktree-agent-pane-notice-selectors'

const NOW = 1_800_000_000_000
const WB_PANE = makePaneKey('tab-wb', '11111111-1111-4111-8111-111111111111')
const WA_PANE = makePaneKey('tab-wa', '22222222-2222-4222-8222-222222222222')

function tab(id: string): TerminalTab {
  return {
    id,
    ptyId: 'pty',
    worktreeId: 'wt-1',
    title: 'Claude',
    customTitle: null,
    color: null,
    sortOrder: 0,
    createdAt: NOW - 60_000,
    launchAgent: 'claude'
  } as TerminalTab
}

function doneEntry(paneKey: string): AgentStatusEntry {
  return {
    state: 'done',
    prompt: 'resume task',
    updatedAt: NOW - 30_000,
    stateStartedAt: NOW - 30_000,
    paneKey,
    agentType: 'claude',
    stateHistory: []
  }
}

function retained(paneKey: string, tabId: string): RetainedAgentEntry {
  return {
    entry: doneEntry(paneKey),
    worktreeId: 'wt-1',
    tab: tab(tabId),
    agentType: 'claude',
    startedAt: NOW - 30_000
  }
}

describe('agent rows of panes whose agent is gone (53)', () => {
  // Why: the 52 run: WB's resume died and left a shell, WA slept normally; both read "done".
  const rows = (notices?: Parameters<typeof buildWorktreeAgentRows>[0]['paneNotices']) =>
    buildWorktreeAgentRows({
      tabs: [tab('tab-wb'), tab('tab-wa')],
      entries: [],
      retained: [retained(WB_PANE, 'tab-wb'), retained(WA_PANE, 'tab-wa')],
      paneNotices: notices,
      now: NOW
    })

  it('shows the failed-resume pane as exited with its waiting message instead of done', () => {
    const built = rows({
      exitedPaneKeys: { [WB_PANE]: true },
      heldMessageCountByPaneKey: { [WB_PANE]: 1 }
    })
    expect(summarizeAgents(built, '2 agents')).toBe('2 agents: 1 done, 1 exited')
    expect(summarizeAgentIdentities(built)).toContain('Claude exited')
    const wb = built.find((row) => row.paneKey === WB_PANE)!
    expect(getAgentRowDotState(wb)).toBe('exited')
    expect(getAgentRowStatusNotice(wb)).toBe(
      'Agent exited · 1 message waiting until an agent runs here again'
    )
  })

  it('keeps reading "done" when nothing says the agent left', () => {
    expect(summarizeAgents(rows(), '2 agents')).toBe('All 2 agents done')
  })

  it('adds a row for held mail in a pane that kept no status row', () => {
    const built = buildWorktreeAgentRows({
      tabs: [tab('tab-wb')],
      entries: [],
      retained: [],
      paneNotices: {
        exitedPaneKeys: { [WB_PANE]: true },
        heldMessageCountByPaneKey: { [WB_PANE]: 2 }
      },
      now: NOW
    })
    expect(built).toHaveLength(1)
    expect(built[0]).toMatchObject({ paneKey: WB_PANE, agentExited: true, heldMessageCount: 2 })
    expect(getAgentRowStatusNotice(built[0])).toBe(
      'Agent exited · 2 messages waiting until an agent runs here again'
    )
  })

  it('never marks a working row exited from an older shell reading', () => {
    const built = buildWorktreeAgentRows({
      tabs: [tab('tab-wb')],
      entries: [{ ...doneEntry(WB_PANE), state: 'working', updatedAt: NOW, stateStartedAt: NOW }],
      retained: [],
      paneNotices: { exitedPaneKeys: { [WB_PANE]: true } },
      now: NOW
    })
    expect(getAgentRowDotState(built[0])).toBe('working')
  })
})

describe('pane notice selectors and store (53)', () => {
  it('forgets an older shell reading once the pane reports a working agent (54, I)', () => {
    const store = createTestStore()
    store.setState({ tabsByWorktree: { 'wt-1': [tab('tab-wb')] } })
    const report = (state: 'working' | 'done', updatedAt: number): void =>
      store
        .getState()
        .setAgentStatus(WB_PANE, { state, prompt: 'next', agentType: 'claude' }, undefined, {
          updatedAt,
          stateStartedAt: updatedAt
        })
    store.getState().setPaneForegroundAgent(WB_PANE, { agent: null, shellForeground: true })

    report('done', NOW - 2)
    expect(selectExitedAgentPaneKeysForWorktree(store.getState(), 'wt-1')).toEqual({
      [WB_PANE]: true
    })
    report('working', NOW - 1)
    report('done', NOW)
    expect(selectExitedAgentPaneKeysForWorktree(store.getState(), 'wt-1')).toEqual({})
  })

  it('collects shell-foreground and failed-resume panes of one worktree only', () => {
    const store = createTestStore()
    store.setState({
      tabsByWorktree: { 'wt-1': [tab('tab-wb'), tab('tab-wa')], 'wt-2': [tab('tab-x')] }
    })
    const otherPane = makePaneKey('tab-x', '33333333-3333-4333-8333-333333333333')
    store.getState().setPaneForegroundAgent(WA_PANE, { agent: null, shellForeground: true })
    store.getState().setPaneForegroundAgent(otherPane, { agent: null, shellForeground: true })
    store
      .getState()
      .setHeldOrchestrationMessages({ paneKey: WB_PANE, heldMessageCount: 3, resumeFailed: true })

    expect(selectExitedAgentPaneKeysForWorktree(store.getState(), 'wt-1')).toEqual({
      [WA_PANE]: true,
      [WB_PANE]: true
    })
    expect(selectHeldMessageCountsForWorktree(store.getState(), 'wt-1')).toEqual({ [WB_PANE]: 3 })

    store
      .getState()
      .setHeldOrchestrationMessages({ paneKey: WB_PANE, heldMessageCount: 0, resumeFailed: false })
    expect(store.getState().heldOrchestrationMessagesByPaneKey).toEqual({})
  })
})
