import React from 'react'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { translate } from '@/i18n/i18n'
import type { ProjectGroup, ScheduleItem } from '../../../../shared/types'
import { workColorForeground } from '../../../../shared/work-color'
import { type CalendarMonth, weekendKind } from './work-calendar-month'
import { selectWorksOnDate, weekRowMinRem, type WorkCalendarWeekRow } from './work-calendar-entries'
import {
  WorkCalendarDayHeader,
  WorkCalendarDayItems,
  weekendDateClass
} from './WorkCalendarDayCell'

/** Lanes drawn per week before the rest collapses into a "+N" chip. */
const MAX_VISIBLE_LANES = 4

function weekdayLabels(locale: string, weekStart: string): string[] {
  const formatter = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
  return Array.from({ length: 7 }, (_, index) =>
    formatter.format(new Date(`${weekStart}T00:00:00Z`).getTime() + index * 86_400_000)
  )
}

function WorkBar({
  group,
  showLabel,
  span,
  startOnly,
  isPast,
  onClick
}: {
  group: ProjectGroup
  showLabel: boolean
  span: number
  startOnly: boolean
  isPast: boolean
  onClick: () => void
}): React.JSX.Element {
  const colorStyle = group.color
    ? { backgroundColor: group.color, color: workColorForeground(group.color) }
    : undefined
  const label = `${startOnly ? '\u25b8 ' : ''}${group.name}`
  if (showLabel) {
    // Why: only the first day carries the title as a full-height block; the rest of the segment is a
    // thin line so long Works stay legible without eating the row. Hover swells the block over the
    // whole segment (no layout change — the button keeps h-5).
    return (
      <button
        type="button"
        data-work-calendar-bar={group.id}
        onClick={onClick}
        title={group.name}
        className={cn(
          'group/bar relative block h-5 w-full text-left text-[11px] font-medium leading-5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          // Why: keeps the shoulder inside the segment when the span is too short to fit its full
          // 0.875rem sweep. Lifted on hover so the swelled block's shadow isn't cropped.
          'overflow-hidden hover:overflow-visible',
          isPast && 'opacity-50'
        )}
        style={{ '--bar-head': `${100 / span}%` } as React.CSSProperties}
      >
        <span
          aria-hidden
          className={cn(
            'absolute inset-y-0 left-0 block w-[var(--bar-head)] truncate px-1.5 transition-[width] group-hover/bar:z-10 group-hover/bar:w-full group-hover/bar:rounded-sm group-hover/bar:shadow-sm',
            // Why: the edge the line leaves from stays square — a rounded corner there curves away
            // from the line and opens a wedge of background at the seam. Rounding comes back on
            // hover, when the block covers the whole segment and has no line to meet.
            span > 1 ? 'rounded-l-sm' : 'rounded-sm',
            // Why: Work colors come from the shared palette; fall back to the muted token, never a new palette.
            !group.color && 'bg-muted text-foreground'
          )}
          style={colorStyle}
        >
          {label}
        </span>
        {span > 1 ? (
          <>
            {/* Why: a fillet under the head→line step, so the bar's underside sweeps up into the
                line instead of dropping to it in one square stair. A radial-gradient mask carves the
                concave curve; a border-radius here would bow the wrong way and leave a fin hanging
                below the line. Sized to the 0.875rem drop (h-5 minus h-1.5). */}
            <span
              aria-hidden
              className={cn(
                'absolute top-1.5 left-[var(--bar-head)] size-[0.875rem] group-hover/bar:hidden',
                !group.color && 'bg-muted'
              )}
              style={{
                ...colorStyle,
                maskImage:
                  'radial-gradient(0.875rem 0.875rem at 100% 100%, transparent 0 0.875rem, #000 0.875rem)',
                WebkitMaskImage:
                  'radial-gradient(0.875rem 0.875rem at 100% 100%, transparent 0 0.875rem, #000 0.875rem)'
              }}
            />
            {/* Why: the line runs from the head's edge, capped only on its free end — its left end
                flows out of the head and fillet, where a cap would pinch the join. */}
            <span
              aria-hidden
              className={cn(
                'absolute top-0 right-0 left-[var(--bar-head)] h-1.5 rounded-r-full group-hover/bar:hidden',
                !group.color && 'bg-muted'
              )}
              style={colorStyle}
            />
          </>
        ) : null}
        <span className="sr-only">{label}</span>
      </button>
    )
  }
  // Why: a continuation of a bar already titled above is drawn as a thin line to give the week its
  // height back; hovering swells it into the full bar *over* the cell (absolute) so nothing below jumps.
  return (
    <div className="group/bar relative h-1.5" data-work-calendar-bar-thin={group.id}>
      <button
        type="button"
        data-work-calendar-bar={group.id}
        onClick={onClick}
        title={group.name}
        className={cn(
          'absolute inset-x-0 top-0 h-1.5 w-full truncate rounded-full px-1.5 text-left text-[11px] font-medium leading-5 transition-[height] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          "before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']",
          'group-hover/bar:z-10 group-hover/bar:h-5 group-hover/bar:rounded-sm group-hover/bar:shadow-sm',
          !group.color && 'bg-muted',
          isPast && 'opacity-50'
        )}
        style={colorStyle}
      >
        {/* Why: at h-1.5 the label's top sliver bleeds through — the palette `color` set inline
            outranks any text-transparent class — so hide the text outright and only reveal it
            when hover swells the line back to full height. */}
        <span className="invisible group-hover/bar:visible">{label}</span>
      </button>
    </div>
  )
}

