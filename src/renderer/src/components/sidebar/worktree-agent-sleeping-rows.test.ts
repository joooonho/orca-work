import { describe, expect, it } from 'vitest'
import type { RetainedAgentEntry } from '@/store/slices/agent-status'
import { createTestStore } from '@/store/slices/store-test-helpers'
import { getAgentRowDotState } from '@/lib/agent-row-display-state'
import { agentStateLabel } from '@/components/AgentStateDot'
import type { SleepingAgentSessionRecord } from '../../../../shared/agent-session-resume'
import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import { makePaneKey } from '../../../../shared/stable-pane-id'
import type { TerminalTab } from '../../../../shared/types'
import { buildWorktreeAgentRows } from './worktree-agent-rows'
import { summarizeAgentIdentities, summarizeAgents } from './worktree-card-agent-summary'
import { selectHibernatedAgentRecordsForWorktree } from './worktree-agent-pane-notice-selectors'

const NOW = 1_800_000_000_000
const SLEPT_AT = NOW - 30_000
const ASLEEP_PANE = makePaneKey('tab-asleep', '11111111-1111-4111-8111-111111111111')
const AWAKE_PANE = makePaneKey('tab-awake', '22222222-2222-4222-8222-222222222222')

function tab(id: string): TerminalTab {
  return {
    id,
    ptyId: null,
    worktreeId: 'wt-1',
    title: 'Claude',
    customTitle: null,
    color: null,
    sortOrder: 0,
    createdAt: NOW - 60_000,
    launchAgent: 'claude'
  } as TerminalTab
}

function entry(paneKey: string, overrides: Partial<AgentStatusEntry> = {}): AgentStatusEntry {
  return {
    state: 'done',
    prompt: 'count to three',
    lastAssistantMessage: '1, 2, 3',
    updatedAt: SLEPT_AT,
    stateStartedAt: SLEPT_AT,
    paneKey,
    agentType: 'claude',
    stateHistory: [],
    ...overrides
  }
}

function retained(paneKey: string, tabId: string): RetainedAgentEntry {
  return {
    entry: entry(paneKey),
    worktreeId: 'wt-1',
    tab: tab(tabId),
    agentType: 'claude',
    startedAt: SLEPT_AT
  }
}

function record(overrides: Partial<SleepingAgentSessionRecord> = {}): SleepingAgentSessionRecord {
  return {
    paneKey: ASLEEP_PANE,
    tabId: 'tab-asleep',
    worktreeId: 'wt-1',
    agent: 'claude',
    providerSession: { key: 'session_id', id: 'session-1' },
    prompt: 'count to three',
    lastAssistantMessage: '1, 2, 3',
    state: 'done',
    capturedAt: NOW - 10_000,
    updatedAt: SLEPT_AT,
    origin: 'worktree-sleep',
    ...overrides
  }
}

function build(
  args: Partial<Parameters<typeof buildWorktreeAgentRows>[0]>
): ReturnType<typeof buildWorktreeAgentRows> {
  return buildWorktreeAgentRows({
    tabs: [tab('tab-asleep'), tab('tab-awake')],
    entries: [],
    retained: [],
    now: NOW,
    ...args
  })
}

