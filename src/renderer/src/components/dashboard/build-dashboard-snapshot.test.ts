import { describe, expect, it } from 'vitest'
import { buildDashboardSnapshot, type DashboardSnapshotState } from './build-dashboard-snapshot'
import {
  AGENT_STATUS_STALE_AFTER_MS,
  type AgentStatusEntry
} from '../../../../shared/agent-status-types'
import { makePaneKey } from '../../../../shared/stable-pane-id'

const NOW = 1_000_000_000
const TAB_ID = 'tab1'
const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const GONE_LEAF_ID = '22222222-2222-4222-8222-222222222222'
const PANE_KEY = makePaneKey(TAB_ID, LEAF_ID)

function entry(overrides: Partial<AgentStatusEntry>): AgentStatusEntry {
  return {
    paneKey: PANE_KEY,
    state: 'working',
    prompt: 'do the thing',
    updatedAt: NOW,
    stateStartedAt: NOW - 5000,
    stateHistory: [],
    agentType: 'claude',
    tabId: TAB_ID,
    worktreeId: 'w1',
    ...overrides
  }
}

function tab(): unknown {
  return {
    id: TAB_ID,
    ptyId: 'pty1',
    worktreeId: 'w1',
    title: 'agent',
    customTitle: null,
    color: null,
    sortOrder: 0,
    createdAt: NOW
  }
}

function baseState(overrides: Partial<DashboardSnapshotState>): DashboardSnapshotState {
  return {
    repos: [{ id: 'r1', path: '/r1', displayName: 'Repo One', badgeColor: '#000' }],
    worktreesByRepo: { r1: [{ id: 'w1', displayName: 'wt-one', isArchived: false }] },
    tabsByWorktree: { w1: [tab()] },
    agentStatusByPaneKey: {},
    retainedAgentsByPaneKey: {},
    migrationUnsupportedByPtyId: {},
    runtimeAgentOrchestrationByPaneKey: {},
    terminalLayoutsByTabId: {
      [TAB_ID]: {
        root: { type: 'leaf', leafId: LEAF_ID },
        activeLeafId: LEAF_ID,
        ptyIdsByLeafId: { [LEAF_ID]: 'pty1' }
      }
    },
    ptyIdsByTabId: { [TAB_ID]: ['pty1'] },
    runtimePaneTitlesByTabId: {},
    acknowledgedAgentsByPaneKey: {},
    ...overrides
  } as unknown as DashboardSnapshotState
}

