import type { LinkedWorkItemSummary } from '@/lib/new-workspace'
import type { FolderWorkspacePathStatus } from '../../../../shared/folder-workspace-path-status'
import { blocksFolderWorkspaceActivation } from '../../../../shared/folder-workspace-path-status'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'
import type { RepoIcon } from '../../../../shared/repo-icon'

/**
 * A Work ("일") is a `ProjectGroup` plus, optionally, one document-folder
 * `FolderWorkspace` and any number of already-registered project references.
 * The draft is what the create dialog holds while the user fills those slots;
 * nothing here is persisted until `create` runs.
 */
export type WorkCreationDraft = {
  name: string
  /** Document folder ("문서함"). Empty means "create the Work without one". */
  folderPath: string
  /** SSH target that owns `folderPath`, when the folder lives on a remote host. */
  connectionId: string | null
  linkedTask: LinkedWorkItemSummary | null
  /** Each gets a member worktree named `<its base branch>-<work slug>`; see `shared/work-branch-naming.ts`. */
  selectedProjectIds: ReadonlySet<string>
  /** Secondary document folders ("부 문서함"): stored on the group, no session attached. */
  referenceFolderPaths: readonly string[]
  /** Schedule as `YYYY-MM-DD`; empty string means unset. Either may be given alone. */
  startDate: string
  dueDate: string
  /** Hex color for the calendar bar and list dot; auto-assigned on create, empty means none. */
  color: string
  /** Shown in the sidebar and Work list in place of the default glyph; null means none. */
  icon: RepoIcon | null
  /** Messenger rooms the Work's agents may read. */
  linkedSources: readonly WorkLinkedSource[]
  /** Drop a PM `CLAUDE.md` into the primary folder (skipped when one exists). */
  createPmGuide: boolean
}

export const EMPTY_WORK_CREATION_DRAFT: WorkCreationDraft = {
  name: '',
  folderPath: '',
  connectionId: null,
  linkedTask: null,
  selectedProjectIds: new Set<string>(),
  referenceFolderPaths: [],
  startDate: '',
  dueDate: '',
  color: '',
  icon: null,
  linkedSources: [],
  createPmGuide: true
}

export type WorkCreationBlocker = 'name-required' | 'folder-path-unchecked' | 'folder-path-unusable'

/**
 * Why: the folder slot must be proven usable *before* `folderWorkspace.create`,
 * because the runtime's own check throws a raw `folder_workspace_*` code that is
 * useless to show a user mid-create.
 */
export function getWorkCreationBlocker(
  draft: WorkCreationDraft,
  folderPathStatus: FolderWorkspacePathStatus | null
): WorkCreationBlocker | null {
  if (draft.name.trim().length === 0) {
    return 'name-required'
  }
  const folderPath = draft.folderPath.trim()
  if (folderPath.length === 0) {
    return null
  }
  if (!folderPathStatus || folderPathStatus.path !== folderPath) {
    return 'folder-path-unchecked'
  }
  if (!folderPathStatus.exists || blocksFolderWorkspaceActivation(folderPathStatus)) {
    return 'folder-path-unusable'
  }
  return null
}

export function canSubmitWorkCreation(
  draft: WorkCreationDraft,
  folderPathStatus: FolderWorkspacePathStatus | null
): boolean {
  return getWorkCreationBlocker(draft, folderPathStatus) === null
}

/** Suggests a Work name from the linked task, then the folder's own basename. */
export function suggestWorkName(
  draft: Pick<WorkCreationDraft, 'folderPath' | 'linkedTask'>
): string {
  const jiraIdentifier = draft.linkedTask?.jiraIdentifier?.trim()
  if (jiraIdentifier) {
    return jiraIdentifier
  }
  const linkedTitle = draft.linkedTask?.title?.trim()
  if (linkedTitle) {
    return linkedTitle
  }
  return basenameOfFolderPath(draft.folderPath)
}

/**
 * Why: a hand-rolled split is required here — the renderer has no `path` module,
 * and the folder may be an SSH path with POSIX separators while the app runs on
 * Windows, so both separators must be honored regardless of the local platform.
 */
export function basenameOfFolderPath(folderPath: string): string {
  const trimmed = folderPath.trim().replace(/[/\\]+$/, '')
  if (trimmed.length === 0) {
    return ''
  }
  const lastSeparator = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return lastSeparator === -1 ? trimmed : trimmed.slice(lastSeparator + 1)
}

export function toggleSelectedProjectId(
  selected: ReadonlySet<string>,
  projectId: string
): Set<string> {
  const next = new Set(selected)
  if (!next.delete(projectId)) {
    next.add(projectId)
  }
  return next
}
