// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderWorkspace, ProjectGroup, Repo } from '../../../../shared/types'

const mocks = vi.hoisted(() => ({
  state: {
    projectGroups: [] as ProjectGroup[],
    folderWorkspaces: [] as FolderWorkspace[],
    repos: [] as Repo[],
    worktreesByRepo: {},
    tabsByWorktree: {},
    ptyIdsByTabId: {},
    setGroupBy: vi.fn(),
    deleteWorkWithFolderTerminals: vi.fn(async () => true),
    updateWorktreeMeta: vi.fn(async () => {}),
    removeWorktree: vi.fn(async () => ({ ok: true }))
  }
}))

vi.mock('@/store', () => {
  const useAppStore = Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state }
  )
  return { useAppStore }
})

// Why: the delete confirmation is covered by its own tests; here it only needs to report open state.
vi.mock('./WorkDeleteDialog', () => ({
  WorkDeleteDialog: ({ open, workName }: { open: boolean; workName: string }) =>
    open ? <div data-testid="delete-dialog">{workName}</div> : null
}))

import { i18n } from '@/i18n/i18n'
import { WorkListPane } from './WorkListPane'

function makeGroup(id: string, name: string, createdAt = 0): ProjectGroup {
  return {
    id,
    name,
    parentPath: null,
    parentGroupId: null,
    createdFrom: 'manual',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt,
    updatedAt: 0
  }
}

function renderPane(overrides: Partial<typeof mocks.state> = {}) {
  Object.assign(mocks.state, overrides)
  const onCreate = vi.fn()
  const onOpen = vi.fn()
  const onClose = vi.fn()
  const result = render(<WorkListPane onCreate={onCreate} onOpen={onOpen} onClose={onClose} />)
  return { ...result, onCreate, onOpen, onClose }
}