describe('buildDashboardSnapshot', () => {
  it('maps a live working agent to the working bucket with a resolved ptyId', () => {
    const snapshot = buildDashboardSnapshot(
      baseState({
        agentStatusByPaneKey: {
          [PANE_KEY]: entry({ state: 'working', lastAssistantMessage: 'Working on it now' })
        }
      }),
      NOW
    )
    expect(snapshot.cards).toHaveLength(1)
    const card = snapshot.cards[0]
    expect(card.bucket).toBe('working')
    expect(card.dotState).toBe('working')
    expect(card.ptyId).toBe('pty1')
    expect(card.worktreeName).toBe('wt-one')
    expect(card.repoName).toBe('Repo One')
    expect(card.leafId).toBe(LEAF_ID)
    expect(card.lastUserMessage).toBe('do the thing')
    expect(card.lastAgentMessage).toBe('Working on it now')
    // Column ordering key: when the agent entered its current state.
    expect(card.stateChangedAt).toBe(NOW - 5000)
    // No ack yet → unseen, mirroring the sidebar's unvisited signal.
    expect(card.unseen).toBe(true)
  })

  it('carries the provider session so viewers can tail the transcript', () => {
    const snapshot = buildDashboardSnapshot(
      baseState({
        agentStatusByPaneKey: {
          [PANE_KEY]: entry({
            providerSession: {
              key: 'session_id',
              id: 'sess-1',
              transcriptPath: '/home/u/.claude/projects/p/sess-1.jsonl'
            }
          })
        }
      }),
      NOW
    )
    expect(snapshot.cards[0].sessionId).toBe('sess-1')
    expect(snapshot.cards[0].transcriptPath).toBe('/home/u/.claude/projects/p/sess-1.jsonl')
    const bare = buildDashboardSnapshot(
      baseState({ agentStatusByPaneKey: { [PANE_KEY]: entry({}) } }),
      NOW
    )
    expect(bare.cards[0].sessionId).toBeUndefined()
  })

  it('nulls ptyId when the layout entry points at a dead pty', () => {
    const snapshot = buildDashboardSnapshot(
      baseState({
        agentStatusByPaneKey: { [PANE_KEY]: entry({}) },
        // Layout still remembers pty1 (it survives restarts), but the live
        // set says that pty is gone — e.g. a parked tab after an app restart.
        ptyIdsByTabId: { [TAB_ID]: [] }
      }),
      NOW
    )
    expect(snapshot.cards[0].ptyId).toBeNull()
  })

  it('mutes unseen once the agent is acknowledged after its state change', () => {
    const snapshot = buildDashboardSnapshot(
      baseState({
        agentStatusByPaneKey: { [PANE_KEY]: entry({}) },
        acknowledgedAgentsByPaneKey: { [PANE_KEY]: NOW - 1000 }
      }),
      NOW
    )
    // ack (NOW-1000) is after stateStartedAt (NOW-5000) → seen.
    expect(snapshot.cards[0].unseen).toBe(false)
  })

  it('does not mark title-derived rows unseen from synthetic timestamps', () => {
    const snapshot = buildDashboardSnapshot(
      baseState({
        agentStatusByPaneKey: {},
        runtimePaneTitlesByTabId: {
          [TAB_ID]: { 1: '⠋ Claude Code' }
        }
      }),
      NOW
    )

    expect(snapshot.cards).toHaveLength(1)
    expect(snapshot.cards[0].startedAt).toBe(0)
    expect(snapshot.cards[0].unseen).toBe(false)
  })

  it.each(['blocked', 'waiting'] as const)(
    'routes %s agents to the attention bucket with an ask summary',
    (state) => {
      const snapshot = buildDashboardSnapshot(
        baseState({
          agentStatusByPaneKey: {
            [PANE_KEY]: entry({ state, interactivePrompt: 'Approve deploy?' })
          }
        }),
        NOW
      )
      expect(snapshot.cards[0].bucket).toBe('attention')
      expect(snapshot.cards[0].dotState).toBe(state)
      expect(snapshot.cards[0].askSummary).toBe('Approve deploy?')
    }
  )

  it('decays a stale working agent to the idle bucket', () => {
    const snapshot = buildDashboardSnapshot(
      baseState({
        agentStatusByPaneKey: {
          [PANE_KEY]: entry({
            state: 'working',
            updatedAt: NOW - AGENT_STATUS_STALE_AFTER_MS - 1000
          })
        }
      }),
      NOW
    )
    expect(snapshot.cards[0].bucket).toBe('idle')
    expect(snapshot.cards[0].dotState).toBe('idle')
  })

  it('folds retained done agents into the idle bucket, keeping a done dot', () => {
    const donePaneKey = makePaneKey(TAB_ID, GONE_LEAF_ID)
    const snapshot = buildDashboardSnapshot(
      baseState({
        retainedAgentsByPaneKey: {
          [donePaneKey]: {
            entry: entry({ paneKey: donePaneKey, state: 'done' }),
            worktreeId: 'w1',
            tab: tab() as never,
            agentType: 'claude',
            startedAt: NOW - 60_000
          } as never
        }
      }),
      NOW
    )
    const done = snapshot.cards.find((c) => c.dotState === 'done')
    expect(done).toBeDefined()
    expect(done?.bucket).toBe('idle')
  })
})

