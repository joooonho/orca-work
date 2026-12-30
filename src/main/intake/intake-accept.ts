import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { resolveUniqueIntakeFolderName } from '../../shared/intake-folder-rule'
import type { IntakeAcceptRequest, IntakeAcceptResult } from '../../shared/intake-hub-types'
import type { IntakeCandidate, IntakeProvenance } from '../../shared/intake-types'
import {
  buildIntakeProvenance,
  buildIntakeProvenanceOrigin,
  buildIntakeWorkCreateInput
} from '../../shared/intake-work-input'
import { isWorkGroup } from '../../shared/project-groups'
import type { ProjectGroup } from '../../shared/types'
import {
  listCreatedFolders,
  removeCreatedFolders,
  removeFolderIfEmpty,
  sharedCreatedFolders
} from './intake-folder-cleanup'
import { appendIntakeOriginal, INTAKE_ORIGINAL_FILE_NAME } from './intake-original-file'
import { writeIntakePmGuide } from './intake-pm-guide-file'
import { planIntakeWorkFolder, readFolderNames } from './intake-work-folder'
import type { IntakeCandidateStore, IntakeWorkspaceOps } from './intake-workspace-ops'

export type { IntakeAcceptRequest, IntakeAcceptResult }

export type IntakeAcceptDeps = {
  store: Pick<
    IntakeCandidateStore,
    'getIntakeState' | 'getIntakeSettings' | 'updateIntakeCandidate'
  >
  ops: IntakeWorkspaceOps
  now: () => number
  /** Local `YYYY-MM-DD`, used when the origin carries no time. */
  today: () => string
}

const ACCEPTABLE_STATES = new Set<IntakeCandidate['state']>(['pending', 'reverted', 'excluded'])

export function findIntakeCandidate(
  store: Pick<IntakeCandidateStore, 'getIntakeState'>,
  candidateId: string
): IntakeCandidate {
  const candidate = store.getIntakeState().candidates.find((entry) => entry.id === candidateId)
  if (!candidate) {
    throw new Error(`intake_candidate_not_found: ${candidateId}`)
  }
  return candidate
}

function requireWork(ops: IntakeWorkspaceOps, workId: string): ProjectGroup {
  const group = ops.getProjectGroups().find((entry) => entry.id === workId)
  if (!group || !isWorkGroup(group) || group.parentPath) {
    throw new Error(`intake_work_not_found: ${workId}`)
  }
  return group
}

function requestedDate(request: IntakeAcceptRequest, candidate: IntakeCandidate) {
  return request.date === null ? undefined : (request.date ?? candidate.due?.date)
}

async function acceptAsWork(
  deps: IntakeAcceptDeps,
  candidate: IntakeCandidate,
  request: IntakeAcceptRequest
): Promise<Omit<IntakeAcceptResult, 'candidate'>> {
  const plan = planIntakeWorkFolder(
    deps.store.getIntakeSettings().folderRule,
    candidate,
    deps.today()
  )
  if (!plan) {
    throw new Error('intake_folder_rule_missing: run `orca intake config --base-folder <dir>`')
  }
  const { baseFolder, segments, parent } = plan
  // Why record them: a revert may remove only week/month folders this accept made, not ones a person made.
  const madeFolders = listCreatedFolders(baseFolder, parent, mkdirSync(parent, { recursive: true }))
  const createdFolders = [
    ...new Set([
      ...sharedCreatedFolders(
        baseFolder,
        parent,
        deps.ops.getProjectGroups().map((group) => group.intakeProvenance)
      ),
      ...madeFolders
    ])
  ].sort((left, right) => left.length - right.length)
  const leaf = resolveUniqueIntakeFolderName(segments.at(-1)!, readFolderNames(parent))
  const folderPath = join(parent, leaf)
  const originalPath = join(folderPath, INTAKE_ORIGINAL_FILE_NAME)
  const writtenFiles = [originalPath]
  let folderMade = false
  let work: ProjectGroup | null = null
  try {
    // Why: non-recursive, so a folder that appeared since the listing fails instead of being shared.
    mkdirSync(folderPath)
    folderMade = true
    appendIntakeOriginal(originalPath, candidate)
    const input = buildIntakeWorkCreateInput(candidate, {
      now: deps.now(),
      writtenFiles,
      createdFolders,
      baseFolder
    })
    // Why this order (22 §5-3 trap 4): the folder must exist before folderWorkspace.create.
    work = await deps.ops.createProjectGroup(input)
    // Why after the Work exists: the guide names the Work's id, so the record learns of it afterwards.
    const guide = writeIntakePmGuide(folderPath, work)
    if (guide) {
      writtenFiles.push(guide.path)
      work =
        deps.ops.setProjectGroupIntakeProvenance(work.id, {
          ...input.intakeProvenance,
          writtenFiles: [...writtenFiles],
          pmGuideSha256: guide.sha256
        }) ?? work
    }
    await deps.ops.createFolderWorkspace({ projectGroupId: work.id, name: leaf, folderPath })
    const dueDate = requestedDate(request, candidate)
    if (dueDate) {
      work = (await deps.ops.setWorkDueDate(work.id, dueDate)) ?? work
    }
    return { work, folderPath, writtenFiles }
  } catch (error) {
    if (work) {
      await deps.ops.deleteProjectGroup(work.id)
    }
    if (folderMade) {
      for (const file of writtenFiles) {
        rmSync(file, { force: true })
      }
      removeFolderIfEmpty(folderPath)
    }
    removeCreatedFolders(madeFolders, { baseFolder, workFolder: folderPath })
    throw error
  }
}

