import { randomBytes } from 'node:crypto'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BundledSkillLockFileEdit } from '../../shared/bundled-skill-install'
import type { BundledSkillBackupSession } from './bundled-skill-backup'

// Why: `npx skills update` re-fetches every lock entry from its recorded source,
// so an Orca entry left behind would overwrite the app's copy with the source's.
const ORCA_SKILL_SOURCE_REPOSITORIES = new Set(['stablyai/orca', 'joooonho/orca-work'])

// Why: mirrors the skills CLI, which moves its lock under XDG_STATE_HOME when set.
export function skillLockFilePath(homeDir: string, env: NodeJS.ProcessEnv): string {
  const stateHome = env.XDG_STATE_HOME?.trim()
  return stateHome
    ? join(stateHome, 'skills', '.skill-lock.json')
    : join(homeDir, '.agents', '.skill-lock.json')
}

function repositorySlug(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) {
    return null
  }
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/^git@github\.com:/, '')
    .replace(/^(www\.)?github\.com\//, '')
    .replace(/\.git$/, '')
    .replace(/\/+$/, '')
  return /^[^/\s]+\/[^/\s]+$/.test(slug) ? slug : null
}

export function isOrcaSkillLockEntry(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') {
    return false
  }
  const record = entry as Record<string, unknown>
  return [record.source, record.sourceUrl].some((value) => {
    const slug = repositorySlug(value)
    return slug !== null && ORCA_SKILL_SOURCE_REPOSITORIES.has(slug)
  })
}

export async function removeOrcaSkillLockEntries(args: {
  lockPath: string
  names: readonly string[]
  backups: BundledSkillBackupSession
}): Promise<BundledSkillLockFileEdit | null> {
  let text: string
  try {
    text = await readFile(args.lockPath, 'utf8')
  } catch {
    return null
  }
  const edit: BundledSkillLockFileEdit = {
    path: args.lockPath,
    removedEntries: [],
    backupPath: null,
    error: null
  }
  let lock: unknown
  try {
    lock = JSON.parse(text)
  } catch {
    // Why: rewriting a lock we cannot parse would destroy unrelated vendors' entries.
    return { ...edit, error: 'skill-lock-unreadable' }
  }
  const skills =
    lock && typeof lock === 'object' ? (lock as { skills?: unknown }).skills : undefined
  if (!skills || typeof skills !== 'object' || Array.isArray(skills)) {
    return null
  }
  const entries = skills as Record<string, unknown>
  const removable = args.names.filter(
    (name) => Object.hasOwn(entries, name) && isOrcaSkillLockEntry(entries[name])
  )
  if (removable.length === 0) {
    return null
  }
  try {
    edit.backupPath = (await args.backups.copyAside(args.lockPath)).backupPath
    for (const name of removable) {
      delete entries[name]
    }
    const temporary = `${args.lockPath}.${randomBytes(6).toString('hex')}.tmp`
    try {
      await writeFile(temporary, `${JSON.stringify(lock, null, 2)}\n`)
      await rename(temporary, args.lockPath)
    } finally {
      await rm(temporary, { force: true })
    }
    edit.removedEntries = removable
    return edit
  } catch (error) {
    return { ...edit, error: error instanceof Error ? error.message : 'skill-lock-write-failed' }
  }
}
