// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import type { ProjectGroup } from '../../../../shared/types'
import type { WorkStatus } from '../../../../shared/work-status'
import type { WorkListEntry } from './work-list-entries'
import { WorkKanbanBoard } from './WorkKanbanBoard'
import { WORK_KANBAN_DRAG_TYPE } from './work-kanban'

function entry(id: string, status: WorkStatus): WorkListEntry {
  return {
    group: { id, name: `Work ${id}`, updatedAt: 1, createdAt: 0, color: '#f00' } as ProjectGroup,
    projectCount: 2,
    documentFolderPath: null,
    linkedTaskTitle: 'Linked task',
    dueState: { kind: 'none' },
    status
  }
}

function dataTransfer(id?: string): DataTransfer {
  const data = new Map<string, string>(id ? [[WORK_KANBAN_DRAG_TYPE, id]] : [])
  return {
    types: [...data.keys()],
    getData: (k: string) => data.get(k) ?? '',
    setData: (k: string, v: string) => void data.set(k, v),
    dropEffect: 'none',
    effectAllowed: 'all'
  } as unknown as DataTransfer
}

describe('WorkKanbanBoard', () => {
  it('renders four lanes with counts and card metadata', () => {
    const view = render(
      <WorkKanbanBoard
        entries={[entry('a', 'pending'), entry('b', 'pending'), entry('c', 'completed')]}
        onOpen={vi.fn()}
        onDelete={vi.fn()}
        onMove={vi.fn()}
      />
    )
    const lanes = view.container.querySelectorAll('[data-work-board-lane]')
    expect([...lanes].map((l) => l.getAttribute('data-work-board-lane'))).toEqual([
      'pending',
      'in-progress',
      'on-hold',
      'completed'
    ])
    const counts = [...view.container.querySelectorAll('[data-work-board-lane-count]')].map(
      (c) => c.textContent
    )
    expect(counts).toEqual(['2', '0', '0', '1'])
    expect(view.getAllByText('Linked task')).toHaveLength(3)
  })

  it('moves a card to another lane on drop', () => {
    const onMove = vi.fn()
    const view = render(
      <WorkKanbanBoard
        entries={[entry('a', 'pending')]}
        onOpen={vi.fn()}
        onDelete={vi.fn()}
        onMove={onMove}
      />
    )
    const hold = view.container.querySelector('[data-work-board-lane="on-hold"]')!
    fireEvent.dragOver(hold, { dataTransfer: dataTransfer('a') })
    fireEvent.drop(hold, { dataTransfer: dataTransfer('a') })
    expect(onMove).toHaveBeenCalledWith('a', 'on-hold')
  })

  it('ignores drops into the same lane', () => {
    const onMove = vi.fn()
    const view = render(
      <WorkKanbanBoard
        entries={[entry('a', 'pending')]}
        onOpen={vi.fn()}
        onDelete={vi.fn()}
        onMove={onMove}
      />
    )
    const pending = view.container.querySelector('[data-work-board-lane="pending"]')!
    fireEvent.drop(pending, { dataTransfer: dataTransfer('a') })
    expect(onMove).not.toHaveBeenCalled()
  })
})
