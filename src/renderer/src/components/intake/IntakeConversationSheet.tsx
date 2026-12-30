import React, { useCallback, useEffect, useState } from 'react'
import { Briefcase, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle
} from '@/components/ui/sheet'
import { translate } from '@/i18n/i18n'
import {
  INTAKE_CANDIDATE_TABS,
  type IntakeCandidateTab,
  type IntakeConnectorCallResult,
  type IntakeReadView,
  type IntakeSourceView
} from '../../../../shared/intake-hub-types'
import type { IntakeCandidateState } from '../../../../shared/intake-types'
import {
  describeConnectorFailure,
  describeIntakeError,
  existingCandidateOf,
  intakeErrorCode
} from './intake-error-copy'
import { roomKindLabel } from './intake-judgement-copy'
import { formatIntakeMoment } from './intake-time-format'
import { IntakeLinkRoomToWork } from './IntakeLinkRoomToWork'

type ReadState =
  | { phase: 'loading' }
  | { phase: 'done'; result: IntakeConnectorCallResult<IntakeReadView> }
  | { phase: 'error'; message: string }

function tabOfState(state: string): IntakeCandidateTab {
  const entry = Object.entries(INTAKE_CANDIDATE_TABS).find(([, states]) =>
    (states as readonly IntakeCandidateState[]).includes(state as IntakeCandidateState)
  )
  return (entry?.[0] as IntakeCandidateTab | undefined) ?? 'registered'
}

function MessageCheck({
  checked,
  onToggle,
  children,
  testId
}: {
  checked: boolean
  onToggle: () => void
  children: React.ReactNode
  testId: string
}): React.JSX.Element {
  return (
    <label
      className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-accent"
      data-testid={testId}
    >
      <Checkbox checked={checked} onCheckedChange={onToggle} className="mt-0.5" />
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm">{children}</span>
    </label>
  )
}

export type IntakeConversationRoom = {
  source: IntakeSourceView
  /** Bumped on every open, so reopening the same room reads it again. */
  session: number
}

