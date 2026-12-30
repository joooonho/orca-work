import React, { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { Button } from '@/components/ui/button'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useAppStore } from '@/store'
import { getAllWorktreesFromState } from '@/store/selectors'
import type { FolderWorkspacePathStatus } from '../../../../shared/folder-workspace-path-status'
import { formatFolderWorkspaceCreateError } from '@/lib/folder-workspace-path-status'
import { WorkDraftForm } from './WorkDraftForm'
import { toFolderWorkspaceLinkedTask } from './folder-workspace-composer-helpers'
import { writeWorkPmGuide } from './work-pm-guide'
import { updateWork } from './update-work'
import { diffWorkDraft, draftFromWork, hasWorkDraftChanges } from './work-edit-draft'
import {
  canSubmitWorkCreation,
  getWorkCreationBlocker,
  toggleSelectedProjectId,
  type WorkCreationDraft
} from './work-creation-draft'
import { selectWorkListEntries } from './work-list-entries'
import { WorkAutomationsSection } from './WorkAutomationsSection'
import { WorkRoomSendHistory } from './WorkRoomSendHistory'
import { useWorkAutomations } from './use-work-automations'
import { useWorkMembershipDependencies } from './use-work-membership-dependencies'
import { previewWorkBranchNames } from '../../../../shared/work-branch-naming'
import { useRepoDefaultBranches } from './use-repo-default-branches'
import { describeWorkProjectFailures } from './work-project-failure-copy'
import { prefetchLinkedRooms } from './work-messenger-rooms'
import { useStoredRoomNotices } from './use-stored-room-notices'
import { translate } from '@/i18n/i18n'
import { useSetWorkStatus, WorkStatusDropdown, workStatusLabel } from './work-status-menu'
import { getWorkStatus } from '../../../../shared/work-status'

/**
 * The Work detail: the same slots as creation, pre-filled from the live Work,
 * saved as a diff. Opened by clicking a row in the Work list.
 */
