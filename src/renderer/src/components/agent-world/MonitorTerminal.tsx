import { useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { translate } from '@/i18n/i18n'
import type { DashboardCard } from '../../../../shared/dashboard-snapshot'
import { AgentTerminalPreview } from '../dashboard-popout/AgentTerminalPreview'
import { demoTerminalLine } from './agent-world-demo-monitor'

const DEMO_LINE_MS = 900
const DEMO_MAX_LINES = 200

/** Fake streaming terminal for demo agents; typed lines echo locally and go nowhere. */
function DemoTerminal({ card }: { card: DashboardCard }): React.JSX.Element {
  const [lines, setLines] = useState<string[]>(() =>
    Array.from({ length: 6 }, (_, i) => demoTerminalLine(card, i))
  )
  const [draft, setDraft] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  // Why: demo cards are rebuilt every sim tick; the stream must only restart for a new agent.
  const cardRef = useRef(card)
  useEffect(() => {
    cardRef.current = card
  }, [card])
  useEffect(() => {
    let tick = 6
    const timer = setInterval(() => {
      const line = demoTerminalLine(cardRef.current, tick++)
      setLines((current) => [...current, line].slice(-DEMO_MAX_LINES))
    }, DEMO_LINE_MS)
    return () => clearInterval(timer)
  }, [card.paneKey])
  useEffect(() => {
    // Why: newer Chromium returns a Promise from scrollIntoView; an effect must not return it.
    void endRef.current?.scrollIntoView({ block: 'end' })
  }, [lines])
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#0d1117]">
      <div className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek px-3 py-2 font-mono text-[12px] leading-5 text-emerald-200/90">
        {lines.map((line, i) => (
          <div key={i} className="whitespace-pre-wrap break-all">
            {line}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      <form
        className="flex items-center gap-2 border-t border-white/10 px-3 py-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (draft.trim()) {
            setLines((current) => [...current, `> ${draft}`])
            setDraft('')
          }
        }}
      >
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={translate(
            'agentWorld.monitor.demoInput',
            'Type to the demo terminal (not sent anywhere)'
          )}
          className="h-8 font-mono text-[12px]"
        />
      </form>
    </div>
  )
}

/**
 * Terminal tab: the pane's real PTY through the popout's live terminal preview
 * (main-side serializer snapshot + live data, keystrokes sent to the PTY).
 */
export function MonitorTerminal({
  card,
  demo
}: {
  card: DashboardCard
  demo: boolean
}): React.JSX.Element {
  if (demo) {
    return <DemoTerminal key={card.paneKey} card={card} />
  }
  if (!card.ptyId) {
    return (
      <div className="m-auto px-4 text-center text-[12px] text-white/55">
        {translate(
          'dashboardPopout.terminal.closed',
          "No live terminal — this agent's pane has closed."
        )}
      </div>
    )
  }
  return (
    // Why: the preview sizes itself for the dialog (viewport height); let it fill the panel instead.
    <div className="flex min-h-0 flex-1 flex-col [&>div]:h-full">
      <AgentTerminalPreview key={card.ptyId} ptyId={card.ptyId} />
    </div>
  )
}
