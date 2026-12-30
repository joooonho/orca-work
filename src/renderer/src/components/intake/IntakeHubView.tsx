import React, { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import type { IntakeCandidateTab, IntakeSourceView } from '../../../../shared/intake-hub-types'
import { IntakeConnectorCards } from './IntakeConnectorCards'
import { IntakeConversationSheet, type IntakeConversationRoom } from './IntakeConversationSheet'
import { IntakeRoundHistory } from './IntakeRoundHistory'
import { IntakeRoundSummary } from './IntakeRoundSummary'
import { IntakeSourcesList } from './IntakeSourcesList'
import type { IntakeHub } from './use-intake-hub'

/** Hub first screen (22 §3-1): sessions, the latest round, round history, and new messages. */
export function IntakeHubView({
  hub,
  onLogin,
  onOpenCandidates
}: {
  hub: IntakeHub
  onLogin: () => void
  onOpenCandidates: (tab?: IntakeCandidateTab, candidateId?: string | null) => void
}): React.JSX.Element | null {
  const [room, setRoom] = useState<IntakeConversationRoom | null>(null)
  const [roomOpen, setRoomOpen] = useState(false)
  const openRoom = (source: IntakeSourceView): void => {
    setRoom((current) => ({ source, session: (current?.session ?? 0) + 1 }))
    setRoomOpen(true)
  }
  const status = hub.status
  if (!status) {
    return null
  }
  const latestRound = hub.rounds[0] ?? status.lastRound

  return (
    <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 pb-5 md:px-8">
      <p
        className="flex items-start gap-2 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground"
        data-testid="intake-hub-notice"
      >
        <ShieldCheck className="mt-px size-3.5 shrink-0" />
        {translate(
          'auto.components.intake.IntakeHubView.notice',
          'This screen sends no messages; a message goes out only when you press Send in Messages to send. While judging, the original text of the rooms chosen for reading is sent to Claude.'
        )}
      </p>
      <IntakeConnectorCards
        status={status}
        sources={hub.sources}
        probing={hub.probing}
        runningRound={hub.runningRound}
        onRunNow={(source) => void hub.runNow(source)}
        onLogin={onLogin}
      />
      <div className="grid min-h-0 gap-4 lg:grid-cols-[1.35fr_1fr]">
        <section className="min-w-0 rounded-xl border border-border bg-card">
          <IntakeRoundSummary
            round={latestRound}
            runningRound={hub.runningRound}
            runNowError={hub.runNowError}
            onReviewPending={() => onOpenCandidates('pending')}
          />
          <IntakeRoundHistory rounds={hub.rounds} onLogin={onLogin} />
        </section>
        <IntakeSourcesList
          sources={hub.sources}
          onOpenRoom={openRoom}
          onRefresh={() => void hub.refreshSources()}
          onLogin={onLogin}
        />
      </div>
      <IntakeConversationSheet
        room={room}
        open={roomOpen}
        onOpenChange={setRoomOpen}
        onOpenCandidate={(tab, candidateId) => {
          setRoomOpen(false)
          onOpenCandidates(tab, candidateId)
        }}
      />
    </div>
  )
}
