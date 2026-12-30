import React from 'react'
import { Check, NotebookText } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import RepoBadgeLabel from '@/components/repo/RepoBadgeLabel'
import type { Repo } from '../../../../shared/types'
import type { AutomationFolderWorkspaceOption } from './automation-target-options'

/** The picker's closed-state label: a folder workspace outranks a repo, since only one is the target. */
export function AutomationTargetTriggerLabel({
  folderWorkspace,
  repo,
  placeholder
}: {
  folderWorkspace: AutomationFolderWorkspaceOption | null
  repo: Repo | null
  placeholder: string
}): React.JSX.Element {
  if (folderWorkspace) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <NotebookText className="size-3.5 shrink-0 opacity-70" />
        <span className="truncate">{folderWorkspace.folderWorkspace.name}</span>
      </span>
    )
  }
  if (repo) {
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <RepoBadgeLabel name={repo.displayName} color={repo.badgeColor} badgeClassName="size-1.5" />
      </span>
    )
  }
  return <span className="text-muted-foreground">{placeholder}</span>
}

/**
 * The "Work folders" section of the automation target picker: the document
 * folders ("문서함") a Work owns, which run automations directly rather than
 * through a git worktree.
 */
export function AutomationFolderWorkspaceOptions({
  options,
  selectedWorkspaceId,
  activeValue,
  showProjectsHeading,
  onHoverValueChange,
  onSelect
}: {
  options: readonly AutomationFolderWorkspaceOption[]
  selectedWorkspaceId?: string | null
  activeValue: string
  /** Whether a "Projects" heading should follow, separating the repo rows below. */
  showProjectsHeading: boolean
  onHoverValueChange: (value: string) => void
  onSelect: (option: AutomationFolderWorkspaceOption) => void
}): React.JSX.Element | null {
  if (options.length === 0) {
    return null
  }
  return (
    <>
      <div className="px-3 pb-1 pt-2 text-[10px] font-medium uppercase text-muted-foreground">
        {translate(
          'auto.components.automations.AutomationProjectCombobox.workFolders',
          'Work folders'
        )}
      </div>
      {options.map((option) => (
        <button
          key={option.workspaceId}
          type="button"
          onClick={() => onSelect(option)}
          onMouseDown={(event) => event.preventDefault()}
          onMouseEnter={() => onHoverValueChange(option.workspaceId)}
          className={cn(
            'flex w-full min-w-0 items-center gap-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground',
            activeValue === option.workspaceId && 'bg-accent text-accent-foreground'
          )}
        >
          <NotebookText className="size-3.5 shrink-0 opacity-70" />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{option.folderWorkspace.name}</span>
            <span className="block truncate text-[10px] text-muted-foreground">
              {option.workName ?? option.folderWorkspace.folderPath}
            </span>
          </span>
          <Check
            className={cn(
              'size-3.5 shrink-0',
              option.workspaceId === selectedWorkspaceId ? 'opacity-100' : 'opacity-0'
            )}
          />
        </button>
      ))}
      {showProjectsHeading ? (
        <div className="px-3 pb-1 pt-2 text-[10px] font-medium uppercase text-muted-foreground">
          {translate('auto.components.automations.AutomationProjectCombobox.projects', 'Projects')}
        </div>
      ) : null}
    </>
  )
}
