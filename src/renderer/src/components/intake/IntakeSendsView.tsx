import React, { useMemo, useState } from 'react'
import { Loader2, ShieldCheck } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import type { WorkRoomPendingDraft } from '../../../../shared/work-room-send-types'
import type { WorkRoomDrafts } from './use-work-room-drafts'
import { WorkRoomDraftCard } from './WorkRoomDraftCard'

/**
 * Messages to send (23 S3): every Work's drafts in one place, since a draft the
 * user never sees never goes out. A card the user sent stays until its outcome is read.
 */
export function IntakeSendsView({ drafts }: { drafts: WorkRoomDrafts }): React.JSX.Element {
  const [sentHere, setSentHere] = useState<WorkRoomPendingDraft[]>([])

  const cards = useMemo(() => {
    const waiting = drafts.drafts ?? []
    const ids = new Set(waiting.map((entry) => entry.send.id))
    return [...waiting, ...sentHere.filter((entry) => !ids.has(entry.send.id))]
      .map((entry) => ({ entry, record: drafts.latest[entry.send.id] ?? entry.send }))
      .filter(({ record }) => record.state !== 'discarded')
      .sort((a, b) => a.record.createdAt - b.record.createdAt)
  }, [drafts.drafts, drafts.latest, sentHere])

  if (drafts.drafts === undefined) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        {translate('auto.components.intake.IntakeSendsView.loading', 'Loading drafts…')}
      </div>
    )
  }
  if (drafts.drafts === null) {
    return (
      <div className="flex flex-1 items-center justify-center px-8 text-center text-sm text-muted-foreground">
        {translate(
          'auto.components.intake.IntakeSendsView.unavailable',
          'Messages can be sent only from this desktop, not on a remote runtime or the web client.'
        )}
      </div>
    )
  }

  return (
    <div
      className="scrollbar-sleek flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-5 md:px-8"
      data-testid="intake-sends"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3">
        <p className="flex items-start gap-2 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">
          <ShieldCheck className="mt-px size-3.5 shrink-0" />
          {translate(
            'auto.components.intake.IntakeSendsView.notice',
            'Drafts a Work’s PM wrote for its linked rooms. Nothing goes out until you press Send.'
          )}
        </p>
        {cards.length === 0 ? (
          <p
            className="px-1 py-10 text-center text-sm text-muted-foreground"
            data-testid="intake-sends-empty"
          >
            {translate(
              'auto.components.intake.IntakeSendsView.empty',
              'No drafts are waiting. A draft appears here when a PM asks for review or tries to send to a room whose direct sending is off.'
            )}
          </p>
        ) : (
          cards.map(({ entry, record }) => (
            <WorkRoomDraftCard
              key={record.id}
              draft={entry}
              record={record}
              onSendStarted={() =>
                setSentHere((current) =>
                  current.some((kept) => kept.send.id === record.id) ? current : [...current, entry]
                )
              }
              onApproved={drafts.remember}
              onRefused={() => void drafts.reload()}
              onDismiss={() =>
                setSentHere((current) => current.filter((kept) => kept.send.id !== record.id))
              }
            />
          ))
        )}
      </div>
    </div>
  )
}
