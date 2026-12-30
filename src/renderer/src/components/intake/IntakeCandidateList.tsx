import React from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import type { IntakeCandidate } from '../../../../shared/intake-types'
import {
  candidateKindLabel,
  excludedReasonLabel,
  reviewReasonLabel,
  roomKindLabel
} from './intake-judgement-copy'
import { formatIntakeCalendarDate, formatIntakeMoment } from './intake-time-format'

function firstLine(candidate: IntakeCandidate): { text: string; attention: boolean } {
  switch (candidate.state) {
    case 'pending':
      return candidate.reviewReasons.length > 0
        ? { text: candidate.reviewReasons.map(reviewReasonLabel).join(' · '), attention: true }
        : { text: candidateKindLabel(candidate.kind), attention: false }
    case 'excluded':
      return {
        text: candidate.excludedReason
          ? excludedReasonLabel(candidate.excludedReason)
          : translate('auto.components.intake.IntakeCandidateList.excluded', 'Excluded'),
        attention: false
      }
    case 'dismissed':
      return {
        text: translate('auto.components.intake.IntakeCandidateList.dismissed', 'Dismissed'),
        attention: false
      }
    case 'registered':
      return {
        text:
          candidate.result?.kind === 'schedule-item'
            ? translate(
                'auto.components.intake.IntakeCandidateList.registeredItem',
                'Schedule item'
              )
            : translate('auto.components.intake.IntakeCandidateList.registeredWork', 'New Work'),
        attention: false
      }
    case 'attached':
      return {
        text: translate(
          'auto.components.intake.IntakeCandidateList.attached',
          'Attached to a Work'
        ),
        attention: false
      }
    case 'reverted':
      return {
        text: translate('auto.components.intake.IntakeCandidateList.reverted', 'Reverted'),
        attention: false
      }
  }
}

function CandidateRow({
  candidate,
  selected,
  locale,
  onSelect
}: {
  candidate: IntakeCandidate
  selected: boolean
  locale: string
  onSelect: () => void
}): React.JSX.Element {
  const head = firstLine(candidate)
  const { origin } = candidate
  const due = formatIntakeCalendarDate(candidate.due?.date, locale)
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        data-current={selected ? 'true' : undefined}
        data-testid="intake-candidate-row"
        data-candidate={candidate.id}
        className={cn(
          'w-full space-y-1 rounded-md border px-3 py-2.5 text-left transition-colors',
          selected ? 'border-ring bg-accent' : 'border-border hover:bg-accent'
        )}
      >
        <span
          className={cn(
            'block text-[11px] font-medium',
            head.attention ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'
          )}
        >
          {head.text}
        </span>
        <span className="block truncate text-sm font-medium">{candidate.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {[
            origin.sender,
            origin.roomLabel ? `${origin.roomLabel} (${roomKindLabel(origin.roomKind)})` : null,
            formatIntakeMoment(origin.at, locale)
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <span className="block text-xs text-muted-foreground">
          {due
            ? translate('auto.components.intake.IntakeCandidateList.due', 'Date {{date}}', {
                date: due
              })
            : translate('auto.components.intake.IntakeCandidateList.noDate', 'No date')}
        </span>
      </button>
    </li>
  )
}

export function IntakeCandidateList({
  candidates,
  selectedId,
  onSelect
}: {
  candidates: IntakeCandidate[]
  selectedId: string | null
  onSelect: (candidateId: string) => void
}): React.JSX.Element {
  const { i18n } = useTranslation()
  return (
    <ul
      className="scrollbar-sleek min-h-0 flex-1 space-y-2 overflow-y-auto p-3"
      data-testid="intake-candidate-list"
    >
      {candidates.map((candidate) => (
        <CandidateRow
          key={candidate.id}
          candidate={candidate}
          selected={candidate.id === selectedId}
          locale={i18n.language}
          onSelect={() => onSelect(candidate.id)}
        />
      ))}
    </ul>
  )
}