async function acceptAsItem(
  deps: IntakeAcceptDeps,
  candidate: IntakeCandidate,
  request: IntakeAcceptRequest
): Promise<Omit<IntakeAcceptResult, 'candidate'>> {
  const date = requestedDate(request, candidate)
  if (!date) {
    throw new Error('intake_item_needs_date: pass --date YYYY-MM-DD')
  }
  const time = request.time ?? (request.date ? undefined : candidate.due?.time)
  const relatedWorkId = deps.store
    .getIntakeState()
    .candidates.find(
      (entry) =>
        candidate.relatedIds?.includes(entry.id) &&
        entry.state === 'registered' &&
        entry.result?.kind === 'work'
    )?.result?.id
  // Why (22 §2-1): an item from the same batch as a registered Work files under that Work.
  const workId =
    request.workId ??
    (relatedWorkId && deps.ops.getProjectGroups().some((group) => group.id === relatedWorkId)
      ? relatedWorkId
      : undefined)
  if (workId) {
    requireWork(deps.ops, workId)
  }
  const item = await deps.ops.createScheduleItem({
    title: candidate.title,
    date,
    ...(time ? { time } : {}),
    projectGroupId: workId ?? null,
    intakeProvenance: buildIntakeProvenance(candidate, { now: deps.now() })
  })
  return { item, writtenFiles: [] }
}

async function attachToWork(
  deps: IntakeAcceptDeps,
  candidate: IntakeCandidate,
  request: IntakeAcceptRequest
): Promise<Omit<IntakeAcceptResult, 'candidate'>> {
  const workId =
    request.workId ??
    (candidate.duplicateOf?.kind === 'work' ? candidate.duplicateOf.id : undefined)
  if (!workId) {
    throw new Error('intake_attach_needs_work: pass --work <groupId>')
  }
  const group = requireWork(deps.ops, workId)
  const folder = deps.ops
    .getFolderWorkspaces()
    .find((entry) => entry.projectGroupId === group.id && !entry.isArchived)
  const written: string[] = []
  // Why: intake is desktop-local, so a document folder on an SSH host gets no file, only provenance.
  if (folder && !folder.connectionId) {
    const originalPath = join(folder.folderPath, INTAKE_ORIGINAL_FILE_NAME)
    if (appendIntakeOriginal(originalPath, candidate).created) {
      written.push(originalPath)
    }
  }
  const filledDueDate = !group.dueDate && candidate.due ? candidate.due.date : undefined
  const now = deps.now()
  const existing = group.intakeProvenance
  const provenance: IntakeProvenance = existing
    ? {
        ...existing,
        origins: [
          ...existing.origins.filter((origin) => origin.candidateId !== candidate.id),
          buildIntakeProvenanceOrigin(candidate, now, filledDueDate)
        ],
        writtenFiles: [...new Set([...existing.writtenFiles, ...written])]
      }
    : buildIntakeProvenance(candidate, {
        now,
        kind: 'attached-by-intake',
        writtenFiles: written,
        filledDueDate
      })
  deps.ops.setProjectGroupIntakeProvenance(group.id, provenance)
  const work = filledDueDate ? await deps.ops.setWorkDueDate(group.id, filledDueDate) : group
  return {
    work: work ?? group,
    ...(folder ? { folderPath: folder.folderPath } : {}),
    writtenFiles: written
  }
}

export async function acceptIntakeCandidate(
  deps: IntakeAcceptDeps,
  request: IntakeAcceptRequest
): Promise<IntakeAcceptResult> {
  const stored = findIntakeCandidate(deps.store, request.candidateId)
  if (!ACCEPTABLE_STATES.has(stored.state) || stored.kind === 'none') {
    throw new Error(`intake_candidate_not_acceptable: ${stored.id} is ${stored.state}`)
  }
  const candidate = request.title?.trim() ? { ...stored, title: request.title.trim() } : stored
  const as = request.as ?? (candidate.kind === 'item' ? 'item' : 'work')
  const result =
    as === 'work'
      ? await acceptAsWork(deps, candidate, request)
      : as === 'item'
        ? await acceptAsItem(deps, candidate, request)
        : await attachToWork(deps, candidate, request)
  const updated = deps.store.updateIntakeCandidate(candidate.id, {
    state: as === 'attach' ? 'attached' : 'registered',
    title: candidate.title,
    excludedReason: undefined,
    result:
      as === 'attach'
        ? { kind: 'attached', id: result.work!.id }
        : as === 'item'
          ? { kind: 'schedule-item', id: result.item!.id }
          : { kind: 'work', id: result.work!.id }
  })
  return { ...result, candidate: updated ?? candidate }
}
