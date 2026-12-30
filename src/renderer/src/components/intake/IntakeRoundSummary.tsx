import React from 'react'
import { ArrowRight, Loader2, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import type { IntakeRound, IntakeRunningRound } from '../../../../shared/intake-types'
import { roundScopeLabel } from './intake-judgement-copy'
import { formatIntakeMoment, roundDurationSeconds } from './intake-time-format'

function runningLine(running: IntakeRunningRound, locale: string): string {
  const time = formatIntakeMoment(running.startedAt, locale)
  switch (running.source) {
    case 'messenger':
      return translate(
        'auto.components.intake.IntakeRoundSummary.runningMessenger',
        'Reading and judging new messenger messages since {{time}}…',
        { time }
      )
    case 'mail':
      return translate(
        'auto.components.intake.IntakeRoundSummary.runningMail',
        'Reading and judging new mail since {{time}}…',
        { time }
      )
    case undefined:
      return translate(
        'auto.components.intake.IntakeRoundSummary.running',
        'Reading and judging new messages since {{time}}…',
        { time }
      )
  }
}

function Step({
  label,
  value,
  detail,
  emphasis,
  testId
}: {
  label: string
  value: number
  detail: string
  emphasis?: boolean
  testId: string
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex flex-col gap-0.5 px-3 py-2.5',
        emphasis && 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
      )}
      data-testid={testId}
    >
      <span className={cn('text-xs', emphasis ? 'opacity-80' : 'text-muted-foreground')}>
        {label}
      </span>
      <span className="text-lg font-semibold tabular-nums" data-testid={`${testId}-value`}>
        {value}
      </span>
      <span className={cn('text-[11px]', emphasis ? 'opacity-80' : 'text-muted-foreground')}>
        {detail}
      </span>
    </div>
  )
}

/** The newest round in numbers; auto-registered stays hidden until rules open it (S3-11). */
export function IntakeRoundSummary({
  round,
  runningRound,
  runNowError,
  onReviewPending
}: {
  round: IntakeRound | null
  runningRound: IntakeRunningRound | null
  runNowError: string | null
  onReviewPending: () => void
}): React.JSX.Element {
  const { i18n } = useTranslation()
  const duration = round ? roundDurationSeconds(round.startedAt, round.finishedAt) : null
  const meta = round
    ? [
        roundScopeLabel(round.source),
        formatIntakeMoment(round.startedAt, i18n.language),
        duration !== null
          ? translate('auto.components.intake.IntakeRoundSummary.seconds', '{{value}}s', {
              value: duration
            })
          : null,
        round.costUsd !== undefined ? `$${round.costUsd.toFixed(3)}` : null
      ]
        .filter(Boolean)
        .join(' · ')
    : ''

  return (
    <div className="space-y-3 p-4" data-testid="intake-round-summary">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">
          {translate('auto.components.intake.IntakeRoundSummary.title', 'Latest round')}
        </h2>
        <span className="text-xs text-muted-foreground tabular-nums">{meta}</span>
        {round && round.counts.pending > 0 ? (
          <Button variant="outline" size="xs" className="ml-auto" onClick={onReviewPending}>
            {translate(
              'auto.components.intake.IntakeRoundSummary.reviewPending',
              'Review {{count}} pending',
              {
                count: round.counts.pending
              }
            )}
            <ArrowRight />
          </Button>
        ) : null}
      </div>
      {runningRound ? (
        <p
          className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground"
          data-testid="intake-round-running"
          role="status"
          data-source={runningRound.source ?? 'both'}
        >
          <Loader2 className="size-3.5 animate-spin" />
          {runningLine(runningRound, i18n.language)}
        </p>
      ) : null}
      {runNowError ? (
        <p className="text-xs text-destructive" role="alert">
          {runNowError}
        </p>
      ) : null}
      {round ? (
        <div className="grid grid-cols-2 divide-border overflow-hidden rounded-md border border-border sm:grid-cols-4 sm:divide-x">
          <Step
            testId="intake-round-read"
            label={translate('auto.components.intake.IntakeRoundSummary.read', 'Read')}
            value={round.read.rooms + round.read.mails}
            detail={translate(
              'auto.components.intake.IntakeRoundSummary.readDetail',
              '{{rooms}} room(s) · {{mails}} mail(s)',
              {
                rooms: round.read.rooms,
                mails: round.read.mails
              }
            )}
          />
          <Step
            testId="intake-round-candidates"
            label={translate('auto.components.intake.IntakeRoundSummary.candidates', 'Candidates')}
            value={round.counts.candidates}
            detail={translate(
              'auto.components.intake.IntakeRoundSummary.candidatesDetail',
              'Judged as work'
            )}
          />
          <Step
            testId="intake-round-excluded"
            label={translate('auto.components.intake.IntakeRoundSummary.excluded', 'Excluded')}
            value={round.counts.excluded}
            detail={translate(
              'auto.components.intake.IntakeRoundSummary.excludedDetail',
              'With a reason'
            )}
          />
          <Step
            testId="intake-round-pending"
            label={translate('auto.components.intake.IntakeRoundSummary.pending', 'Pending review')}
            value={round.counts.pending}
            detail={translate(
              'auto.components.intake.IntakeRoundSummary.pendingDetail',
              'In the review box'
            )}
            emphasis={round.counts.pending > 0}
          />
        </div>
      ) : runningRound ? null : (
        <p className="text-xs text-muted-foreground">
          {translate(
            'auto.components.intake.IntakeRoundSummary.none',
            'No round yet. Press Check now to read new messages.'
          )}
        </p>
      )}
      {round?.errors?.length ? (
        <ul className="space-y-1 text-xs" data-testid="intake-round-errors">
          {round.errors.map((entry, index) => (
            <li key={index} className="text-amber-700 dark:text-amber-300">
              {[entry.roomLabel, entry.kind].filter(Boolean).join(' · ')}
              {entry.roomLabel || entry.kind ? ': ' : ''}
              {entry.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
