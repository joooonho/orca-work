import React from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import RepoBadgeLabel from '@/components/repo/RepoBadgeLabel'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import type { Repo } from '../../../../shared/types'
import { getAutomationProjectSelectedSource } from './automation-project-groups'
import type { AutomationProjectGroup } from './automation-project-groups'
import { AutomationProjectHostMenu } from './AutomationProjectHostMenu'

function getRepoDetail(repo: Repo, hostLabel?: string | null): string {
  const label = hostLabel?.trim()
  return label ? `${label} · ${repo.path}` : repo.path
}

/** One repo row in the automation target picker, with its host submenu when the project spans hosts. */
export function AutomationProjectRow({
  group,
  value,
  activeValue,
  hostMenuOpen,
  showHostLabels,
  getRepoHostLabel,
  onHoverValueChange,
  onHostMenuOpenChange,
  onRowHover,
  onHostMenuContentHover,
  onSelect
}: {
  group: AutomationProjectGroup
  value: string
  activeValue: string
  hostMenuOpen: boolean
  showHostLabels: boolean
  getRepoHostLabel?: (repo: Repo) => string | null | undefined
  onHoverValueChange: (value: string) => void
  onHostMenuOpenChange: (open: boolean) => void
  onRowHover: (hovered: boolean) => void
  onHostMenuContentHover: (hovered: boolean) => void
  onSelect: (repoId: string) => void
}): React.JSX.Element {
  const selectedSource = getAutomationProjectSelectedSource(group, value)
  const selectedProject = group.sources.some((source) => source.id === value)
  const hostIds = new Set(group.sources.map((source) => getRepoExecutionHostId(source)))
  const hasHostMenu = hostIds.size > 1
  const hostLabel = showHostLabels ? getRepoHostLabel?.(selectedSource) : null
  const detail = hasHostMenu
    ? `${hostLabel?.trim() || getRepoExecutionHostId(selectedSource)} · ${group.sources.length} hosts`
    : getRepoDetail(selectedSource, hostLabel)

  return (
    <div
      onMouseEnter={() => {
        onHoverValueChange(group.repo.id)
        if (hasHostMenu) {
          onRowHover(true)
        }
      }}
      onMouseLeave={() => {
        if (hasHostMenu) {
          onRowHover(false)
        }
      }}
      className={cn(
        'group/automation-project-row flex items-stretch transition-colors hover:bg-accent hover:text-accent-foreground',
        activeValue === group.repo.id && 'bg-accent text-accent-foreground'
      )}
    >
      <button
        type="button"
        onClick={() => onSelect(selectedSource.id)}
        onMouseDown={(event) => event.preventDefault()}
        className="flex min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left text-xs"
      >
        <Check
          className={cn('size-3 text-foreground', selectedProject ? 'opacity-100' : 'opacity-0')}
        />
        <div className="min-w-0 flex-1">
          <RepoBadgeLabel
            name={group.repo.displayName}
            color={group.repo.badgeColor}
            className="max-w-full"
          />
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{detail}</p>
        </div>
      </button>
      {hasHostMenu ? (
        <AutomationProjectHostMenu
          group={group}
          open={hostMenuOpen}
          selectedSourceId={selectedSource.id}
          showHostLabels={showHostLabels}
          getRepoHostLabel={getRepoHostLabel}
          onOpenChange={onHostMenuOpenChange}
          onHoverContent={onHostMenuContentHover}
          onSelect={onSelect}
        />
      ) : null}
    </div>
  )
}
