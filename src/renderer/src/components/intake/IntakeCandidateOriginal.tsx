import React from 'react'
import { AlertTriangle, Link2, MessageSquareText } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import type { IntakeCandidate, IntakeDuplicateOf } from '../../../../shared/intake-types'
import { duePhraseSpan } from './intake-candidate-draft'
import { reviewReasonLabel, roomKindLabel } from './intake-judgement-copy'
import { formatIntakeMoment } from './intake-time-format'

function duplicateSentence(duplicate: IntakeDuplicateOf): string {
  switch (duplicate.basis) {
    case 'title':
      return translate(
        'auto.components.intake.IntakeCandidateOriginal.duplicateTitle',
        'The title overlaps “{{title}}”.',
        {
          title: duplicate.title
        }
      )
    case 'date-time':
      return translate(
        'auto.components.intake.IntakeCandidateOriginal.duplicateDateTime',
        'It has the same date and time as “{{title}}”.',
        { title: duplicate.title }
      )
    case 'evidence':
      return translate(
        'auto.components.intake.IntakeCandidateOriginal.duplicateEvidence',
        '“{{title}}” was judged from the same messages.',
        { title: duplicate.title }
      )
  }
}

/** Why the candidate waits for a person, first (22 §3-2 ②). */
export function IntakeReviewBanner({
  candidate,
  onAttachToDuplicate
}: {
  candidate: IntakeCandidate
  onAttachToDuplicate: (() => void) | null
}): React.JSX.Element | null {
  if (candidate.state !== 'pending' || candidate.reviewReasons.length === 0) {
    return null
  }
  const duplicate = candidate.duplicateOf
  return (
    <div
      className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300"
      data-testid="intake-review-banner"
    >
      <AlertTriangle className="mt-px size-3.5 shrink-0" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-semibold">
          {candidate.reviewReasons.map(reviewReasonLabel).join(' · ')}
        </p>
        {duplicate ? <p>{duplicateSentence(duplicate)}</p> : null}
      </div>
      {duplicate?.kind === 'work' && onAttachToDuplicate ? (
        <Button variant="outline" size="xs" onClick={onAttachToDuplicate}>
          <Link2 />
          {translate(
            'auto.components.intake.IntakeCandidateOriginal.attachToDuplicate',
            'Attach to that Work'
          )}
        </Button>
      ) : null}
    </div>
  )
}

/** The excerpt with the phrase the date came from marked; nothing before the watermark is stored, so none is shown. */
export function IntakeCandidateOriginal({
  candidate
}: {
  candidate: IntakeCandidate
}): React.JSX.Element {
  const { i18n } = useTranslation()
  const { origin } = candidate
  const span = duePhraseSpan(candidate)
  const excerpt = origin.excerpt
  return (
    <section
      className="space-y-2 rounded-md border border-border p-3"
      data-testid="intake-candidate-original"
    >
      <div className="flex items-center gap-2 text-xs">
        <MessageSquareText className="size-3.5 text-muted-foreground" />
        <span className="font-semibold">
          {translate('auto.components.intake.IntakeCandidateOriginal.title', 'Original')}
        </span>
        <span className="text-muted-foreground">
          {translate(
            'auto.components.intake.IntakeCandidateOriginal.messageCount',
            '{{count}} message(s)',
            {
              count: origin.refs.length
            }
          )}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {[
          origin.sender,
          `${origin.roomLabel || origin.roomRef} (${roomKindLabel(origin.roomKind)})`,
          formatIntakeMoment(origin.at, i18n.language)
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className="whitespace-pre-wrap break-words text-sm" data-testid="intake-candidate-excerpt">
        {span ? (
          <>
            {excerpt.slice(0, span.start)}
            <mark
              className="rounded bg-amber-500/20 px-0.5 text-foreground"
              data-testid="intake-due-phrase"
            >
              {excerpt.slice(span.start, span.end)}
            </mark>
            {excerpt.slice(span.end)}
          </>
        ) : (
          excerpt
        )}
      </p>
      {span ? (
        <p className="text-[11px] text-muted-foreground">
          {translate(
            'auto.components.intake.IntakeCandidateOriginal.phraseNote',
            'The marked text is the phrase the date was computed from.'
          )}
        </p>
      ) : null}
    </section>
  )
}