/** One room's messages after the watermark; [Make a Work] turns the chosen ones into a candidate (S3-7), and the room can be linked to an existing Work. */
export function IntakeConversationSheet({
  room,
  open,
  onOpenChange,
  onOpenCandidate
}: {
  room: IntakeConversationRoom | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenCandidate: (tab: IntakeCandidateTab, candidateId: string) => void
}): React.JSX.Element {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className="flex w-full flex-col gap-0 sm:max-w-lg"
        data-testid="intake-conversation"
      >
        {room ? (
          <ConversationBody
            key={`${room.source.ref}:${room.session}`}
            source={room.source}
            onOpenCandidate={onOpenCandidate}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  )
}

function ConversationBody({
  source,
  onOpenCandidate
}: {
  source: IntakeSourceView
  onOpenCandidate: (tab: IntakeCandidateTab, candidateId: string) => void
}): React.JSX.Element {
  const { i18n } = useTranslation()
  const [read, setRead] = useState<ReadState>({ phase: 'loading' })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const roomRef = source.ref

  const load = useCallback(async (ref: string) => {
    try {
      const result = await window.api.intake.read({ roomRef: ref })
      setRead({ phase: 'done', result })
      return result
    } catch (error) {
      setRead({ phase: 'error', message: describeIntakeError(error) })
      return null
    }
  }, [])

  useEffect(() => {
    void load(roomRef)
  }, [load, roomRef])

  const toggle = (ref: string): void =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(ref)) {
        next.delete(ref)
      } else {
        next.add(ref)
      }
      return next
    })

  const create = async (): Promise<void> => {
    if (selected.size === 0) {
      return
    }
    const request = { roomRef, refs: [...selected] }
    setCreating(true)
    setCreateError(null)
    try {
      let made
      try {
        made = await window.api.intake.createFromConversation(request)
      } catch (error) {
        // Why: main keeps reads in memory only, so after an app restart the room must be read again once.
        if (intakeErrorCode(error) !== 'intake_read_required') {
          throw error
        }
        setRead({ phase: 'loading' })
        const reread = await load(roomRef)
        if (!reread?.ok) {
          return
        }
        made = await window.api.intake.createFromConversation(request)
      }
      onOpenCandidate('pending', made.candidate.id)
    } catch (error) {
      const existing = existingCandidateOf(error)
      if (existing) {
        onOpenCandidate(tabOfState(existing.state), existing.id)
        return
      }
      setCreateError(describeIntakeError(error))
    } finally {
      setCreating(false)
    }
  }

  const view = read.phase === 'done' && read.result.ok ? read.result : null

  return (
    <>
      <SheetHeader className="border-b border-border">
        <SheetTitle>{source.label || source.ref}</SheetTitle>
        <SheetDescription>{roomKindLabel(source.kind)}</SheetDescription>
      </SheetHeader>
      <div className="scrollbar-sleek min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {read.phase === 'loading' ? (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            {translate(
              'auto.components.intake.IntakeConversationSheet.loading',
              'Reading the conversation…'
            )}
          </p>
        ) : read.phase === 'error' ? (
          <p className="text-xs text-destructive" role="alert">
            {read.message}
          </p>
        ) : !read.result.ok ? (
          <p
            className="text-xs text-muted-foreground"
            role="status"
            data-reason={read.result.reason}
          >
            {describeConnectorFailure(read.result)}
          </p>
        ) : view && view.bundles.length === 0 && view.mails.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {translate(
              'auto.components.intake.IntakeConversationSheet.empty',
              'No messages after the watermark.'
            )}
          </p>
        ) : null}
        {view?.bundles.map((bundle, index) => (
          <div key={`${bundle.refs[0] ?? index}`} className="space-y-1">
            <p className="text-xs">
              <span className="font-semibold">{bundle.sender}</span>
              <span className="ml-2 text-muted-foreground">
                {formatIntakeMoment(bundle.at, i18n.language)}
              </span>
            </p>
            {bundle.texts.map((text, textIndex) => {
              const ref = bundle.refs[textIndex]
              return ref ? (
                <MessageCheck
                  key={ref}
                  checked={selected.has(ref)}
                  onToggle={() => toggle(ref)}
                  testId="intake-conversation-message"
                >
                  {text}
                </MessageCheck>
              ) : null
            })}
          </div>
        ))}
        {view?.mails.map((mail) => (
          <MessageCheck
            key={mail.ref}
            checked={selected.has(mail.ref)}
            onToggle={() => toggle(mail.ref)}
            testId="intake-conversation-mail"
          >
            <span className="block font-medium">{mail.subject}</span>
            <span className="block text-xs text-muted-foreground">
              {[mail.sender, formatIntakeMoment(mail.at, i18n.language)]
                .filter(Boolean)
                .join(' · ')}
            </span>
            {mail.preview ? (
              <span className="mt-1 block text-xs text-muted-foreground">{mail.preview}</span>
            ) : null}
          </MessageCheck>
        ))}
      </div>
      <SheetFooter className="border-t border-border">
        <IntakeLinkRoomToWork source={source} />
        {createError ? (
          <p className="text-xs text-destructive" role="alert">
            {createError}
          </p>
        ) : null}
        <Button
          disabled={!view || selected.size === 0 || creating}
          onClick={() => void create()}
          data-testid="intake-make-work"
        >
          {creating ? <Loader2 className="animate-spin" /> : <Briefcase />}
          {selected.size > 0
            ? translate(
                'auto.components.intake.IntakeConversationSheet.makeWorkCount',
                'Make a Work from {{count}} message(s)',
                {
                  count: selected.size
                }
              )
            : translate(
                'auto.components.intake.IntakeConversationSheet.makeWork',
                'Select messages to make a Work'
              )}
        </Button>
      </SheetFooter>
    </>
  )
}
