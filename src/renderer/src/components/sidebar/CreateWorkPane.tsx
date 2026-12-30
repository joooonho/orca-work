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
import { writeWorkPmGuide } from './work-pm-guide'
import { createWork } from './create-work'
import { pickNextWorkColor } from '../../../../shared/work-color'
import { isWorkGroup } from '../../../../shared/project-groups'
import {
  EMPTY_WORK_CREATION_DRAFT,
  canSubmitWorkCreation,
  getWorkCreationBlocker,
  suggestWorkName,
  toggleSelectedProjectId,
  type WorkCreationDraft
} from './work-creation-draft'
import { useWorkMembershipDependencies } from './use-work-membership-dependencies'
import { previewWorkBranchNames } from '../../../../shared/work-branch-naming'
import { useRepoDefaultBranches } from './use-repo-default-branches'
import { buildWorkAgentStartup } from './work-agent-startup'
import { activateAndRevealFolderWorkspace } from '@/lib/worktree-activation'
import { describeWorkProjectFailures } from './work-project-failure-copy'
import { prefetchLinkedRooms } from './work-messenger-rooms'
import { translate } from '@/i18n/i18n'

/**
 * The Work ("일") creation form, filling the task page body instead of a dialog:
 * its slots need more room than a modal gives, and the projects slot is a
 * searchable list the user scans against the sidebar behind it.
 */