export function EditWorkPane({
  groupId,
  sendsRequestedAt,
  onClose
}: {
  groupId: string
  /** Set when a send notification opened this Work; the send history scrolls into view. */
  sendsRequestedAt?: number
  onClose: () => void
}): React.JSX.Element {
  const projectGroups = useAppStore((s) => s.projectGroups)
  const folderWorkspaces = useAppStore((s) => s.folderWorkspaces)
  const repos = useAppStore((s) => s.repos)
  const worktrees = useAppStore(useShallow((s) => getAllWorktreesFromState(s)))
  const createFolderWorkspace = useAppStore((s) => s.createFolderWorkspace)
  const updateFolderWorkspace = useAppStore((s) => s.updateFolderWorkspace)
  const updateProjectGroup = useAppStore((s) => s.updateProjectGroup)

  const source = useMemo(() => {
    const entry = selectWorkListEntries({
      projectGroups,
      folderWorkspaces,
      worktrees
    }).find((candidate) => candidate.group.id === groupId)
    if (!entry) {
      return null
    }
    const folderWorkspace =
      folderWorkspaces.find(
        (folder) =>
          folder.projectGroupId === groupId && folder.folderPath === entry.documentFolderPath
      ) ?? null
    return { group: entry.group, folderWorkspace, repos, worktrees }
  }, [folderWorkspaces, groupId, projectGroups, repos, worktrees])

  const nameInputId = useId()
  const pmGuideCheckboxId = useId()
  const mountedRef = useMountedRef()
  // Why: seeded once from the Work as opened; live store updates must not clobber in-progress edits.
  const [draft, setDraft] = useState<WorkCreationDraft | null>(() =>
    source ? draftFromWork(source) : null
  )
  useStoredRoomNotices(source?.group.linkedSources, setDraft)
  const defaultBranchByRepoId = useRepoDefaultBranches(draft?.selectedProjectIds ?? [])
  const { membership, progressByProjectId, resetProgress } = useWorkMembershipDependencies(
    repos,
    worktrees,
    defaultBranchByRepoId
  )
  const [folderPathStatus, setFolderPathStatus] = useState<FolderWorkspacePathStatus | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const workAutomations = useWorkAutomations(source ? groupId : null)
  const setWorkStatus = useSetWorkStatus()

  const hasChanges =
    source && draft
      ? hasWorkDraftChanges(
          diffWorkDraft(source, draft, toFolderWorkspaceLinkedTask(draft.linkedTask))
        )
      : false
  // Why: the existing folder was verified when it was attached; only a *changed* path needs the check.
  const folderUntouched =
    draft !== null && draft.folderPath.trim() === (source?.folderWorkspace?.folderPath ?? '')
  const blocker = draft
    ? folderUntouched
      ? draft.name.trim().length === 0
        ? 'name-required'
        : null
      : getWorkCreationBlocker(draft, folderPathStatus)
    : null
  const canSubmit =
    draft !== null &&
    hasChanges &&
    !submitting &&
    (folderUntouched ? blocker === null : canSubmitWorkCreation(draft, folderPathStatus))

  const previewBranchNameByProjectId = useMemo(
    () =>
      draft
        ? previewWorkBranchNames({
            repos,
            worktrees,
            projectIds: draft.selectedProjectIds,
            defaultBranchByRepoId
          })
        : undefined,
    [defaultBranchByRepoId, draft, repos, worktrees]
  )

  const handleToggleProject = useCallback((projectId: string) => {
    setDraft((current) =>
      current
        ? {
            ...current,
            selectedProjectIds: toggleSelectedProjectId(current.selectedProjectIds, projectId)
          }
        : current
    )
  }, [])

  const handleSubmit = useCallback(
    async (event?: React.FormEvent<HTMLFormElement>) => {
      event?.preventDefault()
      if (!source || !draft || !canSubmit) {
        return
      }
      setSubmitting(true)
      resetProgress()
      try {
        const outcome = await updateWork(source, draft, {
          ...membership,
          createFolderWorkspace,
          updateFolderWorkspace,
          updateProjectGroup,
          writePmGuide: writeWorkPmGuide,
          prefetchLinkedRooms
        })
        const partial = !outcome.groupSaved || !outcome.folderSaved || outcome.pmGuide === 'failed'
        if (partial) {
          toast.warning(
            translate(
              'auto.components.sidebar.EditWorkPane.savedPartially',
              'Work partially saved'
            ),
            {
              description: translate(
                'auto.components.sidebar.EditWorkPane.savedPartiallyDesc',
                'Some changes could not be saved. Reopen the Work to see what was kept.'
              )
            }
          )
        } else if (outcome.failedProjects.length > 0) {
          toast.warning(
            translate(
              'auto.components.sidebar.EditWorkPane.savedPartially',
              'Work partially saved'
            ),
            {
              description: describeWorkProjectFailures(outcome.failedProjects, repos)
            }
          )
        } else {
          toast.success(translate('auto.components.sidebar.EditWorkPane.saved', 'Work saved'), {
            description: draft.name.trim()
          })
        }
        if (mountedRef.current) {
          onClose()
        }
      } catch (error) {
        const { title, description } = formatFolderWorkspaceCreateError(error)
        toast.error(title, { description })
        if (mountedRef.current) {
          setSubmitting(false)
        }
      }
    },
    [
      canSubmit,
      createFolderWorkspace,
      draft,
      membership,
      mountedRef,
      onClose,
      repos,
      resetProgress,
      source,
      updateFolderWorkspace,
      updateProjectGroup
    ]
  )

  // Why: Esc first releases field focus, then leaves the pane — but never mid-save.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || event.defaultPrevented || submitting) {
        return
      }
      const target = event.target
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        event.preventDefault()
        target.blur()
        return
      }
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, submitting])

  const footerHint = useMemo(() => {
    switch (blocker) {
      case 'folder-path-unchecked':
        return translate(
          'auto.components.sidebar.CreateWorkDialog.checkingFolder',
          'Verifying the document folder...'
        )
      case 'folder-path-unusable':
        return translate(
          'auto.components.sidebar.EditWorkPane.folderUnusable',
          'Pick a folder that exists before saving.'
        )
      case 'name-required':
        return translate(
          'auto.components.sidebar.EditWorkPane.nameRequired',
          'A Work needs a name.'
        )
      case null:
        return null
    }
  }, [blocker])

  return (
    <div
      className="mt-3 flex min-h-0 min-w-0 max-h-full flex-col overflow-hidden rounded-md border border-border/50 bg-muted/50 shadow-sm"
      data-edit-work-pane
    >
      <div className="flex flex-none items-center gap-2 border-b border-border/50 px-4 py-2.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1.5 px-2 text-xs"
          disabled={submitting}
          onClick={onClose}
        >
          <ArrowLeft className="size-3.5" />
          {translate('auto.components.sidebar.CreateWorkPane.back', 'Back')}
        </Button>
        <div className="min-w-0">
          <h2 className="truncate text-sm font-medium">
            {source?.group.name ??
              translate('auto.components.sidebar.EditWorkPane.missingTitle', 'Work not found')}
          </h2>
          {source ? (
            <p className="truncate font-mono text-[11px] text-muted-foreground">
              {source.group.id}
            </p>
          ) : null}
        </div>
        {source ? (
          <div className="ml-auto flex flex-none items-center gap-1.5">
            <WorkStatusDropdown
              status={getWorkStatus(source.group)}
              colour={source.group.color}
              workName={source.group.name}
              onSelect={(status) => void setWorkStatus(source.group.id, status)}
            />
            <span className="text-xs text-muted-foreground">
              {workStatusLabel(getWorkStatus(source.group))}
            </span>
          </div>
        ) : null}
      </div>

      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {source && draft ? (
          <form
            id="edit-work-form"
            className="mx-auto flex max-w-3xl flex-col gap-5"
            onSubmit={handleSubmit}
          >
            <WorkDraftForm
              mode="edit"
              draft={draft}
              folderPathStatus={folderPathStatus}
              existingFolderWorkspace={
                source.folderWorkspace
                  ? {
                      folderPath: source.folderWorkspace.folderPath,
                      connectionId: source.folderWorkspace.connectionId
                    }
                  : undefined
              }
              repos={repos}
              disabled={submitting}
              nameInputId={nameInputId}
              pmGuideCheckboxId={pmGuideCheckboxId}
              progressByProjectId={progressByProjectId}
              previewBranchNameByProjectId={previewBranchNameByProjectId}
              onNameChange={(name) =>
                setDraft((current) => (current ? { ...current, name } : current))
              }
              onFolderChange={(next) => {
                setFolderPathStatus(next.status)
                setDraft((current) =>
                  current ? { ...current, folderPath: next.folderPath } : current
                )
              }}
              onLinkedTaskChange={(linkedTask) =>
                setDraft((current) => (current ? { ...current, linkedTask } : current))
              }
              onLinkedSourcesChange={(linkedSources) =>
                setDraft((current) => (current ? { ...current, linkedSources } : current))
              }
              savedWork={{ id: source.group.id, linkedSources: source.group.linkedSources ?? [] }}
              onReferenceFoldersChange={(referenceFolderPaths) =>
                setDraft((current) => (current ? { ...current, referenceFolderPaths } : current))
              }
              onScheduleChange={(schedule) =>
                setDraft((current) => (current ? { ...current, ...schedule } : current))
              }
              onColorChange={(color) =>
                setDraft((current) => (current ? { ...current, color } : current))
              }
              onIconChange={(icon) =>
                setDraft((current) => (current ? { ...current, icon } : current))
              }
              onToggleProject={handleToggleProject}
              onCreatePmGuideChange={(createPmGuide) =>
                setDraft((current) => (current ? { ...current, createPmGuide } : current))
              }
            />
            <WorkAutomationsSection
              automations={workAutomations}
              folderWorkspaceId={source.folderWorkspace?.id ?? null}
              hasDocumentFolder={source.folderWorkspace !== null}
            />
          </form>
        ) : null}
        {source && draft ? (
          <WorkRoomSendHistory groupId={source.group.id} sendsRequestedAt={sendsRequestedAt} />
        ) : (
          <p className="px-1 py-6 text-center text-xs text-muted-foreground">
            {translate(
              'auto.components.sidebar.EditWorkPane.missingDesc',
              'This Work no longer exists. It may have been deleted from another window.'
            )}
          </p>
        )}
      </div>

      <div className="flex flex-none items-center justify-end gap-2 border-t border-border/50 px-4 py-2.5">
        {footerHint ? <p className="mr-auto text-xs text-muted-foreground">{footerHint}</p> : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="text-xs"
          disabled={submitting}
          onClick={onClose}
        >
          {translate('auto.components.sidebar.CreateWorkDialog.cancel', 'Cancel')}
        </Button>
        <Button
          type="submit"
          form="edit-work-form"
          size="sm"
          className="text-xs"
          disabled={!canSubmit}
          data-edit-work-save
        >
          {submitting ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {translate('auto.components.sidebar.EditWorkPane.save', 'Save changes')}
        </Button>
      </div>
    </div>
  )
}

export default EditWorkPane
