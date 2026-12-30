import { DEFAULT_REPO_BADGE_COLOR, REPO_COLORS } from '../../../../shared/constants'
import { usesRepoSectionRows } from './work-grouping-mode'
import type { WorktreeGroupBy } from './worktree-list-groups'
import { normalizeRepoBadgeColor } from '../../../../shared/repo-badge-color'

const PROJECT_GROUP_HEADER_KEY_PREFIX = 'repo:'
const PROVIDER_PROJECT_HEADER_KEY_PREFIX = 'project:'

export function resolveRepoHeaderColor(badgeColor: string | null | undefined): string {
  const normalizedBadgeColor = normalizeRepoBadgeColor(badgeColor)
  if (!normalizedBadgeColor) {
    return DEFAULT_REPO_BADGE_COLOR
  }

  // Why: persisted repo colors are rendered as inline CSS here, so only
  // normalized hex values from the palette or custom picker reach the sidebar.
  return REPO_COLORS.find((repoColor) => repoColor === normalizedBadgeColor) ?? normalizedBadgeColor
}

/** A Work's color tints its icon like a project's badge color; no color keeps the header tone. */
export function resolveWorkHeaderColor(color: string | null | undefined): string | undefined {
  return color ? resolveRepoHeaderColor(color) : undefined
}

export function resolveProjectGroupHeaderColor(args: {
  groupBy: WorktreeGroupBy
  headerKey: string
  badgeColor: string | null | undefined
}): string | undefined {
  // Why: pinned/project-folder headers can appear while grouped by repo; only
  // actual project headers should inherit user-authored project colors.
  if (
    !usesRepoSectionRows(args.groupBy) ||
    (!args.headerKey.startsWith(PROJECT_GROUP_HEADER_KEY_PREFIX) &&
      !args.headerKey.startsWith(PROVIDER_PROJECT_HEADER_KEY_PREFIX))
  ) {
    return undefined
  }
  return resolveRepoHeaderColor(args.badgeColor)
}
