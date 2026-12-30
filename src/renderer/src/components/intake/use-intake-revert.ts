import { useCallback } from 'react'
import { useConfirmationDialog } from '@/components/confirmation-dialog'
import { translate } from '@/i18n/i18n'
import type { IntakeRevertConfirmationReason } from '../../../../shared/intake-hub-types'
import { describeIntakeError } from './intake-error-copy'
import { revertConfirmationReasonLabel } from './intake-judgement-copy'

export type IntakeRevertTarget = { candidateId: string } | { roundId: string }

export type IntakeRevertFlowResult =
  | { kind: 'cancelled' }
  | { kind: 'done'; reverted: number; failures: string[] }

function uniqueReasons(
  lists: IntakeRevertConfirmationReason[][]
): IntakeRevertConfirmationReason[] {
  return [...new Set(lists.flat())]
}

/** Reverts, and asks a person first when the Work was already acted on (22 §4-8); force only after a yes. */
export function useIntakeRevert(): (target: IntakeRevertTarget) => Promise<IntakeRevertFlowResult> {
  const confirm = useConfirmationDialog()

  const askToForce = useCallback(
    (reasons: IntakeRevertConfirmationReason[], count: number) =>
      confirm({
        title:
          count > 1
            ? translate(
                'auto.components.intake.revert.confirmTitleMany',
                'Revert {{count}} Works anyway?',
                {
                  count
                }
              )
            : translate('auto.components.intake.revert.confirmTitle', 'Revert this Work anyway?'),
        description: [
          ...reasons.map(revertConfirmationReasonLabel),
          translate(
            'auto.components.intake.revert.confirmEffect',
            'Reverting deletes the Work and the files intake wrote into its folder.'
          )
        ].join(' '),
        confirmLabel: translate('auto.components.intake.revert.confirmAction', 'Revert'),
        confirmVariant: 'destructive'
      }),
    [confirm]
  )

  return useCallback(
    async (target: IntakeRevertTarget): Promise<IntakeRevertFlowResult> => {
      const first = await window.api.intake.revert(target)
      if (!first.ok) {
        if (!(await askToForce(first.needsConfirmation, 1))) {
          return { kind: 'cancelled' }
        }
        const forced = await window.api.intake.revert({ ...target, force: true })
        return forced.ok
          ? { kind: 'done', reverted: 1, failures: [] }
          : { kind: 'done', reverted: 0, failures: [describeIntakeError(forced.message)] }
      }
      if ('candidate' in first) {
        return { kind: 'done', reverted: 1, failures: [] }
      }
      const waiting = first.round.failed.filter((entry) => entry.needsConfirmation?.length)
      const broken = first.round.failed
        .filter((entry) => !entry.needsConfirmation?.length)
        .map((entry) => describeIntakeError(entry.message))
      let reverted = first.round.reverted.length
      if (waiting.length > 0) {
        const reasons = uniqueReasons(waiting.map((entry) => entry.needsConfirmation ?? []))
        if (await askToForce(reasons, waiting.length)) {
          const forced = await window.api.intake.revert({ ...target, force: true })
          if (forced.ok && 'round' in forced) {
            reverted += forced.round.reverted.length
            broken.push(...forced.round.failed.map((entry) => describeIntakeError(entry.message)))
          }
        }
      }
      return { kind: 'done', reverted, failures: broken }
    },
    [askToForce]
  )
}
