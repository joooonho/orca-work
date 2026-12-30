import React from 'react'
import { Briefcase } from 'lucide-react'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import {
  isTaskSourceStripItem,
  WORK_STRIP_ITEM,
  type TaskProvider,
  type TaskSourceStripItem
} from '../../../shared/task-providers'
import type { SourceOption } from './task-page-localized-options'
import { moveTaskSourceStripItem } from './task-source-strip-order'

/** Identifies our own drag payload so a drop from elsewhere never reorders the strip. */
const STRIP_DRAG_MIME = 'application/x-orca-task-source-strip'

export function workStripItemLabel(): string {
  return translate('auto.components.TaskPage.work', 'Work')
}

export type TaskSourceStripAvailabilityNotice = {
  label: string
  blocking?: boolean
}

type StripEntry = {
  id: TaskSourceStripItem
  label: string
  Icon: (props: { className?: string }) => React.JSX.Element
  disabled: boolean
  /** Shown in place of the plain label when the provider needs setup. */
  noticeLabel: string | null
}

function buildStripEntries(
  order: readonly TaskSourceStripItem[],
  sourceOptions: readonly SourceOption[],
  availabilityNoticeByProvider: Partial<Record<TaskProvider, TaskSourceStripAvailabilityNotice>>
): StripEntry[] {
  const entries: StripEntry[] = []
  for (const item of order) {
    if (item === WORK_STRIP_ITEM) {
      const label = workStripItemLabel()
      // Why: Work needs no provider, so it stays enabled even when every provider is unavailable.
      entries.push({
        id: item,
        label,
        Icon: ({ className }) => <Briefcase className={className} aria-hidden />,
        disabled: false,
        noticeLabel: null
      })
      continue
    }
    const option = sourceOptions.find((source) => source.id === item)
    if (!option) {
      continue
    }
    const notice = availabilityNoticeByProvider[option.id] ?? null
    entries.push({
      id: option.id,
      label: option.label,
      Icon: option.Icon,
      disabled: Boolean(option.disabled || notice?.blocking),
      noticeLabel: notice?.label ?? null
    })
  }
  return entries
}

export function TaskSourceStrip({
  order,
  sourceOptions,
  availabilityNoticeByProvider,
  activeItem,
  onSelect,
  onReorder
}: {
  order: readonly TaskSourceStripItem[]
  sourceOptions: readonly SourceOption[]
  availabilityNoticeByProvider: Partial<Record<TaskProvider, TaskSourceStripAvailabilityNotice>>
  activeItem: TaskSourceStripItem
  onSelect: (item: TaskSourceStripItem) => void
  onReorder: (next: TaskSourceStripItem[]) => void
}): React.JSX.Element {
  const [draggedItem, setDraggedItem] = React.useState<TaskSourceStripItem | null>(null)
  const [dropTarget, setDropTarget] = React.useState<TaskSourceStripItem | null>(null)

  const entries = React.useMemo(
    () => buildStripEntries(order, sourceOptions, availabilityNoticeByProvider),
    [availabilityNoticeByProvider, order, sourceOptions]
  )

  const endDrag = React.useCallback(() => {
    setDraggedItem(null)
    setDropTarget(null)
  }, [])

  const handleDrop = React.useCallback(
    (target: TaskSourceStripItem, transferred: string) => {
      // Why: the payload names the dragged item even when the drag started in a
      // sibling render, so it outranks the state set by our own dragstart.
      const moved = isTaskSourceStripItem(transferred) ? transferred : draggedItem
      if (moved && moved !== target) {
        onReorder(moveTaskSourceStripItem(order, moved, target))
      }
      endDrag()
    },
    [draggedItem, endDrag, onReorder, order]
  )

  return (
    <>
      {entries.map((entry) => {
        const active = activeItem === entry.id
        const isDragged = draggedItem === entry.id
        const isDropTarget = dropTarget === entry.id && draggedItem !== null && !isDragged
        return (
          <Tooltip key={entry.id}>
            <TooltipTrigger asChild>
              <button
                type="button"
                draggable
                disabled={entry.disabled}
                onClick={() => {
                  if (entry.disabled) {
                    return
                  }
                  onSelect(entry.id)
                }}
                onDragStart={(e) => {
                  setDraggedItem(entry.id)
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData(STRIP_DRAG_MIME, entry.id)
                  // Why: a custom MIME alone leaves the OS drag session empty on some platforms.
                  e.dataTransfer.setData('text/plain', entry.id)
                }}
                onDragEnd={endDrag}
                onDragOver={(e) => {
                  // Why: dataTransfer is authoritative during the drag; the dragged-item
                  // state can still be stale on the first dragover after dragstart.
                  if (!e.dataTransfer.types.includes(STRIP_DRAG_MIME)) {
                    return
                  }
                  // Why: without preventDefault the browser rejects the drop and no reorder fires.
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  setDropTarget(entry.id)
                }}
                onDragLeave={() => {
                  setDropTarget((current) => (current === entry.id ? null : current))
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  handleDrop(entry.id, e.dataTransfer.getData(STRIP_DRAG_MIME))
                }}
                data-task-strip-item={entry.id}
                data-task-source={entry.id === WORK_STRIP_ITEM ? undefined : entry.id}
                aria-label={entry.noticeLabel ?? entry.label}
                aria-pressed={active}
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-md border transition',
                  active
                    ? 'border-foreground/40 bg-muted/70 text-foreground shadow-sm'
                    : 'border-border/40 bg-transparent text-muted-foreground hover:bg-muted/40 hover:text-foreground',
                  entry.disabled && 'cursor-not-allowed opacity-55',
                  isDragged && 'opacity-40',
                  isDropTarget && 'border-primary/70 bg-primary/10'
                )}
              >
                <entry.Icon className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {entry.noticeLabel ?? entry.label}
            </TooltipContent>
          </Tooltip>
        )
      })}
    </>
  )
}