describe('WorkListPane', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    // Why: these cases cover the list view; the board (default) has its own cases below.
    window.localStorage.setItem('orca.workList.view', 'list')
    mocks.state.projectGroups = []
    mocks.state.folderWorkspaces = []
    mocks.state.repos = []
    mocks.state.setGroupBy.mockClear()
    mocks.state.deleteWorkWithFolderTerminals.mockClear()
  })

  afterEach(() => {
    cleanup()
  })

  it('lists the existing Works', () => {
    const { container } = renderPane({
      projectGroups: [makeGroup('w1', 'acme chatbot', 10), makeGroup('w2', 'gateway', 20)]
    })

    expect(container.querySelectorAll('[data-work-list-row]')).toHaveLength(2)
    expect(screen.getByText('acme chatbot')).toBeTruthy()
    expect(screen.getByText('gateway')).toBeTruthy()
  })

  it('shows a D-day badge only for Works with a due date', () => {
    const past = new Date()
    past.setDate(past.getDate() - 3)
    const soon = new Date()
    soon.setDate(soon.getDate() + 2)
    const iso = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    const { container } = renderPane({
      projectGroups: [
        makeGroup('none', 'no dates'),
        { ...makeGroup('late', 'late work'), dueDate: iso(past) },
        { ...makeGroup('soon', 'soon work'), dueDate: iso(soon) }
      ]
    })

    const badges = container.querySelectorAll<HTMLElement>('[data-work-due-badge]')
    expect(badges).toHaveLength(2)
    const late = container.querySelector<HTMLElement>('[data-work-due-badge="overdue"]')
    expect(late?.textContent).toBe('D+3')
    expect(late?.dataset.variant).toBe('destructive')
    const upcoming = container.querySelector<HTMLElement>('[data-work-due-badge="upcoming"]')
    expect(upcoming?.textContent).toBe('D-2')
    expect(upcoming?.className).toContain('text-primary')
  })

  it('draws a Work icon before the name only when one is set', () => {
    const { container } = renderPane({
      projectGroups: [
        makeGroup('plain', 'plain work'),
        { ...makeGroup('emoji', 'emoji work'), icon: { type: 'emoji', emoji: '🦊' } },
        {
          ...makeGroup('lucide', 'lucide work'),
          color: '#3b82f6',
          icon: { type: 'lucide', name: 'Rocket' }
        }
      ]
    })

    const rowFor = (name: string) =>
      screen.getByText(name).closest<HTMLElement>('[data-work-list-row]')!
    expect(rowFor('plain work').querySelector('.lucide-rocket')).toBeNull()
    expect(rowFor('plain work').textContent).not.toContain('🦊')
    expect(rowFor('emoji work').textContent).toContain('🦊')
    const rocket = rowFor('lucide work').querySelector<SVGElement>('.lucide-rocket')
    expect(rocket?.getAttribute('style')).toContain('color: #3b82f6')
    expect(container.querySelectorAll('[data-work-list-row]')).toHaveLength(3)
  })

  it('keeps a create button in the body, separate from the list rows', () => {
    const { container, onCreate } = renderPane({
      projectGroups: [makeGroup('w1', 'work one')]
    })

    const createButton = container.querySelector<HTMLButtonElement>('[data-work-list-create]')
    if (!createButton) {
      throw new Error('create button did not render')
    }
    fireEvent.click(createButton)

    expect(onCreate).toHaveBeenCalledTimes(1)
    expect(createButton.closest('[data-work-list-row]')).toBeNull()
  })

  it('offers creation from the empty state too', () => {
    const { container, onCreate } = renderPane({ projectGroups: [] })

    expect(container.querySelectorAll('[data-work-list-row]')).toHaveLength(0)
    const emptyCreate = container.querySelector<HTMLButtonElement>('[data-work-list-create]')
    if (!emptyCreate) {
      throw new Error('create button did not render')
    }
    fireEvent.click(emptyCreate)

    expect(onCreate).toHaveBeenCalledTimes(1)
  })

  it('opens a Work when its row is clicked, without offering a sidebar-reveal action', () => {
    const { onOpen } = renderPane({
      projectGroups: [makeGroup('w1', 'acme chatbot')]
    })

    fireEvent.click(screen.getByRole('button', { name: 'Open acme chatbot' }))

    expect(onOpen).toHaveBeenCalledWith('w1')
    expect(screen.queryByRole('button', { name: 'Show in sidebar' })).toBeNull()
    expect(mocks.state.setGroupBy).not.toHaveBeenCalled()
  })

  it('hides folder-scan groups, which are not Works', () => {
    const scanned = {
      ...makeGroup('scanned', 'Desktop'),
      createdFrom: 'folder-scan' as const
    }
    const { container } = renderPane({
      projectGroups: [makeGroup('w1', 'real work'), scanned]
    })

    expect(container.querySelectorAll('[data-work-list-row]')).toHaveLength(1)
    expect(screen.queryByText('Desktop')).toBeNull()
  })

  it('filters by name', () => {
    const { container } = renderPane({
      projectGroups: [makeGroup('w1', 'chatbot front'), makeGroup('w2', 'ai gateway')]
    })

    const filter = container.querySelector('input') as HTMLInputElement
    fireEvent.change(filter, { target: { value: 'gate' } })

    expect(container.querySelectorAll('[data-work-list-row]')).toHaveLength(1)
    expect(screen.getByText('ai gateway')).toBeTruthy()
  })

  it('asks for confirmation before deleting', () => {
    renderPane({ projectGroups: [makeGroup('w1', 'doomed work')] })

    expect(screen.queryByTestId('delete-dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Delete doomed work' }))

    expect(screen.getByTestId('delete-dialog').textContent).toBe('doomed work')
    // Confirmation is required — opening the dialog must not delete anything yet.
    expect(mocks.state.deleteWorkWithFolderTerminals).not.toHaveBeenCalled()
  })

  it('closes the pane on Close', () => {
    const { onClose } = renderPane({
      projectGroups: [makeGroup('w1', 'work one')]
    })

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('localizes the surface', async () => {
    await i18n.changeLanguage('ko')
    renderPane({ projectGroups: [makeGroup('w1', 'work one')] })

    expect(screen.getByRole('button', { name: '새 일 만들기' })).toBeTruthy()
    await i18n.changeLanguage('en')
  })

  it('opens on the board by default and remembers the list/board choice', () => {
    window.localStorage.removeItem('orca.workList.view')
    const { container } = renderPane({
      projectGroups: [makeGroup('w1', 'acme chatbot', 10)]
    })
    expect(container.querySelector('[data-work-board]')).toBeTruthy()
    expect(container.querySelectorAll('[data-work-board-lane]')).toHaveLength(4)
    fireEvent.click(container.querySelector('[data-work-list-view="list"]')!)
    expect(container.querySelectorAll('[data-work-list-row]')).toHaveLength(1)
    expect(window.localStorage.getItem('orca.workList.view')).toBe('list')
  })
})
