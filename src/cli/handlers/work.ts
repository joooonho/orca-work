import type {
  FolderWorkspace,
  ProjectGroup,
  Repo,
  ScheduleItem,
  Worktree
} from '../../shared/types'
import type { RuntimeWorktreeListResult, RuntimeWorktreeRecord } from '../../shared/runtime-types'
import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { getRequiredWorktreeSelector } from '../selectors'
import { workStatusCommand } from './work-status-command'
import { workCreateCommand } from './work-create'
import { workListCommand } from './work-list'
import { resolveWorkGroupId } from './work-group-resolution'
import { toWorkShowIcon, type WorkShowIcon } from './work-show-icon'
import {
  formatWorkSleepingTerminals,
  listWorkSleepingTerminals,
  type WorkShowSleepingTerminal
} from './work-show-sleeping-terminals'
import {
  formatDueLabel,
  getWorkDueState,
  todayIsoDate,
  type WorkDueState
} from '../../shared/work-schedule'
import {
  getScheduleItemState,
  sortScheduleItems,
  type ScheduleItemState
} from '../../shared/schedule-items'
import { getWorkStatus } from '../../shared/work-status'
import { formatWorkLinkedSources } from '../../shared/work-linked-sources'

// Why: the runtime caps `worktree.list` at 200 by default; a PM must see every member.
const WORK_WORKTREE_LIST_LIMIT = 5000

export type WorkShowWorktree = {
  /** Selector for `--worktree id:<worktreeId>`. */
  worktreeId: string
  branch: string
  path: string
  /** The member a PM dispatches to when a task names no branch: the most recently active one. */
  default: boolean
}

export type WorkShowProject = Pick<Repo, 'id' | 'displayName' | 'connectionId' | 'kind'> & {
  worktrees: WorkShowWorktree[]
}

export type WorkShowResult = {
  group: Pick<
    ProjectGroup,
    'id' | 'name' | 'referenceFolderPaths' | 'startDate' | 'dueDate' | 'status' | 'linkedSources'
  > & { icon?: WorkShowIcon | null }
  /** Where today sits against `group.dueDate`; the PM reads this to narrow scope when time is short. */
  dueState: WorkDueState
  documentFolders: Pick<FolderWorkspace, 'id' | 'name' | 'folderPath' | 'connectionId'>[]
  /** Repos with at least one member worktree; membership lives on the worktree, not the repo. */
  projects: WorkShowProject[]
  /** Every schedule item filed under this Work (done included), dated order; the PM reads open ones as milestones. */
  scheduleItems: (ScheduleItem & { state: ScheduleItemState })[]
  /** Members that could not be listed (report to the user, skip the worktree). */
  warnings: string[]
  /** Hibernated agents in this Work's terminals (35); requests to their handles wake them. */
  sleepingTerminals?: WorkShowSleepingTerminal[]
}

type WorkMemberWorktree = Pick<
  Worktree,
  'id' | 'repoId' | 'branch' | 'path' | 'lastActivityAt' | 'createdAt' | 'projectGroupId'
>

function lastTouched(worktree: WorkMemberWorktree): number {
  return Math.max(worktree.lastActivityAt ?? 0, worktree.createdAt ?? 0)
}

