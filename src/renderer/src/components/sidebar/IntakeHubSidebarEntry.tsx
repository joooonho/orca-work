import React from 'react'
import { Plug } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIntakeSidebarSummary } from '@/components/intake/intake-sidebar-summary'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'

/** LNB entry under Automations; disabled like Tasks when the hub cannot run in this window. */
export function IntakeHubSidebarEntry(): React.JSX.Element {
  const openIntakePage = useAppStore((s) => s.openIntakePage)
  const active = useAppStore((s) => s.activeView === 'intake')
  const { available, pendingCount } = useIntakeSidebarSummary()

  const button = (
    <button
      type="button"
      onClick={() => {
        if (!available) {
          return
        }
        openIntakePage()
      }}
      aria-disabled={!available}
      aria-current={active ? 'page' : undefined}
      data-testid="intake-hub-nav"
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors',
        active
          ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
          : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8',
        !available && 'cursor-not-allowed opacity-50 hover:bg-transparent'
      )}
    >
      <Plug
        className={cn('size-4 shrink-0', !active && 'text-worktree-sidebar-foreground/30')}
        strokeWidth={active ? 2.25 : 1.75}
      />
      <span className="flex-1">
        {translate('auto.components.sidebar.IntakeHubSidebarEntry.label', 'Integration hub')}
      </span>
      {available && pendingCount > 0 ? (
        <span
          data-testid="intake-hub-nav-badge"
          className="rounded-full bg-primary px-1.5 py-px text-[10px] font-semibold text-primary-foreground"
        >
          {pendingCount}
        </span>
      ) : null}
    </button>
  )

  if (available) {
    return button
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={4}>
        {translate(
          'auto.components.sidebar.IntakeHubSidebarEntry.unavailable',
          'Available only on this desktop, not on a remote runtime or the web client'
        )}
      </TooltipContent>
    </Tooltip>
  )
}
