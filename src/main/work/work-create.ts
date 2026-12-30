import { rmSync } from 'node:fs'
import { basename, isAbsolute } from 'node:path'
import type { IntakeFolderRule } from '../../shared/intake-types'
import { isWorkGroup } from '../../shared/project-groups'
import { normalizeRepoBadgeColor } from '../../shared/repo-badge-color'
import type { FolderWorkspace, ProjectGroup } from '../../shared/types'
import { pickNextWorkColor } from '../../shared/work-color'
import type {
  WorkCreatePmGuide,
  WorkCreateRequest,
  WorkCreateResult
} from '../../shared/work-create-types'
import { isoDateToUtcMs, utcMsToIsoDate } from '../../shared/work-schedule'
import { isWorkStatus, WORK_STATUS_IDS, type WorkStatus } from '../../shared/work-status'
import { expandIntakeHomePath } from '../intake/connector-commands'
import { writeIntakePmGuide } from '../intake/intake-pm-guide-file'
import {
  claimGivenWorkFolder,
  claimRuleWorkFolder,
  releaseWorkFolder,
  type LinkedDocumentFolder
} from './work-create-folder'

/** The runtime methods a create needs; they notify the renderer, so the new Work shows up at once. */
export type WorkCreateOps = {
  getProjectGroups(): ProjectGroup[]
  getFolderWorkspaces(): FolderWorkspace[]
  createProjectGroup(input: {
    name: string
    createdFrom: 'manual'
    status?: WorkStatus
  }): Promise<ProjectGroup>
  updateProjectGroup(
    groupId: string,
    updates: Partial<Pick<ProjectGroup, 'referenceFolderPaths' | 'startDate' | 'dueDate' | 'color'>>
  ): Promise<ProjectGroup | null>
  deleteProjectGroup(groupId: string): Promise<{ deleted: boolean }>
  createFolderWorkspace(input: {
    projectGroupId: string
    name: string
    folderPath: string
  }): Promise<FolderWorkspace>
}

export type WorkCreateDeps = {
  ops: WorkCreateOps
  folderRule: IntakeFolderRule
  /** Local `YYYY-MM-DD`; picks the rule's month and week folders when no start date is given. */
  today: () => string
}

type ValidWorkCreateRequest = {
  name: string
  folderPath?: string
  referenceFolderPaths: string[]
  startDate?: string
  dueDate?: string
  color?: string
  status?: WorkStatus
  pmGuide: boolean
}

function isCalendarDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && utcMsToIsoDate(isoDateToUtcMs(value)) === value
}

function optionalDate(value: string | undefined, flag: string): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed) {
    return undefined
  }
  if (!isCalendarDate(trimmed)) {
    throw new Error(`work_date_invalid: ${flag} must be a calendar date YYYY-MM-DD, got ${value}`)
  }
  return trimmed
}

function referenceFolders(paths: readonly string[] | undefined): string[] {
  const folders = (paths ?? []).map((path) => expandIntakeHomePath(path.trim())).filter(Boolean)
  const relative = folders.find((path) => !isAbsolute(path))
  if (relative) {
    throw new Error(`work_reference_not_absolute: ${relative}`)
  }
  return [...new Set(folders)]
}

/** Every check runs before anything is created, so a bad flag never leaves a folder behind. */
export function validateWorkCreateRequest(request: WorkCreateRequest): ValidWorkCreateRequest {
  const name = request.name.trim()
  if (!name) {
    throw new Error('work_name_missing: pass --name <name>')
  }
  const startDate = optionalDate(request.startDate, '--start')
  const dueDate = optionalDate(request.dueDate, '--due')
  if (startDate && dueDate && startDate > dueDate) {
    throw new Error(`work_dates_reversed: --start ${startDate} is after --due ${dueDate}`)
  }
  const rawColor = request.color?.trim()
  const color = rawColor ? normalizeRepoBadgeColor(rawColor) : undefined
  if (color === null) {
    throw new Error(`work_color_invalid: ${request.color} is not a hex color such as #3b82f6`)
  }
  if (request.status !== undefined && !isWorkStatus(request.status)) {
    throw new Error(
      `work_status_invalid: ${request.status}; use one of ${WORK_STATUS_IDS.join(', ')}`
    )
  }
  const folderPath = request.folderPath?.trim()
  return {
    name,
    ...(folderPath ? { folderPath } : {}),
    referenceFolderPaths: referenceFolders(request.referenceFolderPaths),
    ...(startDate ? { startDate } : {}),
    ...(dueDate ? { dueDate } : {}),
    ...(color ? { color } : {}),
    ...(request.status ? { status: request.status } : {}),
    pmGuide: request.pmGuide !== false
  }
}

function linkedDocumentFolders(ops: WorkCreateOps): LinkedDocumentFolder[] {
  const groups = new Map(ops.getProjectGroups().map((group) => [group.id, group]))
  return ops.getFolderWorkspaces().flatMap((folder) => {
    const group = groups.get(folder.projectGroupId)
    // Why: an SSH folder path names another host's filesystem, never this local one.
    return group && !folder.connectionId ? [{ folderPath: folder.folderPath, group }] : []
  })
}

/**
 * Makes a Work with its document folder, in intake's order (24 §3-2): the folder
 * first, then the Work, its schedule, the PM guide, and the folder link. Any
 * failure undoes all of it, so an agent's retry never piles up half-made Works.
 */
export async function createWork(
  deps: WorkCreateDeps,
  request: WorkCreateRequest
): Promise<WorkCreateResult> {
  const valid = validateWorkCreateRequest(request)
  const existingWorks = deps.ops.getProjectGroups().filter(isWorkGroup)
  const claim = valid.folderPath
    ? claimGivenWorkFolder(valid.folderPath, linkedDocumentFolders(deps.ops))
    : claimRuleWorkFolder(deps.folderRule, {
        title: valid.name,
        date: valid.startDate ?? deps.today()
      })
  let work: ProjectGroup | null = null
  let guidePath: string | null = null
  try {
    work = await deps.ops.createProjectGroup({
      name: valid.name,
      createdFrom: 'manual',
      ...(valid.status ? { status: valid.status } : {})
    })
    // Why before the guide: the guide lists the reference folders.
    work =
      (await deps.ops.updateProjectGroup(work.id, {
        color: valid.color ?? pickNextWorkColor(existingWorks),
        ...(valid.referenceFolderPaths.length > 0
          ? { referenceFolderPaths: valid.referenceFolderPaths }
          : {}),
        ...(valid.startDate ? { startDate: valid.startDate } : {}),
        ...(valid.dueDate ? { dueDate: valid.dueDate } : {})
      })) ?? work
    let pmGuide: WorkCreatePmGuide = 'skipped'
    if (valid.pmGuide) {
      const guide = writeIntakePmGuide(claim.folderPath, work)
      guidePath = guide?.path ?? null
      pmGuide = guide ? 'written' : 'exists'
    }
    const folderWorkspace = await deps.ops.createFolderWorkspace({
      projectGroupId: work.id,
      name: basename(claim.folderPath),
      folderPath: claim.folderPath
    })
    return {
      group: work,
      folderWorkspace,
      folderPath: claim.folderPath,
      folderFromRule: claim.fromRule,
      folderCreated: claim.created,
      renamed: claim.renamed,
      pmGuide
    }
  } catch (error) {
    if (work) {
      await deps.ops.deleteProjectGroup(work.id)
    }
    if (guidePath) {
      rmSync(guidePath, { force: true })
    }
    releaseWorkFolder(claim)
    throw error
  }
}
