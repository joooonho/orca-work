import { SquareArrowOutUpRight, TerminalSquare, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import {
  residentDisplayName,
  type WorldLayout,
  type WorldResident
} from '../../../../shared/agent-world-model'
import { STATE_COLORS } from './character-appearance'
import { AgentWorldWorkSection } from './AgentWorldWorkSection'

type AgentWorldDetailsProps = {
  resident: WorldResident
  layout: WorldLayout
  onSelect: (paneKey: string) => void
  floorLabel: string | null
  demo: boolean
  onClose: () => void
  onOpenTerminal: (card: DashboardCard) => void
}

function Row({
  label,
  value
}: {
  label: string
  value: string | undefined
}): React.JSX.Element | null {
  if (!value) {
    return null
  }
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] font-semibold uppercase tracking-[0.05em] text-white/50">
        {label}
      </span>
      <span className="line-clamp-4 text-[12px] leading-snug text-white/90">{value}</span>
    </div>
  )
}

/** Side card for the clicked agent, with routes back to its real terminal. */
export function AgentWorldDetails({
  resident,
  layout,
  onSelect,
  floorLabel,
  demo,
  onClose,
  onOpenTerminal
}: AgentWorldDetailsProps): React.JSX.Element {
  const card = resident.card
  const reveal = (): void => {
    void window.api.dashboard.revealAgent({
      repoId: card.repoId,
      worktreeId: card.worktreeId,
      tabId: card.tabId,
      leafId: card.leafId
    })
  }
  return (
    <aside className="absolute right-3 top-16 z-40 flex max-h-[calc(100vh-5rem)] w-[300px] flex-col scrollbar-sleek overflow-y-auto gap-3 rounded-xl border border-white/15 bg-neutral-950/80 p-3 text-white shadow-2xl backdrop-blur-md">
      <header className="flex items-start gap-2">
        <span
          className="mt-1 size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: STATE_COLORS[card.dotState] }}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[14px] font-semibold">{residentDisplayName(card)}</span>
          <span className="truncate text-[11px] text-white/60">
            {[card.agentType, floorLabel, card.worktreeName].filter(Boolean).join(' · ')}
          </span>
        </div>
        <Button
          size="icon-xs"
          variant="ghost"
          className="text-white/70 hover:bg-white/10 hover:text-white"
          aria-label={translate('agentWorld.details.close', 'Close')}
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </header>
      <AgentWorldWorkSection resident={resident} layout={layout} onSelect={onSelect} />
      <Row label={translate('agentWorld.details.task', 'Task')} value={card.task} />
      <Row label={translate('agentWorld.details.tool', 'Current tool')} value={card.toolName} />
      <Row label={translate('agentWorld.details.question', 'Needs you')} value={card.askSummary} />
      <Row
        label={translate('agentWorld.details.lastMessage', 'Last message')}
        value={card.lastAgentMessage}
      />
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={demo || !card.ptyId}
          onClick={() => onOpenTerminal(card)}
        >
          <TerminalSquare />
          {translate('agentWorld.details.preview', 'Terminal')}
        </Button>
        <Button size="sm" disabled={demo} onClick={reveal}>
          <SquareArrowOutUpRight />
          {translate('agentWorld.details.reveal', 'Reveal in Orca')}
        </Button>
      </div>
      {demo ? (
        <span className="text-[11px] text-white/50">
          {translate('agentWorld.details.demoNote', 'Demo agents have no real terminal.')}
        </span>
      ) : null}
    </aside>
  )
}