describe('sleeping agent rows (54)', () => {
  const asleep = { hibernatedRecordByPaneKey: { [ASLEEP_PANE]: record() } }

  it('tells a sleeping agent apart from one that rests with its process alive', () => {
    const rows = build({
      entries: [entry(AWAKE_PANE)],
      retained: [retained(ASLEEP_PANE, 'tab-asleep')],
      paneNotices: asleep
    })
    expect(summarizeAgents(rows, '2 agents')).toBe('2 agents: 1 done, 1 sleeping')
    expect(summarizeAgentIdentities(rows)).toContain('Claude sleeping')
    const row = rows.find((candidate) => candidate.paneKey === ASLEEP_PANE)!
    expect(getAgentRowDotState(row)).toBe('sleeping')
    expect(agentStateLabel('sleeping')).toBe('Done, sleeping')
    expect(row.entry).toMatchObject({ prompt: 'count to three', lastAssistantMessage: '1, 2, 3' })
  })

  it('keeps a row for a sleeping pane that has no status row, as after an app restart', () => {
    const rows = build({ paneNotices: asleep })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      paneKey: ASLEEP_PANE,
      rowSource: 'retained',
      entry: { prompt: 'count to three', lastAssistantMessage: '1, 2, 3' }
    })
    expect(getAgentRowDotState(rows[0])).toBe('sleeping')
  })

  it('adds no row for a sleeping record whose tab is closed', () => {
    expect(build({ tabs: [tab('tab-awake')], paneNotices: asleep })).toEqual([])
  })

  it('shows working as soon as the woken agent starts a turn', () => {
    const rows = build({
      entries: [entry(ASLEEP_PANE, { state: 'working', updatedAt: NOW, stateStartedAt: NOW })],
      paneNotices: asleep
    })
    expect(rows.map(getAgentRowDotState)).toEqual(['working'])
  })

  it('ignores a leftover record older than what the pane reported since', () => {
    const rows = build({
      entries: [entry(ASLEEP_PANE, { updatedAt: NOW, stateStartedAt: NOW })],
      paneNotices: asleep
    })
    expect(rows.map(getAgentRowDotState)).toEqual(['done'])
  })

  it('lets a failed resume win over sleeping', () => {
    const rows = build({
      retained: [retained(ASLEEP_PANE, 'tab-asleep')],
      paneNotices: { ...asleep, exitedPaneKeys: { [ASLEEP_PANE]: true } }
    })
    expect(rows.map(getAgentRowDotState)).toEqual(['exited'])
  })

  it('does not claim background tasks still run in a sleeping pane', () => {
    const rows = build({
      entries: [entry(ASLEEP_PANE, { backgroundTaskCount: 1 })],
      paneNotices: asleep
    })
    expect(rows.map(getAgentRowDotState)).toEqual(['sleeping'])
  })
})

describe('sleeping record selector and store (54)', () => {
  it('selects only completed hibernation records of the worktree', () => {
    const other = makePaneKey('tab-awake', '33333333-3333-4333-8333-333333333333')
    const select = (records: SleepingAgentSessionRecord[]) =>
      Object.keys(
        selectHibernatedAgentRecordsForWorktree(
          {
            sleepingAgentSessionsByPaneKey: Object.fromEntries(records.map((r) => [r.paneKey, r]))
          },
          'wt-1'
        )
      )
    expect(select([record(), record({ paneKey: other, worktreeId: 'wt-2' })])).toEqual([
      ASLEEP_PANE
    ])
    // Why: live/quit records mirror running agents, and a mid-turn sleep never finished its work.
    expect(select([record({ origin: 'live' })])).toEqual([])
    expect(select([record({ origin: 'quit' })])).toEqual([])
    expect(select([record({ state: 'working' })])).toEqual([])
  })

  it('keeps the sleeping record when the status it was taken from is replayed', () => {
    const store = createTestStore()
    store.setState({
      tabsByWorktree: { 'wt-1': [tab('tab-asleep')] },
      sleepingAgentSessionsByPaneKey: { [ASLEEP_PANE]: record() }
    })
    const report = (state: 'done' | 'working', updatedAt: number): void =>
      store
        .getState()
        .setAgentStatus(
          ASLEEP_PANE,
          { state, prompt: 'count to three', agentType: 'claude' },
          undefined,
          { updatedAt, stateStartedAt: updatedAt },
          { tabId: 'tab-asleep', worktreeId: 'wt-1' }
        )

    report('done', SLEPT_AT)
    expect(store.getState().sleepingAgentSessionsByPaneKey[ASLEEP_PANE]).toEqual(record())

    report('done', NOW)
    expect(store.getState().sleepingAgentSessionsByPaneKey[ASLEEP_PANE]).toBeUndefined()
  })
})
