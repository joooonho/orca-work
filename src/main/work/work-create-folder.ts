import { mkdirSync, realpathSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { normalizeRuntimePathForComparison } from '../../shared/cross-platform-path'
import { resolveUniqueIntakeFolderName } from '../../shared/intake-folder-rule'
import type { IntakeFolderRule } from '../../shared/intake-types'
import type { ProjectGroup } from '../../shared/types'
import { expandIntakeHomePath } from '../intake/connector-commands'
import {
  listCreatedFolders,
  removeCreatedFolders,
  removeFolderIfEmpty
} from '../intake/intake-folder-cleanup'
import { planWorkFolder, readFolderNames } from '../intake/intake-work-folder'

/** The document folder a new Work gets, with what this call made so a failure can undo it. */
export type WorkFolderClaim = {
  folderPath: string
  fromRule: boolean
  created: boolean
  renamed: boolean
  /** Month/week folders the rule's recursive mkdir made; never the base folder. */
  madeParents: string[]
  baseFolder: string | null
}

export type LinkedDocumentFolder = {
  folderPath: string
  group: Pick<ProjectGroup, 'id' | 'name'>
}

export const WORK_FOLDER_RULE_MISSING =
  'work_folder_rule_missing: pass --folder <dir> or run `orca intake config --base-folder <dir>`'

function folderKind(path: string): 'directory' | 'other' | 'missing' {
  try {
    return statSync(path).isDirectory() ? 'directory' : 'other'
  } catch {
    return 'missing'
  }
}

function canonicalPath(path: string): string {
  try {
    // Why: native resolves symlinks and, on case-insensitive volumes, the on-disk casing.
    return realpathSync.native(path)
  } catch {
    return resolve(path)
  }
}

function isSameFolder(left: string, right: string): boolean {
  return (
    normalizeRuntimePathForComparison(canonicalPath(left)) ===
    normalizeRuntimePathForComparison(canonicalPath(right))
  )
}

export function claimRuleWorkFolder(
  rule: IntakeFolderRule,
  input: { title: string; date: string }
): WorkFolderClaim {
  const plan = planWorkFolder(rule, input)
  if (!plan) {
    throw new Error(WORK_FOLDER_RULE_MISSING)
  }
  const { baseFolder, segments, parent } = plan
  const madeParents = listCreatedFolders(baseFolder, parent, mkdirSync(parent, { recursive: true }))
  const wanted = segments.at(-1)!
  const leaf = resolveUniqueIntakeFolderName(wanted, readFolderNames(parent))
  const folderPath = join(parent, leaf)
  try {
    // Why: non-recursive, so a folder that appeared since the listing fails instead of being shared.
    mkdirSync(folderPath)
  } catch (error) {
    removeCreatedFolders(madeParents, { baseFolder, workFolder: folderPath })
    throw error
  }
  return {
    folderPath,
    fromRule: true,
    created: true,
    renamed: leaf !== wanted,
    madeParents,
    baseFolder
  }
}

/** Uses the folder as is when it exists; otherwise makes only its last segment (24 D2). */
export function claimGivenWorkFolder(
  requested: string,
  linkedFolders: readonly LinkedDocumentFolder[]
): WorkFolderClaim {
  const expanded = expandIntakeHomePath(requested.trim())
  if (!isAbsolute(expanded)) {
    throw new Error(`work_folder_not_absolute: ${requested}`)
  }
  const folderPath = resolve(expanded)
  const owner = linkedFolders.find((entry) => isSameFolder(entry.folderPath, folderPath))
  if (owner) {
    // Why: that folder's CLAUDE.md names the other Work's id, so a second Work there misleads its PM.
    throw new Error(
      `work_folder_in_use: ${folderPath} is already the document folder of Work "${owner.group.name}" (${owner.group.id})`
    )
  }
  const claim = {
    folderPath,
    fromRule: false,
    renamed: false,
    madeParents: [],
    baseFolder: null
  }
  const kind = folderKind(folderPath)
  if (kind === 'directory') {
    return { ...claim, created: false }
  }
  if (kind === 'other') {
    throw new Error(`work_folder_not_directory: ${folderPath}`)
  }
  const parent = dirname(folderPath)
  if (folderKind(parent) !== 'directory') {
    // Why: a typo in a deep path must fail loudly rather than create a whole new tree.
    throw new Error(
      `work_folder_parent_missing: ${parent} does not exist; create it first or pass an existing folder`
    )
  }
  mkdirSync(folderPath)
  return { ...claim, created: true }
}

/** Removes only what the claim made, and only while it is still empty. */
export function releaseWorkFolder(claim: WorkFolderClaim): void {
  if (claim.created) {
    removeFolderIfEmpty(claim.folderPath)
  }
  if (claim.baseFolder) {
    removeCreatedFolders(claim.madeParents, {
      baseFolder: claim.baseFolder,
      workFolder: claim.folderPath
    })
  }
}
