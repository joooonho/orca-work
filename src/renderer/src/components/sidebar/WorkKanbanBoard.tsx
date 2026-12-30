import React, { useMemo, useState } from 'react'
import { Ellipsis, Layers, ListTodo, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import type { WorkStatus } from '../../../../shared/work-status'
import type { WorkListEntry } from './work-list-entries'
import { WorkDueBadge } from './work-due-badge'
import { workStatusLabel } from './work-status-menu'
import { getWorkspaceStatusVisualMeta } from './workspace-status'
import {
  groupWorkKanbanEntries,
  isWorkKanbanLane,
  WORK_KANBAN_DRAG_TYPE,
  WORK_KANBAN_LANES,
  workLaneVisual
} from './work-kanban'

const LANE_WIDTH = 240

function WorkKanbanCard({
  entry,
  onOpen,
  onDelete
}: {
  entry: WorkListEntry
  onOpen: (groupId: string) => void
  onDelete: (entry: WorkListEntry) => void
}): React.JSX.Element {
  const { group } = entry
  return (
    <div
      data-work-board-card={group.id}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData(WORK_KANBAN_DRAG_TYPE, group.id)
      }}
      onClick={() => onOpen(group.id)}
      className={cn(
        'group/card relative flex cursor-pointer gap-2 overflow-hidden rounded-lg border border-worktree-sidebar-border bg-worktree-sidebar py-2 pl-3 pr-1.5 select-none',
        'worktree-sidebar-card-hover transition-[background-color,border-color] duration-200'
      )}
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-1"
        style={{ backgroundColor: group.color ?? 'var(--border)' }}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-foreground">
            {group.name}
          </span>
          <WorkDueBadge entry={entry} />
        </div>
        <div className="flex min-w-0 flex-col gap-1 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <Layers className="size-3" aria-hidden />
            {translate(
              'auto.components.sidebar.WorkListPane.projectCount',
              '{{value0}} project(s)',
              {
                value0: entry.projectCount
              }
            )}
          </span>
          {entry.linkedTaskTitle ? (
            <span className="flex min-w-0 items-center gap-1" title={entry.linkedTaskTitle}>
              <ListTodo className="size-3 shrink-0" aria-hidden />
              <span className="truncate">{entry.linkedTaskTitle}</span>
            </span>
          ) : null}
        </div>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="size-6 shrink-0 text-muted-foreground can-hover:opacity-0 group-hover/card:opacity-100 data-[state=open]:opacity-100"
            aria-label={translate(
              'auto.components.sidebar.WorkKanbanBoard.moreActions',
              'More actions'
            )}
            onClick={(event) => event.stopPropagation()}
          >
            <Ellipsis className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
          <DropdownMenuItem variant="destructive" onSelect={() => onDelete(entry)}>
            <Trash2 className="size-3.5" />
            {translate('auto.components.sidebar.WorkListPane.deleteWork', 'Delete {{value0}}', {
              value0: group.name
            })}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function WorkKanbanLane({
  status,
  items,
  isDragTarget,
  onDragOver,
  onDragLeave,
  onDrop,
  onOpen,
  onDelete
}: {
  status: WorkStatus
  items: readonly WorkListEntry[]
  isDragTarget: boolean
  onDragOver: (event: React.DragEvent, status: WorkStatus) => void
  onDragLeave: () => void
  onDrop: (event: React.DragEvent, status: WorkStatus) => void
  onOpen: (groupId: string) => void
  onDelete: (entry: WorkListEntry) => void
}): React.JSX.Element {
  const label = workStatusLabel(status)
  const meta = getWorkspaceStatusVisualMeta(workLaneVisual(status, label))
  return (
    <section
      data-work-board-lane={status}
      className={cn(
        'relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-md border border-t-2 border-worktree-sidebar-border transition-colors',
        meta.border,
        meta.laneTint,
        isDragTarget && 'border-worktree-sidebar-ring bg-worktree-sidebar-accent/70'
      )}
      onDragOver={(event) => onDragOver(event, status)}
      onDragLeave={onDragLeave}
      onDrop={(event) => onDrop(event, status)}
    >
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border/70 py-0 pl-3 pr-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <meta.icon className={cn('size-3.5 shrink-0', meta.tone)} />
          <div className="min-w-0 truncate text-[12px] font-semibold text-foreground">{label}</div>
          <div
            data-work-board-lane-count
            className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-medium leading-none text-muted-foreground"
          >
            {items.length}
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-1.5 py-2 scrollbar-sleek">
        {items.length > 0 ? (
          <div className="space-y-2">
            {items.map((entry) => (
              <WorkKanbanCard
                key={entry.group.id}
                entry={entry}
                onOpen={onOpen}
                onDelete={onDelete}
              />
            ))}
          </div>
        ) : (
          <div className="flex h-20 items-center justify-center rounded-md border border-dashed border-border/70 text-[11px] text-muted-foreground">
            {translate('auto.components.sidebar.WorkspaceKanbanStatusLane.8ad104642b', 'Empty')}
          </div>
        )}
      </div>
    </section>
  )
}

/** The Work ("일") board: four fixed status lanes styled like the worktree board. */
export function WorkKanbanBoard({
  entries,
  onOpen,
  onDelete,
  onMove
}: {
  entries: readonly WorkListEntry[]
  onOpen: (groupId: string) => void
  onDelete: (entry: WorkListEntry) => void
  onMove: (groupId: string, status: WorkStatus) => void
}): React.JSX.Element {
  const lanes = useMemo(() => groupWorkKanbanEntries(entries), [entries])
  const [dragOver, setDragOver] = useState<WorkStatus | null>(null)
  const statusById = useMemo(
    () => new Map(entries.map((entry) => [entry.group.id, entry.status])),
    [entries]
  )

  const handleDragOver = (event: React.DragEvent, status: WorkStatus): void => {
    if (!event.dataTransfer.types.includes(WORK_KANBAN_DRAG_TYPE)) {
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDragOver(status)
  }
  const handleDrop = (event: React.DragEvent, status: WorkStatus): void => {
    setDragOver(null)
    const id = event.dataTransfer.getData(WORK_KANBAN_DRAG_TYPE)
    if (!id || !isWorkKanbanLane(status)) {
      return
    }
    event.preventDefault()
    if (statusById.get(id) !== status) {
      onMove(id, status)
    }
  }

  return (
    <div
      className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden scrollbar-sleek"
      data-work-board
    >
      <div
        className="grid h-full min-h-0 min-w-full grid-rows-[minmax(0,1fr)] gap-3"
        style={{
          gridTemplateColumns: `repeat(${WORK_KANBAN_LANES.length}, minmax(${LANE_WIDTH}px, 1fr))`
        }}
      >
        {WORK_KANBAN_LANES.map((status) => (
          <WorkKanbanLane
            key={status}
            status={status}
            items={lanes.get(status) ?? []}
            isDragTarget={dragOver === status}
            onDragOver={handleDragOver}
            onDragLeave={() => setDragOver(null)}
            onDrop={handleDrop}
            onOpen={onOpen}
            onDelete={onDelete}
          />
        ))}
      </div>
    </div>
  )
}
