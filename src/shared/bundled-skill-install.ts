import { z } from 'zod'

// Why: names become path segments under every agent home, so they must stay
// inside the manifest grammar that cannot climb out of the skills directory.
export const BUNDLED_SKILL_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]*$/

// Why: matches "Set up CLI" so `orca skills install` with no names installs the same pair.
export const DEFAULT_BUNDLED_SKILL_NAMES: readonly string[] = ['orca-cli', 'orchestration']

export const BundledSkillInstallRequestSchema = z
  .object({
    names: z.array(z.string().regex(BUNDLED_SKILL_NAME_PATTERN)).max(64).optional(),
    all: z.boolean().optional()
  })
  .strict()

export type BundledSkillInstallRequest = z.infer<typeof BundledSkillInstallRequestSchema>

export type BundledSkillBackup = {
  originalPath: string
  backupPath: string
}

export type BundledSkillInstallStatus = 'installed' | 'unchanged' | 'failed'

export type BundledSkillInstallOutcome = {
  name: string
  status: BundledSkillInstallStatus
  packageDigest: string | null
  canonicalPath: string | null
  aliasPaths: string[]
  // Why: Windows falls back to copies when it refuses links; they are tracked
  // separately because only copies can drift from the canonical folder.
  copyPaths: string[]
  backups: BundledSkillBackup[]
  error: string | null
}

export type BundledSkillLockFileEdit = {
  path: string
  removedEntries: string[]
  backupPath: string | null
  error: string | null
}

export type BundledSkillInstallResult = {
  skills: BundledSkillInstallOutcome[]
  backupRoot: string | null
  lockFile: BundledSkillLockFileEdit | null
}

export type BundledSkillAutoUpdateNotice = {
  updated: string[]
  failed: { name: string; error: string }[]
}

export function bundledSkillInstallSucceeded(result: BundledSkillInstallResult): boolean {
  return result.skills.every((skill) => skill.status !== 'failed') && !result.lockFile?.error
}

// Why: the copy-to-terminal fallback must reach the same bundled installer as the
// button; an `npx skills` command would fetch a different repository's bytes.
export function buildBundledSkillInstallCliCommand(names: readonly string[]): string {
  const safeNames = names.filter((name) => BUNDLED_SKILL_NAME_PATTERN.test(name))
  return ['orca skills install', ...safeNames].join(' ')
}
