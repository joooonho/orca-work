import { app, ipcMain } from 'electron'
import type { Store } from '../persistence'
import {
  SkillDiscoveryTargetSchema,
  type SkillDiscoveryResult,
  type SkillDiscoveryTarget
} from '../../shared/skills'
import type { SkillFreshnessInventory } from '../../shared/skill-freshness'
import { inventorySkillFreshness } from '../skills/skill-freshness-inventory'
import {
  BundledSkillInstallRequestSchema,
  type BundledSkillAutoUpdateNotice,
  type BundledSkillInstallResult
} from '../../shared/bundled-skill-install'
import {
  bundledSkillInstallOptions,
  installBundledSkillsForRequest,
  startBundledSkillAutoUpdate,
  takeBundledSkillAutoUpdateNotice
} from '../skills/bundled-skill-install-service'
import {
  discoverSkillsOnTarget,
  resolveSkillDiscoveryTarget
} from '../skills/skill-discovery-target'

export function registerSkillsHandlers(store: Store): void {
  void startBundledSkillAutoUpdate()

  ipcMain.handle(
    'skills:discover',
    async (_event, target?: SkillDiscoveryTarget): Promise<SkillDiscoveryResult> => {
      const parsedTarget = target ? SkillDiscoveryTargetSchema.parse(target) : undefined
      return discoverSkillsOnTarget(resolveSkillDiscoveryTarget(parsedTarget), store.getRepos())
    }
  )

  ipcMain.handle('skills:freshnessInventory', async (): Promise<SkillFreshnessInventory> => {
    // Why: the installer targets this machine's global homes. WSL and SSH
    // inventories stay out until their installer rail has an equivalent proof.
    await startBundledSkillAutoUpdate()
    const { bundleRoot, userDataDir } = bundledSkillInstallOptions()
    return inventorySkillFreshness({
      currentAppVersion: app.getVersion(),
      repos: store.getRepos(),
      bundleRoot,
      userDataDir
    })
  })

  ipcMain.handle(
    'skills:installBundled',
    async (_event, request: unknown): Promise<BundledSkillInstallResult> =>
      installBundledSkillsForRequest(BundledSkillInstallRequestSchema.parse(request ?? {}))
  )

  ipcMain.handle(
    'skills:takeBundledAutoUpdateNotice',
    (): Promise<BundledSkillAutoUpdateNotice | null> => takeBundledSkillAutoUpdateNotice()
  )
}
