import { describe, expect, it, vi } from 'vitest'
import type { CliInstallStatus } from '../../../../shared/cli-install-types'
import type {
  ComputerUsePermissionSetupResult,
  ComputerUsePermissionStatusResult
} from '../../../../shared/computer-use-permissions-types'
import type { BundledSkillInstallResult } from '../../../../shared/bundled-skill-install'
import {
  COMPUTER_USE_SKILL_NAME,
  ORCA_CLI_SKILL_NAME,
  ORCA_LINEAR_SKILL_NAME,
  ORCHESTRATION_SKILL_NAME
} from '@/lib/agent-feature-install-commands'
import { BROWSER_USE_ENABLED_STORAGE_KEY } from '@/lib/browser-use-setup-state'
import {
  ORCHESTRATION_ENABLED_STORAGE_KEY,
  ORCHESTRATION_SETUP_DISMISSED_STORAGE_KEY
} from '@/lib/orchestration-setup-state'
import {
  DEFAULT_ONBOARDING_FEATURE_SETUP_SELECTION,
  onboardingFeatureSetupRunTelemetry,
  onboardingFeatureSetupSkillNames,
  onboardingFeatureSetupTelemetryFeature,
  onboardingFeatureSetupTelemetrySelection,
  runOnboardingFeatureSetup,
  type OnboardingFeatureSetupDeps,
  type OnboardingFeatureSetupSelection
} from './onboarding-feature-setup'

const ALL_SKILL_NAMES = [
  ORCA_CLI_SKILL_NAME,
  COMPUTER_USE_SKILL_NAME,
  ORCHESTRATION_SKILL_NAME,
  ORCA_LINEAR_SKILL_NAME
]

function installResult(names: readonly string[]): BundledSkillInstallResult {
  return {
    skills: names.map((name) => ({
      name,
      status: 'installed',
      packageDigest: 'a'.repeat(64),
      canonicalPath: `/home/me/.agents/skills/${name}`,
      aliasPaths: [`/home/me/.claude/skills/${name}`],
      copyPaths: [],
      backups: [],
      error: null
    })),
    backupRoot: null,
    lockFile: null
  }
}

const INSTALLED_CLI_STATUS: CliInstallStatus = {
  platform: 'darwin',
  commandName: 'orca',
  commandPath: '/usr/local/bin/orca',
  pathDirectory: '/usr/local/bin',
  pathConfigured: true,
  launcherPath: '/Applications/Orca.app/Contents/MacOS/Orca',
  installMethod: 'symlink',
  supported: true,
  state: 'installed',
  currentTarget: '/Applications/Orca.app/Contents/MacOS/Orca',
  unsupportedReason: null,
  detail: null
}

const GRANTED_COMPUTER_USE_STATUS: ComputerUsePermissionStatusResult = {
  platform: 'darwin',
  helperAppPath: '/Applications/Orca Computer Use.app',
  helperUnavailableReason: null,
  permissions: [
    { id: 'accessibility', status: 'granted' },
    { id: 'screenshots', status: 'granted' }
  ]
}

const OPENED_COMPUTER_USE_SETUP: ComputerUsePermissionSetupResult = {
  platform: 'darwin',
  helperAppPath: '/Applications/Orca.app',
  openedSettings: true,
  launchedHelper: true
}

function createDeps(
  overrides: Partial<OnboardingFeatureSetupDeps> = {}
): OnboardingFeatureSetupDeps & {
  storage: Map<string, string>
  installs: string[][]
} {
  const storage = new Map<string, string>()
  const installs: string[][] = []
  return {
    storage,
    installs,
    getCliStatus: vi.fn(async () => INSTALLED_CLI_STATUS),
    showCliRegistrationPrompt: vi.fn(async () => undefined),
    installCli: vi.fn(async () => INSTALLED_CLI_STATUS),
    installBundledSkills: vi.fn(async (names: readonly string[]) => {
      installs.push([...names])
      return installResult(names)
    }),
    getComputerUsePermissionStatus: vi.fn(async () => GRANTED_COMPUTER_USE_STATUS),
    openComputerUsePermissionSetup: vi.fn(async () => OPENED_COMPUTER_USE_SETUP),
    setStorageItem: vi.fn((key: string, value: string) => {
      storage.set(key, value)
    }),
    removeStorageItem: vi.fn((key: string) => {
      storage.delete(key)
    }),
    notifyOrchestrationStateChanged: vi.fn(),
    ...overrides
  }
}

