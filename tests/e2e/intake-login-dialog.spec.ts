/**
 * Portal login dialog (22 3단계-B, S3-8) against the fake portal-connector connector only.
 *
 * Its own file because tracing must be off for the whole worker: a trace or failure
 * screenshot would record what was typed into the password field.
 */

import { expect, test } from '@stablyai/playwright-test'
import { launchIntakeHub, type IntakeHubApp } from './helpers/intake-hub-app'
import {
  LOGIN_REJECTED,
  SOURCES_AUTH_REQUIRED,
  defaultScenario
} from './helpers/intake-hub-connector-answers'
import { filesContaining, keepScreenshot, openHub } from './helpers/intake-hub-page'

// Why assembled: a failure's error-context.md quotes this source, so a literal would show up in every leak scan.
const TEST_PASSWORD = ['e2e', 'pw', 'not', 'real', '3141'].join('-')

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

let hub: IntakeHubApp | null = null

test.afterEach(async () => {
  await hub?.close()
  hub = null
})

test.describe('portal login dialog', () => {
  test('shows a rejection, an input error, and a success, and keeps no password', async () => {
    const testInfo = test.info()
    hub = await launchIntakeHub(testInfo, {
      ...defaultScenario(),
      status: SOURCES_AUTH_REQUIRED,
      sources: SOURCES_AUTH_REQUIRED,
      login: LOGIN_REJECTED
    })
    const { page, app, userDataDir } = hub
    const consoleLines: string[] = []
    page.on('console', (message) => consoleLines.push(message.text()))
    const mainOutput: string[] = []
    app.process().stdout?.on('data', (chunk: Buffer) => mainOutput.push(chunk.toString()))
    app.process().stderr?.on('data', (chunk: Buffer) => mainOutput.push(chunk.toString()))

    await openHub(page, { waitForRooms: false })
    await expect(page.getByTestId('intake-sources-state')).toHaveAttribute(
      'data-reason',
      'auth-required'
    )
    await expect(page.getByTestId('intake-connector-mail')).toContainText('로그인 필요')
    await page
      .getByTestId('intake-connector-messenger')
      .getByRole('button', { name: '로그인' })
      .click()
    const dialog = page.getByTestId('intake-login-dialog')
    const username = dialog.getByLabel('아이디')
    const password = dialog.getByLabel('비밀번호')
    const submit = dialog.getByRole('button', { name: '로그인', exact: true })

    await username.fill('tester')
    await password.fill(TEST_PASSWORD)
    await submit.click()
    await expect(dialog.getByRole('alert')).toHaveText('the portal rejected the credentials')
    await expect(password).toHaveValue('')

    await username.fill('   ')
    await password.fill(TEST_PASSWORD)
    await submit.click()
    await expect(dialog.getByRole('alert')).toHaveText('아이디와 비밀번호를 모두 입력하세요.')

    await hub.setScenario(defaultScenario())
    await username.fill('tester')
    await password.fill(TEST_PASSWORD)
    await submit.click()
    await expect(dialog.getByRole('status')).toContainText('tester')
    await expect(password).toHaveValue('')
    await expect(page.getByTestId('intake-connector-mail')).toContainText('연결됨')
    await keepScreenshot(page, testInfo, '03-로그인창.png')

    await dialog.getByTestId('intake-login-close').click()
    await expect(dialog).toBeHidden()
    await page.getByTestId('intake-connector-mail').getByRole('button', { name: '로그인' }).click()
    await expect(page.getByTestId('intake-login-dialog').getByLabel('아이디')).toHaveValue('')

    expect(await page.content()).not.toContain(TEST_PASSWORD)
    expect(consoleLines.filter((line) => line.includes(TEST_PASSWORD))).toEqual([])
    expect(mainOutput.join('').includes(TEST_PASSWORD)).toBe(false)
    expect(filesContaining(userDataDir, TEST_PASSWORD)).toEqual([])
  })
})
