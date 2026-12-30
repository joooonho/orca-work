/**
 * Launches a hidden Orca whose intake connector is the fake portal-connector, on a seeded profile.
 *
 * Why not the shared `orcaPage` fixture: the intake settings and candidates must be on disk
 * before the main process starts, and the connector path must point at a wrapper this helper writes.
 */

import {
  _electron as electron,
  type ElectronApplication,
  type Page,
  type TestInfo
} from '@stablyai/playwright-test'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { getE2ECompletedOnboardingProfile } from './e2e-completed-onboarding-profile'
import { getOrcaElectronLaunchArgs } from './electron-launch-args'
import {
  assertElectronResolvedIsolatedHome,
  createElectronHomeIsolation
} from './electron-home-isolation'
import { cleanupE2EDaemons, closeElectronAppForE2E } from './electron-process-shutdown'
import { defaultScenario, type FakeScenario } from './intake-hub-connector-answers'
import { seededIntakeProfile } from './intake-hub-seed'

const FAKE_CONNECTOR = path.join(
  process.cwd(),
  'src',
  'main',
  'intake',
  '__fixtures__',
  'fake-portal-connector.mjs'
)

export type IntakeHubApp = {
  app: ElectronApplication
  page: Page
  userDataDir: string
  /** Replaces the fake's answers for the next connector runs. */
  setScenario: (scenario: FakeScenario) => Promise<void>
  /** Every argument line the fake connector was run with, oldest first. */
  connectorCalls: () => string[]
  close: () => Promise<void>
}

/** A shell wrapper with this runner's node, so the app's PATH never decides which node runs the fake. */
function writeConnectorWrapper(dir: string): string {
  const wrapper = path.join(dir, 'fake-portal-connector')
  writeFileSync(
    wrapper,
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(FAKE_CONNECTOR)} "$@"\n`
  )
  chmodSync(wrapper, 0o755)
  return wrapper
}

export async function launchIntakeHub(
  testInfo: TestInfo,
  scenario: FakeScenario = defaultScenario()
): Promise<IntakeHubApp> {
  if (testInfo.project.metadata.orcaHeadful === true) {
    throw new Error('the intake hub E2E runs only in the headless project')
  }
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-intake-'))
  const baseFolder = path.join(userDataDir, 'vault')
  mkdirSync(baseFolder)
  const callLog = path.join(userDataDir, 'connector-calls.log')
  const onboarding = getE2ECompletedOnboardingProfile()
  const profile = {
    ...onboarding,
    // Why: no menu-bar icon either, so nothing of this test shows on the user's screen.
    settings: { ...onboarding.settings, uiLanguage: 'ko', theme: 'dark', showMenuBarIcon: false },
    ...seededIntakeProfile({ connectorPath: writeConnectorWrapper(userDataDir), baseFolder })
  }
  writeFileSync(path.join(userDataDir, 'orca-data.json'), `${JSON.stringify(profile, null, 2)}\n`)

  // Why: run from an Orca terminal, the shell carries that app's ELECTRON_RENDERER_URL and
  // ORCA_* handles, which would load its dev server's renderer and tie this app to that instance.
  const inheritedEnv = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !key.startsWith('ELECTRON_') && !key.startsWith('ORCA_') && key !== 'NODE_ENV_ELECTRON_VITE'
    )
  )
  const isolation = createElectronHomeIsolation({
    inheritedEnv,
    launchEnv: { NODE_ENV: 'development', ORCA_E2E_HEADLESS: '1' },
    extraEnv: {
      FAKE_PORTAL_CONNECTOR_SCENARIO: JSON.stringify(scenario),
      FAKE_PORTAL_CONNECTOR_LOG: callLog
    },
    userDataDir,
    codexRealHomeEnabled: false
  })
  const mainPath = path.join(process.cwd(), 'out', 'main', 'index.js')
  const app = await electron.launch({
    args: getOrcaElectronLaunchArgs(mainPath, false),
    env: isolation.env
  })
  const dispose = async (): Promise<void> => {
    await closeElectronAppForE2E(app)
    await cleanupE2EDaemons(userDataDir)
    if (existsSync(userDataDir)) {
      rmSync(userDataDir, { recursive: true, force: true })
    }
  }
  try {
    assertElectronResolvedIsolatedHome(
      await app.evaluate(({ app: electronApp }) => electronApp.getPath('home')),
      isolation
    )
    const page = await app.firstWindow({ timeout: 120_000 })
    await page.waitForLoadState('domcontentloaded')
    await page.waitForFunction(() => Boolean(window.__store), null, { timeout: 30_000 })
    await page.setViewportSize({ width: 1440, height: 900 })
    return {
      app,
      page,
      userDataDir,
      setScenario: async (next) => {
        // Why: the connector inherits main's env at spawn, so the next run reads the new answers.
        await app.evaluate((_electron, json) => {
          process.env.FAKE_PORTAL_CONNECTOR_SCENARIO = json
        }, JSON.stringify(next))
      },
      connectorCalls: () =>
        existsSync(callLog) ? readFileSync(callLog, 'utf8').split('\n').filter(Boolean) : [],
      close: dispose
    }
  } catch (error) {
    await dispose()
    throw error
  }
}
