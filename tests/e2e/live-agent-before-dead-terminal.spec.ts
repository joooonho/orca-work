/**
 * Opening a workspace after its terminals died with the machine or the daemon (68):
 * a running agent comes first, the dead tab spawns nothing until it is opened, and
 * opening it brings back the conversation it held.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { TEST_REPO_PATH_FILE } from './global-setup'
import { attachRepoAndOpenTerminal, createRestartSession } from './helpers/orca-restart'
import { cleanupE2EDaemons } from './helpers/electron-process-shutdown'
import {
  discoverActivePtyId,
  waitForActiveTerminalManager,
  waitForTerminalOutput
} from './helpers/terminal'
import { ensureTerminalVisible, getActiveTabId, waitForSessionReady } from './helpers/store'

type SavedSession = { tabsByWorktree: Record<string, { id: string }[]> }

function savedSession(userDataDir: string): SavedSession {
  const profile = path.join(userDataDir, 'profiles', 'local-default', 'orca-data.json')
  const file = existsSync(profile) ? profile : path.join(userDataDir, 'orca-data.json')
  return JSON.parse(readFileSync(file, 'utf-8')).workspaceSession
}

const listPtyIds = (page: Page): Promise<string[]> =>
  page.evaluate(async () => (await window.api.pty.listSessions()).map((session) => session.id))

test('shows the running agent, then reopens the dead tab only when it is opened', async (// oxlint-disable-next-line no-empty-pattern -- Playwright requires a destructured fixtures argument.
{}, testInfo) => {
  test.setTimeout(120_000)
  const repoPath = existsSync(TEST_REPO_PATH_FILE)
    ? readFileSync(TEST_REPO_PATH_FILE, 'utf-8').trim()
    : ''
  test.skip(!repoPath || !existsSync(repoPath), 'Global setup did not produce a seeded test repo')
  const session = createRestartSession(testInfo)
  try {
    const first = await session.launch()
    const worktreeId = await attachRepoAndOpenTerminal(first.page, repoPath)
    await waitForSessionReady(first.page)
    await ensureTerminalVisible(first.page)
    await waitForActiveTerminalManager(first.page)
    const deadPtyId = await discoverActivePtyId(first.page)
    const deadTabId = (await getActiveTabId(first.page))!

    // Why: closing a tab makes the host own this repo's tab membership, the state every used repo is in.
    await first.page.evaluate((id) => {
      const state = window.__store!.getState()
      state.setActiveTab(state.createTab(id).id)
    }, worktreeId)
    await expect.poll(async () => (await listPtyIds(first.page)).length).toBe(2)
    await first.page.evaluate((keepTabId) => {
      const state = window.__store!.getState()
      const closing = Object.values(state.tabsByWorktree)
        .flat()
        .find((tab) => tab.id !== keepTabId)!
      state.closeTab(closing.id)
      state.setActiveTab(keepTabId)
    }, deadTabId)
    await expect.poll(async () => (await listPtyIds(first.page)).length).toBe(1)

    let otherWorktreeId: string | undefined
    await expect
      .poll(async () => {
        otherWorktreeId = await first.page.evaluate(async (id) => {
          const state = window.__store!.getState()
          await state.fetchAllWorktrees()
          return Object.values(window.__store!.getState().worktreesByRepo)
            .flat()
            .find((worktree) => worktree.id !== id)?.id
        }, worktreeId)
        return otherWorktreeId
      })
      .toBeTruthy()

    await first.page.evaluate(
      async ({ worktreeId, tabId, otherId }) => {
        const state = window.__store!.getState()
        await state.updateSettings({ agentCmdOverrides: { claude: 'echo reopened' } })
        const leafId = state.terminalLayoutsByTabId[tabId]!.activeLeafId!
        state.setAgentStatus(
          `${tabId}:${leafId}`,
          { state: 'done', prompt: 'p', agentType: 'claude' },
          'Claude',
          undefined,
          { tabId, worktreeId },
          { providerSession: { key: 'session_id', id: 'idle-session' } }
        )
        state.setActiveWorktree(otherId)
      },
      { worktreeId, tabId: deadTabId, otherId: otherWorktreeId! }
    )
    await first.page.waitForTimeout(500)
    await session.close(first.app)
    await cleanupE2EDaemons(session.userDataDir)

    const { app, page } = await session.launch()
    await waitForSessionReady(page)
    const agentTabId = await page.evaluate(async (id) => {
      const response = await window.api.runtime.call({
        method: 'terminal.create',
        params: { worktree: `id:${id}`, command: 'cat', launchAgent: 'claude' }
      })
      if (!response.ok) {
        throw new Error(JSON.stringify(response.error))
      }
      return (response.result as { terminal: { tabId: string } }).terminal.tabId
    }, worktreeId)
    await page.waitForTimeout(500)
    expect
      .soft(savedSession(session.userDataDir).tabsByWorktree[worktreeId]?.map((tab) => tab.id))
      .toEqual([deadTabId, agentTabId])

    await page.locator(`[data-worktree-id="${worktreeId}"]`).first().click()
    await expect
      .poll(() => page.evaluate(() => window.__store!.getState().activeWorktreeId))
      .toBe(worktreeId)
    // Why wait: a hidden dead tab would respawn within the first moments after its workspace mounts.
    await page.waitForTimeout(1_500)
    expect.soft(await getActiveTabId(page)).toBe(agentTabId)
    expect.soft(await listPtyIds(page)).not.toContain(deadPtyId)

    await page.evaluate((tabId) => window.__store!.getState().setActiveTab(tabId), deadTabId)
    await waitForTerminalOutput(page, '--resume idle-session', 15_000)
    await session.close(app)
  } finally {
    await session.dispose()
  }
})
