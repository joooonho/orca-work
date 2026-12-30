import { describe, expect, it } from 'vitest'
import { getAgentRowDotState } from '@/lib/agent-row-display-state'
import { keepRowOfWokenAgent } from '@/lib/woken-agent-row'
import { createTestStore } from '@/store/slices/store-test-helpers'
import type { SleepingAgentSessionRecord } from '../../../../shared/agent-session-resume'
import { makePaneKey } from '../../../../shared/stable-pane-id'
import type { TerminalTab } from '../../../../shared/types'
import { buildWorktreeAgentRows } from './worktree-agent-rows'
import {
  selectExitedAgentPaneKeysForWorktree,
  selectHibernatedAgentRecordsForWorktree
} from './worktree-agent-pane-notice-selectors'
import {
  selectLiveAgentStatusEntriesForWorktree,
  selectRetainedAgentEntriesForWorktree
} from './worktree-agent-row-selectors'

const SLEPT_AT = 1_800_000_000_000
const PANE = makePaneKey('tab-1', '11111111-1111-4111-8111-111111111111')
const TAB = {
  id: 'tab-1',
  ptyId: null,
  worktreeId: 'wt-1',
  title: 'Claude',
  customTitle: null,
  color: null,
  sortOrder: 0,
  createdAt: SLEPT_AT - 60_000,
  launchAgent: 'claude'
} as TerminalTab
const RECORD: SleepingAgentSessionRecord = {
  paneKey: PANE,
  tabId: 'tab-1',
  worktreeId: 'wt-1',
  agent: 'claude',
  providerSession: { key: 'session_id', id: 'session-1' },
  prompt: 'count to nine',
  lastAssistantMessage: '7, 8, 9',
  state: 'done',
  capturedAt: SLEPT_AT + 1_000,
  updatedAt: SLEPT_AT,
  origin: 'worktree-sleep'
}

type Store = ReturnType<typeof createTestStore>

/** A store as it is after an app restart: the sleeping record is all that is left of the agent. */
function restartedStore(record: SleepingAgentSessionRecord = RECORD): Store {
  const store = createTestStore()
  store.setState({
    tabsByWorktree: { 'wt-1': [TAB] },
    sleepingAgentSessionsByPaneKey: { [record.paneKey]: record }
  })
  return store
}

function wake(store: Store, record: SleepingAgentSessionRecord = RECORD): void {
  keepRowOfWokenAgent(store.getState(), record, PANE)
  store.getState().clearSleepingAgentSession(record.paneKey)
}

function report(store: Store, state: 'done' | 'working', updatedAt: number): void {
  store.getState().setAgentStatus(
    PANE,
    {
      state,
      prompt: 'count to nine',
      agentType: 'claude',
      ...(state === 'done' ? { lastAssistantMessage: '7, 8, 9' } : {})
    },
    undefined,
    { updatedAt, stateStartedAt: updatedAt },
    { tabId: 'tab-1', worktreeId: 'wt-1' }
  )
}

function rows(store: Store): ReturnType<typeof buildWorktreeAgentRows> {
  const state = store.getState()
  return buildWorktreeAgentRows({
    tabs: state.tabsByWorktree['wt-1'] ?? [],
    entries: selectLiveAgentStatusEntriesForWorktree(state, 'wt-1'),
    retained: selectRetainedAgentEntriesForWorktree(state, 'wt-1'),
    paneNotices: {
      exitedPaneKeys: selectExitedAgentPaneKeysForWorktree(state, 'wt-1'),
      hibernatedRecordByPaneKey: selectHibernatedAgentRecordsForWorktree(state, 'wt-1')
    },
    now: SLEPT_AT + 60_000
  })
}

describe('rows of agents woken after an app restart (54, J)', () => {
  it('stays Done with the title and answer it slept on, without any new work', () => {
    const store = restartedStore()
    expect(rows(store).map(getAgentRowDotState)).toEqual(['sleeping'])
    wake(store)
    expect(rows(store).map(getAgentRowDotState)).toEqual(['done'])
    expect(rows(store)[0].entry).toMatchObject({
      prompt: 'count to nine',
      lastAssistantMessage: '7, 8, 9'
    })
  })

  it('shows a failed resume as exited', () => {
    const store = restartedStore()
    wake(store)
    store.getState().setPaneForegroundAgent(PANE, { agent: null, shellForeground: true })
    expect(rows(store).map(getAgentRowDotState)).toEqual(['exited'])
  })

  it('keeps the row of a replayed completion out of the status a failed resume drops', () => {
    const store = restartedStore()
    report(store, 'done', SLEPT_AT)
    wake(store)
    expect(store.getState().agentStatusByPaneKey[PANE]).toBeUndefined()
    expect(rows(store).map(getAgentRowDotState)).toEqual(['done'])
  })

  it('turns Working as soon as a working hook arrives', () => {
    const store = restartedStore()
    wake(store)
    report(store, 'working', SLEPT_AT + 30_000)
    expect(rows(store).map(getAgentRowDotState)).toEqual(['working'])
  })

  it('leaves a newer status of the pane alone', () => {
    const store = restartedStore()
    report(store, 'working', SLEPT_AT + 30_000)
    wake(store)
    expect(rows(store).map(getAgentRowDotState)).toEqual(['working'])
  })

  it('moves the row of a legacy record to the pane that resumed it', () => {
    const legacy = { ...RECORD, paneKey: 'tab-1:1' }
    const store = restartedStore(legacy)
    wake(store, legacy)
    expect(rows(store).map((row) => row.paneKey)).toEqual([PANE])
  })

  it('drops the row with its tab, also when the tab closed while the agent was waking', () => {
    const woken = restartedStore()
    wake(woken)
    expect(rows(woken)).toHaveLength(1)
    woken.getState().closeTab('tab-1')
    expect(rows(woken)).toEqual([])

    const closing = restartedStore()
    closing.getState().closeTab('tab-1')
    wake(closing)
    expect(rows(closing)).toEqual([])
  })

  it('makes no row once the record is gone, or for an agent put to sleep mid-turn', () => {
    const cleared = restartedStore()
    cleared.getState().clearSleepingAgentSession(PANE)
    wake(cleared)
    expect(rows(cleared)).toEqual([])

    const midTurn = { ...RECORD, state: 'working' as const }
    const store = restartedStore(midTurn)
    wake(store, midTurn)
    expect(rows(store)).toEqual([])
  })
})
