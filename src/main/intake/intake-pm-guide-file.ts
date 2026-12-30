import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ProjectGroup } from '../../shared/types'
import { renderWorkPmGuide, WORK_PM_GUIDE_FILENAME } from '../../shared/work-pm-guide'

function sha256(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

/** The PM guide a new intake Work starts with, the same one the Work creation screen writes (22 §4-7). */
export function writeIntakePmGuide(
  folderPath: string,
  work: Pick<ProjectGroup, 'id' | 'name' | 'referenceFolderPaths'>
): { path: string; sha256: string } | null {
  const path = join(folderPath, WORK_PM_GUIDE_FILENAME)
  const content = renderWorkPmGuide({
    workName: work.name,
    groupId: work.id,
    referenceFolderPaths: work.referenceFolderPaths ?? []
  })
  try {
    // Why 'wx': a CLAUDE.md already there belongs to a person and is never overwritten.
    writeFileSync(path, content, { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return null
    }
    throw error
  }
  return { path, sha256: sha256(content) }
}

/** True while the guide holds exactly what the accept wrote; an edit by a person or the PM session makes it theirs. */
export function isUnchangedIntakePmGuide(
  path: string,
  expectedSha256: string | undefined
): boolean {
  if (!expectedSha256) {
    return false
  }
  try {
    return sha256(readFileSync(path)) === expectedSha256
  } catch {
    return false
  }
}
