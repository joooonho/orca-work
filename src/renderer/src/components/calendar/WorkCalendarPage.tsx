import React, { useMemo, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { todayIsoDate } from '../../../../shared/work-schedule'
import { EditWorkPane } from '../sidebar/EditWorkPane'
import { WorkCalendarMonthGrid } from './WorkCalendarMonthGrid'
import { buildWorkCalendarRows, selectScheduledWorks } from './work-calendar-entries'
import { ScheduleItemDialog, type ScheduleItemDialogState } from './ScheduleItemDialog'
import {
  buildMonthWeeks,
  firstDayOfMonth,
  monthOfIsoDate,
  shiftMonth,
  type CalendarMonth
} from './work-calendar-month'

type WorkView = 'closed' | { edit: string }

/** Month view of every Work that has a start or due date. Creation stays on the Tasks page. */
export default function WorkCalendarPage(): React.JSX.Element {
  const { i18n } = useTranslation()
  const closeCalendarPage = useAppStore((s) => s.closeCalendarPage)
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const projectGroups = useAppStore((s) => s.projectGroups)
  const scheduleItems = useAppStore((s) => s.scheduleItems)
  const reorderScheduleItems = useAppStore((s) => s.reorderScheduleItems)
  // Why: fixed at mount; the page is short-lived and a midnight re-render is not worth a timer.
  const [today] = useState(() => todayIsoDate())
  const [month, setMonth] = useState<CalendarMonth>(() => monthOfIsoDate(today))
  const [workView, setWorkView] = useState<WorkView>('closed')
  const [itemDialog, setItemDialog] = useState<ScheduleItemDialogState>({ mode: 'closed' })

  const weeks = useMemo(() => buildMonthWeeks(month), [month])
  const rows = useMemo(
    () => buildWorkCalendarRows({ groups: projectGroups, weeks, today }),
    [projectGroups, today, weeks]
  )
  const hasScheduledWorks = useMemo(
    () => selectScheduledWorks(projectGroups).length > 0,
    [projectGroups]
  )
  const monthLabel = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, {
        year: 'numeric',
        month: 'long',
        timeZone: 'UTC'
      }).format(new Date(`${firstDayOfMonth(month)}T00:00:00Z`)),
    [i18n.language, month]
  )

  return (
    <main className="relative flex h-full min-h-0 flex-col bg-background text-foreground">
      <header className="flex shrink-0 items-center justify-between px-5 pb-3 pt-1.5 md:px-8">
        <div className="flex items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 rounded-full"
                onClick={closeCalendarPage}
                aria-label={translate(
                  'auto.components.calendar.WorkCalendarPage.close',
                  'Close calendar'
                )}
              >
                <X className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {translate('auto.components.calendar.WorkCalendarPage.closeHint', 'Close')}
            </TooltipContent>
          </Tooltip>
          <div className="mx-1 h-5 w-px bg-border/50" aria-hidden />
          <CalendarDays className="size-4 text-muted-foreground" />
          <h1 className="text-sm font-semibold">
            {translate('auto.components.calendar.WorkCalendarPage.title', 'Calendar')}
          </h1>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => setMonth((current) => shiftMonth(current, -1))}
            aria-label={translate(
              'auto.components.calendar.WorkCalendarPage.previousMonth',
              'Previous month'
            )}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-32 text-center text-sm font-medium" data-work-calendar-month>
            {monthLabel}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => setMonth((current) => shiftMonth(current, 1))}
            aria-label={translate(
              'auto.components.calendar.WorkCalendarPage.nextMonth',
              'Next month'
            )}
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="ml-2 h-7 text-xs"
            onClick={() => setMonth(monthOfIsoDate(today))}
          >
            {translate('auto.components.calendar.WorkCalendarPage.today', 'Today')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="ml-2 h-7 gap-1 text-xs"
            data-schedule-item-add-today
            onClick={() => setItemDialog({ mode: 'create', date: today })}
          >
            <Plus className="size-3.5" />
            {translate('auto.components.calendar.WorkCalendarPage.addItem', 'Add item')}
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 gap-4 px-5 pb-5 md:px-8">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          {!hasScheduledWorks && scheduleItems.length === 0 ? (
            <p className="text-xs text-muted-foreground" data-work-calendar-empty>
              {translate(
                'auto.components.calendar.WorkCalendarPage.empty',
                'No Work has dates yet. Edit a Work and set a start or due date to see it here.'
              )}{' '}
              <button
                type="button"
                className="underline underline-offset-2 hover:text-foreground"
                onClick={() => openTaskPage()}
              >
                {translate(
                  'auto.components.calendar.WorkCalendarPage.goToTasks',
                  'Create a Work on the Tasks page'
                )}
              </button>
            </p>
          ) : null}
          <WorkCalendarMonthGrid
            month={month}
            rows={rows}
            groups={projectGroups}
            scheduleItems={scheduleItems}
            today={today}
            locale={i18n.language}
            onOpenWork={(groupId) => setWorkView({ edit: groupId })}
            onCreateItem={(date) => setItemDialog({ mode: 'create', date })}
            onOpenItem={(item) => setItemDialog({ mode: 'edit', item })}
            onReorderItems={(day, ids) => void reorderScheduleItems(day, ids)}
          />
        </div>
        {workView !== 'closed' ? (
          <aside className="flex w-[26rem] min-h-0 flex-none flex-col" data-work-calendar-edit-pane>
            <EditWorkPane groupId={workView.edit} onClose={() => setWorkView('closed')} />
          </aside>
        ) : null}
      </div>
      <ScheduleItemDialog state={itemDialog} onClose={() => setItemDialog({ mode: 'closed' })} />
    </main>
  )
}
