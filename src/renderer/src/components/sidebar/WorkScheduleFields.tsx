import React from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { translate } from '@/i18n/i18n'
import type { WorkCreationDraft } from './work-creation-draft'

/**
 * Start/due date inputs for a Work. Both optional; an inverted range only warns —
 * saving is never blocked because schedules are reshuffled constantly.
 */
export function WorkScheduleFields({
  draft,
  disabled,
  idPrefix,
  onChange
}: {
  draft: Pick<WorkCreationDraft, 'startDate' | 'dueDate'>
  disabled: boolean
  idPrefix: string
  onChange: (schedule: Pick<WorkCreationDraft, 'startDate' | 'dueDate'>) => void
}): React.JSX.Element {
  const inverted =
    draft.startDate.length > 0 && draft.dueDate.length > 0 && draft.startDate > draft.dueDate
  const startId = `${idPrefix}-start-date`
  const dueId = `${idPrefix}-due-date`
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1">
          <Label htmlFor={startId} className="text-[11px] text-muted-foreground">
            {translate('auto.components.sidebar.WorkScheduleFields.start', 'Start')}
          </Label>
          <Input
            id={startId}
            type="date"
            value={draft.startDate}
            disabled={disabled}
            className="h-8 text-xs"
            onChange={(event) =>
              onChange({ startDate: event.target.value, dueDate: draft.dueDate })
            }
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor={dueId} className="text-[11px] text-muted-foreground">
            {translate('auto.components.sidebar.WorkScheduleFields.due', 'Due')}
          </Label>
          <Input
            id={dueId}
            type="date"
            value={draft.dueDate}
            disabled={disabled}
            aria-invalid={inverted || undefined}
            className="h-8 text-xs"
            onChange={(event) =>
              onChange({ startDate: draft.startDate, dueDate: event.target.value })
            }
          />
        </div>
      </div>
      {inverted ? (
        <p className="text-[11px] leading-4 text-destructive">
          {translate(
            'auto.components.sidebar.WorkScheduleFields.inverted',
            'The due date is before the start date.'
          )}
        </p>
      ) : null}
    </div>
  )
}
