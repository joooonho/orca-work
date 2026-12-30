import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, Inbox, Send } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useAppStore } from '@/store'
import { i18n, translate } from '@/i18n/i18n'
import type {
  WorkRoomSendPortal,
  WorkRoomSendRecord,
  WorkRoomSendsView
} from '../../../../shared/work-room-send-types'
import { roomKindLabel } from '../intake/intake-judgement-copy'
import { formatIntakeMoment } from '../intake/intake-time-format'
import {
  describeSendError,
  sendBody,
  sendModeLabel,
  sendPreview,
  sendStateLabel,
  unknownOutcomeText
} from '../intake/work-room-send-copy'

const PORTAL_BODY_PREVIEW_CHARS = 300

function portalSummary(portal: WorkRoomSendPortal): string {
  return [
    `HTTP ${portal.status}`,
    portal.code !== null ? `code ${portal.code}` : null,
    portal.messageId !== null
      ? translate('auto.components.sidebar.WorkRoomSendHistory.messageId', 'message {{id}}', {
          id: portal.messageId
        })
      : null
  ]
    .filter(Boolean)
    .join(' · ')
}

function portalBody(portal: WorkRoomSendPortal): string {
  const raw = typeof portal.body === 'string' ? portal.body : JSON.stringify(portal.body)
  const chars = Array.from(raw ?? '')
  return chars.length > PORTAL_BODY_PREVIEW_CHARS
    ? `${chars.slice(0, PORTAL_BODY_PREVIEW_CHARS).join('')}…`
    : chars.join('')
}

function HistoryRow({ send }: { send: WorkRoomSendRecord }): React.JSX.Element {
  const at = send.sentAt ?? send.decidedAt ?? send.createdAt
  return (
    <Collapsible asChild>
      <li
        className="rounded-md border border-border/60 bg-background/60"
        data-testid="work-room-send-history-row"
        data-state-value={send.state}
      >
        <CollapsibleTrigger className="group flex w-full min-w-0 items-center gap-2 px-2.5 py-2 text-left text-xs">
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {formatIntakeMoment(at, i18n.language)}
          </span>
          <span className="max-w-40 shrink-0 truncate font-medium">
            {send.room.label || send.room.ref}
          </span>
          <span className="shrink-0 text-muted-foreground">{roomKindLabel(send.room.kind)}</span>
          <span className="shrink-0 text-muted-foreground">{sendModeLabel(send.mode)}</span>
          <Badge
            variant={
              send.state === 'failed' || send.state === 'unknown' ? 'destructive' : 'outline'
            }
            className="shrink-0 font-normal"
          >
            {sendStateLabel(send.state)}
          </Badge>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{sendPreview(send)}</span>
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-2 border-t border-border/60 px-2.5 py-2 text-xs">
          <p className="whitespace-pre-wrap break-words" data-testid="work-room-send-history-body">
            {send.sentText ?? sendBody(send)}
          </p>
          {send.state === 'unknown' ? <p>{unknownOutcomeText()}</p> : null}
          {send.error ? (
            <p className="text-destructive">{describeSendError(send.error, send.room.kind)}</p>
          ) : null}
          {send.portal ? (
            <div className="space-y-1 text-muted-foreground" data-testid="work-room-send-portal">
              <p>
                {translate(
                  'auto.components.sidebar.WorkRoomSendHistory.portal',
                  'Portal answer: {{summary}}',
                  { summary: portalSummary(send.portal) }
                )}
                {send.portal.bodyTruncated
                  ? ` ${translate(
                      'auto.components.sidebar.WorkRoomSendHistory.truncated',
                      '(the portal’s answer was cut at 4 KB)'
                    )}`
                  : ''}
              </p>
              <p className="break-all font-mono text-[11px]">{portalBody(send.portal)}</p>
            </div>
          ) : null}
        </CollapsibleContent>
      </li>
    </Collapsible>
  )
}

/**
 * What the Work's PM sent to its linked rooms (23 S3); read-only, apart from
 * the edit form. Drafts are reviewed on the hub's Messages to send screen.
 */
export function WorkRoomSendHistory({
  groupId,
  sendsRequestedAt
}: {
  groupId: string
  /** Set when a send notification asked for this section; it scrolls into view. */
  sendsRequestedAt?: number
}): React.JSX.Element | null {
  const openIntakePage = useAppStore((s) => s.openIntakePage)
  const [view, setView] = useState<WorkRoomSendsView | null | undefined>(undefined)
  const sectionRef = useRef<HTMLElement>(null)

  const load = useCallback(async () => {
    try {
      const result = await window.api.workRoomSends?.list({ groupId })
      // Why: the web client's preload answers list* calls with [] instead of a result.
      setView(result && !Array.isArray(result) && result.ok ? result : null)
    } catch {
      setView(null)
    }
  }, [groupId])

  useEffect(() => {
    void load()
    return window.api.workRoomSends?.onChanged((event) => {
      if (event.groupId === groupId) {
        void load()
      }
    })
  }, [groupId, load])

  useEffect(() => {
    if (sendsRequestedAt && view !== undefined) {
      sectionRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    }
  }, [sendsRequestedAt, view])

  // Why: a remote runtime or the web client cannot send, so there is nothing to show.
  if (view === null) {
    return null
  }

  return (
    <section
      ref={sectionRef}
      className="mx-auto mt-5 flex max-w-3xl flex-col gap-2"
      data-testid="work-room-send-history"
    >
      <div className="flex items-center gap-2">
        <Send className="size-3.5 text-muted-foreground" aria-hidden />
        <h3 className="text-xs font-medium">
          {translate('auto.components.sidebar.WorkRoomSendHistory.title', 'Messenger sends')}
        </h3>
        <span className="text-[11px] text-muted-foreground">
          {translate(
            'auto.components.sidebar.WorkRoomSendHistory.subtitle',
            'Messages this Work’s PM sent or drafted for its linked rooms.'
          )}
        </span>
      </div>
      {view && view.pending.length > 0 ? (
        <div
          className="flex items-center gap-2 rounded-md border border-border px-2.5 py-2 text-xs"
          data-testid="work-room-send-history-pending"
        >
          <Inbox className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="flex-1">
            {translate(
              'auto.components.sidebar.WorkRoomSendHistory.pending',
              'Drafts waiting for your review: {{count}}',
              { count: view.pending.length }
            )}
          </span>
          <Button
            type="button"
            variant="link"
            size="sm"
            className="h-auto p-0 text-xs"
            onClick={() => openIntakePage('drafts')}
            data-testid="work-room-send-history-open-drafts"
          >
            {translate(
              'auto.components.sidebar.WorkRoomSendHistory.openDrafts',
              'Open Messages to send'
            )}
          </Button>
        </div>
      ) : null}
      {view === undefined ? (
        <p className="text-[11px] text-muted-foreground">
          {translate('auto.components.sidebar.WorkRoomSendHistory.loading', 'Loading...')}
        </p>
      ) : view.recent.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">
          {translate(
            'auto.components.sidebar.WorkRoomSendHistory.empty',
            'Nothing has been sent from this Work yet.'
          )}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {view.recent.map((send) => (
            <HistoryRow key={send.id} send={send} />
          ))}
        </ul>
      )}
    </section>
  )
}
