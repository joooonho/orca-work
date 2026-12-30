import React from 'react'
import { Badge } from '@/components/ui/badge'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { formatDueLabel, isDueSoon } from '../../../../shared/work-schedule'
import type { WorkListEntry } from './work-list-entries'

/** D-day badge shared by the Work list rows and the Work board cards. */
export function WorkDueBadge({ entry }: { entry: WorkListEntry }): React.JSX.Element | null {
  const { dueState, group } = entry
  if (dueState.kind === 'none') {
    return null
  }
  const schedule = [
    group.startDate
      ? translate('auto.components.sidebar.WorkListPane.startDate', 'Start {{value0}}', {
          value0: group.startDate
        })
      : null,
    translate('auto.components.sidebar.WorkListPane.dueDate', 'Due {{value0}}', {
      value0: group.dueDate
    })
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Badge
      data-work-due-badge={dueState.kind}
      variant={dueState.kind === 'overdue' ? 'destructive' : 'outline'}
      className={cn(
        'shrink-0 tabular-nums',
        dueState.kind !== 'overdue' &&
          (isDueSoon(dueState) ? 'border-primary/40 text-primary' : 'text-muted-foreground')
      )}
      title={schedule}
    >
      {formatDueLabel(dueState)}
    </Badge>
  )
}
