import { renderToStaticMarkup } from 'react-dom/server'
import { FolderTree } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import type { ProjectGroup, Repo } from '../../../../shared/types'
import { GroupHeaderGlyph, getGroupHeaderWorkIcon } from './GroupHeaderGlyph'

function makeGroup(overrides: Partial<ProjectGroup> = {}): ProjectGroup {
  return {
    id: 'work-1',
    name: 'acme',
    parentPath: null,
    parentGroupId: null,
    createdFrom: 'manual',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  }
}

const UPLOAD = {
  type: 'image' as const,
  src: 'data:image/png;base64,iVBORw0KGgo=',
  source: 'upload' as const
}

describe('GroupHeaderGlyph', () => {
  it('keeps the default Work glyph when the Work has no icon', () => {
    const html = renderToStaticMarkup(
      <GroupHeaderGlyph
        row={{ projectGroup: makeGroup(), icon: FolderTree }}
        repoHeaderColor={undefined}
      />
    )

    expect(html).toContain('lucide-folder-tree')
    expect(html).not.toContain('<img')
  })

  it('draws an uploaded image icon for the Work', () => {
    const html = renderToStaticMarkup(
      <GroupHeaderGlyph
        row={{ projectGroup: makeGroup({ icon: UPLOAD }), icon: FolderTree }}
        repoHeaderColor={undefined}
      />
    )

    expect(html).toContain(`src="${UPLOAD.src}"`)
    expect(html).not.toContain('lucide-folder-tree')
  })

  it('tints a Lucide icon with the Work color', () => {
    const html = renderToStaticMarkup(
      <GroupHeaderGlyph
        row={{
          projectGroup: makeGroup({ color: '#22c55e', icon: { type: 'lucide', name: 'Rocket' } }),
          icon: FolderTree
        }}
        repoHeaderColor={undefined}
      />
    )

    expect(html).toContain('lucide-rocket')
    expect(html).toContain('color:#22c55e')
  })

  it('leaves repo headers on the repo icon even inside an icon-bearing Work', () => {
    const repo = { id: 'repo-1', repoIcon: { type: 'emoji', emoji: '🦊' } } as Repo
    const html = renderToStaticMarkup(
      <GroupHeaderGlyph
        row={{ repo, projectGroup: makeGroup({ icon: UPLOAD }), icon: FolderTree }}
        repoHeaderColor="#999999"
      />
    )

    expect(html).toContain('🦊')
    expect(html).not.toContain('<img')
  })
})

describe('getGroupHeaderWorkIcon', () => {
  it('ignores the Ungrouped pseudo-group and icon-less Works', () => {
    expect(
      getGroupHeaderWorkIcon({ projectGroup: { id: null, name: 'Ungrouped', tabOrder: 0 } })
    ).toBeNull()
    expect(getGroupHeaderWorkIcon({ projectGroup: makeGroup() })).toBeNull()
    expect(
      getGroupHeaderWorkIcon({ projectGroup: makeGroup({ icon: { type: 'emoji', emoji: '📈' } }) })
    ).toEqual({ icon: { type: 'emoji', emoji: '📈' }, color: undefined })
  })
})