function MoreWorksChip({
  groups,
  onOpenWork
}: {
  groups: ProjectGroup[]
  onOpenWork: (groupId: string) => void
}): React.JSX.Element {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="h-5 rounded-sm px-1.5 text-[11px] leading-5 text-muted-foreground hover:bg-muted"
        >
          {translate('auto.components.calendar.WorkCalendarMonthGrid.more', '+{{value0}}', {
            value0: groups.length
          })}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-1">
        {groups.map((group) => (
          <button
            key={group.id}
            type="button"
            onClick={() => onOpenWork(group.id)}
            className="block w-full truncate rounded-sm px-2 py-1 text-left text-xs hover:bg-accent"
          >
            {group.name}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

export function WorkCalendarMonthGrid({
  month,
  rows,
  groups,
  scheduleItems,
  today,
  locale,
  onOpenWork,
  onCreateItem,
  onOpenItem,
  onReorderItems
}: {
  month: CalendarMonth
  rows: WorkCalendarWeekRow[]
  groups: readonly ProjectGroup[]
  scheduleItems: readonly ScheduleItem[]
  today: string
  locale: string
  onOpenWork: (groupId: string) => void
  onCreateItem: (day: string) => void
  onOpenItem: (item: ScheduleItem) => void
  onReorderItems: (day: string, orderedIds: string[]) => void
}): React.JSX.Element {
  const weekStart = rows[0]?.week.days[0] ?? today
  const labels = React.useMemo(() => weekdayLabels(locale, weekStart), [locale, weekStart])
  const groupsById = React.useMemo(
    () => new Map(groups.map((group) => [group.id, group])),
    [groups]
  )
  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-border/60"
      data-work-calendar-grid
    >
      <div className="grid grid-cols-7 border-b border-border/60 bg-muted/40 text-center text-[11px] font-medium text-muted-foreground">
        {labels.map((label, index) => (
          <div
            key={label}
            className={cn(
              'py-1.5',
              weekendDateClass(weekendKind(rows[0]?.week.days[index] ?? today))
            )}
          >
            {label}
          </div>
        ))}
      </div>
      {/* Why: a week's height comes from its bars alone, never its chips — a busy day scrolls inside its cell instead of pushing into the week below; a bar-heavy month scrolls the whole grid. */}
      <div
        className="grid min-h-0 flex-1 overflow-y-auto scrollbar-sleek"
        style={{
          gridTemplateRows: rows
            .map(({ lanes }) => `minmax(${weekRowMinRem(lanes, MAX_VISIBLE_LANES)}rem, 1fr)`)
            .join(' ')
        }}
      >
        {rows.map(({ week, lanes }) => {
          const visibleLanes = lanes.slice(0, MAX_VISIBLE_LANES)
          const hiddenLaneCount = lanes.length - visibleLanes.length
          return (
            <div
              key={week.days[0]}
              className="flex min-h-0 flex-col overflow-hidden border-b border-border/60 last:border-b-0"
            >
              <div className="grid shrink-0 grid-cols-7">
                {week.days.map((day) => (
                  <WorkCalendarDayHeader
                    key={day}
                    day={day}
                    month={month}
                    today={today}
                    onCreateItem={onCreateItem}
                  />
                ))}
              </div>
              {/* Why: bars sit in their own row between headers and chips — normal flow, so nothing can be drawn over them or under them. */}
              {visibleLanes.length > 0 || hiddenLaneCount > 0 ? (
                <div className="relative grid shrink-0 grid-cols-7 gap-y-0.5 px-0.5 pt-1">
                  {week.days.includes(today) ? (
                    <div
                      aria-hidden
                      className="-mx-0.5 -mt-1 bg-primary/5"
                      style={{ gridColumn: week.days.indexOf(today) + 1, gridRow: '1 / -1' }}
                    />
                  ) : null}
                  {visibleLanes.map((lane, laneIndex) =>
                    lane.map((segment) => (
                      <div
                        key={`${segment.group.id}-${segment.startColumn}`}
                        className="px-0.5"
                        style={{
                          gridRow: laneIndex + 1,
                          gridColumn: `${segment.startColumn + 1} / span ${segment.span}`
                        }}
                      >
                        <WorkBar
                          group={segment.group}
                          showLabel={segment.showLabel}
                          span={segment.span}
                          startOnly={segment.startOnly}
                          isPast={segment.isPast}
                          onClick={() => onOpenWork(segment.group.id)}
                        />
                      </div>
                    ))
                  )}
                  {hiddenLaneCount > 0
                    ? week.days.map((day, column) => {
                        const hidden = selectWorksOnDate(groups, day).filter(
                          (group) =>
                            !visibleLanes.some((lane) =>
                              lane.some((segment) => segment.group.id === group.id)
                            )
                        )
                        return hidden.length > 0 ? (
                          <div
                            key={day}
                            className="px-0.5"
                            style={{ gridRow: MAX_VISIBLE_LANES + 1, gridColumn: column + 1 }}
                          >
                            <MoreWorksChip groups={hidden} onOpenWork={onOpenWork} />
                          </div>
                        ) : null
                      })
                    : null}
                </div>
              ) : null}
              <div className="grid min-h-0 flex-1 grid-cols-7 pt-1">
                {week.days.map((day) => (
                  <WorkCalendarDayItems
                    key={day}
                    day={day}
                    today={today}
                    scheduleItems={scheduleItems}
                    groupsById={groupsById}
                    onOpenItem={onOpenItem}
                    onReorderItems={onReorderItems}
                  />
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
