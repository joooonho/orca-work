import { describe, expect, it } from 'vitest'
import type { FolderWorkspace, ProjectGroup, Repo } from '../../shared/types'
import { buildWorkShowResult, formatWorkItems, formatWorkShow } from './work'

const GROUP = {
  id: 'g1',
  name: 'Acme',
  parentPath: null,
  referenceFolderPaths: ['/docs/shared']
} as ProjectGroup

const REPOS = [
  { id: 'r1', displayName: 'front', path: '/src/front', connectionId: null, kind: 'git' },
  { id: 'r2', displayName: 'gateway', path: '/srv/gw', connectionId: 'ssh-1', kind: 'git' },
  { id: 'r3', displayName: 'unrelated', path: '/src/other', connectionId: null, kind: 'git' }
] as Repo[]

const FOLDERS = [
  { id: 'fw1', name: 'docs', folderPath: '/docs/acme', connectionId: null, projectGroupId: 'g1' }
] as FolderWorkspace[]

function member(
  id: string,
  repoId: string,
  branch: string,
  path: string,
  lastActivityAt: number,
  projectGroupId: string | null = 'g1'
) {
  return { id, repoId, branch, path, lastActivityAt, projectGroupId }
}

describe('buildWorkShowResult', () => {
  it('lists member worktrees per repo and marks the most recently active one default', () => {
    const result = buildWorkShowResult({
      group: GROUP,
      folderWorkspaces: FOLDERS,
      repos: REPOS,
      worktrees: [
        member('r1::/src/front', 'r1', 'refs/heads/work/A', '/src/front', 10),
        member('r1::/wt/front-hotfix', 'r1', 'work/A-hotfix', '/wt/front-hotfix', 20),
        member('r2::/srv/gw', 'r2', 'work/A', '/srv/gw', 5),
        member('r3::/src/other', 'r3', 'main', '/src/other', 99, null),
        member('r1::/wt/front-B', 'r1', 'work/B', '/wt/front-B', 999, 'g2')
      ]
    })

    expect(result.projects.map((project) => project.id)).toEqual(['r1', 'r2'])
    expect(result.projects[0].worktrees).toEqual([
      {
        worktreeId: 'r1::/src/front',
        branch: 'work/A',
        path: '/src/front',
        default: false
      },
      {
        worktreeId: 'r1::/wt/front-hotfix',
        branch: 'work/A-hotfix',
        path: '/wt/front-hotfix',
        default: true
      }
    ])
    expect(result.projects[1].worktrees[0].default).toBe(true)
    expect(result.documentFolders).toEqual([
      { id: 'fw1', name: 'docs', folderPath: '/docs/acme', connectionId: null }
    ])
    expect(result.warnings).toEqual([])
  })

  it('warns about members whose repo is gone instead of dropping them silently', () => {
    const result = buildWorkShowResult({
      group: GROUP,
      folderWorkspaces: [],
      repos: REPOS,
      worktrees: [member('gone::/x', 'gone', 'work/A', '/x', 1)]
    })
    expect(result.projects).toEqual([])
    expect(result.warnings[0]).toContain('gone::/x')
  })
})

describe('formatWorkShow status line', () => {
  const bare = {
    dueState: { kind: 'none' } as const,
    documentFolders: [],
    projects: [],
    scheduleItems: [],
    warnings: []
  }

  it('reports in-progress for a Work saved before the field existed', () => {
    const text = formatWorkShow({ ...bare, group: { id: 'g1', name: 'Acme' } })
    expect(text).toContain('Status: in-progress')
  })

  it('reports the stored status', () => {
    const text = formatWorkShow({
      ...bare,
      group: { id: 'g1', name: 'Acme', status: 'on-hold' }
    })
    expect(text).toContain('Status: on-hold')
  })
})

describe('formatWorkShow', () => {
  it('prints folders, references, and worktrees indented under their repo with the default starred', () => {
    const text = formatWorkShow({
      group: {
        id: 'g1',
        name: 'Acme',
        referenceFolderPaths: ['/docs/shared'],
        startDate: '2026-09-01',
        dueDate: '2026-09-30'
      },
      dueState: { kind: 'upcoming', days: 17 },
      documentFolders: [{ id: 'fw1', name: 'docs', folderPath: '/docs/acme', connectionId: null }],
      projects: [
        {
          id: 'r1',
          displayName: 'front',
          connectionId: null,
          kind: 'git',
          worktrees: [
            { worktreeId: 'r1::/src/front', branch: 'work/A', path: '/src/front', default: true },
            { worktreeId: 'r1::/wt/hot', branch: 'work/A-hotfix', path: '/wt/hot', default: false }
          ]
        },
        {
          id: 'r2',
          displayName: 'gateway',
          connectionId: 'ssh-1',
          kind: 'git',
          worktrees: [
            { worktreeId: 'r2::/srv/gw', branch: 'work/A', path: '/srv/gw', default: true }
          ]
        }
      ],
      scheduleItems: [],
      warnings: ['Member worktree x::/y belongs to a project Orca no longer lists.']
    })
    expect(text).toContain('Work: Acme (g1)')
    expect(text).toContain('  - /docs/acme')
    expect(text).toContain('  - /docs/shared')
    expect(text).toContain('  - front  id=r1')
    expect(text).toContain('      * work/A  /src/front  id:r1::/src/front')
    expect(text).toContain('        work/A-hotfix  /wt/hot  id:r1::/wt/hot')
    expect(text).toContain('gateway [ssh:ssh-1]  id=r2')
    expect(text).toContain('Warnings:\n  - Member worktree x::/y')
  })

  it('marks empty slots explicitly', () => {
    const text = formatWorkShow({
      group: { id: 'g1', name: 'Empty' },
      dueState: { kind: 'none' },
      documentFolders: [],
      projects: [],
      scheduleItems: [],
      warnings: []
    })
    expect(text).toContain('Document folders (PM home, write results here):\n  (none)')
    expect(text).toContain('Projects (0):\n  (none)')
    expect(text).not.toContain('Warnings:')
  })
})

