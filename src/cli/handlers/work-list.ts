import { isWorkGroup } from '../../shared/project-groups'
import type { RuntimeWorktreeListResult } from '../../shared/runtime-types'
import type { FolderWorkspace, ProjectGroup, Worktree } from '../../shared/types'
import {
  getWorkStatus,
  isWorkStatus,
  WORK_STATUS_IDS,
  type WorkStatus
} from '../../shared/work-status'
import type { CommandHandler } from '../dispatch'
import { getOptionalStringFlag } from '../flags'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'

// Why: the runtime caps `worktree.list` at 200 by default; member counts must see every worktree.
const WORK_LIST_WORKTREE_LIMIT = 5000

export type WorkListDocumentFolder = Pick<
  FolderWorkspace,
  'id' | 'folderPath' | 'connectionId' | 'isArchived'
>

export type WorkListEntry = {
  id: string
  name: string
  status: WorkStatus
  startDate: string | null
  dueDate: string | null
  createdAt: number
  /** The earliest document folder still in use, else the earliest archived one. */
  documentFolder: WorkListDocumentFolder | null
  /** Every document folder of the Work, oldest first, archived ones included. */
  documentFolders: WorkListDocumentFolder[]
  /** Member worktrees; null when `worktree.list` failed (see warnings). */
  worktreeCount: number | null
}

export type WorkListResult = { works: WorkListEntry[]; warnings: string[] }

export type WorkListFilter = { name?: string; statuses?: readonly WorkStatus[] }

type WorkListMember = Pick<Worktree, 'projectGroupId'>

function foldName(value: string): string {
  // Why: Hangul pasted from macOS file names can be decomposed (NFD); compare composed forms.
  return value.normalize('NFC').toLowerCase()
}

export function parseWorkStatusFilter(value: string | undefined): WorkStatus[] | undefined {
  if (value === undefined) {
    return undefined
  }
  const statuses = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
  const unknown = statuses.find((entry) => !isWorkStatus(entry))
  if (unknown !== undefined || statuses.length === 0) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Unknown status "${unknown ?? value}". Use one of: ${WORK_STATUS_IDS.join(', ')}.`
    )
  }
  return statuses.filter(isWorkStatus)
}

export function buildWorkList(args: {
  groups: readonly ProjectGroup[]
  folderWorkspaces: readonly FolderWorkspace[]
  /** Null when the worktree listing failed; counts are then unknown. */
  worktrees: readonly WorkListMember[] | null
  filter?: WorkListFilter
}): WorkListEntry[] {
  const nameFilter = args.filter?.name ? foldName(args.filter.name) : null
  const statuses = args.filter?.statuses
  const foldersByGroupId = new Map<string, FolderWorkspace[]>()
  for (const folder of args.folderWorkspaces) {
    const folders = foldersByGroupId.get(folder.projectGroupId) ?? []
    folders.push(folder)
    foldersByGroupId.set(folder.projectGroupId, folders)
  }
  const countByGroupId = new Map<string, number>()
  for (const worktree of args.worktrees ?? []) {
    if (worktree.projectGroupId) {
      countByGroupId.set(
        worktree.projectGroupId,
        (countByGroupId.get(worktree.projectGroupId) ?? 0) + 1
      )
    }
  }

  return args.groups
    .filter(isWorkGroup)
    .filter((group) => nameFilter === null || foldName(group.name).includes(nameFilter))
    .filter((group) => !statuses || statuses.includes(getWorkStatus(group)))
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((group) => {
      const documentFolders = [...(foldersByGroupId.get(group.id) ?? [])]
        .sort((a, b) => a.createdAt - b.createdAt)
        .map(({ id, folderPath, connectionId, isArchived }) => ({
          id,
          folderPath,
          connectionId: connectionId ?? null,
          isArchived
        }))
      return {
        id: group.id,
        name: group.name,
        status: getWorkStatus(group),
        startDate: group.startDate ?? null,
        dueDate: group.dueDate ?? null,
        createdAt: group.createdAt,
        documentFolder:
          documentFolders.find((folder) => !folder.isArchived) ?? documentFolders[0] ?? null,
        documentFolders,
        worktreeCount: args.worktrees ? (countByGroupId.get(group.id) ?? 0) : null
      }
    })
}

function formatFolder(entry: WorkListEntry): string {
  const folder = entry.documentFolder
  if (!folder) {
    return '(no document folder)'
  }
  const others = entry.documentFolders.length - 1
  return [
    folder.folderPath,
    folder.connectionId ? ` [ssh:${folder.connectionId}]` : '',
    folder.isArchived ? ' [archived]' : '',
    others > 0 ? ` (+${others} more)` : ''
  ].join('')
}

export function formatWorkListLine(entry: WorkListEntry): string {
  const dates =
    entry.startDate || entry.dueDate
      ? `${entry.startDate ?? '…'} → ${entry.dueDate ?? '…'}`
      : 'no dates'
  const count = entry.worktreeCount
  const members = count === null ? '? worktrees' : `${count} worktree${count === 1 ? '' : 's'}`
  return `[${entry.status}] ${entry.name}  ${dates}  ${members}  ${formatFolder(entry)}  id:${entry.id}`
}

function describeFilter(filter: WorkListFilter): string {
  const parts = [
    filter.name !== undefined ? `--name "${filter.name}"` : '',
    filter.statuses ? `--status ${filter.statuses.join(',')}` : ''
  ].filter(Boolean)
  return parts.length > 0 ? ` matches ${parts.join(' ')}` : ''
}

export function formatWorkList(result: WorkListResult, filter: WorkListFilter = {}): string {
  const lines =
    result.works.length === 0
      ? [`No Work${describeFilter(filter) || ' exists yet'}.`]
      : result.works.map(formatWorkListLine)
  for (const warning of result.warnings) {
    lines.push(`Warning: ${warning}`)
  }
  return lines.join('\n')
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export const workListCommand: CommandHandler = async ({ flags, client, json }) => {
  const filter: WorkListFilter = {
    name: getOptionalStringFlag(flags, 'name')?.trim() || undefined,
    statuses: parseWorkStatusFilter(getOptionalStringFlag(flags, 'status'))
  }
  const warnings: string[] = []
  // Why: one round of three parallel calls, like `work show`, stays well inside the socket's 30 s idle limit.
  const [groups, folders, worktrees] = await Promise.all([
    client.call<{ groups: ProjectGroup[] }>('projectGroup.list'),
    client.call<{ folderWorkspaces: FolderWorkspace[] }>('folderWorkspace.list'),
    client
      .call<RuntimeWorktreeListResult>('worktree.list', { limit: WORK_LIST_WORKTREE_LIMIT })
      .then(
        (response) => response.result,
        (error: unknown) => {
          // Why: names and folders still answer "does this Work exist?" without member counts.
          warnings.push(`Member worktree counts are unavailable: ${errorMessage(error)}`)
          return null
        }
      )
  ])
  if (worktrees?.truncated) {
    warnings.push(
      `worktree.list was truncated at ${WORK_LIST_WORKTREE_LIMIT}; member counts may be low.`
    )
  }
  const works = buildWorkList({
    groups: groups.result.groups,
    folderWorkspaces: folders.result.folderWorkspaces,
    worktrees: worktrees?.worktrees ?? null,
    filter
  })
  printResult({ ...groups, result: { works, warnings } }, json, (value: WorkListResult) =>
    formatWorkList(value, filter)
  )
}
