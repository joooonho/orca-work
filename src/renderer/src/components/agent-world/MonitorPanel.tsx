import { useEffect, useState } from 'react'
import { MessagesSquare, SquareArrowOutUpRight, TerminalSquare, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { residentDisplayName, type WorldResident } from '../../../../shared/agent-world-model'
import { STATE_COLORS } from './character-appearance'
import { MonitorConversation } from './MonitorConversation'
import { MonitorTerminal } from './MonitorTerminal'
import type { MonitorPhase } from './monitor-panel-state'
import { useAgentTranscript } from './useAgentTranscript'
import { MONITOR_PANEL_MS, type ScreenRect } from './world-monitor'

/** Share of the window the open panel takes; the office strip keeps the rest. */
export const MONITOR_PANEL_SHARE = 0.66
const PANEL_TOP = 56
const PANEL_MARGIN = 12

function panelRect(): ScreenRect {
  const width = Math.round(window.innerWidth * MONITOR_PANEL_SHARE)
  return {
    left: window.innerWidth - width - PANEL_MARGIN,
    top: PANEL_TOP,
    width,
    height: window.innerHeight - PANEL_TOP - PANEL_MARGIN
  }
}

function useWindowSize(): number {
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const onResize = (): void => setVersion((v) => v + 1)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return version
}

/**
 * The agent's monitor blown up into a 2D panel. It starts exactly over the
 * on-screen monitor rect, grows to the panel box, and shrinks back on close;
 * the live content mounts only once it is fully open so xterm measures a real box.
 */
export function MonitorPanel({
  phase,
  resident,
  screenRect,
  demo,
  floorLabel,
  onClose
}: {
  phase: MonitorPhase
  resident: WorldResident
  screenRect: ScreenRect | null
  demo: boolean
  floorLabel: string | null
  onClose: () => void
}): React.JSX.Element {
  useWindowSize()
  const [grown, setGrown] = useState(false)
  const [tab, setTab] = useState('terminal')
  useEffect(() => {
    if (phase !== 'expanding') {
      return
    }
    // Why: paint one frame at the monitor rect first so the CSS transition has a start.
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setGrown(true)))
    return () => cancelAnimationFrame(raf)
  }, [phase])
  const atMonitor = phase === 'collapsing' || (phase === 'expanding' && !grown)
  const rect = atMonitor && screenRect ? screenRect : panelRect()
  const card = resident.card
  const name = residentDisplayName(card)
  const transcript = useAgentTranscript(card, demo)
  const reveal = (): void => {
    void window.api.dashboard.revealAgent({
      repoId: card.repoId,
      worktreeId: card.worktreeId,
      tabId: card.tabId,
      leafId: card.leafId
    })
  }

  return (
    <section
      aria-label={name}
      className={cn(
        'dark absolute z-50 flex flex-col overflow-hidden border text-white shadow-2xl',
        atMonitor
          ? 'rounded-sm border-sky-300/40 bg-[#0d1726]'
          : 'rounded-xl border-white/15 bg-neutral-950/95 backdrop-blur-md'
      )}
      style={{
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
        transition: `left ${MONITOR_PANEL_MS}ms, top ${MONITOR_PANEL_MS}ms, width ${MONITOR_PANEL_MS}ms, height ${MONITOR_PANEL_MS}ms, background-color ${MONITOR_PANEL_MS}ms`
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {phase === 'open' ? (
        <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-0">
          <header className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: STATE_COLORS[card.dotState] }}
            />
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] font-semibold">{name}</span>
              <span className="truncate text-[11px] text-white/55">
                {[card.agentType, floorLabel, card.worktreeName].filter(Boolean).join(' · ')}
              </span>
            </div>
            <TabsList className="ml-4">
              <TabsTrigger value="terminal">
                <TerminalSquare />
                {translate('agentWorld.monitor.terminal', 'Terminal')}
              </TabsTrigger>
              <TabsTrigger value="conversation">
                <MessagesSquare />
                {translate('agentWorld.monitor.conversation', 'Conversation')}
              </TabsTrigger>
            </TabsList>
            <Button
              size="xs"
              variant="outline"
              className="ml-auto"
              disabled={demo}
              onClick={reveal}
            >
              <SquareArrowOutUpRight />
              {translate('agentWorld.monitor.openInOrca', 'Open in Orca')}
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={translate('agentWorld.monitor.close', 'Close (Esc)')}
              onClick={onClose}
            >
              <XIcon />
            </Button>
          </header>
          <TabsContent value="terminal" className="flex min-h-0 flex-1 flex-col">
            <MonitorTerminal card={card} demo={demo} />
          </TabsContent>
          <TabsContent value="conversation" className="flex min-h-0 flex-1 flex-col">
            <MonitorConversation
              key={card.paneKey}
              items={transcript.items}
              source={transcript.source}
              loading={transcript.loading}
              name={name}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <div className="m-auto font-mono text-[11px] text-sky-200/60">{name}</div>
      )}
    </section>
  )
}
