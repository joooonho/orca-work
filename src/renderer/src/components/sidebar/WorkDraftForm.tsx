import React from 'react'
import { Check } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Repo } from '../../../../shared/types'
import type { FolderWorkspacePathStatus } from '../../../../shared/folder-workspace-path-status'
import { WorkDocumentFolderField } from './WorkDocumentFolderField'
import { WorkFolderPreviewTree } from './WorkFolderPreviewTree'
import { useWorkPmGuidePresence } from './use-work-pm-guide-presence'
import { WorkJiraSourcePicker } from './WorkJiraSourcePicker'
import {
  WorkMessengerRoomsField,
  type WorkMessengerRoomsFieldProps
} from './WorkMessengerRoomsField'
import { WorkProjectSelectList } from './WorkProjectSelectList'
import { WorkReferenceFoldersField } from './WorkReferenceFoldersField'
import type { WorkCreationDraft } from './work-creation-draft'
import { WorkScheduleFields } from './WorkScheduleFields'
import { WorkColorSwatches } from './WorkColorSwatches'
import { WorkIconField } from './WorkIconField'
import type { WorkProjectProgress } from './work-member-worktrees'
import { translate } from '@/i18n/i18n'

function WorkSlot({
  label,
  hint,
  htmlFor,
  children
}: {
  label: string
  hint?: string
  htmlFor?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="grid gap-2 md:grid-cols-[9rem_minmax(0,1fr)] md:gap-4">
      <div className="space-y-1 md:pt-1.5">
        <Label htmlFor={htmlFor} className="text-xs">
          {label}
        </Label>
        {hint ? <p className="text-[11px] leading-4 text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export type WorkDraftFormProps = {
  draft: WorkCreationDraft
  folderPathStatus: FolderWorkspacePathStatus | null
  repos: readonly Repo[]
  disabled: boolean
  nameInputId: string
  pmGuideCheckboxId: string
  /** Edit mode keeps the folder slot but explains that emptying it does not detach the folder. */
  mode: 'create' | 'edit'
  /** The Work's live document folder (edit only). Its path is trusted without a re-check. */
  existingFolderWorkspace?: { folderPath: string; connectionId?: string | null }
  /** Per-project worktree creation status while saving. */
  progressByProjectId?: ReadonlyMap<string, WorkProjectProgress>
  /** Branch each checked project's worktree will be named, shown beside its row. */
  previewBranchNameByProjectId?: ReadonlyMap<string, string>
  onNameChange: (name: string) => void
  onFolderChange: (next: { folderPath: string; status: FolderWorkspacePathStatus | null }) => void
  onLinkedTaskChange: (linkedTask: WorkCreationDraft['linkedTask']) => void
  onLinkedSourcesChange: (linkedSources: WorkCreationDraft['linkedSources']) => void
  /** The stored Work (edit only); its saved rooms get the direct-send switch. */
  savedWork?: WorkMessengerRoomsFieldProps['savedWork']
  onReferenceFoldersChange: (paths: string[]) => void
  onScheduleChange: (schedule: Pick<WorkCreationDraft, 'startDate' | 'dueDate'>) => void
  onColorChange: (color: string) => void
  onIconChange: (icon: WorkCreationDraft['icon']) => void
  onToggleProject: (projectId: string) => void
  onCreatePmGuideChange: (checked: boolean) => void
}

/** The Work slots, shared by the create and edit panes so both stay identical. */
export function WorkDraftForm(props: WorkDraftFormProps): React.JSX.Element {
  const { draft, disabled } = props
  const folderPath = draft.folderPath.trim()
  const existing = props.existingFolderWorkspace
  const folderIsExisting =
    existing !== undefined && folderPath.length > 0 && folderPath === existing.folderPath
  // Why: an untouched existing folder has no fresh status (null) but was verified when attached.
  const showFolderPreview =
    folderPath.length > 0 &&
    (props.folderPathStatus?.exists === true ||
      (props.folderPathStatus === null && folderIsExisting))
  const folderConnectionId = folderIsExisting ? existing.connectionId : draft.connectionId
  const pmGuidePresence = useWorkPmGuidePresence(folderPath, folderConnectionId, showFolderPreview)
  return (
    <>
      <WorkSlot
        label={translate('auto.components.sidebar.CreateWorkDialog.nameLabel', 'Name')}
        htmlFor={props.nameInputId}
      >
        <Input
          id={props.nameInputId}
          value={draft.name}
          disabled={disabled}
          onChange={(event) => props.onNameChange(event.target.value)}
          className="h-8 text-xs"
          placeholder={translate(
            'auto.components.sidebar.CreateWorkDialog.namePlaceholder',
            'What is this work about?'
          )}
        />
      </WorkSlot>

      <WorkSlot
        label={translate('auto.components.sidebar.CreateWorkDialog.scheduleLabel', 'Schedule')}
        hint={translate(
          'auto.components.sidebar.CreateWorkDialog.scheduleHint',
          'Optional. Works with dates show up on the Calendar.'
        )}
        htmlFor={`${props.nameInputId}-start-date`}
      >
        <WorkScheduleFields
          draft={draft}
          disabled={disabled}
          idPrefix={props.nameInputId}
          onChange={props.onScheduleChange}
        />
      </WorkSlot>

      <WorkSlot
        label={translate('auto.components.sidebar.CreateWorkDialog.colorLabel', 'Color')}
        hint={translate(
          'auto.components.sidebar.CreateWorkDialog.colorHint',
          'Used for this Work on the Calendar and in the Work list.'
        )}
      >
        <WorkColorSwatches value={draft.color} disabled={disabled} onChange={props.onColorChange} />
      </WorkSlot>

      <WorkSlot
        label={translate('auto.components.sidebar.CreateWorkDialog.iconLabel', 'Icon')}
        hint={translate(
          'auto.components.sidebar.CreateWorkDialog.iconHint',
          'Shown for this Work in the sidebar and the Work list. Lucide icons use the Work color.'
        )}
      >
        <WorkIconField
          value={draft.icon}
          color={draft.color}
          disabled={disabled}
          onChange={props.onIconChange}
        />
      </WorkSlot>

      <WorkSlot
        label={translate('auto.components.sidebar.CreateWorkDialog.sourceLabel', 'Task source')}
      >
        <WorkJiraSourcePicker
          value={draft.linkedTask}
          disabled={disabled}
          onChange={props.onLinkedTaskChange}
        />
      </WorkSlot>

      <WorkSlot
        label={translate(
          'auto.components.sidebar.CreateWorkDialog.messengerRoomsLabel',
          'Messenger rooms'
        )}
        hint={translate(
          'auto.components.sidebar.CreateWorkDialog.messengerRoomsHint',
          "Linked rooms are fetched ahead of time so this Work's agents can search them quickly. Saving a new link fetches its last 14 days."
        )}
      >
        <WorkMessengerRoomsField
          value={draft.linkedSources}
          disabled={disabled}
          onChange={props.onLinkedSourcesChange}
          savedWork={props.savedWork}
        />
      </WorkSlot>

      <WorkSlot
        label={translate('auto.components.sidebar.CreateWorkDialog.folderLabel', 'Document folder')}
        hint={
          props.mode === 'edit'
            ? translate(
                'auto.components.sidebar.EditWorkPane.folderHint',
                'Where this Work keeps its shared notes. Changing the path moves the PM sessions there; leaving it empty keeps the current folder.'
              )
            : translate(
                'auto.components.sidebar.CreateWorkDialog.folderHint',
                'Where this Work keeps its shared notes. Agent sessions for the Work itself run here.'
              )
        }
      >
        <WorkDocumentFolderField
          folderPath={draft.folderPath}
          status={props.folderPathStatus}
          disabled={disabled}
          onChange={props.onFolderChange}
        />
        {showFolderPreview ? (
          <WorkFolderPreviewTree
            rootPath={folderPath}
            connectionId={folderConnectionId}
            defaultOpen
          />
        ) : null}
        {draft.folderPath && pmGuidePresence === 'present' ? (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Check className="size-3.5 shrink-0" />
            {translate(
              'auto.components.sidebar.CreateWorkDialog.pmGuidePresent',
              'This folder already has a PM guide (CLAUDE.md).'
            )}
          </p>
        ) : draft.folderPath ? (
          <label
            htmlFor={props.pmGuideCheckboxId}
            className="mt-2 flex items-start gap-2 text-xs text-muted-foreground"
          >
            <Checkbox
              id={props.pmGuideCheckboxId}
              className="mt-0.5"
              checked={draft.createPmGuide}
              disabled={disabled}
              onCheckedChange={(checked) => props.onCreatePmGuideChange(checked === true)}
            />
            <span>
              {translate(
                'auto.components.sidebar.CreateWorkDialog.pmGuideOption',
                'Add a PM guide (CLAUDE.md) to this folder. Skipped if one already exists.'
              )}
            </span>
          </label>
        ) : null}
      </WorkSlot>

      <WorkSlot
        label={translate(
          'auto.components.sidebar.CreateWorkDialog.referenceFoldersLabel',
          'Reference folders'
        )}
        hint={translate(
          'auto.components.sidebar.CreateWorkDialog.referenceFoldersHint',
          'Extra folders the PM may consult. No session runs here; results still go to the document folder.'
        )}
      >
        <WorkReferenceFoldersField
          paths={draft.referenceFolderPaths}
          connectionId={draft.connectionId}
          disabled={disabled}
          onChange={props.onReferenceFoldersChange}
        />
      </WorkSlot>

      <WorkSlot
        label={translate('auto.components.sidebar.CreateWorkDialog.projectsLabel', 'Projects')}
        hint={translate(
          'auto.components.sidebar.CreateWorkDialog.projectsHint',
          "Each project joins through its own worktree, branched from that project's default branch as <base>-<n> (master-2, main-3). Removing a project detaches its worktrees but never deletes them."
        )}
      >
        <WorkProjectSelectList
          repos={props.repos}
          selected={draft.selectedProjectIds}
          disabled={disabled}
          progressByProjectId={props.progressByProjectId}
          previewBranchNameByProjectId={props.previewBranchNameByProjectId}
          onToggle={props.onToggleProject}
        />
      </WorkSlot>
    </>
  )
}
