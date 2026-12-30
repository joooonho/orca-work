import React from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from '@/lib/utils'
import type { ProjectGroup, ScheduleItem } from '../../../../shared/types'
import { resolveScheduleItemColor } from '../../../../shared/schedule-items'

/** One dated to-do in a day cell. Click to open; drag (within the day) to reorder. */
export function ScheduleItemChip({
  item,
  group,
  onOpen
}: {
  item: ScheduleItem
  group: ProjectGroup | undefined
  onOpen: (item: ScheduleItem) => void
}): React.JSX.Element {
  const color = resolveScheduleItemColor(item, group)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id
  })
  return (
    <button
      ref={setNodeRef}
      type="button"
      data-schedule-item-chip={item.id}
      data-schedule-item-done={item.done ? '' : undefined}
      {...attributes}
      {...listeners}
      onClick={(event) => {
        // Why: the cell behind the chip opens quick-add on click; chip clicks must not bubble into it.
        event.stopPropagation()
        onOpen(item)
      }}
      title={item.note ? `${item.title}\n${item.note}` : item.title}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        backgroundColor: undefined
      }}
      className={cn(
        'flex h-5 min-w-0 shrink-0 cursor-grab items-center gap-1 rounded-sm px-0.5 text-left text-[11px] leading-5 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        isDragging && 'z-10 cursor-grabbing bg-muted shadow-sm',
        // Why: only "done" is shown in the grid; painting overdue red across a month was found distracting (10 §10-6).
        item.done && 'text-muted-foreground line-through'
      )}
    >
      <span
        aria-hidden
        data-schedule-item-dot
        className="size-2 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
      />
      {item.time ? (
        <span className="shrink-0 tabular-nums text-muted-foreground">{item.time}</span>
      ) : null}
      <span className="truncate">{item.title}</span>
    </button>
  )
}
