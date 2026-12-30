import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'

// Why: the record lives in app user data, never inside a skill folder, because
// any extra file there would change the package digest the app classifies by.
export const BUNDLED_SKILL_INSTALL_RECORD_FILE = 'bundled-skill-installs.json'

const sha256Schema = z.string().regex(/^[a-f0-9]{64}$/)
const recordEntrySchema = z
  .object({
    packageDigest: sha256Schema,
    canonicalPath: z.string().min(1),
    aliasPaths: z.array(z.string().min(1)),
    copyPaths: z.array(z.string().min(1)),
    installedAt: z.string().min(1),
    appVersion: z.string(),
    appCommit: z.string().nullable()
  })
  .strict()
const recordSchema = z
  .object({
    schemaVersion: z.literal(1),
    skills: z.record(z.string().min(1), recordEntrySchema)
  })
  .strict()

export type BundledSkillInstallRecordEntry = z.infer<typeof recordEntrySchema>
export type BundledSkillInstallRecord = z.infer<typeof recordSchema>

export function emptyBundledSkillInstallRecord(): BundledSkillInstallRecord {
  return { schemaVersion: 1, skills: {} }
}

export function bundledSkillInstallRecordPath(userDataDir: string): string {
  return join(userDataDir, BUNDLED_SKILL_INSTALL_RECORD_FILE)
}

// Why: a missing or corrupt record must degrade to "nothing installed by the app",
// which only disables auto-update; it must never block a manual install.
export async function readBundledSkillInstallRecord(
  userDataDir: string
): Promise<BundledSkillInstallRecord> {
  try {
    const text = await readFile(bundledSkillInstallRecordPath(userDataDir), 'utf8')
    const parsed = recordSchema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : emptyBundledSkillInstallRecord()
  } catch {
    return emptyBundledSkillInstallRecord()
  }
}

export async function writeBundledSkillInstallRecord(
  userDataDir: string,
  record: BundledSkillInstallRecord
): Promise<void> {
  const target = bundledSkillInstallRecordPath(userDataDir)
  await mkdir(userDataDir, { recursive: true })
  const temporary = `${target}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(record, null, 2)}\n`)
    await rename(temporary, target)
  } finally {
    await rm(temporary, { force: true })
  }
}

export function sameBundledSkillInstallRecordEntry(
  left: BundledSkillInstallRecordEntry | undefined,
  right: BundledSkillInstallRecordEntry
): boolean {
  if (!left) {
    return false
  }
  const { installedAt: _leftAt, appVersion: _leftVersion, appCommit: _leftCommit, ...a } = left
  const { installedAt: _rightAt, appVersion: _rightVersion, appCommit: _rightCommit, ...b } = right
  return isDeepStrictEqual(a, b)
}
