import { homedir } from 'node:os'
import { stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type {
  BundledSkillInstallOutcome,
  BundledSkillInstallResult
} from '../../shared/bundled-skill-install'
import { BUNDLED_SKILL_NAME_PATTERN } from '../../shared/bundled-skill-install'
import { createBundledSkillBackupSession } from './bundled-skill-backup'
import {
  readBundledSkillInstallRecord,
  sameBundledSkillInstallRecordEntry,
  writeBundledSkillInstallRecord,
  type BundledSkillInstallRecord,
  type BundledSkillInstallRecordEntry
} from './bundled-skill-install-record'
import { removeOrcaSkillLockEntries, skillLockFilePath } from './bundled-skill-lock-file'
import {
  createSkillLink,
  placeCanonicalSkillCopy,
  placeSkillAlias,
  type CreateSkillLink
} from './bundled-skill-placement'
import { listBundledSkillNames } from './bundled-skills-root'
import { buildSkillDiscoverySources } from './skill-discovery-sources'
import { observeSkillPackage } from './skill-package-identity'

export type InstallBundledSkillsOptions = {
  bundleRoot: string
  userDataDir: string
  appVersion: string
  appCommit: string | null
  homeDir?: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  now?: () => Date
  createLink?: CreateSkillLink
  // Why: auto-update may only refresh placements the app itself made; a newly
  // appeared agent home could hold a user's own folder under the same name.
  placementScope?: 'agent-homes' | 'recorded'
}

export function canonicalBundledSkillPath(homeDir: string, name: string): string {
  return join(homeDir, '.agents', 'skills', name)
}

// Why: only homes whose agent is present get a link, so installing never invents
// config folders for agents this machine does not use.
async function presentAgentSkillRoots(homeDir: string): Promise<string[]> {
  const roots = buildSkillDiscoverySources({ homeDir, repos: [], includeCwd: false }).filter(
    (root) => root.sourceKind === 'home' && root.id !== 'home-agents'
  )
  const present = await Promise.all(
    roots.map(async (root) => {
      const agentRoot = await stat(dirname(root.path)).catch(() => null)
      return agentRoot?.isDirectory() ? root.path : null
    })
  )
  return present.filter((path): path is string => path !== null)
}

function failure(name: string, error: unknown): BundledSkillInstallOutcome {
  return {
    name,
    status: 'failed',
    packageDigest: null,
    canonicalPath: null,
    aliasPaths: [],
    copyPaths: [],
    backups: [],
    error: error instanceof Error ? error.message : String(error)
  }
}

type InstallContext = Required<
  Pick<InstallBundledSkillsOptions, 'homeDir' | 'platform' | 'createLink' | 'placementScope'>
> & {
  bundleRoot: string
  record: BundledSkillInstallRecord
  agentSkillRoots: string[]
  backups: ReturnType<typeof createBundledSkillBackupSession>
  stamp: Pick<BundledSkillInstallRecordEntry, 'installedAt' | 'appVersion' | 'appCommit'>
}

async function installOne(
  name: string,
  context: InstallContext
): Promise<BundledSkillInstallOutcome> {
  const source = join(context.bundleRoot, name)
  const packageDigest = (await observeSkillPackage(source)).observedDigest
  const canonicalPath = canonicalBundledSkillPath(context.homeDir, name)
  const previous = context.record.skills[name]
  const outcome: BundledSkillInstallOutcome = {
    name,
    status: 'unchanged',
    packageDigest,
    canonicalPath,
    aliasPaths: [],
    copyPaths: [],
    backups: [],
    error: null
  }
  const canonical = await placeCanonicalSkillCopy({
    source,
    target: canonicalPath,
    packageDigest,
    stagingParent: join(context.homeDir, '.agents'),
    backups: context.backups
  })
  let changed = canonical.changed
  outcome.backups.push(...canonical.backups)

  const aliasPaths =
    context.placementScope === 'recorded'
      ? [...(previous?.aliasPaths ?? []), ...(previous?.copyPaths ?? [])]
      : context.agentSkillRoots.map((root) => join(root, name))
  const recordedCopies = new Set(previous?.copyPaths ?? [])
  const aliasErrors: string[] = []
  for (const aliasPath of aliasPaths) {
    try {
      const alias = await placeSkillAlias({
        source,
        aliasPath,
        canonicalPath,
        packageDigest,
        platform: context.platform,
        recordedCopy: recordedCopies.has(aliasPath),
        createLink: context.createLink,
        backups: context.backups
      })
      changed ||= alias.changed
      outcome.backups.push(...alias.backups)
      ;(alias.kind === 'alias' ? outcome.aliasPaths : outcome.copyPaths).push(aliasPath)
    } catch (error) {
      aliasErrors.push(`${aliasPath}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const entry: BundledSkillInstallRecordEntry = {
    packageDigest,
    canonicalPath,
    aliasPaths: outcome.aliasPaths,
    copyPaths: outcome.copyPaths,
    ...context.stamp
  }
  // Why: a re-run that changed nothing must not rewrite provenance either, so an
  // idempotent install leaves the record byte-for-byte as it was.
  if (!sameBundledSkillInstallRecordEntry(previous, entry)) {
    context.record.skills[name] = entry
  }
  outcome.status = aliasErrors.length > 0 ? 'failed' : changed ? 'installed' : 'unchanged'
  outcome.error = aliasErrors.length > 0 ? aliasErrors.join('\n') : null
  return outcome
}

let installQueue: Promise<unknown> = Promise.resolve()

// Why: the settings button, the CLI, and startup auto-update can all fire at
// once; interleaved backup-and-rename sequences would back up each other's work.
export function installBundledSkills(
  names: readonly string[],
  options: InstallBundledSkillsOptions
): Promise<BundledSkillInstallResult> {
  const run = installQueue.then(() => runInstall(names, options))
  installQueue = run.catch(() => undefined)
  return run
}

async function runInstall(
  names: readonly string[],
  options: InstallBundledSkillsOptions
): Promise<BundledSkillInstallResult> {
  const homeDir = options.homeDir ?? homedir()
  const now = (options.now ?? (() => new Date()))()
  const bundled = new Set(await listBundledSkillNames(options.bundleRoot))
  const record = await readBundledSkillInstallRecord(options.userDataDir)
  const before = JSON.stringify(record)
  const context: InstallContext = {
    homeDir,
    platform: options.platform ?? process.platform,
    createLink: options.createLink ?? createSkillLink,
    placementScope: options.placementScope ?? 'agent-homes',
    bundleRoot: options.bundleRoot,
    record,
    agentSkillRoots: await presentAgentSkillRoots(homeDir),
    backups: createBundledSkillBackupSession({ userDataDir: options.userDataDir, homeDir, now }),
    stamp: {
      installedAt: now.toISOString(),
      appVersion: options.appVersion,
      appCommit: options.appCommit
    }
  }

  const skills: BundledSkillInstallOutcome[] = []
  for (const name of new Set(names)) {
    // Why: never touch a folder the bundle does not own, whatever name was requested.
    if (!BUNDLED_SKILL_NAME_PATTERN.test(name) || !bundled.has(name)) {
      skills.push(failure(name, new Error('not-bundled')))
      continue
    }
    skills.push(await installOne(name, context).catch((error: unknown) => failure(name, error)))
  }

  if (JSON.stringify(record) !== before) {
    await writeBundledSkillInstallRecord(options.userDataDir, record)
  }
  const placedNames = skills.filter((skill) => skill.canonicalPath).map((skill) => skill.name)
  const lockFile =
    context.placementScope === 'recorded' || placedNames.length === 0
      ? null
      : await removeOrcaSkillLockEntries({
          lockPath: skillLockFilePath(homeDir, options.env ?? process.env),
          names: placedNames,
          backups: context.backups
        })
  return { skills, backupRoot: context.backups.root(), lockFile }
}