export function buildWorkShowResult(args: {
  group: ProjectGroup
  folderWorkspaces: readonly FolderWorkspace[]
  repos: readonly Repo[]
  worktrees: readonly WorkMemberWorktree[]
  scheduleItems?: readonly ScheduleItem[]
  today?: string
}): WorkShowResult {
  const { group } = args
  const today = args.today ?? todayIsoDate()
  const repoById = new Map(args.repos.map((repo) => [repo.id, repo]))
  const membersByRepoId = new Map<string, WorkMemberWorktree[]>()
  const warnings: string[] = []
  for (const worktree of args.worktrees) {
    if (worktree.projectGroupId !== group.id) {
      continue
    }
    if (!repoById.has(worktree.repoId)) {
      warnings.push(`Member worktree ${worktree.id} belongs to a project Orca no longer lists.`)
      continue
    }
    const members = membersByRepoId.get(worktree.repoId) ?? []
    members.push(worktree)
    membersByRepoId.set(worktree.repoId, members)
  }

  const projects: WorkShowProject[] = []
  for (const repo of args.repos) {
    const members = membersByRepoId.get(repo.id)
    if (!members || members.length === 0) {
      continue
    }
    const defaultMember = members.reduce((best, candidate) =>
      lastTouched(candidate) > lastTouched(best) ? candidate : best
    )
    projects.push({
      id: repo.id,
      displayName: repo.displayName,
      connectionId: repo.connectionId,
      kind: repo.kind,
      worktrees: members.map((worktree) => ({
        worktreeId: worktree.id,
        branch: worktree.branch.replace(/^refs\/heads\//, ''),
        path: worktree.path,
        default: worktree === defaultMember
      }))
    })
  }

  return {
    group: {
      id: group.id,
      name: group.name,
      referenceFolderPaths: group.referenceFolderPaths,
      startDate: group.startDate,
      dueDate: group.dueDate,
      status: group.status,
      linkedSources: group.linkedSources ?? [],
      icon: toWorkShowIcon(group.icon)
    },
    dueState: getWorkDueState(group.dueDate, today),
    documentFolders: args.folderWorkspaces
      .filter((folder) => folder.projectGroupId === group.id && !folder.isArchived)
      .map(({ id, name, folderPath, connectionId }) => ({ id, name, folderPath, connectionId })),
    projects,
    scheduleItems: sortScheduleItems(
      (args.scheduleItems ?? []).filter((item) => item.projectGroupId === group.id)
    ).map((item) => ({ ...item, state: getScheduleItemState(item, today) })),
    warnings
  }
}

/** Open items only — a done milestone is noise to a PM planning what is left. */
export function formatWorkItems(
  result: Pick<WorkShowResult, 'scheduleItems'>,
  today: string
): string[] {
  return result.scheduleItems
    .filter((item) => !item.done)
    .map((item) => {
      const due = formatDueLabel(getWorkDueState(item.date, today))
      const when = item.time ? `${item.date} ${item.time}` : item.date
      return `  - ${when} (${due})  ${item.title}`
    })
}

export function formatWorkSchedule(result: Pick<WorkShowResult, 'group' | 'dueState'>): string {
  const { startDate, dueDate } = result.group
  if (!startDate && !dueDate) {
    return ''
  }
  const range = `${startDate ?? '…'} → ${dueDate ?? '…'}`
  const due = formatDueLabel(result.dueState)
  return due ? `${range} (${due})` : range
}

export function formatWorkShow(result: WorkShowResult): string {
  const lines = [`Work: ${result.group.name} (${result.group.id})`]
  lines.push(`Status: ${getWorkStatus(result.group)}`)
  const schedule = formatWorkSchedule(result)
  if (schedule) {
    lines.push(`Schedule: ${schedule}`)
  }
  const items = formatWorkItems(result, todayIsoDate())
  if (items.length > 0) {
    lines.push('Items (open milestones, filed with `orca schedule add`):', ...items)
  }
  lines.push('Document folders (PM home, write results here):')
  if (result.documentFolders.length === 0) {
    lines.push('  (none)')
  }
  for (const folder of result.documentFolders) {
    lines.push(
      `  - ${folder.folderPath}${folder.connectionId ? ` [ssh:${folder.connectionId}]` : ''}`
    )
  }
  const references = result.group.referenceFolderPaths ?? []
  if (references.length > 0) {
    lines.push('Reference folders (read-only, consult on demand):')
    for (const path of references) {
      lines.push(`  - ${path}`)
    }
  }
  lines.push(...formatWorkLinkedSources(result.group.linkedSources))
  lines.push(`Projects (${result.projects.length}):`)
  if (result.projects.length === 0) {
    lines.push('  (none)')
  }
  for (const project of result.projects) {
    lines.push(
      `  - ${project.displayName}${project.connectionId ? ` [ssh:${project.connectionId}]` : ''}  id=${project.id}`
    )
    for (const worktree of project.worktrees) {
      lines.push(
        `      ${worktree.default ? '*' : ' '} ${worktree.branch}  ${worktree.path}  id:${worktree.worktreeId}`
      )
    }
  }
  lines.push(...formatWorkSleepingTerminals(result.sleepingTerminals))
  if (result.warnings.length > 0) {
    lines.push('Warnings:')
    for (const warning of result.warnings) {
      lines.push(`  - ${warning}`)
    }
  }
  return lines.join('\n')
}

async function requireWorkGroup(client: RuntimeClient, groupId: string): Promise<ProjectGroup> {
  const groups = await client.call<{ groups: ProjectGroup[] }>('projectGroup.list')
  const group = groups.result.groups.find((entry) => entry.id === groupId)
  if (!group) {
    throw new RuntimeClientError('not_found', `No Work with id ${groupId}`)
  }
  if (group.parentPath) {
    // Why: folder-scan groups group by repo; binding a worktree to one would mix the two mechanisms.
    throw new RuntimeClientError('invalid_argument', `${groupId} is a folder group, not a Work.`)
  }
  return group
}

function formatWorkMembership(group: ProjectGroup, attached: boolean) {
  return (value: { worktree: RuntimeWorktreeRecord }): string =>
    attached
      ? `attached id:${value.worktree.id} (${value.worktree.branch}) -> Work ${group.name} (${group.id})`
      : `detached id:${value.worktree.id} (${value.worktree.branch}) from Work ${group.name} (${group.id})`
}

export const WORK_HANDLERS: Record<string, CommandHandler> = {
  'work create': workCreateCommand,
  'work list': workListCommand,
  'work show': async ({ flags, client, cwd, json }) => {
    const groupId = await resolveWorkGroupId(flags, cwd, client)
    const [groups, folders, repos, worktrees, scheduleItems] = await Promise.all([
      client.call<{ groups: ProjectGroup[] }>('projectGroup.list'),
      client.call<{ folderWorkspaces: FolderWorkspace[] }>('folderWorkspace.list'),
      client.call<{ repos: Repo[] }>('repo.list'),
      client.call<RuntimeWorktreeListResult>('worktree.list', { limit: WORK_WORKTREE_LIST_LIMIT }),
      client.call<{ items: ScheduleItem[] }>('scheduleItem.list', { projectGroupId: groupId })
    ])
    const group = groups.result.groups.find((entry) => entry.id === groupId)
    if (!group) {
      throw new RuntimeClientError('not_found', `No Work with id ${groupId}`)
    }
    const result = buildWorkShowResult({
      group,
      folderWorkspaces: folders.result.folderWorkspaces,
      repos: repos.result.repos,
      worktrees: worktrees.result.worktrees,
      scheduleItems: scheduleItems.result.items
    })
    if (worktrees.result.truncated) {
      result.warnings.push(
        `worktree.list was truncated at ${WORK_WORKTREE_LIST_LIMIT}; some members may be missing.`
      )
    }
    result.sleepingTerminals = await listWorkSleepingTerminals(client, {
      worktreeIds: result.projects.flatMap((project) => project.worktrees.map((w) => w.worktreeId)),
      documentFolderIds: result.documentFolders.map((folder) => folder.id)
    })
    printResult({ ...repos, result }, json, formatWorkShow)
  },
  'work status': workStatusCommand,
  'work attach': async ({ flags, client, cwd, json }) => {
    const group = await requireWorkGroup(client, await resolveWorkGroupId(flags, cwd, client))
    const worktree = await getRequiredWorktreeSelector(flags, 'worktree', cwd, client)
    const current = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
      worktree
    })
    const boundTo = current.result.worktree.projectGroupId
    if (boundTo && boundTo !== group.id) {
      // Why: stealing a member from another Work is the repo-level defect this model replaced.
      throw new RuntimeClientError(
        'invalid_argument',
        `Worktree ${current.result.worktree.id} already belongs to Work ${boundTo}. Detach it first or create another worktree.`
      )
    }
    const result = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.set', {
      worktree,
      projectGroupId: group.id
    })
    printResult(result, json, formatWorkMembership(group, true))
  },
  'work detach': async ({ flags, client, cwd, json }) => {
    const worktree = await getRequiredWorktreeSelector(flags, 'worktree', cwd, client)
    const current = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
      worktree
    })
    const boundTo = current.result.worktree.projectGroupId
    if (!boundTo) {
      throw new RuntimeClientError(
        'invalid_argument',
        `Worktree ${current.result.worktree.id} is not a member of any Work.`
      )
    }
    const groups = await client.call<{ groups: ProjectGroup[] }>('projectGroup.list')
    const group =
      groups.result.groups.find((entry) => entry.id === boundTo) ??
      ({ id: boundTo, name: '(deleted)' } as ProjectGroup)
    const result = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.set', {
      worktree,
      projectGroupId: null
    })
    printResult(result, json, formatWorkMembership(group, false))
  }
}
