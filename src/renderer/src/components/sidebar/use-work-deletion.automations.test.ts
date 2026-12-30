// @vitest-environment happy-dom

import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Automation } from '../../../../shared/automations-types'
import type { FolderWorkspace } from '../../../../shared/types'

const mocks = vi.hoisted(() => ({
  state: {
    folderWorkspaces: [] as FolderWorkspace[],
    settings: {} as Record<string, unknown>,
    worktrees: [] as unknown[],
    worktreesByRepo: {} as Record<string, unknown[]>,
    deleteWorkWithFolderTerminals: vi.fn(async () => true),
    updateWorktreeMeta: vi.fn(async () => {}),
    removeWorktree: vi.fn(async () => ({ ok: true }))
  },
  listAutomationsForTarget: vi.fn(async () => [] as Automation[]),
  deleteAutomationForTarget: vi.fn(async () => {})
}))

vi.mock('@/store', () => {
  const useAppStore = Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state }
  )
  return { useAppStore }
})

vi.mock('@/store/selectors', () => ({
  getAllWorktreesFromState: () => mocks.state.worktrees
}))

vi.mock('@/components/automations/automation-host-client', () => ({
  getAutomationListTarget: () => ({ kind: 'local' }),
  listAutomationsForTarget: mocks.listAutomationsForTarget,
  deleteAutomationForTarget: mocks.deleteAutomationForTarget
}))

import { useWorkDeletion } from './use-work-deletion'

function folderWorkspace(overrides: Partial<FolderWorkspace> = {}): FolderWorkspace {
  return {
    id: 'fw-1',
    projectGroupId: 'group-1',
    name: 'Assistant docs',
    folderPath: '/docs/assistant',
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0,
    createdAt: 0,
    updatedAt: 0,
    ...overrides
  }
}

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

beforeEach(() => {
  mocks.state.folderWorkspaces = [folderWorkspace()]
  mocks.state.worktrees = []
  mocks.listAutomationsForTarget.mockResolvedValue([automation()])
  mocks.deleteAutomationForTarget.mockReset()
  mocks.state.deleteWorkWithFolderTerminals.mockReset()
  mocks.state.deleteWorkWithFolderTerminals.mockResolvedValue(true)
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('useWorkDeletion assistants', () => {
  it('counts the automations targeting the Work document folder', async () => {
    const { result } = renderHook(() => useWorkDeletion('group-1'))
    await waitFor(() => expect(result.current.automationCount).toBe(1))
  })

  it('ignores automations targeting another Work', async () => {
    mocks.listAutomationsForTarget.mockResolvedValue([automation({ workspaceId: 'folder:other' })])
    const { result } = renderHook(() => useWorkDeletion('group-1'))
    await waitFor(() => expect(result.current.automationCount).toBe(0))
  })

  it('deletes the assistants only after the Work is really gone', async () => {
    const order: string[] = []
    mocks.deleteAutomationForTarget.mockImplementation(async () => {
      order.push('automation')
    })
    mocks.state.deleteWorkWithFolderTerminals.mockImplementation(async () => {
      order.push('work')
      return true
    })
    const { result } = renderHook(() => useWorkDeletion('group-1'))
    await waitFor(() => expect(result.current.automationCount).toBe(1))

    await result.current.confirmDelete({
      deleteMemberWorktrees: false,
      deleteAutomations: true
    })

    expect(order).toEqual(['work', 'automation'])
  })

  it('keeps the assistants when the Work delete fails', async () => {
    mocks.state.deleteWorkWithFolderTerminals.mockResolvedValue(false)
    const { result } = renderHook(() => useWorkDeletion('group-1'))
    await waitFor(() => expect(result.current.automationCount).toBe(1))

    await expect(
      result.current.confirmDelete({ deleteMemberWorktrees: false, deleteAutomations: true })
    ).rejects.toThrow('work_delete_failed')

    expect(mocks.deleteAutomationForTarget).not.toHaveBeenCalled()
  })

  it('leaves the assistants alone when not asked to delete them', async () => {
    const { result } = renderHook(() => useWorkDeletion('group-1'))
    await waitFor(() => expect(result.current.automationCount).toBe(1))

    await result.current.confirmDelete({
      deleteMemberWorktrees: false,
      deleteAutomations: false
    })

    expect(mocks.deleteAutomationForTarget).not.toHaveBeenCalled()
    expect(mocks.state.deleteWorkWithFolderTerminals).toHaveBeenCalledWith('group-1')
  })

  it('still deletes the Work when an assistant delete fails', async () => {
    mocks.deleteAutomationForTarget.mockRejectedValue(new Error('gone'))
    const { result } = renderHook(() => useWorkDeletion('group-1'))
    await waitFor(() => expect(result.current.automationCount).toBe(1))

    await result.current.confirmDelete({
      deleteMemberWorktrees: false,
      deleteAutomations: true
    })

    expect(mocks.state.deleteWorkWithFolderTerminals).toHaveBeenCalledWith('group-1')
  })
})
