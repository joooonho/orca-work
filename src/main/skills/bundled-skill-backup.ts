import { copyFile, cp, mkdir, rename, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { BundledSkillBackup } from '../../shared/bundled-skill-install'

export const BUNDLED_SKILL_BACKUP_DIRECTORY = 'skill-backups'

function hasErrorCode(error: unknown, code: string): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === code)
}

// Why: user data and agent homes can sit on different volumes; rename alone
// would fail there, and a backup that silently copies nothing loses user work.
export async function movePath(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true })
  try {
    await rename(from, to)
  } catch (error) {
    if (!hasErrorCode(error, 'EXDEV')) {
      throw error
    }
    await cp(from, to, { recursive: true, verbatimSymlinks: true, errorOnExist: true })
    await rm(from, { recursive: true, force: true })
  }
}

function backupStamp(now: Date): string {
  return now.toISOString().replace(/[:.]/g, '-')
}

export type BundledSkillBackupSession = {
  // Why: backups stay outside every scanned skills root so neither the app nor
  // an agent mistakes a replaced copy for a live skill.
  moveAside: (path: string) => Promise<BundledSkillBackup>
  copyAside: (path: string) => Promise<BundledSkillBackup>
  root: () => string | null
}

export function createBundledSkillBackupSession(args: {
  userDataDir: string
  homeDir: string
  now: Date
}): BundledSkillBackupSession {
  let rootPath: string | null = null

  async function ensureRoot(): Promise<string> {
    if (rootPath) {
      return rootPath
    }
    const parent = join(args.userDataDir, BUNDLED_SKILL_BACKUP_DIRECTORY)
    await mkdir(parent, { recursive: true })
    const stamp = backupStamp(args.now)
    for (let attempt = 0; ; attempt += 1) {
      const candidate = join(parent, attempt === 0 ? stamp : `${stamp}-${attempt}`)
      try {
        await mkdir(candidate)
        rootPath = candidate
        return candidate
      } catch (error) {
        if (!hasErrorCode(error, 'EEXIST')) {
          throw error
        }
      }
    }
  }

  function backupTarget(root: string, originalPath: string): string {
    const homeRelative = relative(args.homeDir, originalPath)
    const insideHome =
      homeRelative !== '' && !isAbsolute(homeRelative) && !homeRelative.startsWith(`..${sep}`)
    return insideHome
      ? join(root, homeRelative)
      : join(root, 'outside-home', originalPath.replace(/[:\\/]+/g, '_'))
  }

  return {
    async moveAside(path) {
      const backupPath = backupTarget(await ensureRoot(), path)
      await movePath(path, backupPath)
      return { originalPath: path, backupPath }
    },
    async copyAside(path) {
      const backupPath = backupTarget(await ensureRoot(), path)
      await mkdir(dirname(backupPath), { recursive: true })
      await copyFile(path, backupPath)
      return { originalPath: path, backupPath }
    },
    root: () => rootPath
  }
}
