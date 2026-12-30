// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IntakeConnectorCallFailure } from '../../../../shared/intake-hub-types'
import { i18n } from '@/i18n/i18n'
import { IntakeLoginDialog } from './IntakeLoginDialog'

const FIXED = 'The portal rejected the ID or password.'
const PASSWORD = 'typed-pw-3141'
const CAPTCHA =
  '포털이 로그인을 거절했습니다(400 PORTAL-0003). 로그인 실패가 쌓여 자동입력 방지 문자가 필요합니다.'
const DUPLICATE =
  '포털이 로그인을 거절했습니다(400 PORTAL-0013). 다른 곳에서 이미 로그인되어 있습니다.'

const login = vi.fn()

function refusal(
  message: string,
  overrides: Partial<IntakeConnectorCallFailure> = {}
): IntakeConnectorCallFailure {
  return {
    ok: false,
    reason: 'auth-required',
    errorKind: 'auth-required',
    message,
    exitCode: 10,
    ...overrides
  }
}

async function submitAndReadAlert(failure: IntakeConnectorCallFailure): Promise<HTMLElement> {
  login.mockResolvedValue(failure)
  render(<IntakeLoginDialog open onOpenChange={() => {}} onLoggedIn={() => {}} />)
  fireEvent.change(screen.getByLabelText('ID'), { target: { value: 'tester' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: PASSWORD } })
  fireEvent.submit(screen.getByLabelText('Password').closest('form')!)
  return screen.findByRole('alert')
}

describe('IntakeLoginDialog refusals', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    Object.defineProperty(window, 'api', { configurable: true, value: { intake: { login } } })
  })

  afterEach(() => {
    cleanup()
    login.mockReset()
    Reflect.deleteProperty(window, 'api')
  })

  it.each([
    ['captcha', CAPTCHA],
    ['duplicate login', DUPLICATE]
  ])('shows what the connector said about a %s', async (_name, message) => {
    expect((await submitAndReadAlert(refusal(message))).textContent).toBe(message)
  })

  it.each(['', ' \n '])(
    'keeps the fixed sentence when the connector said nothing (%j)',
    async (message) => {
      expect((await submitAndReadAlert(refusal(message))).textContent).toBe(FIXED)
    }
  )

  it('draws the message as plain text', async () => {
    const alert = await submitAndReadAlert(refusal('<b>bold</b> <img src=x>'))

    expect(alert.textContent).toBe('<b>bold</b> <img src=x>')
    expect(alert.children).toHaveLength(0)
  })

  it.each([
    ['a refusal', refusal(`rejected: ${PASSWORD}`)],
    ['another failure', refusal(`bad input ${PASSWORD}`, { reason: 'failed', errorKind: 'server' })]
  ])('never shows the typed password %s carries', async (_name, failure) => {
    const alert = await submitAndReadAlert(failure)

    expect(alert.textContent).not.toBe('')
    expect(document.body.textContent).not.toContain(PASSWORD)
  })
})
