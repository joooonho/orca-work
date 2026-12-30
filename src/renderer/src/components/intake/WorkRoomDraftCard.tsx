import React, { useState } from 'react'
import { Check, Loader2, Lock, Send, TriangleAlert, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useConfirmationDialog } from '@/components/confirmation-dialog'
import { i18n, translate } from '@/i18n/i18n'
import {
  WORK_ROOM_SEND_TEXT_MAX_CHARS,
  countWorkRoomSendChars,
  type WorkRoomPendingDraft,
  type WorkRoomSendRecord
} from '../../../../shared/work-room-send-types'
import type { WorkRoomFailure } from '../../../../shared/work-room-types'
import { roomKindLabel } from './intake-judgement-copy'
import { formatIntakeMoment } from './intake-time-format'
import {
  aiMarkLine,
  describeSendError,
  describeSendRefusal,
  overLimitText,
  reviewReasonText,
  sendBody,
  unknownOutcomeText
} from './work-room-send-copy'

type Refusal = Pick<WorkRoomFailure, 'reason' | 'errorKind' | 'message' | 'limit'>

function refusalOf(result: unknown): Refusal {
  const failure = result as Partial<WorkRoomFailure> | null
  return failure && typeof failure.reason === 'string'
    ? {
        reason: failure.reason,
        errorKind: failure.errorKind ?? '',
        message: failure.message ?? '',
        ...(typeof failure.limit === 'number' ? { limit: failure.limit } : {})
      }
    : { reason: 'failed', errorKind: 'unavailable', message: '' }
}

function Outcome({ record }: { record: WorkRoomSendRecord }): React.JSX.Element | null {
  switch (record.state) {
    case 'sent':
      return (
        <p
          className="flex items-center gap-1.5 text-xs text-status-success"
          data-testid="work-room-draft-outcome"
        >
          <Check className="size-3.5" />
          {translate('auto.components.intake.WorkRoomDraftCard.sent', 'Sent.')}
        </p>
      )
    case 'failed':
      return (
        <p className="text-xs text-destructive" role="alert" data-testid="work-room-draft-outcome">
          {translate(
            'auto.components.intake.WorkRoomDraftCard.failed',
            'Not sent; nothing went out. {{reason}}',
            { reason: record.error ? describeSendError(record.error, record.room.kind) : '' }
          )}
        </p>
      )
    case 'unknown':
      return (
        <p
          className="flex items-start gap-1.5 rounded-md border border-border px-2 py-1.5 text-xs"
          role="alert"
          data-testid="work-room-draft-outcome"
        >
          <TriangleAlert className="mt-px size-3.5 shrink-0" />
          <span>
            {unknownOutcomeText()}
            {record.error ? ` (${describeSendError(record.error, record.room.kind)})` : ''}
          </span>
        </p>
      )
    case 'pending-review':
    case 'sending':
    case 'discarded':
      return null
  }
}

