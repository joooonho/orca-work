import { app } from 'electron'
import {
  DEFAULT_BUNDLED_SKILL_NAMES,
  type BundledSkillAutoUpdateNotice,
  type BundledSkillInstallRequest,
  type BundledSkillInstallResult
} from '../../shared/bundled-skill-install'
import { autoUpdateBundledSkills } from './bundled-skill-auto-update'
import { installBundledSkills, type InstallBundledSkillsOptions } from './bundled-skill-installer'
import { listBundledSkillNames, resolveBundledSkillsRoot } from './bundled-skills-root'

export function bundledSkillInstallOptions(): InstallBundledSkillsOptions {
  return {
    bundleRoot: resolveBundledSkillsRoot(),
    userDataDir: app.getPath('userData'),
    appVersion: app.getVersion(),
    appCommit: typeof ORCA_BUILD_COMMIT !== 'undefined' ? ORCA_BUILD_COMMIT : null
  }
}

export async function resolveBundledSkillInstallNames(
  request: BundledSkillInstallRequest,
  bundleRoot: string
): Promise<string[]> {
  if (request.all) {
    return listBundledSkillNames(bundleRoot)
  }
  return request.names?.length ? [...request.names] : [...DEFAULT_BUNDLED_SKILL_NAMES]
}

// Why: the settings button, onboarding, and `orca skills install` share this one
// entry so every surface copies the same bytes with the same backup rules.
export async function installBundledSkillsForRequest(
  request: BundledSkillInstallRequest
): Promise<BundledSkillInstallResult> {
  const options = bundledSkillInstallOptions()
  return installBundledSkills(
    await resolveBundledSkillInstallNames(request, options.bundleRoot),
    options
  )
}

let startupAutoUpdate: Promise<BundledSkillAutoUpdateNotice> | null = null
let pendingAutoUpdateNotice: BundledSkillAutoUpdateNotice | null = null

// Why: runs once per launch so a fork rebuild refreshes untouched installs before
// the first freshness scan, instead of showing them outdated and asking.
export function startBundledSkillAutoUpdate(): Promise<BundledSkillAutoUpdateNotice> {
  startupAutoUpdate ??= autoUpdateBundledSkills(bundledSkillInstallOptions())
    .catch(
      (error: unknown): BundledSkillAutoUpdateNotice => ({
        updated: [],
        failed: [{ name: '*', error: error instanceof Error ? error.message : String(error) }]
      })
    )
    .then((notice) => {
      if (notice.updated.length > 0 || notice.failed.length > 0) {
        pendingAutoUpdateNotice = notice
      }
      return notice
    })
  return startupAutoUpdate
}

// Why: the renderer can reload within one launch; handing the notice out once
// keeps a single auto-update from toasting again on every reload.
export async function takeBundledSkillAutoUpdateNotice(): Promise<BundledSkillAutoUpdateNotice | null> {
  await startBundledSkillAutoUpdate()
  const notice = pendingAutoUpdateNotice
  pendingAutoUpdateNotice = null
  return notice
}
