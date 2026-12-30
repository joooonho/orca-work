import { describe, expect, it } from 'vitest'
import type { ProjectGroup } from '../../../../shared/types'
import type { WorkStatus } from '../../../../shared/work-status'
import type { WorkListEntry } from './work-list-entries'
import {
  compareWorkKanbanEntries,
  groupWorkKanbanEntries,
  readWorkListView,
  WORK_KANBAN_LANES,
  WORK_LIST_VIEW_STORAGE_KEY,
  writeWorkListView
} from './work-kanban'

function entry(id: string, status: WorkStatus, updatedAt: number, dueDate?: string): WorkListEntry {
  return {
    group: { id, name: id, updatedAt, createdAt: 0, dueDate } as ProjectGroup,
    projectCount: 0,
    documentFolderPath: null,
    linkedTaskTitle: null,
    dueState: { kind: 'none' },
    status
  }
}

describe('work kanban', () => {
  it('has four fixed lanes in order', () => {
    expect(WORK_KANBAN_LANES).toEqual(['pending', 'in-progress', 'on-hold', 'completed'])
  })

  it('groups by status and sorts overdue, then nearest due, then updatedAt desc', () => {
    const lanes = groupWorkKanbanEntries([
      entry('undated-old', 'pending', 1),
      entry('later', 'pending', 5, '2026-12-01'),
      entry('overdue', 'pending', 2, '2026-01-01'),
      entry('undated-new', 'pending', 9),
      entry('sooner', 'pending', 3, '2026-10-22'),
      entry('held', 'on-hold', 1)
    ])
    expect(lanes.get('pending')?.map((e) => e.group.id)).toEqual([
      'overdue',
      'sooner',
      'later',
      'undated-new',
      'undated-old'
    ])
    expect(lanes.get('on-hold')?.map((e) => e.group.id)).toEqual(['held'])
    expect(lanes.get('completed')).toEqual([])
  })

  it('breaks same-due ties by most recently updated', () => {
    const a = entry('a', 'pending', 1, '2026-10-22')
    const b = entry('b', 'pending', 2, '2026-10-22')
    expect(compareWorkKanbanEntries(a, b)).toBeGreaterThan(0)
  })

  it('defaults to board and persists the choice', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v)
    }
    expect(readWorkListView(storage)).toBe('board')
    writeWorkListView(storage, 'list')
    expect(store.get(WORK_LIST_VIEW_STORAGE_KEY)).toBe('list')
    expect(readWorkListView(storage)).toBe('list')
    expect(readWorkListView(null)).toBe('board')
  })
})
