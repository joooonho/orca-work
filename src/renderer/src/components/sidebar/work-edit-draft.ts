import type { FolderWorkspace, ProjectGroup, Repo, Worktree } from '../../../../shared/types'
import type { WorkCreationDraft } from './work-creation-draft'
import type { RepoIcon } from '../../../../shared/repo-icon'
import { selectWorkMemberProjectIds } from './work-member-worktrees'
import {
  keepStoredDirectSend,
  workRoomNotifyMode,
  type WorkLinkedSource
} from '../../../../shared/work-linked-sources'

/** The persisted Work the edit pane starts from; the draft is diffed against it on save. */
export type WorkEditSource = {
  group: ProjectGroup
  /** The Work's document folder ("문서함"), when one was connected. */
  folderWorkspace: FolderWorkspace | null
  repos: readonly Repo[]
  /** Membership lives here (`Worktree.projectGroupId`), not on the repos. */
  worktrees: readonly Worktree[]
}

export function draftFromWork(source: WorkEditSource): WorkCreationDraft {
  return {
    name: source.group.name,
    folderPath: source.folderWorkspace?.folderPath ?? '',
    connectionId: source.folderWorkspace?.connectionId ?? null,
    linkedTask: source.folderWorkspace?.linkedTask ?? null,
    selectedProjectIds: selectWorkMemberProjectIds(source.worktrees, source.group.id),
    referenceFolderPaths: [...(source.group.referenceFolderPaths ?? [])],
    startDate: source.group.startDate ?? '',
    dueDate: source.group.dueDate ?? '',
    color: source.group.color ?? '',
    icon: source.group.icon ?? null,
    linkedSources: [...(source.group.linkedSources ?? [])],
    // Why: on an existing Work the guide is usually there already; writing skips existing files anyway.
    createPmGuide: false
  }
}

export type WorkDraftChanges = {
  name: string | null
  referenceFolderPaths: string[] | null
  /** New value when changed (`''` clears the date); `null` when unchanged. */
  startDate: string | null
  dueDate: string | null
  /** New color; `null` when unchanged. */
  color: string | null
  /** New icon (`value: null` clears it); `null` when unchanged. */
  icon: { value: RepoIcon | null } | null
  /**
   * Full new list (`[]` unlinks all); `null` when unchanged so saving other slots never rewrites it.
   * Direct sending is never the form's to change: each room carries the stored value.
   */
  linkedSources: WorkLinkedSource[] | null
  /** New document folder path; `null` when unchanged or cleared (clearing never detaches a folder). */
  folderPath: string | null
  linkedTask: { value: FolderWorkspace['linkedTask'] } | null
  addedProjectIds: string[]
  removedProjectIds: string[]
  writePmGuide: boolean
}

export function diffWorkDraft(
  source: WorkEditSource,
  draft: WorkCreationDraft,
  linkedTask: FolderWorkspace['linkedTask']
): WorkDraftChanges {
  const name = draft.name.trim()
  const original = draftFromWork(source)
  const folderPath = draft.folderPath.trim()
  const referenceFolderPaths = [...draft.referenceFolderPaths]
  const originalLinkedTask = source.folderWorkspace?.linkedTask ?? null
  return {
    name: name !== source.group.name ? name : null,
    referenceFolderPaths: sameStrings(referenceFolderPaths, original.referenceFolderPaths)
      ? null
      : referenceFolderPaths,
    startDate: draft.startDate !== original.startDate ? draft.startDate : null,
    dueDate: draft.dueDate !== original.dueDate ? draft.dueDate : null,
    color: draft.color !== original.color ? draft.color : null,
    icon: sameRepoIcon(draft.icon, original.icon) ? null : { value: draft.icon },
    linkedSources: sameLinkedSources(draft.linkedSources, original.linkedSources)
      ? null
      : keepStoredDirectSend(draft.linkedSources, original.linkedSources, false),
    folderPath: folderPath.length > 0 && folderPath !== original.folderPath ? folderPath : null,
    linkedTask: sameLinkedTask(linkedTask, originalLinkedTask) ? null : { value: linkedTask },
    addedProjectIds: [...draft.selectedProjectIds].filter(
      (id) => !original.selectedProjectIds.has(id)
    ),
    removedProjectIds: [...original.selectedProjectIds].filter(
      (id) => !draft.selectedProjectIds.has(id)
    ),
    writePmGuide: draft.createPmGuide && (folderPath.length > 0 || original.folderPath.length > 0)
  }
}

export function hasWorkDraftChanges(changes: WorkDraftChanges): boolean {
  return (
    changes.name !== null ||
    changes.referenceFolderPaths !== null ||
    changes.startDate !== null ||
    changes.dueDate !== null ||
    changes.color !== null ||
    changes.icon !== null ||
    changes.linkedSources !== null ||
    changes.folderPath !== null ||
    changes.linkedTask !== null ||
    changes.addedProjectIds.length > 0 ||
    changes.removedProjectIds.length > 0 ||
    changes.writePmGuide
  )
}

function sameRepoIcon(a: RepoIcon | null, b: RepoIcon | null): boolean {
  if (!a || !b) {
    return a === b
  }
  switch (a.type) {
    case 'lucide':
      return b.type === 'lucide' && a.name === b.name
    case 'emoji':
      return b.type === 'emoji' && a.emoji === b.emoji
    case 'image':
      return b.type === 'image' && a.src === b.src && a.source === b.source && a.label === b.label
  }
}

function sameStrings(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

// Why: allowDirectSend is left out; the toggle saves it on its own, so a stale draft copy is no edit.
function sameLinkedSources(
  a: readonly WorkLinkedSource[],
  b: readonly WorkLinkedSource[]
): boolean {
  return (
    a.length === b.length &&
    a.every((source, index) => {
      const other = b[index]
      return (
        source.connectorId === other.connectorId &&
        source.source === other.source &&
        source.kind === other.kind &&
        source.ref === other.ref &&
        source.label === other.label &&
        source.fetchKey === other.fetchKey &&
        source.linkedAt === other.linkedAt &&
        workRoomNotifyMode(source) === workRoomNotifyMode(other) &&
        sameStrings(source.notifyKeywords ?? [], other.notifyKeywords ?? [])
      )
    })
  )
}

function sameLinkedTask(
  a: FolderWorkspace['linkedTask'],
  b: FolderWorkspace['linkedTask']
): boolean {
  if (!a || !b) {
    return a === b
  }
  return a.provider === b.provider && a.type === b.type && a.url === b.url && a.number === b.number
}
