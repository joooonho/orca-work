import type { AppState } from '@/store/types'
import type {
  DashboardBucket,
  DashboardCard,
  DashboardCardDotState,
  DashboardSnapshot,
  DashboardWorkRoomSend
} from '../../../../shared/dashboard-snapshot'
import { parsePaneKey } from '../../../../shared/stable-pane-id'
import { isWorkGroup } from '../../../../shared/project-groups'
import { migrationUnsupportedToAgentStatusEntry } from '@/lib/migration-unsupported-agent-entry'
import { applyAgentRowLineage } from './agent-row-lineage'
import { lastEnteredDoneAt } from './agent-finished-timestamp'
import type { DashboardAgentRow } from './useDashboardData'
import { linkCardParents, type CardWithRow } from './dashboard-card-lineage'
import {
  buildDashboardWorks,
  buildWorkSessionEntries,
  workDocumentFolders
} from './build-dashboard-world-extras'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import { buildWorktreeAgentRows } from '../sidebar/worktree-agent-rows'
import {
  selectLiveAgentStatusEntriesForWorktree,
  selectMigrationUnsupportedEntriesForWorktree,
  selectRetainedAgentEntriesForWorktree,
  selectRuntimeAgentOrchestrationForWorktree,
  selectTerminalLayoutsForWorktree
} from '../sidebar/worktree-agent-row-selectors'
import {
  selectLivePtyIdsForWorktree,
  selectRuntimePaneTitlesForWorktree
} from '../sidebar/worktree-card-status-inputs'

/** The store slices the snapshot builder reads. Kept as a Pick so unit tests
 *  can pass a partial store without constructing the whole AppState. */
export type DashboardSnapshotState = Pick<
  AppState,
  | 'repos'
  | 'worktreesByRepo'
  | 'tabsByWorktree'
  | 'agentStatusByPaneKey'
  | 'retainedAgentsByPaneKey'
  | 'migrationUnsupportedByPtyId'
  | 'runtimeAgentOrchestrationByPaneKey'
  | 'terminalLayoutsByTabId'
  | 'ptyIdsByTabId'
  | 'runtimePaneTitlesByTabId'
  | 'acknowledgedAgentsByPaneKey'
> &
  Partial<Pick<AppState, 'projectGroups' | 'folderWorkspaces'>>

function bucketForState(state: DashboardAgentRow['state']): DashboardBucket {
  switch (state) {
    case 'working':
      return 'working'
    // 'done' folds into Idle — it's only reported when a completion hook fires,
    // so it's not a reliable standalone column. The card keeps a done dot.
    case 'done':
    case 'idle':
      return 'idle'
    // blocked | waiting — the agent needs the user.
    case 'blocked':
    case 'waiting':
      return 'attention'
  }
}

function rowTask(row: DashboardAgentRow): string {
  return (row.entry.orchestration?.taskTitle ?? '').trim() || (row.entry.prompt ?? '').trim()
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = (value ?? '').trim()
  return trimmed.length > 0 ? trimmed : undefined
}

/** Agent rows of one workspace (a worktree id or a `folder:<id>` key), lineage-ordered. */
export function buildWorkspaceAgentRows(
  state: DashboardSnapshotState,
  workspaceKey: string,
  now: number
): DashboardAgentRow[] {
  const liveEntries = selectLiveAgentStatusEntriesForWorktree(state, workspaceKey)
  const migrationUnsupported = selectMigrationUnsupportedEntriesForWorktree(state, workspaceKey)
  const entries =
    migrationUnsupported.length > 0
      ? [
          ...liveEntries,
          ...migrationUnsupported.flatMap((unsupported) => {
            const entry = migrationUnsupportedToAgentStatusEntry(unsupported)
            return entry ? [entry] : []
          })
        ]
      : liveEntries
  return applyAgentRowLineage(
    buildWorktreeAgentRows({
      tabs: state.tabsByWorktree[workspaceKey] ?? [],
      entries,
      retained: selectRetainedAgentEntriesForWorktree(state, workspaceKey),
      runtimePaneTitlesByTabId: selectRuntimePaneTitlesForWorktree(state, workspaceKey),
      ptyIdsByTabId: selectLivePtyIdsForWorktree(state, workspaceKey),
      terminalLayoutsByTabId: selectTerminalLayoutsForWorktree(state, workspaceKey),
      runtimeAgentOrchestrationByPaneKey: selectRuntimeAgentOrchestrationForWorktree(
        state,
        workspaceKey
      ),
      now
    })
  )
}

export type CardLocation = {
  repoId: string
  worktreeId: string
  repoName: string
  worktreeName: string
  workId?: string
  folderWorkspaceId?: string
}

/** Session locator for transcript viewers (Agent World's monitor panel). */
function providerSessionFields(
  row: DashboardAgentRow
): Pick<DashboardCard, 'sessionId' | 'transcriptPath'> {
  // Why: a subagent row borrows its parent's entry, so its session is not its own.
  const session = row.rowSource === 'subagent' ? undefined : row.entry.providerSession
  if (!session?.id) {
    return {}
  }
  const transcriptPath = session.transcriptPath?.trim()
  return {
    sessionId: session.id,
    ...(transcriptPath?.endsWith('.jsonl') ? { transcriptPath } : {})
  }
}

