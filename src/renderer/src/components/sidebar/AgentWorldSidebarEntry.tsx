import { Building2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'

/** Opens the dashboard popout in its 3D "Agent World" office layout. */
export function AgentWorldSidebarEntry(): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={() => {
        void window.api.dashboard.openPopout('world')
      }}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight transition-colors',
        'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8'
      )}
    >
      <Building2
        className="size-4 shrink-0 text-worktree-sidebar-foreground/30"
        strokeWidth={1.75}
      />
      <span className="flex-1">{translate('agentWorld.sidebar.label', 'Agent World')}</span>
    </button>
  )
}