describe('formatWorkItems', () => {
  it('lists open items with D-day and time, hiding done ones', () => {
    const lines = formatWorkItems(
      {
        scheduleItems: [
          {
            id: 'a',
            title: 'Reply to vendor',
            date: '2026-09-05',
            time: '14:00',
            projectGroupId: 'g1',
            done: false,
            state: 'upcoming',
            createdAt: 1,
            updatedAt: 1
          },
          {
            id: 'b',
            title: 'Done already',
            date: '2026-09-01',
            projectGroupId: 'g1',
            done: true,
            state: 'done',
            createdAt: 1,
            updatedAt: 1
          }
        ]
      },
      '2026-09-03'
    )
    expect(lines).toEqual(['  - 2026-09-05 14:00 (D-2)  Reply to vendor'])
  })

  // Why: the result rebuilds `group` field by field, so a new field is dropped
  // silently — `work show` reported the fallback while disk held the real value.
  it('buildWorkShowResult carries the stored status into the result', () => {
    const result = buildWorkShowResult({
      group: {
        id: 'g1',
        name: 'A',
        parentPath: null,
        parentGroupId: null,
        createdFrom: 'manual',
        tabOrder: 0,
        isCollapsed: false,
        color: null,
        createdAt: 0,
        updatedAt: 0,
        status: 'on-hold'
      },
      folderWorkspaces: [],
      repos: [],
      worktrees: []
    })

    expect(result.group.status).toBe('on-hold')
    expect(formatWorkShow(result)).toContain('Status: on-hold')
  })

  it("buildWorkShowResult keeps only this Work's items, sorted, with state", () => {
    const result = buildWorkShowResult({
      group: {
        id: 'g1',
        name: 'A',
        parentPath: null,
        parentGroupId: null,
        createdFrom: 'manual',
        tabOrder: 0,
        isCollapsed: false,
        color: null,
        createdAt: 0,
        updatedAt: 0
      },
      folderWorkspaces: [],
      repos: [],
      worktrees: [],
      scheduleItems: [
        {
          id: 'late',
          title: 'x',
          date: '2026-09-09',
          projectGroupId: 'g1',
          done: false,
          createdAt: 0,
          updatedAt: 0
        },
        {
          id: 'other',
          title: 'y',
          date: '2026-09-01',
          projectGroupId: 'g2',
          done: false,
          createdAt: 0,
          updatedAt: 0
        },
        {
          id: 'early',
          title: 'z',
          date: '2026-09-01',
          projectGroupId: 'g1',
          done: false,
          createdAt: 0,
          updatedAt: 0
        }
      ],
      today: '2026-09-03'
    })
    expect(result.scheduleItems.map((item) => [item.id, item.state])).toEqual([
      ['early', 'overdue'],
      ['late', 'upcoming']
    ])
    expect(formatWorkShow(result)).toContain('Items (open milestones')
  })
})

describe('work show linked sources', () => {
  const ROOM = {
    connectorId: 'portal-connector',
    source: 'messenger',
    kind: 'group',
    ref: 'group-88123',
    label: '샘플 결제 포털 TF',
    fetchKey: 'room:5678',
    allowDirectSend: false,
    linkedAt: 1
  } as const

  it('carries linked sources into the JSON result, as an empty list when none are linked', () => {
    const build = (group: ProjectGroup) =>
      buildWorkShowResult({ group, folderWorkspaces: FOLDERS, repos: REPOS, worktrees: [] })
    expect(build({ ...GROUP, linkedSources: [ROOM] }).group.linkedSources).toEqual([ROOM])
    expect(build(GROUP).group.linkedSources).toEqual([])
  })

  it("carries the icon into the JSON result, without an image icon's data URL", () => {
    const build = (group: ProjectGroup) =>
      buildWorkShowResult({ group, folderWorkspaces: [], repos: [], worktrees: [] })
    expect(build(GROUP).group.icon).toBeNull()
    expect(build({ ...GROUP, icon: { type: 'emoji', emoji: '🚀' } }).group.icon).toEqual({
      type: 'emoji',
      emoji: '🚀'
    })
    const upload = build({
      ...GROUP,
      icon: {
        type: 'image',
        src: 'data:image/png;base64,iVBORw0KGgo=',
        source: 'upload',
        label: 'logo.png'
      }
    })
    expect(upload.group.icon).toEqual({ type: 'image', source: 'upload', label: 'logo.png' })
    expect(JSON.stringify(upload)).not.toContain('base64')
  })

  it('prints a Linked sources block after the reference folders, omitted when empty', () => {
    const result = buildWorkShowResult({
      group: { ...GROUP, linkedSources: [ROOM] },
      folderWorkspaces: FOLDERS,
      repos: REPOS,
      worktrees: []
    })
    expect(formatWorkShow(result)).toContain(
      [
        '  - /docs/shared',
        'Linked sources:',
        '  - 샘플 결제 포털 TF (group)  ref=group-88123  direct send: off',
        '  Search and read: orca work room-search --query <words> · orca work room-read --room <ref> --around <id>',
        'Projects (0):'
      ].join('\n')
    )
    expect(
      formatWorkShow(
        buildWorkShowResult({ group: GROUP, folderWorkspaces: [], repos: [], worktrees: [] })
      )
    ).not.toContain('Linked sources:')
  })
})