/** One presentational card for an agent row. */
export function cardFromRow(
  state: DashboardSnapshotState,
  row: DashboardAgentRow,
  location: CardLocation
): DashboardCard {
  // Title-derived rows (a live pane read only from its terminal title, no
  // agent-hook status) carry synthetic prompt/lastAssistantMessage — the
  // agent LABEL and a status word like "Idle". They're marked by
  // startedAt === 0, and must NOT be shown as real conversation.
  const isTitleDerived = row.startedAt === 0
  const routingPaneKey = row.activationPaneKey ?? row.paneKey
  const parsed = parsePaneKey(routingPaneKey)
  const tabId = parsed?.tabId ?? row.tab.id
  const leafId = parsed?.leafId ?? null
  const layoutPtyId =
    (leafId ? state.terminalLayoutsByTabId?.[tabId]?.ptyIdsByLeafId?.[leafId] : undefined) ?? null
  // Layout entries survive app restarts, but their PTYs may not (parked
  // tabs keep the pre-restart id). Only advertise a pty the terminal
  // preview can actually serialize — ptyIdsByTabId is the liveness truth.
  const ptyId =
    layoutPtyId && (state.ptyIdsByTabId?.[tabId] ?? []).includes(layoutPtyId) ? layoutPtyId : null
  const bucket = bucketForState(row.state)
  return {
    paneKey: row.paneKey,
    ptyId,
    agentType: row.agentType,
    bucket,
    dotState: row.state as DashboardCardDotState,
    task: isTitleDerived ? '' : rowTask(row),
    repoId: location.repoId,
    worktreeId: location.worktreeId,
    tabId,
    leafId,
    repoName: location.repoName,
    worktreeName: location.worktreeName,
    lastUserMessage: isTitleDerived ? undefined : nonEmpty(row.entry.prompt),
    lastAgentMessage: isTitleDerived ? undefined : nonEmpty(row.entry.lastAssistantMessage),
    startedAt: row.startedAt,
    finishedAt: lastEnteredDoneAt(row),
    stateChangedAt: row.entry.stateStartedAt || row.startedAt,
    // Same derivation as WorktreeCardAgents' unvisitedByPaneKey, so the
    // board and the sidebar bold/mute the same agents at the same time.
    unseen:
      !isTitleDerived &&
      (state.acknowledgedAgentsByPaneKey?.[row.paneKey] ?? 0) < row.entry.stateStartedAt,
    askSummary: bucket === 'attention' ? (row.entry.interactivePrompt ?? undefined) : undefined,
    toolName: isTitleDerived ? undefined : nonEmpty(row.entry.toolName),
    terminalHandle: nonEmpty(row.entry.terminalHandle),
    displayName: nonEmpty(row.entry.orchestration?.displayName),
    ...(location.workId ? { workId: location.workId } : {}),
    ...(location.folderWorkspaceId ? { folderWorkspaceId: location.folderWorkspaceId } : {}),
    ...providerSessionFields(row)
  }
}

/** Work ids only for real Works; folder-scan groups are plain sidebar folders. */
export function workGroupIds(state: DashboardSnapshotState): Set<string> {
  return new Set((state.projectGroups ?? []).filter(isWorkGroup).map((group) => group.id))
}

/**
 * Derive the serializable dashboard snapshot from the live renderer store.
 * Reuses the exact per-worktree row machinery the sidebar uses
 * (buildWorktreeAgentRows + the indexed selectors), then flattens every
 * worktree's rows into presentational cards. Subagent/child rows are excluded
 * from the board (out of scope for v1).
 */
export function buildDashboardSnapshot(
  state: DashboardSnapshotState,
  now: number,
  options?: { world?: { roomSends: readonly DashboardWorkRoomSend[] } }
): DashboardSnapshot {
  const linked: CardWithRow[] = []
  const subAgents: CardWithRow[] = []
  const works = workGroupIds(state)

  for (const repo of state.repos ?? []) {
    for (const worktree of state.worktreesByRepo?.[repo.id] ?? []) {
      if (worktree.isArchived) {
        continue
      }
      const workId =
        worktree.projectGroupId && works.has(worktree.projectGroupId)
          ? worktree.projectGroupId
          : undefined
      for (const row of buildWorkspaceAgentRows(state, worktree.id, now)) {
        // Child rows have no pane of their own; the board lists top-level agents.
        if (row.rowSource === 'subagent' && !options?.world) {
          continue
        }
        const card = cardFromRow(state, row, {
          repoId: repo.id,
          worktreeId: worktree.id,
          repoName: repo.displayName,
          worktreeName: worktree.displayName,
          workId
        })
        ;(row.rowSource === 'subagent' ? subAgents : linked).push({ card, row })
      }
    }
  }

  if (!options?.world) {
    return { generatedAt: now, cards: linkCardParents(linked) }
  }
  const foldersByWork = workDocumentFolders(state, works)
  const workList = buildDashboardWorks(state, works, foldersByWork)
  const sessions = buildWorkSessionEntries(
    foldersByWork,
    new Map(workList.map((work) => [work.id, work.name])),
    (workspaceKey) => buildWorkspaceAgentRows(state, workspaceKey, now),
    (row, folder, workName) =>
      cardFromRow(state, row, {
        // Why: reveal routes on worktreeId; a `folder:` key activates the 문서함 instead.
        repoId: folderWorkspaceKey(folder.id),
        worktreeId: folderWorkspaceKey(folder.id),
        repoName: workName,
        worktreeName: folder.name,
        workId: folder.projectGroupId,
        folderWorkspaceId: folder.id
      })
  )
  const all = linkCardParents([
    ...linked,
    ...sessions.sessions,
    ...subAgents,
    ...sessions.subAgents
  ])
  const projectCount = linked.length
  const sessionCount = sessions.sessions.length
  return {
    generatedAt: now,
    cards: all.slice(0, projectCount),
    world: {
      works: workList,
      sessionCards: all.slice(projectCount, projectCount + sessionCount),
      subAgentCards: all.slice(projectCount + sessionCount),
      roomSends: [...options.world.roomSends]
    }
  }
}