describe('onboarding feature setup runner', () => {
  it('defaults every setup item on so first-launch setup is ready to run', () => {
    expect(DEFAULT_ONBOARDING_FEATURE_SETUP_SELECTION).toEqual({
      browserUse: true,
      computerUse: true,
      orchestration: true,
      linearTickets: false
    })
  })

  it('maps selected onboarding feature setup items to bundled skill names', () => {
    expect(
      onboardingFeatureSetupSkillNames({
        browserUse: true,
        computerUse: true,
        orchestration: true,
        linearTickets: true
      })
    ).toEqual(ALL_SKILL_NAMES)
  })

  it('builds privacy-safe telemetry payloads for selected feature setup items', () => {
    const selection: OnboardingFeatureSetupSelection = {
      browserUse: true,
      computerUse: false,
      orchestration: true,
      linearTickets: true
    }

    expect(onboardingFeatureSetupTelemetryFeature('browserUse')).toBe('browser_use')
    expect(onboardingFeatureSetupTelemetrySelection(selection)).toEqual({
      browser_use: true,
      computer_use: false,
      linear_tickets: true,
      orchestration: true,
      selected_count: 2
    })
    expect(
      onboardingFeatureSetupRunTelemetry(selection, {
        selectedIds: ['browserUse', 'orchestration', 'linearTickets'],
        cliTouched: true,
        skillNames: [ORCHESTRATION_SKILL_NAME],
        skillInstall: {
          ...installResult([ORCHESTRATION_SKILL_NAME]),
          lockFile: { path: '/lock', removedEntries: [], backupPath: null, error: 'EACCES' }
        },
        computerUsePermissionsOpened: false,
        warnings: [{ featureId: 'skills', message: 'EACCES' }]
      })
    ).toEqual({
      browser_use: true,
      computer_use: false,
      linear_tickets: true,
      orchestration: true,
      selected_count: 2,
      cli_touched: true,
      skill_commands_copied: false,
      skill_install_command_prepared: true,
      computer_use_permissions_opened: false,
      warning_count: 1
    })
  })

  it('runs selected feature setup through injected deps only', async () => {
    const deps = createDeps({
      getComputerUsePermissionStatus: vi.fn(
        async (): Promise<ComputerUsePermissionStatusResult> => ({
          platform: 'darwin',
          helperAppPath: '/Applications/Orca Computer Use.app',
          helperUnavailableReason: null,
          permissions: [
            { id: 'accessibility', status: 'not-granted' },
            { id: 'screenshots', status: 'granted' }
          ]
        })
      )
    })

    const result = await runOnboardingFeatureSetup(
      { browserUse: true, computerUse: true, orchestration: true, linearTickets: true },
      deps
    )

    expect(result).toEqual({
      selectedIds: ['browserUse', 'computerUse', 'orchestration', 'linearTickets'],
      cliTouched: false,
      skillNames: ALL_SKILL_NAMES,
      skillInstall: installResult(ALL_SKILL_NAMES),
      computerUsePermissionsOpened: true,
      warnings: []
    })
    expect(deps.getCliStatus).toHaveBeenCalledTimes(1)
    expect(deps.showCliRegistrationPrompt).not.toHaveBeenCalled()
    expect(deps.installCli).not.toHaveBeenCalled()
    expect(deps.getComputerUsePermissionStatus).toHaveBeenCalledTimes(1)
    expect(deps.openComputerUsePermissionSetup).toHaveBeenCalledTimes(1)
    expect(deps.storage.get(BROWSER_USE_ENABLED_STORAGE_KEY)).toBe('1')
    expect(deps.storage.get(ORCHESTRATION_ENABLED_STORAGE_KEY)).toBe('1')
    expect(deps.removeStorageItem).toHaveBeenCalledWith(ORCHESTRATION_SETUP_DISMISSED_STORAGE_KEY)
    expect(deps.notifyOrchestrationStateChanged).toHaveBeenCalledTimes(1)
    expect(deps.installs).toEqual([ALL_SKILL_NAMES])
  })

  it('keeps invasive Browser Use and Computer Use setup untouched when only Orchestration is selected', async () => {
    const deps = createDeps()
    const selection: OnboardingFeatureSetupSelection = {
      browserUse: false,
      computerUse: false,
      orchestration: true,
      linearTickets: false
    }

    const result = await runOnboardingFeatureSetup(selection, deps)

    expect(result.selectedIds).toEqual(['orchestration'])
    expect(result.skillInstall).toEqual(installResult([ORCHESTRATION_SKILL_NAME]))
    expect(result.computerUsePermissionsOpened).toBe(false)
    expect(deps.getCliStatus).toHaveBeenCalledTimes(1)
    expect(deps.showCliRegistrationPrompt).not.toHaveBeenCalled()
    expect(deps.installCli).not.toHaveBeenCalled()
    expect(deps.getComputerUsePermissionStatus).not.toHaveBeenCalled()
    expect(deps.openComputerUsePermissionSetup).not.toHaveBeenCalled()
    expect(deps.storage.get(BROWSER_USE_ENABLED_STORAGE_KEY)).toBe('0')
    expect(deps.storage.get(ORCHESTRATION_ENABLED_STORAGE_KEY)).toBe('1')
    expect(deps.installs).toEqual([[ORCHESTRATION_SKILL_NAME]])
  })

  it('clears feature markers when no setup items are selected', async () => {
    const deps = createDeps()

    const result = await runOnboardingFeatureSetup(
      { browserUse: false, computerUse: false, orchestration: false, linearTickets: false },
      deps
    )

    expect(result).toEqual({
      selectedIds: [],
      cliTouched: false,
      skillNames: [],
      skillInstall: null,
      computerUsePermissionsOpened: false,
      warnings: []
    })
    expect(deps.storage.get(BROWSER_USE_ENABLED_STORAGE_KEY)).toBe('0')
    expect(deps.storage.get(ORCHESTRATION_ENABLED_STORAGE_KEY)).toBe('0')
    expect(deps.getCliStatus).not.toHaveBeenCalled()
    expect(deps.showCliRegistrationPrompt).not.toHaveBeenCalled()
    expect(deps.getComputerUsePermissionStatus).not.toHaveBeenCalled()
    expect(deps.installs).toEqual([])
  })

  it('warns when the bundled skills cannot be installed', async () => {
    const deps = createDeps({
      installBundledSkills: vi.fn(async () => {
        throw new Error('No handler registered')
      })
    })

    const result = await runOnboardingFeatureSetup(
      { browserUse: false, computerUse: false, orchestration: true, linearTickets: false },
      deps
    )

    expect(result.skillInstall).toBeNull()
    expect(result.warnings).toEqual([{ featureId: 'skills', message: 'No handler registered' }])
  })

  it('warns about each skill the installer refused', async () => {
    const deps = createDeps({
      installBundledSkills: vi.fn(async () => ({
        ...installResult([ORCHESTRATION_SKILL_NAME]),
        skills: [
          {
            ...installResult([ORCHESTRATION_SKILL_NAME]).skills[0],
            status: 'failed' as const,
            error: 'EACCES: permission denied'
          }
        ]
      }))
    })

    const result = await runOnboardingFeatureSetup(
      { browserUse: false, computerUse: false, orchestration: true, linearTickets: false },
      deps
    )

    expect(result.warnings).toEqual([
      { featureId: 'skills', message: 'orchestration: EACCES: permission denied' }
    ])
  })

  it('shows CLI registration context before installing a missing CLI during onboarding', async () => {
    const staleStatus: CliInstallStatus = {
      ...INSTALLED_CLI_STATUS,
      state: 'stale',
      currentTarget: '/tmp/other-orca',
      detail: '/usr/local/bin/orca points to a different launcher.'
    }
    const showCliRegistrationPrompt = vi.fn(async () => undefined)
    const installCli = vi.fn(async () => INSTALLED_CLI_STATUS)
    const deps = createDeps({
      getCliStatus: vi.fn(async () => staleStatus),
      showCliRegistrationPrompt,
      installCli
    })

    const result = await runOnboardingFeatureSetup(
      { browserUse: true, computerUse: false, orchestration: false, linearTickets: false },
      deps
    )

    expect(result.cliTouched).toBe(true)
    expect(showCliRegistrationPrompt).toHaveBeenCalledTimes(1)
    expect(installCli).toHaveBeenCalledTimes(1)
    expect(showCliRegistrationPrompt.mock.invocationCallOrder[0]).toBeLessThan(
      installCli.mock.invocationCallOrder[0]
    )
  })

  it('warns without changing PATH when the Windows registry read is unknown', async () => {
    const unknownStatus: CliInstallStatus = {
      ...INSTALLED_CLI_STATUS,
      platform: 'win32',
      pathConfigured: null,
      detail: 'Orca could not read the Windows user PATH registry value.'
    }
    const deps = createDeps({ getCliStatus: vi.fn(async () => unknownStatus) })

    const result = await runOnboardingFeatureSetup(
      { browserUse: true, computerUse: false, orchestration: false, linearTickets: false },
      deps
    )

    expect(result.cliTouched).toBe(false)
    expect(result.warnings).toContainEqual({ featureId: 'cli', message: unknownStatus.detail })
    expect(deps.showCliRegistrationPrompt).not.toHaveBeenCalled()
    expect(deps.installCli).not.toHaveBeenCalled()
  })
})
