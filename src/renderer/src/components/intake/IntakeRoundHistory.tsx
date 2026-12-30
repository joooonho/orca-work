import React, { useState } from 'react'
import { LogIn, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  IntegrationStatusPill,
  type IntegrationStatusTone
} from '@/components/integration-status-pill'
import { translate } from '@/i18n/i18n'
import type { IntakeRound, IntakeRoundOutcome } from '../../../../shared/intake-types'
import { describeIntakeError } from './intake-error-copy'
import { roundOutcomeLabel, roundScopeLabel } from './intake-judgement-copy'
import { formatIntakeMoment } from './intake-time-format'
import { useIntakeRevert } from './use-intake-revert'

function outcomeTone(outcome: IntakeRoundOutcome): IntegrationStatusTone {
  switch (outcome) {
    case 'ok':
      return 'connected'
    case 'nothing-new':
      return 'neutral'
    case 'partial':
    case 'auth-required':
    case 'failed':
      return 'attention'
  }
}

/** The first error says why a round failed; the rest are counted, so a silent failure is one row. */
function errorSummary(round: IntakeRound): string {
  const errors = round.errors ?? []
  if (errors.length === 0) {
    return ''
  }
  const first = errors[0]
  const head = first.roomLabel ? `${first.roomLabel}: ${first.message}` : first.message
  return errors.length > 1
    ? translate(
        'auto.components.intake.IntakeRoundHistory.moreErrors',
        '{{head}} (+{{count}} more)',
        {
          head,
          count: errors.length - 1
        }
      )
    : head
}

export function IntakeRoundHistory({
  rounds,
  onLogin
}: {
  rounds: IntakeRound[]
  onLogin: () => void
}): React.JSX.Element {
  const { i18n } = useTranslation()
  const revert = useIntakeRevert()
  const [revertingId, setRevertingId] = useState<string | null>(null)

  const revertRound = async (roundId: string): Promise<void> => {
    setRevertingId(roundId)
    try {
      const result = await revert({ roundId })
      if (result.kind === 'cancelled') {
        return
      }
      if (result.failures.length > 0) {
        toast.error(result.failures.join('\n'))
      }
      if (result.reverted > 0) {
        toast.success(
          translate(
            'auto.components.intake.IntakeRoundHistory.reverted',
            'Reverted {{count}} registration(s).',
            {
              count: result.reverted
            }
          )
        )
      } else if (result.failures.length === 0) {
        toast.message(
          translate(
            'auto.components.intake.IntakeRoundHistory.nothingToRevert',
            'Nothing from this round is registered.'
          )
        )
      }
    } catch (error) {
      toast.error(describeIntakeError(error))
    } finally {
      setRevertingId(null)
    }
  }

  return (
    <div className="border-t border-border" data-testid="intake-round-history">
      <div className="flex items-center justify-between px-4 py-2.5">
        <h2 className="text-sm font-semibold">
          {translate('auto.components.intake.IntakeRoundHistory.title', 'Recent rounds')}
        </h2>
        <span className="text-[11px] text-muted-foreground">
          {translate(
            'auto.components.intake.IntakeRoundHistory.watermarkNote',
            'The connector moves its watermark only after a round is saved'
          )}
        </span>
      </div>
      {rounds.length === 0 ? (
        <p className="px-4 pb-4 text-xs text-muted-foreground">
          {translate('auto.components.intake.IntakeRoundHistory.empty', 'No rounds recorded yet.')}
        </p>
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="whitespace-nowrap border-y border-border text-left text-[11px] text-muted-foreground">
              <th className="px-4 py-1.5 font-medium">
                {translate('auto.components.intake.IntakeRoundHistory.time', 'Time')}
              </th>
              <th className="px-2 py-1.5 font-medium">
                {translate('auto.components.intake.IntakeRoundHistory.result', 'Result')}
              </th>
              <th className="px-2 py-1.5 text-right font-medium">
                {translate('auto.components.intake.IntakeRoundHistory.read', 'Read')}
              </th>
              <th className="px-2 py-1.5 text-right font-medium">
                {translate('auto.components.intake.IntakeRoundHistory.candidates', 'Candidates')}
              </th>
              <th className="px-2 py-1.5 text-right font-medium">
                {translate('auto.components.intake.IntakeRoundHistory.pending', 'Pending')}
              </th>
              <th className="px-4 py-1.5 font-medium">
                {translate('auto.components.intake.IntakeRoundHistory.errors', 'Errors')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rounds.map((round) => (
              <tr
                key={round.id}
                className="border-b border-border/60 last:border-b-0"
                data-testid="intake-round-row"
                data-outcome={round.outcome}
                data-source={round.source ?? 'both'}
              >
                <td className="whitespace-nowrap px-4 py-2 font-mono tabular-nums">
                  {formatIntakeMoment(round.startedAt, i18n.language)}
                </td>
                <td className="whitespace-nowrap px-2 py-2">
                  <IntegrationStatusPill tone={outcomeTone(round.outcome)}>
                    {roundOutcomeLabel(round.outcome)}
                  </IntegrationStatusPill>
                  {round.source ? (
                    <span
                      className="ml-1.5 text-[11px] text-muted-foreground"
                      data-testid="intake-round-scope"
                    >
                      {roundScopeLabel(round.source)}
                    </span>
                  ) : null}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">
                  {round.read.rooms + round.read.mails}
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{round.counts.candidates}</td>
                <td className="px-2 py-2 text-right tabular-nums">{round.counts.pending}</td>
                <td className="px-4 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="line-clamp-2 min-w-0 break-words text-muted-foreground">
                      {errorSummary(round)}
                    </span>
                    {round.outcome === 'auth-required' ? (
                      <Button variant="outline" size="xs" onClick={onLogin}>
                        <LogIn />
                        {translate(
                          'auto.components.intake.IntakeRoundHistory.loginAgain',
                          'Log in again'
                        )}
                      </Button>
                    ) : round.counts.candidates > 0 ? (
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={revertingId !== null}
                        onClick={() => void revertRound(round.id)}
                        data-testid="intake-round-revert"
                      >
                        <Undo2 />
                        {translate(
                          'auto.components.intake.IntakeRoundHistory.revertRound',
                          'Revert round'
                        )}
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
