import { describe, expect, it } from 'vitest'
import {
  BundledSkillInstallRequestSchema,
  buildBundledSkillInstallCliCommand,
  bundledSkillInstallSucceeded,
  type BundledSkillInstallResult
} from './bundled-skill-install'

describe('bundled skill install contract', () => {
  it('builds the copy-to-terminal command for the CLI installer', () => {
    expect(buildBundledSkillInstallCliCommand(['orchestration'])).toBe(
      'orca skills install orchestration'
    )
    expect(buildBundledSkillInstallCliCommand(['orca-cli', '$(rm -rf ~)'])).toBe(
      'orca skills install orca-cli'
    )
  })

  it('rejects names that could climb out of a skills directory', () => {
    expect(BundledSkillInstallRequestSchema.safeParse({ names: ['orca-cli'] }).success).toBe(true)
    expect(BundledSkillInstallRequestSchema.safeParse({ names: ['../x'] }).success).toBe(false)
    expect(BundledSkillInstallRequestSchema.safeParse({ names: ['A'] }).success).toBe(false)
    expect(BundledSkillInstallRequestSchema.safeParse({ extra: true }).success).toBe(false)
  })

  it('treats a failed skill or an unwritable lock file as an unsuccessful install', () => {
    const ok: BundledSkillInstallResult = {
      skills: [
        {
          name: 'orca-cli',
          status: 'unchanged',
          packageDigest: null,
          canonicalPath: '/h/.agents/skills/orca-cli',
          aliasPaths: [],
          copyPaths: [],
          backups: [],
          error: null
        }
      ],
      backupRoot: null,
      lockFile: null
    }
    expect(bundledSkillInstallSucceeded(ok)).toBe(true)
    expect(
      bundledSkillInstallSucceeded({
        ...ok,
        lockFile: { path: '/l', removedEntries: [], backupPath: null, error: 'EACCES' }
      })
    ).toBe(false)
    expect(
      bundledSkillInstallSucceeded({
        ...ok,
        skills: [{ ...ok.skills[0], status: 'failed', error: 'not-bundled' }]
      })
    ).toBe(false)
  })
})