export function CreateWorkPane({ onClose }: { onClose: () => void }): React.JSX.Element {
  const repos = useAppStore((s) => s.repos)
  const worktrees = useAppStore(useShallow((s) => getAllWorktreesFromState(s)))
  const createProjectGroup = useAppStore((s) => s.createProjectGroup)
  const createFolderWorkspace = useAppStore((s) => s.createFolderWorkspace)
  const updateProjectGroup = useAppStore((s) => s.updateProjectGroup)
  const setGroupBy = useAppStore((s) => s.setGroupBy)
  const settings = useAppStore((s) => s.settings)

  const nameInputId = useId()
  const pmGuideCheckboxId = useId()
  const mountedRef = useMountedRef()
  const projectGroups = useAppStore((s) => s.projectGroups)
  // Why: auto-assign the least-used palette color so the calendar is readable without the user choosing one.
  const [draft, setDraft] = useState<WorkCreationDraft>(() => ({
    ...EMPTY_WORK_CREATION_DRAFT,
    color: pickNextWorkColor(projectGroups.filter(isWorkGroup))
  }))
  const [folderPathStatus, setFolderPathStatus] = useState<FolderWorkspacePathStatus | null>(null)
  const [nameEdited, setNameEdited] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const defaultBranchByRepoId = useRepoDefaultBranches(draft.selectedProjectIds)
  const { membership, progressByProjectId, resetProgress } = useWorkMembershipDependencies(
    repos,
    worktrees,
    defaultBranchByRepoId
  )

  const blocker = getWorkCreationBlocker(draft, folderPathStatus)
  const canSubmit = canSubmitWorkCreation(draft, folderPathStatus) && !submitting
  const previewBranchNameByProjectId = useMemo(
    () =>
      previewWorkBranchNames({
        repos,
        worktrees,
        projectIds: draft.selectedProjectIds,
        defaultBranchByRepoId
      }),
    [defaultBranchByRepoId, draft.selectedProjectIds, repos, worktrees]
  )

  const handleFolderChange = useCallback(
    (next: { folderPath: string; status: FolderWorkspacePathStatus | null }) => {
      setFolderPathStatus(next.status)
      setDraft((current) => {
        const nextDraft = { ...current, folderPath: next.folderPath }
        return nameEdited ? nextDraft : { ...nextDraft, name: suggestWorkName(nextDraft) }
      })
    },
    [nameEdited]
  )

  const handleLinkedTaskChange = useCallback(
    (linkedTask: WorkCreationDraft['linkedTask']) => {
      setDraft((current) => {
        const nextDraft = { ...current, linkedTask }
        return nameEdited ? nextDraft : { ...nextDraft, name: suggestWorkName(nextDraft) }
      })
    },
    [nameEdited]
  )

  const handleToggleProject = useCallback((projectId: string) => {
    setDraft((current) => ({
      ...current,
      selectedProjectIds: toggleSelectedProjectId(current.selectedProjectIds, projectId)
    }))
  }, [])

  const handleSubmit = useCallback(
    async (event?: React.FormEvent<HTMLFormElement>) => {
      event?.preventDefault()
      if (!canSubmitWorkCreation(draft, folderPathStatus) || submitting) {
        return
      }
      setSubmitting(true)
      resetProgress()
      try {
        const agentStartup = buildWorkAgentStartup(settings)
        const outcome = await createWork(draft, {
          ...membership,
          createProjectGroup,
          createFolderWorkspace,
          updateProjectGroup,
          writePmGuide: writeWorkPmGuide,
          prefetchLinkedRooms,
          ...(agentStartup ? { folderAgent: agentStartup.agent } : {})
        })
        // Why: a Work is only visible under the Work grouping, so land the user where they can see it.
        setGroupBy('work')
        // Why: the folder is the Work's PM seat — open it with the agent running, next to the CLAUDE.md just written.
        if (outcome.folderWorkspace && agentStartup) {
          try {
            activateAndRevealFolderWorkspace(outcome.folderWorkspace.id, {
              startup: agentStartup.startup
            })
          } catch (error) {
            console.error('Failed to start the Work folder agent:', error)
          }
        }
        if (outcome.pmGuide === 'failed' || !outcome.referenceFoldersSaved) {
          toast.warning(
            translate('auto.components.sidebar.CreateWorkDialog.createdPartially', 'Work created'),
            {
              description:
                outcome.pmGuide === 'failed'
                  ? translate(
                      'auto.components.sidebar.CreateWorkDialog.pmGuideNotWritten',
                      'The PM guide (CLAUDE.md) could not be written to the document folder.'
                    )
                  : translate(
                      'auto.components.sidebar.CreateWorkDialog.detailsNotSaved',
                      'Reference folders, schedule, color, icon, or messenger rooms could not be saved.'
                    )
            }
          )
        } else if (outcome.failedProjects.length > 0) {
          toast.warning(
            translate('auto.components.sidebar.CreateWorkDialog.createdPartially', 'Work created'),
            {
              description: describeWorkProjectFailures(outcome.failedProjects, repos)
            }
          )
        } else {
          toast.success(
            translate('auto.components.sidebar.CreateWorkDialog.created', 'Work created'),
            { description: outcome.group.name }
          )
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
      createFolderWorkspace,
      createProjectGroup,
      draft,
      folderPathStatus,
      membership,
      mountedRef,
      onClose,
      repos,
      resetProgress,
      setGroupBy,
      settings,
      submitting,
      updateProjectGroup
    ]
  )

  // Why: Esc first releases field focus, then leaves the pane — but never mid-create,
  // when the Work is already half-written and the user must see the outcome.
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
    // Why: bubble phase lets the Jira picker's popover consume Escape first.
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, submitting])

  const submitBlockedHint = useMemo(() => {
    switch (blocker) {
      case 'folder-path-unchecked':
        return translate(
          'auto.components.sidebar.CreateWorkDialog.checkingFolder',
          'Verifying the document folder...'
        )
      case 'folder-path-unusable':
        return translate(
          'auto.components.sidebar.CreateWorkDialog.folderUnusable',
          'Pick a folder that exists before creating this Work.'
        )
      case 'name-required':
      case null:
        return null
    }
  }, [blocker])

  return (
    <div
      className="mt-3 flex min-h-0 min-w-0 max-h-full flex-col overflow-hidden rounded-md border border-border/50 bg-muted/50 shadow-sm"
      data-create-work-pane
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
            {translate('auto.components.sidebar.CreateWorkDialog.title', 'New Work')}
          </h2>
        </div>
      </div>

      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <form
          id="create-work-form"
          className="mx-auto flex max-w-3xl flex-col gap-5"
          onSubmit={handleSubmit}
        >
          <p className="text-xs leading-5 text-muted-foreground">
            {translate(
              'auto.components.sidebar.CreateWorkDialog.description',
              'A Work binds a task source, a document folder, and a worktree in each project it touches. It may contain no source code at all.'
            )}
          </p>

          <WorkDraftForm
            mode="create"
            draft={draft}
            folderPathStatus={folderPathStatus}
            repos={repos}
            disabled={submitting}
            nameInputId={nameInputId}
            pmGuideCheckboxId={pmGuideCheckboxId}
            progressByProjectId={progressByProjectId}
            previewBranchNameByProjectId={previewBranchNameByProjectId}
            onNameChange={(name) => {
              setNameEdited(true)
              setDraft((current) => ({ ...current, name }))
            }}
            onFolderChange={handleFolderChange}
            onLinkedTaskChange={handleLinkedTaskChange}
            onLinkedSourcesChange={(linkedSources) =>
              setDraft((current) => ({ ...current, linkedSources }))
            }
            onReferenceFoldersChange={(referenceFolderPaths) =>
              setDraft((current) => ({ ...current, referenceFolderPaths }))
            }
            onScheduleChange={(schedule) => setDraft((current) => ({ ...current, ...schedule }))}
            onColorChange={(color) => setDraft((current) => ({ ...current, color }))}
            onIconChange={(icon) => setDraft((current) => ({ ...current, icon }))}
            onToggleProject={handleToggleProject}
            onCreatePmGuideChange={(createPmGuide) =>
              setDraft((current) => ({ ...current, createPmGuide }))
            }
          />
        </form>
      </div>

      <div className="flex flex-none items-center justify-end gap-2 border-t border-border/50 px-4 py-2.5">
        {submitBlockedHint ? (
          <p className="mr-auto text-xs text-muted-foreground">{submitBlockedHint}</p>
        ) : null}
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
          form="create-work-form"
          size="sm"
          className="text-xs"
          disabled={!canSubmit}
        >
          {submitting ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {translate('auto.components.sidebar.CreateWorkDialog.confirm', 'Create Work')}
        </Button>
      </div>
    </div>
  )
}

export default CreateWorkPane
