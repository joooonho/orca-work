import { describe, expect, it } from 'vitest'
import type { WorktreeGroupBy } from './worktree-list-groups'
import {
  showsFolderWorkspacesWithoutParentPath,
  usesProjectGroupTree,
  usesRepoSectionRows
} from './work-grouping-mode'

const ALL_MODES: readonly WorktreeGroupBy[] = [
  'none',
  'workspace-status',
  'repo',
  'pr-status',
  'work'
]

describe('work grouping mode predicates', () => {
  it('treats repo and work as the repo-section row modes', () => {
    expect(ALL_MODES.filter(usesRepoSectionRows)).toEqual(['repo', 'work'])
  })

  it('treats repo and work as the Project Group tree modes', () => {
    expect(ALL_MODES.filter(usesProjectGroupTree)).toEqual(['repo', 'work'])
  })

  it('relaxes the folder-workspace parentPath requirement only for work', () => {
    expect(ALL_MODES.filter(showsFolderWorkspacesWithoutParentPath)).toEqual(['work'])
  })
})
