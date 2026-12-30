// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type React from 'react'
import type { FolderWorkspace, ProjectGroup, Repo } from '../../../../shared/types'

const mocks = vi.hoisted(() => ({
  state: {
    projectGroups: [] as ProjectGroup[],
    folderWorkspaces: [] as FolderWorkspace[],
    repos: [] as Repo[],
    worktreesByRepo: {},
    settings: {},
    createFolderWorkspace: vi.fn(),
    updateFolderWorkspace: vi.fn(async () => true),
    createWorktree: vi.fn(),
    updateWorktreeMeta: vi.fn(async () => {}),
    updateProjectGroup: vi.fn(async () => true),
    fetchFolderWorkspacePathStatus: vi.fn(),
    setContextualToursBlockingSurfaceVisible: vi.fn(),
    openIntakePage: vi.fn()
  }
}))

vi.mock('@/store', () => {
  const useAppStore = Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state }
  )
  return { useAppStore }
})

// Why: the Jira picker reaches the runtime on open; the pane's behavior is what's under test.
vi.mock('./WorkJiraSourcePicker', () => ({
  WorkJiraSourcePicker: () => <div data-testid="jira-picker" />
}))

import { i18n } from '@/i18n/i18n'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConfirmationDialogProvider } from '@/components/confirmation-dialog'
import { EditWorkPane } from './EditWorkPane'

const readDir = vi.fn(async () => [
  { name: '.obsidian', isDirectory: true, isSymlink: false },
  { name: 'notes', isDirectory: true, isSymlink: false },
  { name: 'plan.md', isDirectory: false, isSymlink: false }
])
const workRoomSends = {
  list: vi.fn(
    async (): Promise<unknown> => ({
      ok: true,
      group: { id: 'group-1', name: 'Acme', status: 'in-progress' },
      pending: [],
      recent: []
    })
  ),
  setDirectSend: vi.fn(),
  onChanged: () => () => {}
}
const readDirWithGuide = async () => [
  ...(await readDir()),
  { name: 'CLAUDE.md', isDirectory: false, isSymlink: false }
]

function renderPane(props: React.ComponentProps<typeof EditWorkPane>) {
  // Why: the app mounts one TooltipProvider at the root; the folder preview tree's tooltips expect it.
  return render(
    <TooltipProvider>
      <ConfirmationDialogProvider>
        <EditWorkPane {...props} />
      </ConfirmationDialogProvider>
    </TooltipProvider>
  )
}

const GROUP = {
  id: 'group-1',
  name: 'Acme',
  parentPath: null,
  parentGroupId: null,
  createdFrom: 'manual',
  tabOrder: 0,
  isCollapsed: false,
  color: null,
  referenceFolderPaths: [],
  createdAt: 0,
  updatedAt: 0
} as ProjectGroup

const FOLDER = {
  id: 'fw-1',
  projectGroupId: GROUP.id,
  name: 'acme',
  folderPath: '/docs/acme',
  connectionId: null,
  linkedTask: null,
  isArchived: false,
  createdAt: 0
} as FolderWorkspace

