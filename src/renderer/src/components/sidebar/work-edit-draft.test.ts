import { describe, expect, it } from 'vitest'
import type { FolderWorkspace, ProjectGroup, Repo, Worktree } from '../../../../shared/types'
import { diffWorkDraft, draftFromWork, hasWorkDraftChanges } from './work-edit-draft'

const GROUP = {
  id: 'group-1',
  name: 'Acme',
  parentPath: null,
  createdFrom: 'manual',
  referenceFolderPaths: ['/docs/shared'],
  createdAt: 0,
  updatedAt: 0
} as ProjectGroup

const FOLDER = {
  id: 'fw-1',
  projectGroupId: GROUP.id,
  name: 'acme',
  folderPath: '/docs/acme',
  connectionId: null,
  linkedTask: {
    provider: 'jira',
    type: 'issue',
    number: 1,
    title: 'T',
    url: 'https://j/1'
  },
  createdAt: 0
} as FolderWorkspace

const REPOS = [{ id: 'r1' }, { id: 'r2' }, { id: 'r3' }] as Repo[]

// Why: membership is on worktrees, not repos; r3's worktree belongs to another Work.
const WORKTREES = [
  {
    id: 'r1::/a',
    repoId: 'r1',
    branch: 'refs/heads/master-acme',
    projectGroupId: GROUP.id
  },
  {
    id: 'r1::/b',
    repoId: 'r1',
    branch: 'master-acme-hotfix',
    projectGroupId: GROUP.id
  },
  {
    id: 'r2::/c',
    repoId: 'r2',
    branch: 'main-acme',
    projectGroupId: GROUP.id
  },
  {
    id: 'r3::/d',
    repoId: 'r3',
    branch: 'main-acme',
    projectGroupId: 'other'
  }
] as Worktree[]

const SOURCE = {
  group: GROUP,
  folderWorkspace: FOLDER,
  repos: REPOS,
  worktrees: WORKTREES
}

describe('draftFromWork', () => {
  it('pre-fills every slot from the persisted Work', () => {
    const draft = draftFromWork(SOURCE)
    expect(draft.name).toBe('Acme')
    expect(draft.folderPath).toBe('/docs/acme')
    expect(draft.linkedTask?.url).toBe('https://j/1')
    expect([...draft.selectedProjectIds].sort()).toEqual(['r1', 'r2'])
    expect(draft.referenceFolderPaths).toEqual(['/docs/shared'])
    expect(draft.createPmGuide).toBe(false)
  })

  it('selects nothing when the Work has no members yet', () => {
    const draft = draftFromWork({ ...SOURCE, worktrees: [] })
    expect(draft.selectedProjectIds.size).toBe(0)
  })
})

describe('diffWorkDraft', () => {
  it('reports no changes for an untouched draft', () => {
    const draft = draftFromWork(SOURCE)
    const changes = diffWorkDraft(SOURCE, draft, FOLDER.linkedTask)
    expect(hasWorkDraftChanges(changes)).toBe(false)
  })

  it('isolates the slots that changed', () => {
    const draft = {
      ...draftFromWork(SOURCE),
      name: '  Acme v2 ',
      selectedProjectIds: new Set(['r1', 'r3']),
      referenceFolderPaths: []
    }
    const changes = diffWorkDraft(SOURCE, draft, FOLDER.linkedTask)
    expect(changes.name).toBe('Acme v2')
    expect(changes.addedProjectIds).toEqual(['r3'])
    expect(changes.removedProjectIds).toEqual(['r2'])
    expect(changes.referenceFolderPaths).toEqual([])
    expect(changes.folderPath).toBeNull()
    expect(changes.linkedTask).toBeNull()
  })

  it('treats an emptied folder path as unchanged rather than a detach', () => {
    const draft = { ...draftFromWork(SOURCE), folderPath: '' }
    const changes = diffWorkDraft(SOURCE, draft, FOLDER.linkedTask)
    expect(changes.folderPath).toBeNull()
    expect(hasWorkDraftChanges(changes)).toBe(false)
  })

  it('detects a removed task source', () => {
    const draft = { ...draftFromWork(SOURCE), linkedTask: null }
    const changes = diffWorkDraft(SOURCE, draft, null)
    expect(changes.linkedTask).toEqual({ value: null })
  })
})

describe('linked sources in the edit draft', () => {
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
  const LINKED = { ...SOURCE, group: { ...GROUP, linkedSources: [ROOM] } }

  it('pre-fills the linked sources from the persisted Work', () => {
    expect(draftFromWork(LINKED).linkedSources).toEqual([ROOM])
    expect(draftFromWork(SOURCE).linkedSources).toEqual([])
  })

  it('leaves the linked sources out when only other slots change', () => {
    const draft = {
      ...draftFromWork(LINKED),
      name: 'Acme v2',
      dueDate: '2026-10-31',
      folderPath: '/docs/acme-v2'
    }
    const changes = diffWorkDraft(LINKED, draft, FOLDER.linkedTask)
    expect(hasWorkDraftChanges(changes)).toBe(true)
    expect(changes.linkedSources).toBeNull()
  })

  it('sends the full list when a room is added, edited, or removed', () => {
    const added = { ...ROOM, kind: 'direct' as const, ref: 'direct-2291', fetchKey: 'buddy:1' }
    const draft = draftFromWork(LINKED)
    expect(
      diffWorkDraft(LINKED, { ...draft, linkedSources: [ROOM, added] }, FOLDER.linkedTask)
        .linkedSources
    ).toEqual([ROOM, added])
    expect(
      diffWorkDraft(
        LINKED,
        { ...draft, linkedSources: [{ ...ROOM, label: 'TF 방' }] },
        FOLDER.linkedTask
      ).linkedSources
    ).toEqual([{ ...ROOM, label: 'TF 방' }])
    const cleared = diffWorkDraft(LINKED, { ...draft, linkedSources: [] }, FOLDER.linkedTask)
    expect(cleared.linkedSources).toEqual([])
    expect(hasWorkDraftChanges(cleared)).toBe(true)
  })

  // Why (23 S3): the toggle saves on its own; the pane's copy of the rooms is from when it opened.
  it('never treats direct sending as an edit, and saves each room with the stored value', () => {
    const draft = draftFromWork(LINKED)
    const toggledOn = {
      ...SOURCE,
      group: { ...GROUP, linkedSources: [{ ...ROOM, allowDirectSend: true }] }
    }

    expect(hasWorkDraftChanges(diffWorkDraft(toggledOn, draft, FOLDER.linkedTask))).toBe(false)
    expect(
      diffWorkDraft(
        LINKED,
        { ...draft, linkedSources: [{ ...ROOM, allowDirectSend: true }] },
        FOLDER.linkedTask
      ).linkedSources
    ).toBeNull()

    const added = { ...ROOM, kind: 'direct' as const, ref: 'direct-2291', fetchKey: 'buddy:1' }
    expect(
      diffWorkDraft(
        toggledOn,
        { ...draft, name: 'Acme v2', linkedSources: [ROOM, { ...added, allowDirectSend: true }] },
        FOLDER.linkedTask
      ).linkedSources
    ).toEqual([{ ...ROOM, allowDirectSend: true }, added])
  })
})
