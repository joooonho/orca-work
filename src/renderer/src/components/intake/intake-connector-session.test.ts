import { describe, expect, it } from 'vitest'
import type { IntakeAvailableStatus } from '../../../../shared/intake-hub-types'
import { cardActivityOf, cardSessionOf } from './intake-connector-session'

function status(overrides: Partial<IntakeAvailableStatus> = {}): IntakeAvailableStatus {
  return {
    available: true,
    settings: { connectorPath: '/opt/portal-connector' },
    session: null,
    connector: null,
    ...overrides
  } as IntakeAvailableStatus
}

describe('cardSessionOf', () => {
  it('asks for setup before anything else', () => {
    expect(cardSessionOf(status({ settings: { connectorPath: null } as never }))).toEqual({
      kind: 'not-configured'
    })
  })

  it('reads an expired session as login required, keeping the reason', () => {
    const session = cardSessionOf(
      status({
        session: {
          state: 'loggedout',
          account: 'tester',
          checkedAt: 5,
          errorKind: 'auth-required',
          learnedFrom: 'round'
        }
      })
    )
    expect(session).toEqual({
      kind: 'login-required',
      account: 'tester',
      checkedAt: 5,
      reason: 'auth-required'
    })
  })

  it('keeps an unanswered probe as unknown, not as logged out', () => {
    const session = cardSessionOf(
      status({
        session: {
          state: 'unknown',
          account: null,
          checkedAt: 7,
          errorKind: 'timeout',
          learnedFrom: 'probe'
        }
      })
    )
    expect(session).toEqual({ kind: 'unknown', checkedAt: 7, reason: 'timeout' })
  })
})

describe('cardActivityOf', () => {
  it('takes the new count and a source error from the probe', () => {
    const probed = status({
      connector: {
        ok: true,
        exitCode: 20,
        value: {
          state: 'authenticated',
          sources: [
            { source: 'messenger', newCount: 3, unit: 'rooms' },
            { source: 'mail', error: { kind: 'server', message: 'mailbox returned 500' } }
          ]
        }
      }
    })
    expect(cardActivityOf(probed, null, 'messenger')).toEqual({ newCount: 3, error: null })
    expect(cardActivityOf(probed, null, 'mail')).toEqual({
      newCount: null,
      error: 'mailbox returned 500'
    })
  })

  it('falls back to the sources call for a source error', () => {
    const activity = cardActivityOf(
      status(),
      { ok: true, sources: [], errors: [{ source: 'mail', kind: 'server', message: 'down' }] },
      'mail'
    )
    expect(activity).toEqual({ newCount: null, error: 'down' })
  })
})
