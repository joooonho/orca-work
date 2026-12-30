import type { FolderWorkspace, ProjectGroup } from './types'
import type { WorkStatus } from './work-status'

/** `work.create` input. Dates are `YYYY-MM-DD`; paths are absolute (or `~/…`) on the runtime host. */
export type WorkCreateRequest = {
  name: string
  /** Omitted: the intake folder rule places `<base>/<sub path>/<name>`, adding " (n)" when taken. */
  folderPath?: string
  referenceFolderPaths?: string[]
  startDate?: string
  dueDate?: string
  /** Hex; omitted picks the least-used palette color, as the creation screen does. */
  color?: string
  /** Omitted stores no status, as the creation screen does (24 D5). */
  status?: WorkStatus
  /** `false` skips the PM guide (CLAUDE.md). */
  pmGuide?: boolean
}

/** `exists`: a CLAUDE.md was already in the folder and was kept as is. */
export type WorkCreatePmGuide = 'written' | 'exists' | 'skipped'

export type WorkCreateResult = {
  group: ProjectGroup
  folderWorkspace: FolderWorkspace
  folderPath: string
  /** The folder rule chose the path (no `folderPath` given). */
  folderFromRule: boolean
  /** This call made the document folder itself; false when it already existed. */
  folderCreated: boolean
  /** The rule's folder name was taken, so " (n)" was appended. */
  renamed: boolean
  pmGuide: WorkCreatePmGuide
}
