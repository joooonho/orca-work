import { translate } from '@/i18n/i18n'
import type { WorktreeGroupBy } from './worktree-list-groups'

export type SidebarSectionTitle = {
  label: string
  /** Stable slug for `data-sidebar-section-title`; tests and CSS key off it, so it stays untranslated. */
  slug: 'projects' | 'workspaces' | 'work'
}

export function getSidebarSectionTitle(groupBy: WorktreeGroupBy): SidebarSectionTitle {
  if (groupBy === 'repo') {
    return {
      label: translate('auto.components.sidebar.SidebarHeader.projectsSection', 'Projects'),
      slug: 'projects'
    }
  }
  if (groupBy === 'work') {
    return {
      label: translate('auto.components.sidebar.SidebarHeader.workSection', 'Work'),
      slug: 'work'
    }
  }
  return {
    label: translate('auto.components.sidebar.SidebarHeader.workspacesSection', 'Workspaces'),
    slug: 'workspaces'
  }
}
