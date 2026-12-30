import type { Stats } from 'node:fs'
import {
  chmod,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rm,
  symlink
} from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import type { BundledSkillBackup } from '../../shared/bundled-skill-install'
import type { BundledSkillBackupSession } from './bundled-skill-backup'
import { observeSkillPackage } from './skill-package-identity'

export type CreateSkillLink = (
  canonicalPath: string,
  aliasPath: string,
  platform: NodeJS.Platform
) => Promise<void>

// Why: junctions need no Developer Mode on Windows, and a relative POSIX link
// keeps working if the home directory is later moved or mounted elsewhere.
export const createSkillLink: CreateSkillLink = async (canonicalPath, aliasPath, platform) => {
  if (platform === 'win32') {
    await symlink(canonicalPath, aliasPath, 'junction')
    return
  }
  await symlink(relative(dirname(aliasPath), canonicalPath), aliasPath, 'dir')
}

async function lstatOrNull(path: string): Promise<Stats | null> {
  try {
    return await lstat(path)
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    throw error
  }
}

async function digestOrNull(path: string): Promise<string | null> {
  return observeSkillPackage(path)
    .then((observed) => observed.observedDigest)
    .catch(() => null)
}

// Why: a packaged app may ship read-only resources; copies must stay writable
// or the app would classify its own install as read-only and refuse updates.
async function makeWritable(path: string): Promise<void> {
  await chmod(path, 0o755)
  for (const entry of await readdir(path, { withFileTypes: true })) {
    const child = join(path, entry.name)
    await (entry.isDirectory() ? makeWritable(child) : chmod(child, 0o644))
  }
}

// Why: staging beside the destination keeps the final rename on one volume, so an
// interrupted copy never leaves a half-written folder where agents read skills.
async function stagePackageCopy(
  source: string,
  stagingParent: string
): Promise<{
  stagedPath: string
  cleanup: () => Promise<void>
}> {
  await mkdir(stagingParent, { recursive: true })
  const stagingRoot = await mkdtemp(join(stagingParent, '.orca-skill-staging-'))
  const stagedPath = join(stagingRoot, basename(source))
  try {
    await cp(source, stagedPath, { recursive: true, errorOnExist: true, force: false })
    await makeWritable(stagedPath)
  } catch (error) {
    await rm(stagingRoot, { recursive: true, force: true })
    throw error
  }
  return { stagedPath, cleanup: () => rm(stagingRoot, { recursive: true, force: true }) }
}

async function replaceWithStagedCopy(args: {
  source: string
  target: string
  stagingParent: string
  existing: Stats | null
  backups: BundledSkillBackupSession
}): Promise<BundledSkillBackup[]> {
  const staged = await stagePackageCopy(args.source, args.stagingParent)
  try {
    const moved = args.existing ? [await args.backups.moveAside(args.target)] : []
    await mkdir(dirname(args.target), { recursive: true })
    try {
      await rename(staged.stagedPath, args.target)
    } catch (error) {
      if (moved[0]) {
        await rename(moved[0].backupPath, args.target).catch(() => undefined)
      }
      throw error
    }
    return moved
  } finally {
    await staged.cleanup()
  }
}

export type SkillPlacementChange = {
  changed: boolean
  backups: BundledSkillBackup[]
}

export async function placeCanonicalSkillCopy(args: {
  source: string
  target: string
  packageDigest: string
  stagingParent: string
  backups: BundledSkillBackupSession
}): Promise<SkillPlacementChange> {
  const existing = await lstatOrNull(args.target)
  if (existing?.isDirectory() && (await digestOrNull(args.target)) === args.packageDigest) {
    return { changed: false, backups: [] }
  }
  return {
    changed: true,
    backups: await replaceWithStagedCopy({ ...args, existing })
  }
}

export type SkillAliasPlacement = SkillPlacementChange & {
  kind: 'alias' | 'copy'
}

async function linksTo(aliasPath: string, canonicalPath: string): Promise<boolean> {
  const [aliasTarget, canonicalTarget] = await Promise.all([
    realpath(aliasPath).catch(() => null),
    realpath(canonicalPath).catch(() => null)
  ])
  return aliasTarget !== null && aliasTarget === canonicalTarget
}

export async function placeSkillAlias(args: {
  source: string
  aliasPath: string
  canonicalPath: string
  packageDigest: string
  platform: NodeJS.Platform
  // Why: a previous Windows install may have fallen back to a copy; an identical
  // recorded copy is already converged and re-copying it would only pile up backups.
  recordedCopy: boolean
  createLink: CreateSkillLink
  backups: BundledSkillBackupSession
}): Promise<SkillAliasPlacement> {
  const existing = await lstatOrNull(args.aliasPath)
  if (existing?.isSymbolicLink() && (await linksTo(args.aliasPath, args.canonicalPath))) {
    return { kind: 'alias', changed: false, backups: [] }
  }
  if (
    args.recordedCopy &&
    existing?.isDirectory() &&
    (await digestOrNull(args.aliasPath)) === args.packageDigest
  ) {
    return { kind: 'copy', changed: false, backups: [] }
  }
  const backups = existing ? [await args.backups.moveAside(args.aliasPath)] : []
  await mkdir(dirname(args.aliasPath), { recursive: true })
  try {
    await args.createLink(args.canonicalPath, args.aliasPath, args.platform)
    return { kind: 'alias', changed: true, backups }
  } catch (error) {
    // Why: only Windows refuses links for ordinary users; elsewhere a link failure
    // means the folder is unwritable, and a copy would fail the same way.
    if (args.platform !== 'win32') {
      throw error
    }
  }
  await replaceWithStagedCopy({
    source: args.source,
    target: args.aliasPath,
    stagingParent: dirname(dirname(args.aliasPath)),
    existing: null,
    backups: args.backups
  })
  return { kind: 'copy', changed: true, backups }
}
