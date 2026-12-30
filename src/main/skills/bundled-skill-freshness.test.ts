import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SkillKnownSnapshot } from '../../shared/skill-freshness'
import {
  autoUpdateBundledSkills,
  findAutoUpdatableBundledSkills
} from './bundled-skill-auto-update'
import { installBundledSkills, type InstallBundledSkillsOptions } from './bundled-skill-installer'
import { inventorySkillFreshness } from './skill-freshness-inventory'
import { describeObservedSkillFile, skillPackageDigest } from './skill-package-identity'

const UPSTREAM = '---\nname: orca-cli\ndescription: Upstream release.\n---\n\n# Upstream\n'
const FORK_V1 = '---\nname: orca-cli\ndescription: Fork build one.\n---\n\n# Fork v1\n'
const FORK_V2 = '---\nname: orca-cli\ndescription: Fork build two.\n---\n\n# Fork v2\n'

let root: string
let home: string
let userData: string
let bundle: string
let resourceCount = 0

function snapshot(releaseRevision: number, markdown: string): SkillKnownSnapshot {
  const file = describeObservedSkillFile('SKILL.md', Buffer.from(markdown), false)
  return {
    releaseRevision,
    packageDigest: skillPackageDigest([file]),
    gitTreeSha: releaseRevision.toString(16).padStart(40, '0'),
    files: [file]
  }
}

// Why: mirrors a fork build — the registry holds tagged upstream releases plus
// only the current working tree, so the previous fork build is in neither.
async function buildResources(forkMarkdown: string): Promise<string> {
  resourceCount += 1
  const resourceRoot = join(root, `resources-${resourceCount}`)
  const skills = join(resourceRoot, 'skills')
  await mkdir(skills, { recursive: true })
  const released = snapshot(1, UPSTREAM)
  const current = snapshot(2, forkMarkdown)
  await writeFile(
    join(skills, 'current-manifest.json'),
    JSON.stringify({
      schemaVersion: 2,
      skills: [{ name: 'orca-cli', sourcePath: 'skills/orca-cli', ...current }]
    })
  )
  await writeFile(
    join(skills, 'snapshot-registry.json'),
    JSON.stringify({ schemaVersion: 1, skills: { 'orca-cli': [released, current] } })
  )
  await writeFile(
    join(skills, 'release-mapping.json'),
    JSON.stringify({
      schemaVersion: 1,
      releases: [{ appVersion: '1.0.0', skills: { 'orca-cli': 1 } }]
    })
  )
  await mkdir(join(bundle, 'orca-cli'), { recursive: true })
  await writeFile(join(bundle, 'orca-cli', 'SKILL.md'), forkMarkdown)
  return resourceRoot
}

function installOptions(): InstallBundledSkillsOptions {
  return {
    bundleRoot: bundle,
    userDataDir: userData,
    appVersion: '1.4.150-fork',
    appCommit: null,
    homeDir: home,
    env: {},
    platform: 'darwin'
  }
}

