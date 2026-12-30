import React from 'react'
import type { RepoIcon } from '../../../../shared/repo-icon'
import { RepoIconGlyph } from '@/components/repo/repo-icon'
import type { GroupHeaderRow } from './worktree-list-groups'
import { resolveWorkHeaderColor } from './project-header-color'

/** A Work header's own icon, or null when the row is a repo, ungrouped, or has none. */
export function getGroupHeaderWorkIcon(
  row: Pick<GroupHeaderRow, 'repo' | 'projectGroup'>
): { icon: RepoIcon; color: string | undefined } | null {
  const group = row.projectGroup
  if (row.repo || !group || group.id === null || !('icon' in group) || !group.icon) {
    return null
  }
  return { icon: group.icon, color: resolveWorkHeaderColor(group.color) }
}

/** The glyph inside a sidebar group header: repo icon, the Work's own icon, or the row's default. */
export function GroupHeaderGlyph({
  row,
  repoHeaderColor
}: {
  row: Pick<GroupHeaderRow, 'repo' | 'projectGroup' | 'icon'>
  repoHeaderColor: string | undefined
}): React.JSX.Element | null {
  if (row.repo) {
    return (
      <RepoIconGlyph
        repoIcon={row.repo.repoIcon}
        color={repoHeaderColor}
        className="size-4"
        iconClassName="size-3.5"
      />
    )
  }
  const work = getGroupHeaderWorkIcon(row)
  if (work) {
    return (
      <RepoIconGlyph
        repoIcon={work.icon}
        color={work.color}
        className="size-4"
        iconClassName="size-3.5"
      />
    )
  }
  return row.icon ? <row.icon className="size-3" /> : null
}
