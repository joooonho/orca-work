import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installBundledSkills } from './bundled-skill-installer'
import { isOrcaSkillLockEntry, skillLockFilePath } from './bundled-skill-lock-file'

let root: string
let home: string
let userData: string
let bundle: string

const lock = {
  version: 3,
  skills: {
    orchestration: {
      source: 'stablyai/orca',
      sourceType: 'github',
      sourceUrl: 'https://github.com/stablyai/orca.git',
      skillPath: 'skills/orchestration/SKILL.md',
      skillFolderHash: 'f'.repeat(40),
      installedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    },
    'find-skills': {
      source: 'vercel-labs/skills',
      sourceType: 'github',
      sourceUrl: 'https://github.com/vercel-labs/skills.git',
      skillPath: 'skills/find-skills/SKILL.md',
      skillFolderHash: 'e'.repeat(40),
      installedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z'
    }
  },
  lastSelectedAgents: ['claude-code', 'codex']
}

async function writeSkill(directory: string, body: string): Promise<void> {
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, 'SKILL.md'), `---\nname: test\n---\n${body}\n`)
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'orca-bundled-skill-lock-')))
  home = join(root, 'home')
  userData = join(root, 'user-data')
  bundle = join(root, 'bundle')
  await writeSkill(join(bundle, 'orca-cli'), 'fork orca-cli')
  await writeSkill(join(bundle, 'orchestration'), 'fork orchestration')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('skill lock edits', () => {
  it('recognizes upstream and fork sources in either lock field', () => {
    expect(isOrcaSkillLockEntry({ source: 'stablyai/orca' })).toBe(true)
    expect(isOrcaSkillLockEntry({ source: 'StablyAI/Orca' })).toBe(true)
    expect(isOrcaSkillLockEntry({ sourceUrl: 'https://github.com/joooonho/orca-work.git' })).toBe(
      true
    )
    expect(isOrcaSkillLockEntry({ sourceUrl: 'git@github.com:stablyai/orca.git' })).toBe(true)
    expect(isOrcaSkillLockEntry({ source: 'stablyai/orca-extras' })).toBe(false)
    expect(isOrcaSkillLockEntry({ source: 'vercel-labs/skills' })).toBe(false)
    expect(isOrcaSkillLockEntry(null)).toBe(false)
  })

  it('follows the skills CLI to XDG_STATE_HOME when it is set', () => {
    expect(skillLockFilePath('/home/me', {})).toBe(join('/home/me', '.agents', '.skill-lock.json'))
    expect(skillLockFilePath('/home/me', { XDG_STATE_HOME: '/state' })).toBe(
      join('/state', 'skills', '.skill-lock.json')
    )
  })

  it('removes only installed Orca entries and keeps every other field', async () => {
    const lockPath = join(home, '.agents', '.skill-lock.json')
    await mkdir(join(home, '.agents'), { recursive: true })
    const original = `${JSON.stringify(lock, null, 2)}\n`
    await writeFile(lockPath, original)

    const result = await installBundledSkills(['orca-cli', 'orchestration'], {
      bundleRoot: bundle,
      userDataDir: userData,
      appVersion: '1.2.3',
      appCommit: null,
      homeDir: home,
      env: {},
      platform: 'darwin',
      now: () => new Date('2026-10-16T01:02:03.004Z')
    })

    const backupPath = join(result.backupRoot!, '.agents', '.skill-lock.json')
    expect(result.lockFile).toEqual({
      path: lockPath,
      removedEntries: ['orchestration'],
      backupPath,
      error: null
    })
    expect(await readFile(backupPath, 'utf8')).toBe(original)
    const edited = JSON.parse(await readFile(lockPath, 'utf8'))
    expect(Object.keys(edited.skills)).toEqual(['find-skills'])
    expect(edited.skills['find-skills']).toEqual(lock.skills['find-skills'])
    expect(edited.version).toBe(3)
    expect(edited.lastSelectedAgents).toEqual(lock.lastSelectedAgents)

    const second = await installBundledSkills(['orca-cli', 'orchestration'], {
      bundleRoot: bundle,
      userDataDir: userData,
      appVersion: '1.2.3',
      appCommit: null,
      homeDir: home,
      env: {}
    })
    expect(second.lockFile).toBeNull()
  })

  it('leaves an unparseable lock untouched and says so', async () => {
    const lockPath = join(home, '.agents', '.skill-lock.json')
    await mkdir(join(home, '.agents'), { recursive: true })
    await writeFile(lockPath, '{ not json')

    const result = await installBundledSkills(['orchestration'], {
      bundleRoot: bundle,
      userDataDir: userData,
      appVersion: '1.2.3',
      appCommit: null,
      homeDir: home,
      env: {}
    })

    expect(result.lockFile).toMatchObject({ error: 'skill-lock-unreadable', removedEntries: [] })
    expect(await readFile(lockPath, 'utf8')).toBe('{ not json')
  })
})