async function statuses(resourceRoot: string) {
  const inventory = await inventorySkillFreshness({
    currentAppVersion: '1.4.150-fork',
    homeDir: home,
    repos: [],
    resourceRoot,
    bundleRoot: bundle,
    userDataDir: userData
  })
  return {
    rows: inventory.installations.map((row) => [row.topology, row.status]),
    eligible: inventory.eligibleUpdateNames
  }
}

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'orca-bundled-skill-freshness-')))
  home = join(root, 'home')
  userData = join(root, 'user-data')
  bundle = join(root, 'bundle')
  await mkdir(join(home, '.claude'), { recursive: true })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('bundled skill freshness', () => {
  it('reports a fresh install of the bundle as current', async () => {
    const resources = await buildResources(FORK_V1)
    await installBundledSkills(['orca-cli'], installOptions())

    expect(await statuses(resources)).toEqual({
      rows: [['canonical-copy', 'current']],
      eligible: []
    })
  })

  it('marks an untouched app install outdated after the bundle changes and refreshes it', async () => {
    await buildResources(FORK_V1)
    await installBundledSkills(['orca-cli'], installOptions())
    const resources = await buildResources(FORK_V2)

    expect(await statuses(resources)).toEqual({
      rows: [['canonical-copy', 'outdated']],
      eligible: ['orca-cli']
    })
    expect(
      await findAutoUpdatableBundledSkills({ bundleRoot: bundle, userDataDir: userData })
    ).toEqual(['orca-cli'])

    expect(await autoUpdateBundledSkills(installOptions())).toEqual({
      updated: ['orca-cli'],
      failed: []
    })
    expect(await readFile(join(home, '.agents', 'skills', 'orca-cli', 'SKILL.md'), 'utf8')).toBe(
      FORK_V2
    )
    expect(await statuses(resources)).toEqual({
      rows: [['canonical-copy', 'current']],
      eligible: []
    })
  })

  it('leaves a copy the user edited alone until they install it themselves', async () => {
    await buildResources(FORK_V1)
    await installBundledSkills(['orca-cli'], installOptions())
    const canonicalSkill = join(home, '.agents', 'skills', 'orca-cli', 'SKILL.md')
    await writeFile(canonicalSkill, `${FORK_V1}\nMy own note.\n`)
    const resources = await buildResources(FORK_V2)

    expect(await statuses(resources)).toEqual({
      rows: [['canonical-copy', 'unrecognized']],
      eligible: []
    })
    expect(
      await findAutoUpdatableBundledSkills({ bundleRoot: bundle, userDataDir: userData })
    ).toEqual([])
    expect(await autoUpdateBundledSkills(installOptions())).toEqual({ updated: [], failed: [] })
    expect(await readFile(canonicalSkill, 'utf8')).toContain('My own note.')

    const manual = await installBundledSkills(['orca-cli'], installOptions())
    expect(manual.skills[0].status).toBe('installed')
    expect(
      await readFile(join(manual.skills[0].backups[0].backupPath, 'SKILL.md'), 'utf8')
    ).toContain('My own note.')
    expect(await readFile(canonicalSkill, 'utf8')).toBe(FORK_V2)
  })

  it('does not auto-update a link the user re-pointed', async () => {
    await buildResources(FORK_V1)
    await installBundledSkills(['orca-cli'], installOptions())
    const alias = join(home, '.claude', 'skills', 'orca-cli')
    const elsewhere = join(root, 'mine', 'orca-cli')
    await mkdir(elsewhere, { recursive: true })
    await writeFile(join(elsewhere, 'SKILL.md'), FORK_V1)
    await unlink(alias)
    await symlink(elsewhere, alias)
    await buildResources(FORK_V2)

    expect(
      await findAutoUpdatableBundledSkills({ bundleRoot: bundle, userDataDir: userData })
    ).toEqual([])
  })

  it('never auto-updates copies installed outside the app, but replaces them on request', async () => {
    const canonical = join(home, '.agents', 'skills', 'orca-cli')
    const handCopy = join(home, '.claude', 'skills', 'orca-cli')
    for (const directory of [canonical, handCopy]) {
      await mkdir(directory, { recursive: true })
      await writeFile(join(directory, 'SKILL.md'), FORK_V1)
    }
    const resources = await buildResources(FORK_V2)

    expect(await statuses(resources)).toEqual({
      rows: [
        ['canonical-copy', 'unrecognized'],
        ['independent-copy', 'unrecognized']
      ],
      eligible: []
    })
    expect(await autoUpdateBundledSkills(installOptions())).toEqual({ updated: [], failed: [] })
    expect(await readFile(join(canonical, 'SKILL.md'), 'utf8')).toBe(FORK_V1)

    const manual = await installBundledSkills(['orca-cli'], installOptions())
    expect(manual.skills[0].backups.map((backup) => backup.originalPath)).toEqual([
      canonical,
      handCopy
    ])
    expect(await statuses(resources)).toEqual({
      rows: [['canonical-copy', 'current']],
      eligible: []
    })
  })
})