describe('buildDashboardSnapshot world extras', () => {
  const PM_TAB = 'tab-pm'
  const PM_LEAF = '33333333-3333-4333-8333-333333333333'
  const PM_PANE = makePaneKey(PM_TAB, PM_LEAF)

  function workState(): DashboardSnapshotState {
    return baseState({
      worktreesByRepo: {
        r1: [{ id: 'w1', displayName: 'wt-one', isArchived: false, projectGroupId: 'g1' }]
      } as never,
      projectGroups: [
        { id: 'g1', name: 'Launch', color: '#123456', createdFrom: 'manual' },
        { id: 'scan', name: 'Imported', color: null, createdFrom: 'folder-scan' }
      ] as never,
      folderWorkspaces: [
        { id: 'f-late', projectGroupId: 'g1', name: 'Notes', isArchived: false, createdAt: 9 },
        { id: 'f1', projectGroupId: 'g1', name: 'Docs', isArchived: false, createdAt: 1 }
      ] as never,
      tabsByWorktree: {
        w1: [tab()],
        'folder:f1': [
          { ...(tab() as object), id: PM_TAB, ptyId: 'pty-pm', worktreeId: 'folder:f1' }
        ]
      } as never,
      terminalLayoutsByTabId: {
        [TAB_ID]: {
          root: { type: 'leaf', leafId: LEAF_ID },
          activeLeafId: LEAF_ID,
          ptyIdsByLeafId: { [LEAF_ID]: 'pty1' }
        },
        [PM_TAB]: {
          root: { type: 'leaf', leafId: PM_LEAF },
          activeLeafId: PM_LEAF,
          ptyIdsByLeafId: { [PM_LEAF]: 'pty-pm' }
        }
      } as never,
      ptyIdsByTabId: { [TAB_ID]: ['pty1'], [PM_TAB]: ['pty-pm'] },
      agentStatusByPaneKey: {
        [PANE_KEY]: entry({
          terminalHandle: 'h-worker',
          orchestration: { parentTerminalHandle: 'h-pm' } as never
        }),
        [PM_PANE]: entry({
          paneKey: PM_PANE,
          tabId: PM_TAB,
          worktreeId: 'folder:f1',
          terminalHandle: 'h-pm'
        })
      }
    })
  }

  it('leaves the kanban snapshot unchanged unless world extras are asked for', () => {
    const snapshot = buildDashboardSnapshot(workState(), NOW)
    expect(snapshot.world).toBeUndefined()
    expect(snapshot.cards.map((c) => c.paneKey)).toEqual([PANE_KEY])
    expect(snapshot.cards[0].workId).toBe('g1')
  })

  it('adds Works, PM sessions from the document folder, and parent links', () => {
    const roomSends = [{ id: 's1', workId: 'g1', roomLabel: '#dev', state: 'sent', at: 1 }]
    const snapshot = buildDashboardSnapshot(workState(), NOW, { world: { roomSends } })
    expect(snapshot.world?.works).toEqual([
      {
        id: 'g1',
        name: 'Launch',
        color: '#123456',
        inLnb: true,
        documentFolders: [
          { id: 'f1', name: 'Docs' },
          { id: 'f-late', name: 'Notes' }
        ],
        projects: [{ worktreeId: 'w1', repoId: 'r1', repoName: 'Repo One', worktreeName: 'wt-one' }]
      }
    ])
    const pm = snapshot.world?.sessionCards[0]
    expect(pm).toMatchObject({
      paneKey: PM_PANE,
      workId: 'g1',
      folderWorkspaceId: 'f1',
      worktreeId: 'folder:f1',
      repoName: 'Launch',
      worktreeName: 'Docs',
      ptyId: 'pty-pm'
    })
    // The worker was dispatched by the PM in another workspace.
    expect(snapshot.cards[0].parentPaneKey).toBe(PM_PANE)
    expect(snapshot.world?.roomSends).toEqual(roomSends)
  })
})
