import { describe, expect, it } from 'vitest'
import type { Automation } from './automations-types'
import type { FolderWorkspace } from './types'
import { getAutomationProjectGroupId, selectWorkAutomations } from './work-automations'

function automation(overrides: Partial<Automation> = {}): Automation {
  return {
    id: 'auto-1',
    name: 'Assistant',
    prompt: 'Follow CLAUDE.md',
    precheck: null,
    agentId: 'claude',
    runContext: null,
    sourceContext: null,
    projectId: 'folder-workspace:group-1',
    executionTargetType: 'local',
    executionTargetId: 'local',
    schedulerOwner: 'local_host_service',
    workspaceMode: 'existing',
    workspaceId: 'folder:fw-1',
    baseBranch: null,
    reuseSession: false,
    timezone: 'UTC',
    rrule: 'FREQ=HOURLY;INTERVAL=6',
    dtstart: 1,
    enabled: true,
    nextRunAt: 1,
    missedRunPolicy: 'run_once_within_grace',
    missedRunGraceMinutes: 0,
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  }
}

function folderWorkspace(overrides: Partial<FolderWorkspace> = {}): FolderWorkspace {
  return {
    id: 'fw-1',
    projectGroupId: 'group-1',
    name: 'Assistant docs',
    folderPath: '/work/assistant',
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  }
}

describe('getAutomationProjectGroupId', () => {
  it('resolves the Work behind a folder-workspace target', () => {
    expect(getAutomationProjectGroupId(automation(), [folderWorkspace()])).toBe('group-1')
  })

  it('returns null for a worktree target', () => {
    expect(
      getAutomationProjectGroupId(automation({ workspaceId: 'worktree:wt-1' }), [folderWorkspace()])
    ).toBeNull()
  })

  it('returns null when the folder workspace is gone', () => {
    expect(
      getAutomationProjectGroupId(automation({ workspaceId: 'folder:missing' }), [])
    ).toBeNull()
  })
})

describe('selectWorkAutomations', () => {
  it('finds the automations targeting the Work document folders', () => {
    const links = selectWorkAutomations(
      [automation(), automation({ id: 'auto-2', workspaceId: 'worktree:wt-1' })],
      [folderWorkspace()],
      'group-1'
    )
    expect(links.map((link) => link.automation.id)).toEqual(['auto-1'])
    expect(links[0]?.folderWorkspace.id).toBe('fw-1')
  })

  it('ignores folders belonging to another Work', () => {
    const links = selectWorkAutomations(
      [automation()],
      [folderWorkspace({ projectGroupId: 'group-2' })],
      'group-1'
    )
    expect(links).toEqual([])
  })

  it('covers every document folder of the Work, not only the primary one', () => {
    const links = selectWorkAutomations(
      [automation(), automation({ id: 'auto-2', workspaceId: 'folder:fw-2' })],
      [folderWorkspace(), folderWorkspace({ id: 'fw-2', name: 'Secondary' })],
      'group-1'
    )
    expect(links.map((link) => link.automation.id)).toEqual(['auto-1', 'auto-2'])
  })

  it('orders by automation name so the list does not reshuffle', () => {
    const links = selectWorkAutomations(
      [
        automation({ id: 'auto-b', name: 'Beta' }),
        automation({ id: 'auto-a', name: 'Alpha', workspaceId: 'folder:fw-2' })
      ],
      [folderWorkspace(), folderWorkspace({ id: 'fw-2' })],
      'group-1'
    )
    expect(links.map((link) => link.automation.name)).toEqual(['Alpha', 'Beta'])
  })

  it('returns nothing without a Work', () => {
    expect(selectWorkAutomations([automation()], [folderWorkspace()], null)).toEqual([])
  })
})
