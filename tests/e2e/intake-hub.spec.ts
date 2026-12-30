/**
 * Integration hub and review box (22 3단계-B) against the fake portal-connector connector.
 *
 * Runs only headless: the window is never shown and the menu-bar icon is off. Every person,
 * room, and message is made up (helpers/intake-hub-seed.ts); nothing reaches a real portal.
 */

import { expect, test } from '@stablyai/playwright-test'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { launchIntakeHub, type IntakeHubApp } from './helpers/intake-hub-app'
import {
  SOURCES_AUTH_REQUIRED,
  SOURCES_FAILED,
  defaultScenario
} from './helpers/intake-hub-connector-answers'
import {
  keepScreenshot,
  openHub,
  openReviewBox,
  selectCandidate,
  tabCount
} from './helpers/intake-hub-page'
import {
  CANDIDATE_IDS,
  CONVERSATION_ROOM,
  DUE_PHRASE,
  SEED_WORK_NAME
} from './helpers/intake-hub-seed'

let hub: IntakeHubApp | null = null

test.afterEach(async () => {
  await hub?.close()
  hub = null
})

test.describe('integration hub', () => {
  test('the badge counts pending candidates and follows a round started with Check now', async () => {
    const testInfo = test.info()
    hub = await launchIntakeHub(testInfo)
    const { page } = hub
    await expect(page.getByTestId('intake-hub-nav-badge')).toHaveText('3')

    await openHub(page)
    await expect(page.getByTestId('intake-hub-notice')).toContainText('발송 기능이 없습니다')
    await expect(page.getByTestId('intake-hub-notice')).not.toContainText('읽음표시')
    await expect(page.getByTestId('intake-round-row')).toHaveCount(2)
    const expiredRow = page.locator(
      '[data-testid="intake-round-row"][data-outcome="auth-required"]'
    )
    await expect(expiredRow).toContainText('the portal session expired')
    await expect(expiredRow.getByRole('button', { name: '다시 로그인' })).toBeVisible()

    await page.getByTestId('intake-run-now').click()
    await expect(page.getByTestId('intake-run-now')).toBeDisabled()
    await expect(page.getByTestId('intake-round-running')).toBeVisible()

    await expect(page.getByTestId('intake-round-running')).toBeHidden({ timeout: 30_000 })
    await expect(page.getByTestId('intake-run-now')).toBeEnabled()
    await expect(page.getByTestId('intake-round-row')).toHaveCount(3)
    const newest = page.getByTestId('intake-round-row').first()
    await expect(newest).toHaveAttribute('data-outcome', 'partial')
    await expect(newest).toContainText('history request returned 500')
    await expect(page.getByTestId('intake-round-read-value')).toHaveText('3')
    await expect(page.getByTestId('intake-round-candidates-value')).toHaveText('2')
    await expect(page.getByTestId('intake-round-pending-value')).toHaveText('2')
    await expect(page.getByTestId('intake-round-summary')).not.toContainText('자동 등록')
    await expect(page.getByTestId('intake-hub-nav-badge')).toHaveText('5')

    await expect(page.getByTestId('intake-source-row')).toHaveCount(4, { timeout: 30_000 })
    await keepScreenshot(page, testInfo, '01-연동허브.png')
  })

  test('the review box accepts, reverts, files an item, attaches, and detaches', async () => {
    const testInfo = test.info()
    hub = await launchIntakeHub(testInfo)
    const { page } = hub
    await openHub(page)
    await openReviewBox(page)
    await expect(tabCount(page, 'pending')).toHaveText('3')
    await expect(tabCount(page, 'excluded')).toHaveText('1')

    await selectCandidate(page, CANDIDATE_IDS.work)
    await expect(page.getByTestId('intake-review-banner')).toContainText('낮은 확신')
    await expect(page.getByTestId('intake-due-phrase')).toHaveText(DUE_PHRASE)
    await expect(page.getByTestId('intake-folder-preview')).toContainText('테스트 서버 인증서 교체')
    await page.getByTestId('intake-draft-title').fill('테스트 서버 인증서 교체 작업')
    await expect(page.getByTestId('intake-folder-preview')).toContainText(
      '테스트 서버 인증서 교체 작업'
    )
    await keepScreenshot(page, testInfo, '02-후보함.png')

    await page.getByTestId('intake-accept').click()
    await expect(tabCount(page, 'pending')).toHaveText('2')
    await expect(tabCount(page, 'registered')).toHaveText('1')
    await expect(page.getByTestId('intake-hub-nav-badge')).toHaveText('2')

    await page.getByTestId('intake-tab-registered').click()
    await selectCandidate(page, CANDIDATE_IDS.work)
    await expect(page.getByTestId('intake-candidate-result')).toContainText('새 일')
    await page.getByTestId('intake-revert').click()
    await expect(tabCount(page, 'reverted')).toHaveText('1')
    await expect(tabCount(page, 'registered')).toHaveText('0')
    await page.getByTestId('intake-tab-reverted').click()
    await expect(
      page.locator(`[data-testid="intake-candidate-row"][data-candidate="${CANDIDATE_IDS.work}"]`)
    ).toBeVisible()

    await page.getByTestId('intake-tab-pending').click()
    await selectCandidate(page, CANDIDATE_IDS.item)
    await expect(page.getByTestId('intake-as-item')).toHaveAttribute('data-state', 'on')
    await expect(page.getByTestId('intake-draft-time')).toHaveValue('14:00')
    await page.getByTestId('intake-accept').click()
    await expect(tabCount(page, 'registered')).toHaveText('1')

    await selectCandidate(page, CANDIDATE_IDS.duplicate)
    await expect(page.getByTestId('intake-review-banner')).toContainText(SEED_WORK_NAME)
    await page.getByTestId('intake-as-attach').click()
    await expect(page.getByTestId('intake-attach-target')).toContainText(SEED_WORK_NAME)
    await page.getByTestId('intake-accept').click()
    await expect(tabCount(page, 'registered')).toHaveText('2')
    await expect(tabCount(page, 'pending')).toHaveText('0')

    await page.getByTestId('intake-tab-registered').click()
    await selectCandidate(page, CANDIDATE_IDS.duplicate)
    await expect(page.getByTestId('intake-candidate-result')).toContainText('기존 일')
    await page.getByTestId('intake-detach').click()
    await expect(tabCount(page, 'pending')).toHaveText('1')
    await expect(tabCount(page, 'registered')).toHaveText('1')
  })

  test('a revert that needs a person asks first, and cancel changes nothing', async () => {
    const testInfo = test.info()
    hub = await launchIntakeHub(testInfo)
    const { page } = hub
    await openHub(page)
    await openReviewBox(page)
    await selectCandidate(page, CANDIDATE_IDS.work)
    await page.getByTestId('intake-accept').click()
    await expect(tabCount(page, 'registered')).toHaveText('1')

    // Setup only: someone starts working on the new Work, so reverting it needs a yes.
    await expect
      .poll(() =>
        page.evaluate(
          (title) =>
            window
              .__store!.getState()
              .projectGroups.find((group) => group.name === title && group.createdFrom === 'intake')
              ?.id ?? null,
          '테스트 서버 인증서 교체'
        )
      )
      .not.toBeNull()
    await page.evaluate(async (title) => {
      const state = window.__store!.getState()
      const work = state.projectGroups.find((group) => group.name === title)!
      await state.updateProjectGroup(work.id, { status: 'in-progress' })
    }, '테스트 서버 인증서 교체')

    await page.getByTestId('intake-tab-registered').click()
    await selectCandidate(page, CANDIDATE_IDS.work)
    await page.getByTestId('intake-revert').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('대기 상태가 아닙니다')
    await dialog.getByRole('button', { name: '취소' }).click()
    await expect(dialog).toBeHidden()
    await expect(tabCount(page, 'registered')).toHaveText('1')
    await expect(tabCount(page, 'reverted')).toHaveText('0')
    await expect(page.getByTestId('intake-candidate-detail')).toHaveAttribute(
      'data-candidate',
      CANDIDATE_IDS.work
    )

    await page.getByTestId('intake-revert').click()
    await page.getByRole('dialog').getByRole('button', { name: '되돌리기' }).click()
    await expect(tabCount(page, 'reverted')).toHaveText('1')
    await expect(tabCount(page, 'registered')).toHaveText('0')
  })

  test('a conversation in the hub becomes a candidate and is accepted from the review editor', async () => {
    const testInfo = test.info()
    hub = await launchIntakeHub(testInfo)
    const { page } = hub
    await openHub(page)
    await page
      .locator(`[data-testid="intake-source-row"][data-room="${CONVERSATION_ROOM}"]`)
      .click()
    const sheet = page.getByTestId('intake-conversation')
    await expect(sheet.getByTestId('intake-conversation-message')).toHaveCount(2)
    await expect(sheet.getByTestId('intake-make-work')).toBeDisabled()
    await sheet.getByTestId('intake-conversation-message').first().click()
    await sheet.getByTestId('intake-make-work').click()

    const madeId = `messenger:${CONVERSATION_ROOM}:1101#manual`
    await expect(page.getByTestId('intake-candidates')).toBeVisible()
    await expect(page.getByTestId('intake-candidate-detail')).toHaveAttribute(
      'data-candidate',
      madeId
    )
    await expect(page.getByTestId('intake-draft-title')).toHaveValue(
      '가상 장비 점검 결과를 공유드립니다.'
    )
    await expect(page.getByTestId('intake-folder-preview')).toBeVisible()
    await page.getByTestId('intake-accept').click()
    await page.getByTestId('intake-tab-registered').click()
    await expect(
      page.locator(`[data-testid="intake-candidate-row"][data-candidate="${madeId}"]`)
    ).toBeVisible()

    // The new Work's folder starts with the PM guide next to 원문.md (22 §4-7).
    const vault = path.join(hub.userDataDir, 'vault')
    const guides = readdirSync(vault, { recursive: true, encoding: 'utf8' }).filter(
      (entry) => path.basename(entry) === 'CLAUDE.md'
    )
    expect(guides).toHaveLength(1)
    expect(readdirSync(path.join(vault, path.dirname(guides[0]))).toSorted()).toEqual([
      'CLAUDE.md',
      '원문.md'
    ])
    expect(readFileSync(path.join(vault, guides[0]), 'utf8')).toContain(
      '# PM guide — 가상 장비 점검 결과를 공유드립니다.'
    )
  })

  test('a card checks one source, and a connector without --source fails that round', async () => {
    const testInfo = test.info()
    hub = await launchIntakeHub(testInfo)
    const { page } = hub
    await openHub(page)
    const header = page.getByTestId('intake-run-now')
    const messenger = page.getByTestId('intake-run-now-messenger')
    const mail = page.getByTestId('intake-run-now-mail')
    const running = page.getByTestId('intake-round-running')

    await mail.click()
    for (const button of [header, messenger, mail]) {
      await expect(button).toBeDisabled()
    }
    await expect(mail).toHaveText('확인하는 중…')
    await expect(messenger).toHaveText('지금 확인')
    await expect(header).toHaveText('지금 확인')
    await expect(running).toHaveAttribute('data-source', 'mail')
    await expect(running).toContainText('새 메일')

    await expect(running).toBeHidden({ timeout: 30_000 })
    await expect(mail).toBeEnabled()
    await expect(page.getByTestId('intake-round-row')).toHaveCount(3)
    const mailRound = page.getByTestId('intake-round-row').first()
    await expect(mailRound).toHaveAttribute('data-source', 'mail')
    await expect(mailRound.getByTestId('intake-round-scope')).toHaveText('메일만')
    await expect(page.getByTestId('intake-round-summary')).toContainText('메일만')
    expect(hub.connectorCalls()).toContain('pull --json --source mail')

    // A portal-connector built before --source refuses it: that round fails with the reason, nothing hangs.
    const scenario = defaultScenario()
    await hub.setScenario({ ...scenario, pull: { ...scenario.pull, unknownFlags: ['--source'] } })
    await messenger.click()
    await expect(page.getByTestId('intake-round-row')).toHaveCount(4, { timeout: 30_000 })
    const refused = page.getByTestId('intake-round-row').first()
    await expect(refused).toHaveAttribute('data-outcome', 'failed')
    await expect(refused).toHaveAttribute('data-source', 'messenger')
    await expect(refused).toContainText('--source')
    await expect(page.getByTestId('intake-round-errors')).toContainText(
      'pull 가 모르는 인자입니다: --source'
    )
    await expect(running).toBeHidden()
    for (const button of [header, messenger, mail]) {
      await expect(button).toBeEnabled()
    }
    expect(hub.connectorCalls()).toContain('pull --json --source messenger')
  })

  test('the hub tells a running round and a needed login apart from a portal error', async () => {
    const testInfo = test.info()
    hub = await launchIntakeHub(testInfo)
    const { page } = hub
    await openHub(page)
    const sourcesState = page.getByTestId('intake-sources-state')
    const refresh = page.getByTestId('intake-sources').getByRole('button', { name: '새로 고침' })

    await page.getByTestId('intake-run-now').click()
    await expect(page.getByTestId('intake-round-running')).toBeVisible()
    await refresh.click()
    await expect(sourcesState).toHaveAttribute('data-reason', 'busy')
    await expect(sourcesState).toHaveAttribute('role', 'status')
    await expect(sourcesState).toContainText('회차가 진행 중')
    await expect(page.getByTestId('intake-source-row')).toHaveCount(4, { timeout: 30_000 })

    await hub.setScenario({ ...defaultScenario(), sources: SOURCES_AUTH_REQUIRED })
    await refresh.click()
    await expect(sourcesState).toHaveAttribute('data-reason', 'auth-required')
    await expect(sourcesState.getByRole('button', { name: '로그인' })).toBeVisible()
    await expect(page.getByTestId('intake-connector-messenger')).toContainText('로그인 필요')

    await hub.setScenario({ ...defaultScenario(), sources: SOURCES_FAILED })
    await refresh.click()
    await expect(sourcesState).toHaveAttribute('data-reason', 'failed')
    await expect(sourcesState).toHaveAttribute('role', 'alert')
    await expect(sourcesState).toContainText('portal returned 502')
  })
})
