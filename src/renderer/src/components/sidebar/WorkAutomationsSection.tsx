import React, { useCallback } from 'react'
import { Bot, ExternalLink, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { formatAutomationSchedule } from '../../../../shared/automation-schedules'
import { folderWorkspaceKey } from '../../../../shared/workspace-scope'
import { formatAutomationDateTimeWithRelative } from '@/components/automations/automation-page-parts'
import type { WorkAutomationLink } from '../../../../shared/work-automations'
import type { WorkAutomations } from './use-work-automations'

/**
 * The assistants ("비서") a Work owns: automations whose run target is one of
 * its document folders. The Work stores no pointer back to them, so this is the
 * only place the relationship is visible from the Work's own screen.
 */
export function WorkAutomationsSection({
  automations,
  folderWorkspaceId,
  hasDocumentFolder
}: {
  automations: WorkAutomations
  /** The Work's primary document folder, pre-selected when adding an assistant. */
  folderWorkspaceId: string | null
  hasDocumentFolder: boolean
}): React.JSX.Element {
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)
  const setPendingAutomationRunNavigation = useAppStore((s) => s.setPendingAutomationRunNavigation)
  const setPendingAutomationWorkspaceId = useAppStore((s) => s.setPendingAutomationWorkspaceId)

  const handleOpen = useCallback(
    (link: WorkAutomationLink) => {
      setPendingAutomationRunNavigation({ automationId: link.automation.id, runId: null })
      openAutomationsPage()
    },
    [openAutomationsPage, setPendingAutomationRunNavigation]
  )

  const handleAdd = useCallback(() => {
    setPendingAutomationWorkspaceId(
      folderWorkspaceId ? folderWorkspaceKey(folderWorkspaceId) : null
    )
    openAutomationsPage()
  }, [folderWorkspaceId, openAutomationsPage, setPendingAutomationWorkspaceId])

  return (
    <section className="flex flex-col gap-2" data-work-automations-section>
      <div className="flex items-center gap-2">
        <Bot className="size-3.5 text-muted-foreground" aria-hidden />
        <h3 className="text-xs font-medium">
          {translate('auto.components.sidebar.WorkAutomationsSection.title', 'Assistants')}
        </h3>
        <span className="text-[11px] text-muted-foreground">
          {translate(
            'auto.components.sidebar.WorkAutomationsSection.subtitle',
            'Automations running in this Work’s document folder.'
          )}
        </span>
        {hasDocumentFolder ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="ml-auto h-7 gap-1 px-2 text-xs"
            onClick={handleAdd}
            data-work-add-automation
          >
            <Plus className="size-3.5" />
            {translate('auto.components.sidebar.WorkAutomationsSection.add', 'Add assistant')}
          </Button>
        ) : null}
      </div>

      {automations.status === 'loading' ? (
        <p className="text-[11px] text-muted-foreground">
          {translate('auto.components.sidebar.WorkAutomationsSection.loading', 'Loading...')}
        </p>
      ) : automations.status === 'unavailable' ? (
        <p className="text-[11px] text-muted-foreground">
          {translate(
            'auto.components.sidebar.WorkAutomationsSection.unavailable',
            'Automations could not be read.'
          )}
        </p>
      ) : automations.links.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          {hasDocumentFolder
            ? translate(
                'auto.components.sidebar.WorkAutomationsSection.empty',
                'No assistant yet. Add one to run an agent in this Work on a schedule.'
              )
            : translate(
                'auto.components.sidebar.WorkAutomationsSection.needsFolder',
                'Give this Work a document folder to run an assistant in it.'
              )}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {automations.links.map((link) => (
            <li key={link.automation.id}>
              <button
                type="button"
                data-work-automation-row
                onClick={() => handleOpen(link)}
                className="flex w-full min-w-0 items-center gap-2 rounded-md border border-border/60 bg-background/60 px-2.5 py-2 text-left transition-colors hover:border-border hover:bg-muted/60"
              >
                <span
                  aria-hidden
                  className={`size-2 shrink-0 rounded-full ${
                    link.automation.enabled ? 'bg-foreground' : 'bg-muted-foreground/40'
                  }`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium">{link.automation.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {formatAutomationSchedule(link.automation.rrule)}
                    {' · '}
                    {link.automation.enabled
                      ? formatAutomationDateTimeWithRelative(link.automation.nextRunAt)
                      : translate(
                          'auto.components.sidebar.WorkAutomationsSection.paused',
                          'Paused'
                        )}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {link.folderWorkspace.name}
                  </span>
                </span>
                <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
