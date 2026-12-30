import React from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { translate } from '@/i18n/i18n'
import type { ProjectGroup } from '../../../../shared/types'
import { cn } from '@/lib/utils'
import { WorkColorSwatches } from '../sidebar/WorkColorSwatches'
import { resolveScheduleItemColor } from '../../../../shared/schedule-items'

export const NO_WORK = '__none__'

export type ScheduleItemDraft = {
  title: string
  date: string
  time: string
  projectGroupId: string | null
  note: string
  /** Hex, or '' to inherit the Work's color. */
  color: string
}

/** The one form behind both create and edit; the dialog decides what to do on submit. */
export function ScheduleItemForm({
  draft,
  works,
  onChange,
  onSubmit
}: {
  draft: ScheduleItemDraft
  works: readonly ProjectGroup[]
  onChange: (patch: Partial<ScheduleItemDraft>) => void
  onSubmit: () => void
}): React.JSX.Element {
  const inheritedColor = resolveScheduleItemColor(
    {},
    works.find((group) => group.id === draft.projectGroupId)
  )
  const submitOnEnter = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault()
      onSubmit()
    }
  }
  return (
    <div className="space-y-3" data-schedule-item-form>
      <div className="space-y-1">
        <Label htmlFor="schedule-item-title" className="text-xs">
          {translate('auto.components.calendar.ScheduleItemForm.title', 'Title')}
        </Label>
        <Input
          id="schedule-item-title"
          autoFocus
          value={draft.title}
          onChange={(event) => onChange({ title: event.target.value })}
          onKeyDown={submitOnEnter}
          placeholder={translate(
            'auto.components.calendar.ScheduleItemForm.titlePlaceholder',
            'e.g. Reply to the vendor'
          )}
          className="h-8 text-sm"
        />
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <div className="space-y-1">
          <Label htmlFor="schedule-item-date" className="text-xs">
            {translate('auto.components.calendar.ScheduleItemForm.date', 'Date')}
          </Label>
          <Input
            id="schedule-item-date"
            type="date"
            value={draft.date}
            onChange={(event) => onChange({ date: event.target.value })}
            className="h-8 text-sm"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="schedule-item-time" className="text-xs">
            {translate('auto.components.calendar.ScheduleItemForm.time', 'Time')}
          </Label>
          <Input
            id="schedule-item-time"
            type="time"
            value={draft.time}
            onChange={(event) => onChange({ time: event.target.value })}
            className="h-8 w-32 text-sm"
          />
        </div>
      </div>
      <p className="-mt-1 text-[11px] text-muted-foreground">
        {translate(
          'auto.components.calendar.ScheduleItemForm.timeHint',
          'Leave the time empty for an all-day item.'
        )}
      </p>
      <div className="space-y-1">
        <Label className="text-xs">
          {translate('auto.components.calendar.ScheduleItemForm.work', 'Work')}
        </Label>
        <Select
          value={draft.projectGroupId ?? NO_WORK}
          onValueChange={(next) => onChange({ projectGroupId: next === NO_WORK ? null : next })}
        >
          <SelectTrigger className="h-8 text-sm" data-schedule-item-work>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NO_WORK} className="text-sm">
              {translate('auto.components.calendar.ScheduleItemForm.noWork', 'No Work')}
            </SelectItem>
            {works.map((group) => (
              <SelectItem key={group.id} value={group.id} className="text-sm">
                <span className="flex items-center gap-1.5">
                  {group.color ? (
                    <span
                      aria-hidden
                      className="size-2 rounded-full"
                      style={{ backgroundColor: group.color }}
                    />
                  ) : null}
                  {group.name}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[11px] text-muted-foreground">
          {translate(
            'auto.components.calendar.ScheduleItemForm.workHint',
            'Items filed under a Work appear in its PM context as milestones.'
          )}
        </p>
      </div>
      <div className="space-y-1">
        <Label className="text-xs">
          {translate('auto.components.calendar.ScheduleItemForm.color', 'Color')}
        </Label>
        <div className="flex flex-wrap items-center gap-2" data-schedule-item-color>
          {/* Why: the default is "follow the Work" — an explicit swatch for it keeps the inherited state visible and reachable. */}
          <button
            type="button"
            role="radio"
            aria-checked={draft.color === ''}
            data-schedule-item-color-inherit
            onClick={() => onChange({ color: '' })}
            title={translate(
              'auto.components.calendar.ScheduleItemForm.colorInherit',
              'Follow the Work color'
            )}
            aria-label={translate(
              'auto.components.calendar.ScheduleItemForm.colorInherit',
              'Follow the Work color'
            )}
            className={cn(
              'flex size-6 items-center justify-center rounded-[4px] border border-dashed border-muted-foreground/60 outline-none transition-all focus-visible:ring-[3px] focus-visible:ring-ring/50',
              draft.color === ''
                ? 'ring-2 ring-foreground ring-offset-2 ring-offset-background'
                : 'hover:ring-1 hover:ring-muted-foreground hover:ring-offset-2 hover:ring-offset-background'
            )}
          >
            <span
              aria-hidden
              className="size-2.5 rounded-full"
              style={{ backgroundColor: inheritedColor }}
            />
          </button>
          <span aria-hidden className="h-5 w-px bg-border" />
          <WorkColorSwatches
            value={draft.color}
            disabled={false}
            onChange={(color) => onChange({ color })}
          />
        </div>
        <p className="text-[11px] text-muted-foreground">
          {translate(
            'auto.components.calendar.ScheduleItemForm.colorHint',
            'Shown as the dot in front of the item. Leave it on the dashed swatch to follow the Work.'
          )}
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor="schedule-item-note" className="text-xs">
          {translate('auto.components.calendar.ScheduleItemForm.note', 'Note')}
        </Label>
        <Textarea
          id="schedule-item-note"
          value={draft.note}
          onChange={(event) => onChange({ note: event.target.value })}
          rows={3}
          className="min-h-0 text-sm"
          placeholder={translate(
            'auto.components.calendar.ScheduleItemForm.notePlaceholder',
            'Who, where, links…'
          )}
        />
      </div>
    </div>
  )
}
