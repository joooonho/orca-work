import { WORK_PM_GUIDE_FILENAME } from '../../../../shared/work-pm-guide'

export type WorkPmGuideWriteResult = 'written' | 'exists' | 'failed'

/**
 * Writes the guide unless one is already there — an existing `CLAUDE.md` is the
 * user's own and must never be overwritten. The folder may sit outside every
 * registered repo (an Obsidian vault, say), so it is authorized explicitly first.
 */
export async function writeWorkPmGuide(args: {
  folderPath: string
  connectionId: string | null
  content: string
}): Promise<WorkPmGuideWriteResult> {
  const filePath = joinFolderPath(args.folderPath, WORK_PM_GUIDE_FILENAME)
  const connectionId = args.connectionId ?? undefined
  try {
    if (await window.api.fs.pathExists({ filePath, connectionId })) {
      return 'exists'
    }
    if (!connectionId) {
      await window.api.fs.authorizeExternalPath({ targetPath: filePath })
    }
    await window.api.fs.writeFile({ filePath, content: args.content, connectionId })
    return 'written'
  } catch {
    return 'failed'
  }
}

// Why: the renderer has no `path` module; keep whichever separator the folder already uses.
function joinFolderPath(folderPath: string, fileName: string): string {
  const separator = folderPath.includes('\\') && !folderPath.includes('/') ? '\\' : '/'
  const trimmed = folderPath.replace(/[\\/]+$/, '')
  return `${trimmed}${separator}${fileName}`
}
