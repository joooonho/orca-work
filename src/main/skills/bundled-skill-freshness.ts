import { realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { readBundledSkillInstallRecord } from './bundled-skill-install-record'
import { listBundledSkillNames } from './bundled-skills-root'
import { observeSkillPackage } from './skill-package-identity'

type RecordedBundledInstall = {
  packageDigest: string
  appVersion: string
  // Why: real paths, because the scan reports resolved placements and a home
  // under a linked directory (macOS /var → /private/var) would otherwise miss.
  placements: ReadonlySet<string>
}

export type BundledSkillFreshnessContext = {
  bundleDigests: ReadonlyMap<string, string>
  records: ReadonlyMap<string, RecordedBundledInstall>
}

export type BundledSkillJudgement = {
  status: 'current' | 'outdated'
  installedAppVersion: string | null
}

export async function loadBundledSkillFreshnessContext(args: {
  bundleRoot: string
  userDataDir: string | null
}): Promise<BundledSkillFreshnessContext> {
  const names = await listBundledSkillNames(args.bundleRoot)
  const digests = await Promise.all(
    names.map(async (name) => {
      const observed = await observeSkillPackage(join(args.bundleRoot, name)).catch(() => null)
      return observed ? ([name, observed.observedDigest] as const) : null
    })
  )
  const record = args.userDataDir
    ? await readBundledSkillInstallRecord(args.userDataDir)
    : { schemaVersion: 1 as const, skills: {} }
  const records = new Map<string, RecordedBundledInstall>()
  for (const [name, entry] of Object.entries(record.skills)) {
    const placements = await Promise.all(
      [entry.canonicalPath, ...entry.copyPaths].map((path) => realpath(path).catch(() => null))
    )
    records.set(name, {
      packageDigest: entry.packageDigest,
      appVersion: entry.appVersion,
      placements: new Set(placements.filter((path): path is string => path !== null))
    })
  }
  return {
    bundleDigests: new Map(digests.filter((entry) => entry !== null)),
    records
  }
}

// Why: the fork cuts no release tags, so an older fork copy is never in the
// snapshot registry. The app's own bundle and install record stand in for tags:
// bundle bytes are current, and bytes the app recorded installing are outdated.
export function judgeBundledSkillPlacement(
  context: BundledSkillFreshnessContext,
  name: string,
  observedDigest: string,
  resolvedPath: string | null
): BundledSkillJudgement | null {
  const bundleDigest = context.bundleDigests.get(name)
  if (!bundleDigest) {
    return null
  }
  if (observedDigest === bundleDigest) {
    return { status: 'current', installedAppVersion: null }
  }
  const recorded = context.records.get(name)
  if (
    recorded &&
    recorded.packageDigest === observedDigest &&
    resolvedPath !== null &&
    recorded.placements.has(resolvedPath)
  ) {
    return { status: 'outdated', installedAppVersion: recorded.appVersion || null }
  }
  return null
}
