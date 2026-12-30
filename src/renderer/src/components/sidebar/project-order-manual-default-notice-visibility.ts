import { usesRepoSectionRows } from './work-grouping-mode'

export function shouldShowProjectOrderManualDefaultNotice(args: {
  persistedUIReady: boolean
  projectOrderManualDefaultNoticeDismissed: boolean
  groupBy: 'none' | 'workspace-status' | 'repo' | 'pr-status' | 'work'
  projectOrderBy: 'manual' | 'recent'
  repoCount: number
}): boolean {
  return (
    args.persistedUIReady &&
    !args.projectOrderManualDefaultNoticeDismissed &&
    usesRepoSectionRows(args.groupBy) &&
    args.projectOrderBy === 'manual' &&
    args.repoCount > 0
  )
}
