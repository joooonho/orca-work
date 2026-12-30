import { orderGroupsLikeLnb } from '../../../../shared/work-lnb-order'
import type {
  DashboardCard,
  DashboardWork,
  DashboardWorkRoomSend
} from '../../../../shared/dashboard-snapshot'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import type { FolderWorkspace } from '../../../../shared/types'
import type { CardWithRow } from './dashboard-card-lineage'
import type { DashboardAgentRow } from './useDashboardData'

/** Kept small: Agent World only animates the latest few sends. */
export const MAX_WORLD_ROOM_SENDS = 20

type ExtrasState = {
  projectGroups?: readonly {
    id: string
    name: string
    color: string | null
    tabOrder: number
    parentGroupId?: string | null
    status?: string
  }[]
  folderWorkspaces?: readonly FolderWorkspace[]
  repos?: readonly { id: string; displayName: string }[]
  worktreesByRepo?: Record<
    string,
    readonly {
      id: string
      displayName: string
      isArchived: boolean
      projectGroupId?: string | null
    }[]
  >
}

/** Folders of each Work, primary first (the earliest one, as the Work list picks it). */
export function workDocumentFolders(
  state: ExtrasState,
  workIds: ReadonlySet<string>
): Map<string, FolderWorkspace[]> {
  const byWork = new Map<string, FolderWorkspace[]>()
  for (const folder of state.folderWorkspaces ?? []) {
    if (folder.isArchived || !workIds.has(folder.projectGroupId)) {
      continue
    }
    const list = byWork.get(folder.projectGroupId) ?? []
    list.push(folder)
    byWork.set(folder.projectGroupId, list)
  }
  for (const list of byWork.values()) {
    list.sort((a, b) => a.createdAt - b.createdAt)
  }
  return byWork
}

export function buildDashboardWorks(
  state: ExtrasState,
  workIds: ReadonlySet<string>,
  foldersByWork: ReadonlyMap<string, FolderWorkspace[]>
): DashboardWork[] {
  const works = new Map<string, DashboardWork>()
  for (const group of state.projectGroups ?? []) {
    if (workIds.has(group.id)) {
      works.set(group.id, {
        id: group.id,
        name: group.name,
        color: group.color ?? null,
        documentFolders: (foldersByWork.get(group.id) ?? []).map(({ id, name }) => ({ id, name })),
        projects: []
      })
    }
  }
  for (const repo of state.repos ?? []) {
    for (const worktree of state.worktreesByRepo?.[repo.id] ?? []) {
      const work = worktree.projectGroupId ? works.get(worktree.projectGroupId) : undefined
      if (work && !worktree.isArchived) {
        work.projects.push({
          worktreeId: worktree.id,
          repoId: repo.id,
          repoName: repo.displayName,
          worktreeName: worktree.displayName
        })
      }
    }
  }
  // Why: Agent World floors mirror the Work-mode LNB — its in-progress filter and its
  // tree order (drag order, then name). Hidden Works stay listed (inLnb false) so their
  // agents are still known to belong to a Work rather than the common floor.
  const ordered = orderGroupsLikeLnb(state.projectGroups ?? [])
  const shown = ordered.flatMap((group) => {
    const work = works.get(group.id)
    return work ? [{ ...work, inLnb: true }] : []
  })
  const shownIds = new Set(shown.map((work) => work.id))
  const rest = [...works.values()]
    .filter((work) => !shownIds.has(work.id))
    .map((work) => ({ ...work, inLnb: false }))
  return [...shown, ...rest]
}

/** Agents running in a Work's document folders: the PM and its extra sessions. */
export function buildWorkSessionEntries(
  foldersByWork: ReadonlyMap<string, FolderWorkspace[]>,
  workNames: ReadonlyMap<string, string>,
  rowsFor: (workspaceKey: string) => DashboardAgentRow[],
  toCard: (row: DashboardAgentRow, folder: FolderWorkspace, workName: string) => DashboardCard
): { sessions: CardWithRow[]; subAgents: CardWithRow[] } {
  const sessions: CardWithRow[] = []
  const subAgents: CardWithRow[] = []
  for (const [workId, folders] of foldersByWork) {
    const workName = workNames.get(workId) ?? workId
    for (const folder of folders) {
      for (const row of rowsFor(folderWorkspaceKey(folder.id))) {
        const entry = { card: toCard(row, folder, workName), row }
        ;(row.rowSource === 'subagent' ? subAgents : sessions).push(entry)
      }
    }
  }
  return { sessions, subAgents }
}

/** Ring buffer of recent sends, fed from `workRoomSends.onChanged` in the main window. */
export function rememberRoomSend(
  sends: readonly DashboardWorkRoomSend[],
  next: DashboardWorkRoomSend
): DashboardWorkRoomSend[] {
  const kept = sends.filter((send) => send.id !== next.id)
  kept.push(next)
  return kept.slice(-MAX_WORLD_ROOM_SENDS)
}
