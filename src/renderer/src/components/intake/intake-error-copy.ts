import { translate } from '@/i18n/i18n'
import type { IntakeConnectorCallFailure } from '../../../../shared/intake-hub-types'

const ERROR_CODE_PATTERN = /\b((?:invalid_)?intake_[a-z_]+)/

/** The code main put at the head of the message; Electron wraps it in "Error invoking remote method …". */
export function intakeErrorCode(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return ERROR_CODE_PATTERN.exec(message)?.[1] ?? null
}

/** `intake_candidate_exists: <id> is <state>` names the candidate the hub should open instead. */
export function existingCandidateOf(error: unknown): { id: string; state: string } | null {
  const message = error instanceof Error ? error.message : ''
  const match = /intake_candidate_exists: (\S+) is ([a-z]+)/.exec(message)
  return match ? { id: match[1], state: match[2] } : null
}

/** Never echoes the raw message: a login error must not repeat what a person typed. */
export function describeIntakeError(error: unknown): string {
  const code = intakeErrorCode(error)
  if (!code) {
    return translate('auto.components.intake.errors.unknown', 'The request failed.')
  }
  switch (code) {
    case 'intake_candidate_busy':
      return translate(
        'auto.components.intake.errors.candidateBusy',
        'This candidate is being changed. Try again in a moment.'
      )
    case 'intake_candidate_not_acceptable':
      return translate(
        'auto.components.intake.errors.candidateNotAcceptable',
        'This candidate can no longer be registered. Refresh the list.'
      )
    case 'intake_folder_rule_missing':
      return translate(
        'auto.components.intake.errors.folderRuleMissing',
        'No base folder is set for new Works. Set one with `orca intake config --base-folder <dir>`.'
      )
    case 'intake_item_needs_date':
      return translate(
        'auto.components.intake.errors.itemNeedsDate',
        'A schedule item needs a date.'
      )
    case 'intake_attach_needs_work':
      return translate(
        'auto.components.intake.errors.attachNeedsWork',
        'Choose the Work to attach to.'
      )
    case 'intake_work_not_found':
      return translate(
        'auto.components.intake.errors.workNotFound',
        'That Work no longer exists. Choose another one.'
      )
    case 'intake_candidate_not_dismissable':
      return translate(
        'auto.components.intake.errors.candidateNotDismissable',
        'A registered candidate cannot be dismissed. Revert it first.'
      )
    case 'intake_candidate_not_revertible':
      return translate(
        'auto.components.intake.errors.candidateNotRevertible',
        'Only a registered candidate can be reverted.'
      )
    case 'intake_revert_not_owned':
      return translate(
        'auto.components.intake.errors.revertNotOwned',
        'The Work or item was not created from this candidate, so it was left as it is.'
      )
    case 'intake_candidate_not_attached':
      return translate(
        'auto.components.intake.errors.candidateNotAttached',
        'Only an original attached to a Work can be detached.'
      )
    case 'intake_read_required':
      return translate(
        'auto.components.intake.errors.readRequired',
        'Open the conversation again before making a Work from it.'
      )
    case 'intake_evidence_not_in_read':
      return translate(
        'auto.components.intake.errors.evidenceNotInRead',
        'A selected message is no longer in the conversation. Open it again and reselect.'
      )
    case 'intake_evidence_missing':
      return translate(
        'auto.components.intake.errors.evidenceMissing',
        'Select at least one message.'
      )
    case 'intake_candidate_exists':
      return translate(
        'auto.components.intake.errors.candidateExists',
        'These messages are already registered.'
      )
    case 'intake_candidate_not_found':
      return translate(
        'auto.components.intake.errors.candidateNotFound',
        'This candidate no longer exists. Refresh the list.'
      )
    case 'intake_round_not_found':
      return translate('auto.components.intake.errors.roundNotFound', 'That round is not recorded.')
    case 'intake_unavailable':
      return translate(
        'auto.components.intake.errors.unavailable',
        'The integration hub runs only on this desktop, not on a remote runtime.'
      )
    case 'invalid_intake_login_args':
      return translate(
        'auto.components.intake.errors.invalidLogin',
        'Enter both the ID and the password.'
      )
    default:
      return translate(
        'auto.components.intake.errors.unknownWithCode',
        'The request failed ({{code}}).',
        {
          code
        }
      )
  }
}

/** busy is not an error: a round or another command holds the connector (3단계-A §2-1). */
export function describeConnectorFailure(failure: IntakeConnectorCallFailure): string {
  switch (failure.reason) {
    case 'busy':
      return failure.errorKind === 'round-running'
        ? translate(
            'auto.components.intake.errors.busyRound',
            'A check is running. This refreshes when it finishes.'
          )
        : translate(
            'auto.components.intake.errors.busyConnector',
            'The connector is running another command. Try again in a moment.'
          )
    case 'auth-required':
      return translate(
        'auto.components.intake.errors.authRequired',
        'Log in to the portal to read messages.'
      )
    case 'not-configured':
      return translate(
        'auto.components.intake.errors.notConfigured',
        'The connector is not set up. Set it with `orca intake config --connector-path <path>`.'
      )
    case 'failed':
      return translate(
        'auto.components.intake.errors.portalFailed',
        'The portal call failed: {{message}}',
        {
          message: failure.message
        }
      )
  }
}