describe('EditWorkPane', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    mocks.state.projectGroups = [GROUP]
    mocks.state.folderWorkspaces = [FOLDER]
    mocks.state.repos = []
    mocks.state.updateProjectGroup.mockClear()
    readDir.mockClear()
    Object.assign(window, {
      api: { fs: { readDir }, shell: { openPath: vi.fn() }, workRoomSends }
    })
  })

  afterEach(() => {
    cleanup()
  })

  it('shows the Work pre-filled and keeps Save disabled until something changes', () => {
    const { container } = renderPane({ groupId: 'group-1', onClose: () => {} })

    expect(container.querySelector('[data-edit-work-pane]')).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'Acme' })).toBeTruthy()
    expect(screen.getByDisplayValue('Acme')).toBeTruthy()
    expect(screen.getByDisplayValue('/docs/acme')).toBeTruthy()
    expect(container.querySelector<HTMLButtonElement>('[data-edit-work-save]')?.disabled).toBe(true)
  })

  it('previews the existing document folder without re-verifying it and hides dotfiles', async () => {
    renderPane({ groupId: 'group-1', onClose: () => {} })

    await waitFor(() => expect(screen.getByText('plan.md')).toBeTruthy())
    expect(readDir).toHaveBeenCalledWith({ dirPath: '/docs/acme', connectionId: undefined })
    expect(screen.getByText('Folder contents (2)')).toBeTruthy()
    expect(screen.queryByText('.obsidian')).toBeNull()
    expect(screen.getByText('plan.md').closest('button')).toBeNull()
    expect(mocks.state.fetchFolderWorkspacePathStatus).not.toHaveBeenCalled()
  })

  it('offers the PM guide checkbox only while the folder has no CLAUDE.md', async () => {
    const first = renderPane({ groupId: 'group-1', onClose: () => {} })
    await waitFor(() => expect(screen.getByText('plan.md')).toBeTruthy())
    expect(screen.getByRole('checkbox')).toBeTruthy()
    first.unmount()

    Object.assign(window, {
      api: { fs: { readDir: readDirWithGuide }, shell: { openPath: vi.fn() }, workRoomSends }
    })
    renderPane({ groupId: 'group-1', onClose: () => {} })
    await waitFor(() =>
      expect(screen.getByText('This folder already has a PM guide (CLAUDE.md).')).toBeTruthy()
    )
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('enables Save after a rename and persists it', async () => {
    const onClose = vi.fn()
    const { container } = renderPane({ groupId: 'group-1', onClose })

    fireEvent.change(screen.getByDisplayValue('Acme'), {
      target: { value: 'Acme v2' }
    })
    const save = container.querySelector<HTMLButtonElement>('[data-edit-work-save]')
    expect(save?.disabled).toBe(false)
    fireEvent.submit(container.querySelector('form') as HTMLFormElement)

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(mocks.state.updateProjectGroup).toHaveBeenCalledWith('group-1', {
      name: 'Acme v2'
    })
  })

  it('shows the linked messenger rooms as chips and saves an unlink without fetching anything', async () => {
    const room = {
      connectorId: 'portal-connector',
      source: 'messenger',
      fetchKey: 'buddy:1',
      allowDirectSend: false,
      linkedAt: 1
    } as const
    const direct = { ...room, kind: 'direct', ref: 'direct-2291', label: '김민수' } as const
    const group = {
      ...room,
      kind: 'group',
      ref: 'group-1',
      label: 'TF',
      fetchKey: 'room:1'
    } as const
    mocks.state.projectGroups = [{ ...GROUP, linkedSources: [direct, group] }]
    const loadWorkRoom = vi.fn()
    Object.assign(window, {
      api: {
        fs: { readDir },
        shell: { openPath: vi.fn() },
        intake: { loadWorkRoom },
        workRoomSends
      }
    })
    const onClose = vi.fn()
    const { container } = renderPane({ groupId: 'group-1', onClose })
    expect(screen.getByText('Messenger rooms')).toBeTruthy()
    expect(screen.getByTestId('work-messenger-group-warning')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Unlink TF' }))
    fireEvent.submit(container.querySelector('form') as HTMLFormElement)

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(mocks.state.updateProjectGroup).toHaveBeenCalledWith('group-1', {
      linkedSources: [direct]
    })
    expect(loadWorkRoom).not.toHaveBeenCalled()
  })

  it('explains when the Work is gone instead of rendering an empty form', () => {
    renderPane({ groupId: 'missing', onClose: () => {} })

    expect(screen.getByRole('heading', { name: 'Work not found' })).toBeTruthy()
    expect(screen.queryByRole('form')).toBeNull()
  })

  it('goes back on Back', () => {
    const onClose = vi.fn()
    renderPane({ groupId: 'group-1', onClose })

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  // Why (23 S3): the toggle saves on its own, so the pane's room list from when it opened is stale.
  it('never writes direct sending when it saves, after the toggle turned it on', async () => {
    const room = {
      connectorId: 'portal-connector',
      source: 'messenger',
      kind: 'direct',
      ref: 'direct-2291',
      label: '김민수',
      fetchKey: 'buddy:1',
      allowDirectSend: false,
      linkedAt: 1
    } as const
    mocks.state.projectGroups = [{ ...GROUP, linkedSources: [room] }]
    workRoomSends.setDirectSend.mockImplementation(async () => {
      // Main writes the Store; the store refresh follows.
      mocks.state.projectGroups = [
        { ...GROUP, linkedSources: [{ ...room, allowDirectSend: true }] }
      ]
      return { ok: true, groupId: 'group-1', room: { ...room }, allowDirectSend: true }
    })
    const onClose = vi.fn()
    const view = renderPane({ groupId: 'group-1', onClose })
    const save = () => view.container.querySelector<HTMLButtonElement>('[data-edit-work-save]')!

    fireEvent.click(screen.getByTestId('work-room-direct-send'))
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }))
    await waitFor(() =>
      expect(workRoomSends.setDirectSend).toHaveBeenCalledWith({
        groupId: 'group-1',
        room: 'direct-2291',
        allow: true
      })
    )
    view.rerender(
      <TooltipProvider>
        <ConfirmationDialogProvider>
          <EditWorkPane groupId="group-1" onClose={onClose} />
        </ConfirmationDialogProvider>
      </TooltipProvider>
    )
    await waitFor(() =>
      expect(screen.getByTestId('work-room-direct-send').getAttribute('aria-checked')).toBe('true')
    )
    expect(save().disabled).toBe(true)

    fireEvent.change(screen.getByDisplayValue('Acme'), { target: { value: 'Acme v2' } })
    fireEvent.submit(view.container.querySelector('form') as HTMLFormElement)

    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(mocks.state.updateProjectGroup).toHaveBeenCalledWith('group-1', { name: 'Acme v2' })
  })

  it('shows the Work’s send history below the form', async () => {
    renderPane({ groupId: 'group-1', onClose: () => {} })

    await waitFor(() => expect(screen.getByTestId('work-room-send-history')).toBeTruthy())
    expect(workRoomSends.list).toHaveBeenCalledWith({ groupId: 'group-1' })
    expect(screen.getByText('Nothing has been sent from this Work yet.')).toBeTruthy()
  })
})
