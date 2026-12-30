import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installBundledSkills, type InstallBundledSkillsOptions } from './bundled-skill-installer'
import { bundledSkillInstallRecordPath } from './bundled-skill-install-record'
import { observeSkillPackage } from './skill-package-identity'

let root: string
let home: string
let userData: string
let bundle: string

async function writeSkill(directory: string, body: string): Promise<void> {
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, 'SKILL.md'), `---\nname: test\n---\n${body}\n`)
}

function options(
  overrides: Partial<InstallBundledSkillsOptions> = {}
): InstallBundledSkillsOptions {
  return {
    bundleRoot: bundle,
    userDataDir: userData,
    appVersion: '1.2.3',
    appCommit: 'a'.repeat(40),
    homeDir: home,
    env: {},
    platform: 'darwin',
    now: () => new Date('2026-10-16T01:02:03.004Z'),
    ...overrides
  }
}

async function digest(path: string): Promise<string> {
  return (await observeSkillPackage(path)).observedDigest
}

async function exists(path: string): Promise<boolean> {
  return lstat(path).then(
    () => true,
    () => false
  )
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'orca-bundled-skill-install-')))
  home = join(root, 'home')
  userData = join(root, 'user-data')
  bundle = join(root, 'bundle')
  await writeSkill(join(bundle, 'orca-cli'), 'fork orca-cli')
  await writeSkill(join(bundle, 'orchestration'), 'fork orchestration')
  await mkdir(join(home, '.claude'), { recursive: true })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('installBundledSkills', () => {
  it('copies a canonical folder and links only agent homes that exist', async () => {
    const result = await installBundledSkills(['orca-cli'], options())

    const canonical = join(home, '.agents', 'skills', 'orca-cli')
    const alias = join(home, '.claude', 'skills', 'orca-cli')
    expect((await lstat(canonical)).isDirectory()).toBe(true)
    expect((await lstat(alias)).isSymbolicLink()).toBe(true)
    expect(await realpath(alias)).toBe(canonical)
    expect(await digest(canonical)).toBe(await digest(join(bundle, 'orca-cli')))
    expect(await exists(join(home, '.codex'))).toBe(false)
    expect(await exists(join(home, '.cursor', 'skills'))).toBe(false)
    expect(await readdir(join(home, '.agents'))).toEqual(['skills'])
    expect(result).toEqual({
      skills: [
        expect.objectContaining({
          name: 'orca-cli',
          status: 'installed',
          canonicalPath: canonical,
          aliasPaths: [alias],
          copyPaths: [],
          backups: [],
          error: null
        })
      ],
      backupRoot: null,
      lockFile: null
    })
    const record = JSON.parse(await readFile(bundledSkillInstallRecordPath(userData), 'utf8'))
    expect(record.skills['orca-cli']).toEqual({
      packageDigest: await digest(join(bundle, 'orca-cli')),
      canonicalPath: canonical,
      aliasPaths: [alias],
      copyPaths: [],
      installedAt: '2026-10-16T01:02:03.004Z',
      appVersion: '1.2.3',
      appCommit: 'a'.repeat(40)
    })
  })

  it('moves hand-made copies into user data before replacing them with the bundle', async () => {
    await writeSkill(join(home, '.claude', 'skills', 'orca-cli'), 'hand copied')
    await writeSkill(join(home, '.agents', 'skills', 'orchestration'), 'upstream signpost')
    await writeSkill(join(home, '.agents', 'skills', 'find-skills'), 'unrelated')

    const result = await installBundledSkills(['orca-cli', 'orchestration'], options())

    const backupRoot = join(userData, 'skill-backups', '2026-10-16T01-02-03-004Z')
    expect(result.backupRoot).toBe(backupRoot)
    expect(
      await readFile(join(backupRoot, '.claude', 'skills', 'orca-cli', 'SKILL.md'), 'utf8')
    ).toContain('hand copied')
    expect(
      await readFile(join(backupRoot, '.agents', 'skills', 'orchestration', 'SKILL.md'), 'utf8')
    ).toContain('upstream signpost')
    expect(result.skills.map((skill) => skill.backups)).toEqual([
      [
        {
          originalPath: join(home, '.claude', 'skills', 'orca-cli'),
          backupPath: join(backupRoot, '.claude', 'skills', 'orca-cli')
        }
      ],
      [
        {
          originalPath: join(home, '.agents', 'skills', 'orchestration'),
          backupPath: join(backupRoot, '.agents', 'skills', 'orchestration')
        }
      ]
    ])
    expect((await lstat(join(home, '.claude', 'skills', 'orca-cli'))).isSymbolicLink()).toBe(true)
    expect(
      await readFile(join(home, '.agents', 'skills', 'orchestration', 'SKILL.md'), 'utf8')
    ).toContain('fork orchestration')
    expect(
      await readFile(join(home, '.agents', 'skills', 'find-skills', 'SKILL.md'), 'utf8')
    ).toContain('unrelated')
  })

  it('backs up a link that points somewhere else before relinking it', async () => {
    const elsewhere = join(root, 'elsewhere', 'orca-cli')
    await writeSkill(elsewhere, 'elsewhere')
    await mkdir(join(home, '.claude', 'skills'), { recursive: true })
    await symlink(elsewhere, join(home, '.claude', 'skills', 'orca-cli'))

    const result = await installBundledSkills(['orca-cli'], options())

    const backupLink = join(result.backupRoot!, '.claude', 'skills', 'orca-cli')
    expect((await lstat(backupLink)).isSymbolicLink()).toBe(true)
    expect(await realpath(backupLink)).toBe(elsewhere)
    expect(await realpath(join(home, '.claude', 'skills', 'orca-cli'))).toBe(
      join(home, '.agents', 'skills', 'orca-cli')
    )
  })

  it('changes nothing when the same install runs twice', async () => {
    await installBundledSkills(['orca-cli', 'orchestration'], options())
    const recordPath = bundledSkillInstallRecordPath(userData)
    const recordBefore = await readFile(recordPath, 'utf8')
    const canonicalBefore = await stat(join(home, '.agents', 'skills', 'orca-cli'))

    const second = await installBundledSkills(
      ['orca-cli', 'orchestration'],
      options({ now: () => new Date('2026-10-17T00:00:00.000Z'), appVersion: '9.9.9' })
    )

    expect(second.skills.map((skill) => skill.status)).toEqual(['unchanged', 'unchanged'])
    expect(second.backupRoot).toBeNull()
    expect(await readFile(recordPath, 'utf8')).toBe(recordBefore)
    expect((await stat(join(home, '.agents', 'skills', 'orca-cli'))).ino).toBe(canonicalBefore.ino)
    expect(await exists(join(userData, 'skill-backups'))).toBe(false)
  })

  it('refuses names the bundle does not own without touching their folders', async () => {
    await writeSkill(join(home, '.agents', 'skills', 'find-skills'), 'unrelated')

    const result = await installBundledSkills(['find-skills', '../escape'], options())

    expect(result.skills.map((skill) => [skill.name, skill.status, skill.error])).toEqual([
      ['find-skills', 'failed', 'not-bundled'],
      ['../escape', 'failed', 'not-bundled']
    ])
    expect(
      await readFile(join(home, '.agents', 'skills', 'find-skills', 'SKILL.md'), 'utf8')
    ).toContain('unrelated')
    expect(await exists(bundledSkillInstallRecordPath(userData))).toBe(false)
  })

  it('falls back to a recorded copy on Windows when links are refused', async () => {
    const refuseLinks = async (): Promise<void> => {
      throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' })
    }
    const first = await installBundledSkills(
      ['orca-cli'],
      options({ platform: 'win32', createLink: refuseLinks })
    )
    const alias = join(home, '.claude', 'skills', 'orca-cli')
    expect(first.skills[0]).toMatchObject({
      status: 'installed',
      aliasPaths: [],
      copyPaths: [alias]
    })
    expect((await lstat(alias)).isDirectory()).toBe(true)
    expect(await digest(alias)).toBe(await digest(join(bundle, 'orca-cli')))

    const second = await installBundledSkills(
      ['orca-cli'],
      options({ platform: 'win32', createLink: refuseLinks })
    )
    expect(second.skills[0]).toMatchObject({ status: 'unchanged', copyPaths: [alias] })
    expect(second.backupRoot).toBeNull()
  })

  it('reports a link failure off Windows while keeping the canonical copy recorded', async () => {
    const result = await installBundledSkills(
      ['orca-cli'],
      options({
        createLink: async () => {
          throw new Error('EACCES: permission denied')
        }
      })
    )

    expect(result.skills[0]).toMatchObject({ status: 'failed', aliasPaths: [], copyPaths: [] })
    expect(result.skills[0].error).toContain('EACCES')
    expect(await exists(join(home, '.claude', 'skills', 'orca-cli'))).toBe(false)
    const record = JSON.parse(await readFile(bundledSkillInstallRecordPath(userData), 'utf8'))
    expect(record.skills['orca-cli'].aliasPaths).toEqual([])
  })

  it('refreshes only recorded placements when scoped to them', async () => {
    await installBundledSkills(['orca-cli'], options())
    await mkdir(join(home, '.cursor'), { recursive: true })
    await writeSkill(join(bundle, 'orca-cli'), 'fork orca-cli v2')

    const result = await installBundledSkills(['orca-cli'], options({ placementScope: 'recorded' }))

    expect(result.skills[0]).toMatchObject({
      status: 'installed',
      aliasPaths: [join(home, '.claude', 'skills', 'orca-cli')]
    })
    expect(await exists(join(home, '.cursor', 'skills'))).toBe(false)
    expect(
      await readFile(join(home, '.agents', 'skills', 'orca-cli', 'SKILL.md'), 'utf8')
    ).toContain('v2')
  })
})
