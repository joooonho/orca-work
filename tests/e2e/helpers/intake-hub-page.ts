/**
 * Page steps shared by the intake hub E2E specs.
 */

import { expect, type Page, type TestInfo } from '@stablyai/playwright-test'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/** Set to a folder to also keep the screenshots for the design notes. */
const DOC_SHOTS_DIR = process.env.ORCA_INTAKE_DOC_SHOTS_DIR

export async function openHub(page: Page, { waitForRooms = true } = {}): Promise<void> {
  await page.getByTestId('intake-hub-nav').click()
  await expect(page.getByTestId('intake-page')).toBeVisible()
  if (waitForRooms) {
    await expect(page.getByTestId('intake-source-row')).toHaveCount(4, { timeout: 30_000 })
  }
}

export async function openReviewBox(page: Page): Promise<void> {
  await page.getByTestId('intake-open-candidates').click()
  await expect(page.getByTestId('intake-candidates')).toBeVisible()
}

export async function selectCandidate(page: Page, candidateId: string): Promise<void> {
  await page
    .locator(`[data-testid="intake-candidate-row"][data-candidate="${candidateId}"]`)
    .click()
  await expect(page.getByTestId('intake-candidate-detail')).toHaveAttribute(
    'data-candidate',
    candidateId
  )
}

export function tabCount(page: Page, tab: string) {
  return page.getByTestId(`intake-tab-${tab}-count`)
}

export async function keepScreenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  // Why: the app's own 12-second sidebar hint would otherwise sit in the design-note images.
  await expect(page.getByRole('tooltip')).toHaveCount(0, { timeout: 20_000 })
  const dest = testInfo.outputPath(name)
  await page.screenshot({ path: dest, animations: 'disabled' })
  if (DOC_SHOTS_DIR) {
    mkdirSync(DOC_SHOTS_DIR, { recursive: true })
    copyFileSync(dest, path.join(DOC_SHOTS_DIR, name))
  }
}

export function filesContaining(dir: string, needle: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      found.push(...filesContaining(full, needle))
    } else if (entry.isFile() && statSync(full).size < 20_000_000) {
      if (readFileSync(full).includes(needle)) {
        found.push(full)
      }
    }
  }
  return found
}
