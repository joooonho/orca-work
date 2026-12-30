import { rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type {
  IntakeRevertConfirmationReason,
  IntakeRevertResult
} from '../../shared/intake-hub-types'
import type { IntakeCandidate, IntakeProvenance } from '../../shared/intake-types'
import { getWorkStatus } from '../../shared/work-status'
import type { FolderWorkspace, ProjectGroup } from '../../shared/types'
import { WORK_PM_GUIDE_FILENAME } from '../../shared/work-pm-guide'
import { folderWorkspaceKey } from '../../shared/workspace-scope'
import { findIntakeCandidate } from './intake-accept'
import { isIntakeFileOf, removeCreatedFolders, removeFolderIfEmpty } from './intake-folder-cleanup'
import { INTAKE_ORIGINAL_FILE_NAME, removeIntakeOriginal } from './intake-original-file'
import { isUnchangedIntakePmGuide } from './intake-pm-guide-file'
import type { IntakeCandidateStore, IntakeWorkspaceOps } from './intake-workspace-ops'

export type IntakeRevertDeps = {
  store: Pick<
    IntakeCandidateStore,
    'getIntakeState' | 'getIntakeSettings' | 'updateIntakeCandidate'
  >
  ops: IntakeWorkspaceOps
}

export type { IntakeRevertResult }

export class IntakeRevertNeedsConfirmationError extends Error {
  constructor(
    readonly reasons: IntakeRevertConfirmationReason[],
    detail: string
  ) {
    super(`intake_revert_needs_confirmation: ${detail}; pass --force to revert anyway`)
  }
}

function deleteWrittenFiles(
  workFolder: string,
  files: readonly string[],
  pmGuideSha256?: string
): { deleted: string[]; keptEdited: string[] } {
  const deleted: string[] = []
  const keptEdited: string[] = []
  for (const file of files) {
    const isGuide = isIntakeFileOf(workFolder, file, WORK_PM_GUIDE_FILENAME)
    // Why: a stored path is trusted only as the 원문.md or CLAUDE.md directly in this Work's folder.
    if (!isGuide && !isIntakeFileOf(workFolder, file, INTAKE_ORIGINAL_FILE_NAME)) {
      continue
    }
    try {
      // Why: only regular files intake listed are removed, never a directory a path now names.
      if (!statSync(file).isFile()) {
        continue
      }
      if (isGuide && !isUnchangedIntakePmGuide(file, pmGuideSha256)) {
        keptEdited.push(file)
        continue
      }
      rmSync(file)
      deleted.push(file)
    } catch {
      /* already gone */
    }
  }
  return { deleted, keptEdited }
}

function confirmationReasons(
  ops: IntakeWorkspaceOps,
  group: ProjectGroup,
  folder: FolderWorkspace | undefined
): { reasons: IntakeRevertConfirmationReason[]; details: string[] } {
  const found: [IntakeRevertConfirmationReason, string][] = []
  if (getWorkStatus(group) !== 'pending') {
    found.push(['work-not-pending', `the Work is ${getWorkStatus(group)}, not pending`])
  }
  if (Object.values(ops.getAllWorktreeMeta()).some((meta) => meta.projectGroupId === group.id)) {
    found.push(['projects-attached', 'projects were attached to the Work'])
  }
  const terminals = folder ? ops.countOpenTerminals(folderWorkspaceKey(folder.id)) : 0
  if (terminals > 0) {
    found.push([
      'terminals-open',
      `${terminals} terminal(s) are open in the Work's document folder`
    ])
  }
  return { reasons: found.map(([reason]) => reason), details: found.map(([, detail]) => detail) }
}

async function revertWork(
  deps: IntakeRevertDeps,
  candidate: IntakeCandidate,
  force: boolean
): Promise<Omit<IntakeRevertResult, 'candidate'>> {
  const group = deps.ops.getProjectGroups().find((entry) => entry.id === candidate.result?.id)
  if (!group) {
    return { deletedFiles: [], returnedToReview: [] }
  }
  const provenance = group.intakeProvenance
  if (provenance?.kind !== 'created-by-intake' || provenance.candidateId !== candidate.id) {
    throw new Error(
      `intake_revert_not_owned: Work ${group.id} was not created from ${candidate.id}`
    )
  }
  const folder = deps.ops.getFolderWorkspaces().find((entry) => entry.projectGroupId === group.id)
  const { reasons, details } = confirmationReasons(deps.ops, group, folder)
  if (reasons.length > 0 && !force) {
    throw new IntakeRevertNeedsConfirmationError(reasons, details.join('; '))
  }
  const localFolder = folder && !folder.connectionId ? folder.folderPath : null
  const { deleted: deletedFiles, keptEdited } = localFolder
    ? deleteWrittenFiles(localFolder, provenance.writtenFiles, provenance.pmGuideSha256)
    : { deleted: [], keptEdited: [] }
  const folderGone = localFolder ? removeFolderIfEmpty(localFolder) : false
  // Why the recorded base: a cleared or widened setting must not widen what a revert may remove.
  if (localFolder && folderGone && provenance.baseFolder) {
    removeCreatedFolders(provenance.createdFolders ?? [], {
      baseFolder: provenance.baseFolder,
      workFolder: localFolder
    })
  }
  await deps.ops.deleteProjectGroup(group.id)
  const returnedToReview = provenance.origins
    .map((origin) => origin.candidateId)
    .filter((id) => id !== candidate.id)
  for (const id of returnedToReview) {
    deps.store.updateIntakeCandidate(id, { state: 'pending', result: undefined })
  }
  return {
    deletedFiles,
    ...(keptEdited.length ? { keptEditedFiles: keptEdited } : {}),
    ...(folder && !folderGone ? { keptFolder: folder.folderPath } : {}),
    returnedToReview
  }
}

async function detachOriginal(
  deps: IntakeRevertDeps,
  candidate: IntakeCandidate
): Promise<Omit<IntakeRevertResult, 'candidate'>> {
  const group = deps.ops.getProjectGroups().find((entry) => entry.id === candidate.result?.id)
  const provenance = group?.intakeProvenance
  const origin = provenance?.origins.find((entry) => entry.candidateId === candidate.id)
  if (!group || !provenance || !origin) {
    return { deletedFiles: [], returnedToReview: [] }
  }
  const folder = deps.ops
    .getFolderWorkspaces()
    .find((entry) => entry.projectGroupId === group.id && !entry.isArchived)
  let writtenFiles = provenance.writtenFiles
  const deletedFiles: string[] = []
  if (folder && !folder.connectionId) {
    const originalPath = join(folder.folderPath, INTAKE_ORIGINAL_FILE_NAME)
    const removal = removeIntakeOriginal(originalPath, candidate.id)
    if (removal.removed && removal.emptyOfOriginals && writtenFiles.includes(originalPath)) {
      deletedFiles.push(...deleteWrittenFiles(folder.folderPath, [originalPath]).deleted)
      writtenFiles = writtenFiles.filter((file) => file !== originalPath)
    }
  }
  if (origin.filledDueDate && group.dueDate === origin.filledDueDate) {
    await deps.ops.setWorkDueDate(group.id, '')
  }
  const origins = provenance.origins.filter((entry) => entry.candidateId !== candidate.id)
  // Why: a person made an attached-to Work, so losing its last original clears the record, not the Work.
  const next: IntakeProvenance | null =
    provenance.kind === 'attached-by-intake' && origins.length === 0
      ? null
      : { ...provenance, origins, writtenFiles }
  deps.ops.setProjectGroupIntakeProvenance(group.id, next)
  return { deletedFiles, returnedToReview: [] }
}

/** 22 §4-8: delete what intake made, keep what a person added, and never mark the evidence dismissed. */
export async function revertIntakeCandidate(
  deps: IntakeRevertDeps,
  request: { candidateId: string; force?: boolean }
): Promise<IntakeRevertResult> {
  const candidate = findIntakeCandidate(deps.store, request.candidateId)
  let result: Omit<IntakeRevertResult, 'candidate'>
  if (candidate.state === 'attached') {
    result = await detachOriginal(deps, candidate)
  } else if (candidate.state === 'registered' && candidate.result?.kind === 'work') {
    result = await revertWork(deps, candidate, request.force === true)
  } else if (candidate.state === 'registered' && candidate.result?.kind === 'schedule-item') {
    const item = deps.ops.getScheduleItems().find((entry) => entry.id === candidate.result?.id)
    if (item && item.intakeProvenance?.candidateId !== candidate.id) {
      throw new Error(
        `intake_revert_not_owned: item ${item.id} was not created from ${candidate.id}`
      )
    }
    if (item) {
      await deps.ops.deleteScheduleItem(item.id)
    }
    result = { deletedFiles: [], returnedToReview: [] }
  } else {
    throw new Error(`intake_candidate_not_revertible: ${candidate.id} is ${candidate.state}`)
  }
  // Why (22 §4-8): a detached original goes back for review; a reverted registration to the reverted tab.
  const updated = deps.store.updateIntakeCandidate(candidate.id, {
    state: candidate.state === 'attached' ? 'pending' : 'reverted',
    result: undefined
  })
  return { ...result, candidate: updated ?? candidate }
}
