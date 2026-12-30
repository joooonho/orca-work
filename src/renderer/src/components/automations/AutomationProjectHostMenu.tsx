import React from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import type { Repo } from '../../../../shared/types'
import type { AutomationProjectGroup } from './automation-project-groups'

/**
 * Side menu for a project registered on more than one host: the automation must
 * run against one specific host's checkout, so each source repo is pickable.
 */
export function AutomationProjectHostMenu({
  group,
  open,
  selectedSourceId,
  showHostLabels,
  getRepoHostLabel,
  onOpenChange,
  onHoverContent,
  onSelect
}: {
  group: AutomationProjectGroup
  open: boolean
  selectedSourceId: string
  showHostLabels: boolean
  getRepoHostLabel?: (repo: Repo) => string | null | undefined
  onOpenChange: (open: boolean) => void
  onHoverContent: (hovered: boolean) => void
  onSelect: (repoId: string) => void
}): React.JSX.Element {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={translate(
            'auto.components.automations.AutomationProjectCombobox.chooseHost',
            'Choose automation host'
          )}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
          }}
          onMouseDown={(event) => event.preventDefault()}
          className="flex w-7 shrink-0 items-center justify-center text-muted-foreground"
        >
          <ChevronRight className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={6}
        className="w-[min(260px,calc(100vw-1rem))] p-1"
        onMouseEnter={() => onHoverContent(true)}
        onMouseLeave={() => onHoverContent(false)}
      >
        <div className="py-1">
          {group.sources.map((source) => {
            const sourceHostLabel = showHostLabels ? getRepoHostLabel?.(source) : null
            const sourceSelected = source.id === selectedSourceId
            return (
              <button
                key={source.id}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onSelect(source.id)}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground"
              >
                <Check
                  className={cn(
                    'size-3 text-muted-foreground',
                    sourceSelected ? 'opacity-70' : 'opacity-0'
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs">
                    {sourceHostLabel ?? getRepoExecutionHostId(source)}
                  </div>
                  <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{source.path}</p>
                </div>
              </button>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
