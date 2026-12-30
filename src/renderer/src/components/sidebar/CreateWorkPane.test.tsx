// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Repo } from '../../../../shared/types'

const mocks = vi.hoisted(() => ({
  state: {
    projectGroups: [],
    repos: [] as Repo[],
    worktreesByRepo: {},
    settings: {},
    createProjectGroup: vi.fn(),
    createFolderWorkspace: vi.fn(),
    createWorktree: vi.fn(),
    updateWorktreeMeta: vi.fn(),
    setGroupBy: vi.fn(),
    fetchFolderWorkspacePathStatus: vi.fn()
  }
}))

vi.mock('@/store', () => {
  const useAppStore = Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state }
  )
  return { useAppStore }
})

// Why: the Jira picker reaches the runtime on open; the pane's layout is what's under test.
vi.mock('./WorkJiraSourcePicker', () => ({
  WorkJiraSourcePicker: () => <div data-testid="jira-picker" />
}))

import { i18n } from '@/i18n/i18n'
import { CreateWorkPane } from './CreateWorkPane'

describe('CreateWorkPane', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    mocks.state.repos = []
  })

  // Why: no global RTL cleanup is configured, so each render must be torn down
  // or the window-level Escape listener keeps firing for earlier mounts.
  afterEach(() => {
    cleanup()
  })

  it('renders in the page body rather than a modal dialog', () => {
    const { container } = render(<CreateWorkPane onClose={() => {}} />)

    expect(container.querySelector('[data-create-work-pane]')).not.toBeNull()
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('offers a Back control alongside Cancel so the body swap is reversible', () => {
    const onClose = vi.fn()
    render(<CreateWorkPane onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('blocks submit until the Work is named', () => {
    render(<CreateWorkPane onClose={() => {}} />)

    const submit = screen.getByRole('button', { name: /Create Work/ }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
  })

  it('keeps the footer submit wired to the scrolling form it sits outside of', () => {
    const { container } = render(<CreateWorkPane onClose={() => {}} />)

    const form = container.querySelector('form')
    const submit = screen.getByRole('button', { name: /Create Work/ })
    // The footer is a sibling of the scroll area, so the button needs an explicit form target.
    expect(form?.id).toBe('create-work-form')
    expect(submit.getAttribute('form')).toBe('create-work-form')
  })

  it('leaves the pane on Escape', () => {
    const onClose = vi.fn()
    render(<CreateWorkPane onClose={onClose} />)

    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('releases field focus on the first Escape instead of leaving the pane', () => {
    const onClose = vi.fn()
    const { container } = render(<CreateWorkPane onClose={onClose} />)

    const nameInput = container.querySelector('input') as HTMLInputElement
    nameInput.focus()
    nameInput.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )

    expect(onClose).not.toHaveBeenCalled()
    expect(document.activeElement).not.toBe(nameInput)
  })
})
