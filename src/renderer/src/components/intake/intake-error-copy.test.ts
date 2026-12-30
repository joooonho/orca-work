import { describe, expect, it } from 'vitest'
import {
  describeConnectorFailure,
  describeIntakeError,
  existingCandidateOf,
  intakeErrorCode
} from './intake-error-copy'

function remote(message: string): Error {
  return new Error(`Error invoking remote method 'intake:accept': Error: ${message}`)
}

describe('intakeErrorCode', () => {
  it('reads the code main put at the head of the message, through the IPC wrapper', () => {
    expect(intakeErrorCode(remote('intake_item_needs_date: pass --date YYYY-MM-DD'))).toBe(
      'intake_item_needs_date'
    )
    expect(intakeErrorCode(remote('invalid_intake_login_args'))).toBe('invalid_intake_login_args')
    expect(intakeErrorCode(new Error('socket hang up'))).toBeNull()
  })
})

describe('describeIntakeError', () => {
  it('maps a known code to a sentence instead of the raw message', () => {
    const text = describeIntakeError(remote('intake_candidate_busy: x is being changed; try again'))
    expect(text).not.toContain('intake_candidate_busy')
    expect(text.length).toBeGreaterThan(0)
  })

  it('never repeats the raw message of an unknown failure', () => {
    const text = describeIntakeError(new Error('s3cr3t-typed-value leaked'))
    expect(text).not.toContain('s3cr3t')
  })
})

describe('existingCandidateOf', () => {
  it('names the registered candidate a conversation already made', () => {
    expect(
      existingCandidateOf(
        remote('intake_candidate_exists: messenger:direct-1:10-12#manual is registered')
      )
    ).toEqual({ id: 'messenger:direct-1:10-12#manual', state: 'registered' })
  })
})

describe('describeConnectorFailure', () => {
  it('tells a running round apart from a portal failure', () => {
    const busy = describeConnectorFailure({
      ok: false,
      reason: 'busy',
      errorKind: 'round-running',
      message: 'an intake round is running',
      exitCode: null
    })
    const failed = describeConnectorFailure({
      ok: false,
      reason: 'failed',
      errorKind: 'server',
      message: 'history request returned 500',
      exitCode: 1
    })
    expect(busy).not.toBe(failed)
    expect(failed).toContain('history request returned 500')
  })
})
