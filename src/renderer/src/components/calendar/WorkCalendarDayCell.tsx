import React from 'react'
import { Plus } from 'lucide-react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy
} from '@dnd-kit/sortable'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import type { ProjectGroup, ScheduleItem } from '../../../../shared/types'
import { selectScheduleItemsOnDate } from '../../../../shared/schedule-items'
import { type CalendarMonth, isInMonth, weekendKind } from './work-calendar-month'
import { ScheduleItemChip } from './ScheduleItemChip'

/** Korean calendar convention: Sunday red, Saturday blue. Uses the same classes other renderer surfaces use for those hues. */
export function weekendDateClass(kind: ReturnType<typeof weekendKind>): string | undefined {
  switch (kind) {
    case 'sunday':
      return 'text-destructive'
    case 'saturday':
      return 'text-blue-600 dark:text-blue-400'
    case null:
      return undefined
  }
}

/**
 * A day is drawn as two stacked pieces inside its week row — the date header above
 * the Work bars and the item chips below them — so bars and chips can never overlap.
 */
export function WorkCalendarDayHeader({
  day,
  month,
  today,
  onCreateItem
}: {
  day: string
  month: CalendarMonth
  today: string
  onCreateItem: (day: string) => void
}): React.JSX.Element {
  return (
    <div
      data-work-calendar-day={day}
      data-work-calendar-today={day === today ? '' : undefined}
      className={cn(
        'group/day flex items-center justify-between border-r border-border/60 px-1 pt-1 last:border-r-0',
        // Why: today's whole column gets a faint tint (header, bar row and chips) so the eye lands on it before reading numbers.
        day === today && 'bg-primary/5'
      )}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onCreateItem(day)
        }
      }}
    >
      <span
        className={cn(
          'inline-flex size-5 items-center justify-center rounded-full text-[11px] tabular-nums',
          weekendDateClass(weekendKind(day)),
          !isInMonth(day, month) && 'opacity-50',
          day === today && 'bg-primary font-semibold text-primary-foreground opacity-100'
        )}
      >
        {Number(day.slice(8))}
      </span>
      <button
        type="button"
        data-schedule-item-add={day}
        className="invisible rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground group-hover/day:visible"
        aria-label={translate('auto.components.calendar.WorkCalendarDayCell.add', 'Add item')}
        onClick={(event) => {
          event.stopPropagation()
          onCreateItem(day)
        }}
      >
        <Plus className="size-3" />
      </button>
    </div>
  )
}

export function WorkCalendarDayItems({
  day,
  today,
  scheduleItems,
  groupsById,
  onOpenItem,
  onReorderItems
}: {
  day: string
  today: string
  scheduleItems: readonly ScheduleItem[]
  groupsById: Map<string, ProjectGroup>
  onOpenItem: (item: ScheduleItem) => void
  onReorderItems: (day: string, orderedIds: string[]) => void
}): React.JSX.Element {
  const items = React.useMemo(
    () => selectScheduleItemsOnDate(scheduleItems, day),
    [scheduleItems, day]
  )
  const ids = React.useMemo(() => items.map((item) => item.id), [items])
  // Why: a few px of travel before a drag starts, so a plain click still opens the item.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )
  const handleDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event
    if (!over || active.id === over.id) {
      return
    }
    const from = ids.indexOf(String(active.id))
    const to = ids.indexOf(String(over.id))
    if (from === -1 || to === -1) {
      return
    }
    onReorderItems(day, arrayMove(ids, from, to))
  }
  return (
    <div
      data-work-calendar-day-items={day}
      className={cn(
        // Why: the week row is fixed-height; overflowing items scroll here rather than spilling into the next week.
        'flex min-h-0 flex-col gap-0.5 overflow-y-auto scrollbar-sleek border-r border-border/60 px-1 pb-1 last:border-r-0',
        day === today && 'bg-primary/5'
      )}
    >
      {/* Why: one context per day cell — reordering is within a day only; moving across days is out of scope (10 §10-8). */}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {items.map((item) => (
            <ScheduleItemChip
              key={item.id}
              item={item}
              group={item.projectGroupId ? groupsById.get(item.projectGroupId) : undefined}
              onOpen={onOpenItem}
            />
          ))}
        </SortableContext>
      </DndContext>
    </div>
  )
}
