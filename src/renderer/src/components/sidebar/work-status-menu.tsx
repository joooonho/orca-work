import React, { useCallback } from 'react'
import { Circle, CircleCheck, CircleDot, CirclePause } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { isWorkStatus, WORK_STATUSES, type WorkStatus } from '../../../../shared/work-status'

const WORK_STATUS_ICONS: Record<WorkStatus, React.ComponentType<{ className?: string }>> = {
  pending: Circle,
  'in-progress': CircleDot,
  'on-hold': CirclePause,
  completed: CircleCheck
}

const WORK_STATUS_TONES: Record<WorkStatus, string> = {
  pending: 'text-muted-foreground',
  'in-progress': 'text-primary',
  'on-hold': 'text-amber-500',
  completed: 'text-emerald-500'
}

export function workStatusLabel(status: WorkStatus): string {
  switch (status) {
    case 'pending':
      return translate('auto.components.sidebar.workStatus.pending', 'Pending')
    case 'in-progress':
      return translate('auto.components.sidebar.workStatus.inProgress', 'In progress')
    case 'on-hold':
      return translate('auto.components.sidebar.workStatus.onHold', 'On hold')
    case 'completed':
      return translate('auto.components.sidebar.workStatus.completed', 'Completed')
  }
}

export function WorkStatusIcon({
  status,
  className
}: {
  status: WorkStatus
  className?: string
}): React.JSX.Element {
  const Icon = WORK_STATUS_ICONS[status]
  return <Icon className={cn('size-3.5', WORK_STATUS_TONES[status], className)} />
}

/** Shared writer so every entry point (list row, detail pane, sidebar menu) goes through one path. */
export function useSetWorkStatus(): (groupId: string, status: WorkStatus) => Promise<void> {
  const updateProjectGroup = useAppStore((s) => s.updateProjectGroup)
  return useCallback(
    async (groupId: string, status: WorkStatus) => {
      await updateProjectGroup(groupId, { status })
    },
    [updateProjectGroup]
  )
}

/**
 * The status control on a Work list row (D10): an icon button in the slot the
 * colour dot used to occupy, so the row keeps its height and width.
 */
export function WorkStatusDropdown({
  status,
  colour,
  workName,
  onSelect
}: {
  status: WorkStatus
  /** The Work's own colour, kept as the icon's ring so the dot's information survives. */
  colour: string | null
  workName: string
  onSelect: (status: WorkStatus) => void
}): React.JSX.Element {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-work-status-trigger={status}
          className="flex size-5 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          style={colour ? { boxShadow: `inset 0 0 0 1.5px ${colour}` } : undefined}
          onClick={(event) => event.stopPropagation()}
          title={workStatusLabel(status)}
          aria-label={translate(
            'auto.components.sidebar.workStatus.change',
            'Change status of {{value0}}',
            { value0: workName }
          )}
        >
          <WorkStatusIcon status={status} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        onClick={(event) => event.stopPropagation()}
        className="min-w-36"
      >
        <DropdownMenuRadioGroup
          value={status}
          onValueChange={(value) => {
            if (isWorkStatus(value)) {
              onSelect(value)
            }
          }}
        >
          {WORK_STATUSES.map((definition) => (
            <DropdownMenuRadioItem
              key={definition.id}
              value={definition.id}
              data-work-status-option={definition.id}
              className="gap-2 text-xs"
            >
              <WorkStatusIcon status={definition.id} />
              {workStatusLabel(definition.id)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
