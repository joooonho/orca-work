import { lstat, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import type { BundledSkillAutoUpdateNotice } from '../../shared/bundled-skill-install'
import {
  readBundledSkillInstallRecord,
  type BundledSkillInstallRecordEntry
} from './bundled-skill-install-record'
import { installBundledSkills, type InstallBundledSkillsOptions } from './bundled-skill-installer'
import { listBundledSkillNames } from './bundled-skills-root'
import { observeSkillPackage } from './skill-package-identity'

async function isRealDirectoryWithDigest(path: string, digest: string): Promise<boolean> {
  const entry = await lstat(path).catch(() => null)
  if (!entry?.isDirectory()) {
    return false
  }
  const observed = await observeSkillPackage(path).catch(() => null)
  return observed?.observedDigest === digest
}

async function stillLinksToCanonical(aliasPath: string, canonicalPath: string): Promise<boolean> {
  const entry = await lstat(aliasPath).catch(() => null)
  if (!entry?.isSymbolicLink()) {
    return false
  }
  const [aliasTarget, canonicalTarget] = await Promise.all([
    realpath(aliasPath).catch(() => null),
    realpath(canonicalPath).catch(() => null)
  ])
  return aliasTarget !== null && aliasTarget === canonicalTarget
}

// Why: any byte or link the user changed since the app wrote it is theirs now;
// silently replacing it would discard their edit, so only pristine installs qualify.
async function isUntouchedInstall(entry: BundledSkillInstallRecordEntry): Promise<boolean> {
  if (!(await isRealDirectoryWithDigest(entry.canonicalPath, entry.packageDigest))) {
    return false
  }
  for (const copyPath of entry.copyPaths) {
    if (!(await isRealDirectoryWithDigest(copyPath, entry.packageDigest))) {
      return false
    }
  }
  for (const aliasPath of entry.aliasPaths) {
    if (!(await stillLinksToCanonical(aliasPath, entry.canonicalPath))) {
      return false
    }
  }
  return true
}

export async function findAutoUpdatableBundledSkills(args: {
  bundleRoot: string
  userDataDir: string
}): Promise<string[]> {
  const bundled = new Set(await listBundledSkillNames(args.bundleRoot))
  const record = await readBundledSkillInstallRecord(args.userDataDir)
  const names: string[] = []
  for (const [name, entry] of Object.entries(record.skills)) {
    if (!bundled.has(name)) {
      continue
    }
    const bundle = await observeSkillPackage(join(args.bundleRoot, name)).catch(() => null)
    if (!bundle || bundle.observedDigest === entry.packageDigest) {
      continue
    }
    if (await isUntouchedInstall(entry)) {
      names.push(name)
    }
  }
  return names.sort((left, right) => left.localeCompare(right, 'en'))
}

export async function autoUpdateBundledSkills(
  options: InstallBundledSkillsOptions
): Promise<BundledSkillAutoUpdateNotice> {
  const names = await findAutoUpdatableBundledSkills({
    bundleRoot: options.bundleRoot,
    userDataDir: options.userDataDir
  })
  if (names.length === 0) {
    return { updated: [], failed: [] }
  }
  const result = await installBundledSkills(names, { ...options, placementScope: 'recorded' })
  return {
    updated: result.skills
      .filter((skill) => skill.status === 'installed')
      .map((skill) => skill.name),
    failed: result.skills
      .filter((skill) => skill.status === 'failed')
      .map((skill) => ({ name: skill.name, error: skill.error ?? 'install-failed' }))
  }
}
