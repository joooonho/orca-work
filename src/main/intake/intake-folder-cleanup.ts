import { existsSync, readdirSync, realpathSync, rmdirSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'
import type { IntakeProvenance } from '../../shared/intake-types'

export function isStrictlyInsideFolder(parent: string, child: string): boolean {
  // Why: relative() resolves '' or a relative path against the cwd, which bounds nothing.
  if (!isAbsolute(parent) || !isAbsolute(child)) {
    return false
  }
  const rel = relative(parent, child)
  return rel !== '' && !isAbsolute(rel) && rel.split(sep)[0] !== '..'
}

/** True when the folder is gone afterwards; a folder holding anything is kept. */
export function removeFolderIfEmpty(folderPath: string): boolean {
  try {
    if (readdirSync(folderPath).length === 0) {
      rmdirSync(folderPath)
      return true
    }
  } catch {
    return !existsSync(folderPath)
  }
  return false
}

/** Folders a recursive mkdir of `target` made, inside the base only: the base is the person's even if intake created it. */
export function listCreatedFolders(
  baseFolder: string,
  target: string,
  firstCreated: string | undefined
): string[] {
  if (!firstCreated) {
    return []
  }
  const folders: string[] = []
  let current = firstCreated
  for (const segment of ['', ...relative(firstCreated, target).split(sep).filter(Boolean)]) {
    current = segment ? join(current, segment) : current
    if (isStrictlyInsideFolder(baseFolder, current)) {
      folders.push(current)
    }
  }
  return folders
}

/** Folders other intake Works recorded at or above `parent`; sharing them lets whichever Work is reverted last remove them. */
export function sharedCreatedFolders(
  baseFolder: string,
  parent: string,
  provenances: readonly (IntakeProvenance | undefined)[]
): string[] {
  const shared = new Set<string>()
  for (const provenance of provenances) {
    for (const folder of provenance?.createdFolders ?? []) {
      if (
        (folder === parent || isStrictlyInsideFolder(folder, parent)) &&
        isStrictlyInsideFolder(baseFolder, folder)
      ) {
        shared.add(folder)
      }
    }
  }
  return [...shared]
}

/** Removes recorded folders deepest first while they are empty; never the base folder or outside it. */
export function removeCreatedFolders(
  folders: readonly string[],
  bounds: { baseFolder: string; workFolder: string }
): string[] {
  const removable = folders.filter(
    (folder) =>
      isStrictlyInsideFolder(folder, bounds.workFolder) &&
      isStrictlyInsideFolder(bounds.baseFolder, folder)
  )
  const deepestFirst = [...new Set(removable)].sort(
    (left, right) => right.split(sep).length - left.split(sep).length
  )
  return deepestFirst.filter((folder) => removeFolderIfEmpty(folder) && !existsSync(folder))
}

/** Only an intake file (원문.md, CLAUDE.md) sitting directly in the Work folder, by real path, may be deleted. */
export function isIntakeFileOf(workFolder: string, file: string, fileName: string): boolean {
  if (basename(file) !== fileName) {
    return false
  }
  try {
    const real = realpathSync(file)
    return basename(real) === fileName && dirname(real) === realpathSync(workFolder)
  } catch {
    return false
  }
}