/** One draft waiting for the user (23 S3): edit the body, then send it or discard it. */
export function WorkRoomDraftCard({
  draft,
  record,
  onSendStarted,
  onApproved,
  onRefused,
  onDismiss
}: {
  draft: WorkRoomPendingDraft
  /** The newest state of the draft; it leaves `pending-review` once sent. */
  record: WorkRoomSendRecord
  /** Before the send call, so the card outlives the reload that drops it from the waiting list. */
  onSendStarted: () => void
  onApproved: (record: WorkRoomSendRecord) => void
  /** A refusal may mean the draft was decided or removed elsewhere, so the list reloads. */
  onRefused: () => void
  /** Removes a finished card from the screen. */
  onDismiss: () => void
}): React.JSX.Element {
  const confirm = useConfirmationDialog()
  const [text, setText] = useState(() => sendBody(draft.send))
  const [busy, setBusy] = useState<'send' | 'discard' | null>(null)
  const [refusal, setRefusal] = useState<Refusal | null>(null)
  const room = record.room
  const roomName = room.label || room.ref
  const waiting = record.state === 'pending-review'
  const sending = busy === 'send' || record.state === 'sending'
  const mark = aiMarkLine(record.sentText)
  const length = countWorkRoomSendChars(text)
  const reason = reviewReasonText(record.reviewReason)

  const send = async (): Promise<void> => {
    if (
      room.kind === 'group' &&
      !(await confirm({
        title: translate(
          'auto.components.intake.WorkRoomDraftCard.groupConfirmTitle',
          'Send to the group room {{room}}?',
          { room: roomName }
        ),
        description: translate(
          'auto.components.intake.WorkRoomDraftCard.groupConfirmDesc',
          'Everyone in {{room}} will see this message.',
          { room: roomName }
        ),
        confirmLabel: translate('auto.components.intake.WorkRoomDraftCard.send', 'Send')
      }))
    ) {
      return
    }
    setBusy('send')
    setRefusal(null)
    onSendStarted()
    try {
      // Why: an untouched body goes without `text`, so the record does not show it as edited.
      const result = await window.api.workRoomSends.approve(
        text === draft.send.text ? { sendId: record.id } : { sendId: record.id, text }
      )
      if (result?.ok) {
        onApproved(result.send)
      } else {
        setRefusal(refusalOf(result))
        onRefused()
      }
    } catch {
      setRefusal(refusalOf(null))
    } finally {
      setBusy(null)
    }
  }

  const discard = async (): Promise<void> => {
    setBusy('discard')
    setRefusal(null)
    try {
      const result = await window.api.workRoomSends.discard({ sendId: record.id })
      if (!result?.ok) {
        setRefusal(refusalOf(result))
        onRefused()
      }
    } catch {
      setRefusal(refusalOf(null))
    } finally {
      setBusy(null)
    }
  }

  return (
    <section
      className="space-y-3 rounded-xl border border-border bg-card p-4"
      data-testid="work-room-draft"
      data-send={record.id}
      data-state={record.state}
    >
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-sm font-medium">{draft.work.name}</h3>
          <span className="text-xs text-muted-foreground">·</span>
          <span className="min-w-0 truncate text-sm">{roomName}</span>
          <Badge variant="outline" className="font-normal">
            {roomKindLabel(room.kind)}
          </Badge>
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">
            {formatIntakeMoment(record.createdAt, i18n.language)}
          </span>
        </div>
        {reason ? <p className="text-xs text-muted-foreground">{reason}</p> : null}
      </header>
      <div className="space-y-1.5">
        <Textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          disabled={!waiting || busy !== null}
          className="min-h-28 resize-y"
          aria-label={translate(
            'auto.components.intake.WorkRoomDraftCard.bodyLabel',
            'Message to {{room}}',
            { room: roomName }
          )}
          data-testid="work-room-draft-body"
        />
        {waiting && length > WORK_ROOM_SEND_TEXT_MAX_CHARS ? (
          <p
            className="text-xs text-destructive tabular-nums"
            data-testid="work-room-draft-over-limit"
          >
            {overLimitText(length, WORK_ROOM_SEND_TEXT_MAX_CHARS)}
          </p>
        ) : null}
        {mark ? (
          <p
            className="flex items-center gap-1.5 rounded-md bg-muted px-3 py-1.5 text-sm text-muted-foreground"
            data-testid="work-room-draft-mark"
          >
            <Lock className="size-3.5 shrink-0" />
            <span>{mark}</span>
            <span className="ml-auto text-xs">
              {translate(
                'auto.components.intake.WorkRoomDraftCard.markNote',
                'Added under every message; cannot be edited'
              )}
            </span>
          </p>
        ) : null}
      </div>
      {refusal ? (
        <p className="text-xs text-destructive" role="alert" data-testid="work-room-draft-refusal">
          {describeSendRefusal(refusal)}
        </p>
      ) : null}
      <Outcome record={record} />
      <div className="flex items-center justify-end gap-2">
        {waiting || sending ? (
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy !== null || !waiting}
              onClick={() => void discard()}
              data-testid="work-room-draft-discard"
            >
              <X />
              {translate('auto.components.intake.WorkRoomDraftCard.discard', 'Discard')}
            </Button>
            <Button
              size="sm"
              className="w-28"
              disabled={busy !== null || !waiting || text.trim().length === 0}
              onClick={() => void send()}
              data-testid="work-room-draft-send"
            >
              {sending ? <Loader2 className="animate-spin" /> : <Send />}
              {sending
                ? translate('auto.components.intake.WorkRoomDraftCard.sending', 'Sending…')
                : translate('auto.components.intake.WorkRoomDraftCard.send', 'Send')}
            </Button>
          </>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={onDismiss}
            data-testid="work-room-draft-dismiss"
          >
            {translate('auto.components.intake.WorkRoomDraftCard.dismiss', 'Close')}
          </Button>
        )}
      </div>
    </section>
  )
}
