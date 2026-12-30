// @vitest-environment happy-dom

import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IntakeSourceView } from '../../../../shared/intake-hub-types'
import type { ProjectGroup } from '../../../../shared/types'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'

const mocks = vi.hoisted(() => ({
  state: {
    projectGroups: [] as ProjectGroup[],
    updateProjectGroup: vi.fn(async (_groupId: string, _updates: unknown) => true)
  },
  toastSuccess: vi.fn()
}))

vi.mock('@/store', () => {
  const useAppStore = Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state }
  )
  return { useAppStore }
})

vi.mock('sonner', () => ({ toast: { success: mocks.toastSuccess } }))

// Why: Radix portals and cmdk scrolling are not under test; the open state still flows through the trigger.
vi.mock('@/components/ui/popover', () => {
  const OpenContext = React.createContext({ open: false, toggle: () => {} })
  return {
    Popover: ({
      open,
      onOpenChange,
      children
    }: {
      open: boolean
      onOpenChange: (open: boolean) => void
      children: React.ReactNode
    }) => {
      const value = React.useMemo(
        () => ({ open, toggle: () => onOpenChange(!open) }),
        [open, onOpenChange]
      )
      return <OpenContext.Provider value={value}>{children}</OpenContext.Provider>
    },
    PopoverTrigger: ({ children }: { children: React.ReactNode }) => {
      const { toggle } = React.useContext(OpenContext)
      return <div onClickCapture={toggle}>{children}</div>
    },
    PopoverContent: ({ children }: { children: React.ReactNode }) =>
      React.useContext(OpenContext).open ? <div>{children}</div> : null
  }
})

vi.mock('@/components/ui/command', () => ({
  Command: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CommandEmpty: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CommandInput: ({
    value,
    onValueChange,
    placeholder
  }: {
    value: string
    onValueChange: (value: string) => void
    placeholder: string
  }) => (
    <input
      value={value}
      placeholder={placeholder}
      onChange={(event) => onValueChange(event.target.value)}
    />
  ),
  CommandList: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CommandItem: ({
    children,
    disabled,
    onSelect
  }: {
    children: React.ReactNode
    disabled?: boolean
    onSelect: () => void
  }) => (
    <button type="button" role="option" disabled={disabled} onClick={onSelect}>
      {children}
    </button>
  )
}))

import { i18n } from '@/i18n/i18n'
import { IntakeLinkRoomToWork } from './IntakeLinkRoomToWork'

const ROOM_VIEW: IntakeSourceView = {
  ref: 'group-88123',
  label: '샘플 결제 포털 TF',
  kind: 'group',
  source: 'messenger',
  hasNew: true,
  fetchKey: 'room:5678',
  latest: null,
  counts: { pending: 0, registered: 0, excluded: 0 }
}

function room(ref: string, extra: Partial<WorkLinkedSource> = {}): WorkLinkedSource {
  return {
    connectorId: 'portal-connector',
    source: 'messenger',
    kind: 'direct',
    ref,
    label: ref,
    fetchKey: `buddy:${ref}`,
    allowDirectSend: false,
    linkedAt: 1,
    ...extra
  }
}

function work(id: string, name: string, overrides: Partial<ProjectGroup> = {}): ProjectGroup {
  return {
    id,
    name,
    parentPath: null,
    parentGroupId: null,
    createdFrom: 'manual',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    referenceFolderPaths: [],
    createdAt: 0,
    updatedAt: 0,
    ...overrides
  } as ProjectGroup
}

const THIS_ROOM = room('group-88123', {
  kind: 'group',
  label: '샘플 결제 포털 TF',
  fetchKey: 'room:5678'
})
const OPEN = work('w-open', '인증서 교체', { linkedSources: [room('direct-1')] })
const LINKED = work('w-linked', '포털 점검', { linkedSources: [THIS_ROOM] })
const FULL = work('w-full', '큰 일', {
  linkedSources: Array.from({ length: 30 }, (_, index) => room(`direct-${index}`))
})
const FOLDER_SCAN = work('scan', 'code', { createdFrom: 'folder-scan' })

const intake = {
  settings: vi.fn(async () => ({ connectorId: 'portal-connector' })),
  loadWorkRoom: vi.fn(async () => ({ ok: true, job: { id: 'job-1' }, alreadyRunning: false }))
}

async function openPicker(): Promise<void> {
  await waitFor(() =>
    expect((screen.getByTestId('intake-link-room') as HTMLButtonElement).disabled).toBe(false)
  )
  fireEvent.click(screen.getByTestId('intake-link-room'))
}

describe('IntakeLinkRoomToWork', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    mocks.state.projectGroups = [OPEN, LINKED, FULL, FOLDER_SCAN]
    mocks.state.updateProjectGroup.mockReset()
    mocks.state.updateProjectGroup.mockResolvedValue(true)
    mocks.toastSuccess.mockClear()
    intake.loadWorkRoom.mockClear()
    intake.settings.mockClear()
    Object.assign(window, { api: { intake } })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('names the Works that already link the room and marks them in the list', async () => {
    render(<IntakeLinkRoomToWork source={ROOM_VIEW} />)

    await waitFor(() =>
      expect(screen.getByTestId('intake-room-linked-works').textContent).toBe('Linked to 포털 점검')
    )
    await openPicker()

    const options = screen.getAllByRole('option') as HTMLButtonElement[]
    expect(options.map((option) => [option.textContent, option.disabled])).toEqual([
      ['인증서 교체', false],
      ['포털 점검Linked', true],
      ['큰 일30 rooms linked', true]
    ])
  })

  it('appends the room to the picked Work, then starts its 14-day load in the background', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(5000)
    render(<IntakeLinkRoomToWork source={ROOM_VIEW} />)
    await openPicker()

    fireEvent.click(screen.getByRole('option', { name: '인증서 교체' }))

    await waitFor(() => expect(intake.loadWorkRoom).toHaveBeenCalledTimes(1))
    expect(mocks.state.updateProjectGroup).toHaveBeenCalledWith('w-open', {
      linkedSources: [room('direct-1'), { ...THIS_ROOM, linkedAt: 5000 }]
    })
    expect(intake.loadWorkRoom).toHaveBeenCalledWith({
      groupId: 'w-open',
      room: 'group-88123',
      days: 14
    })
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Room linked to 인증서 교체', {
      description: "Fetching its last 14 days for the Work's agents."
    })
  })

  it('reports a refused save and starts no load', async () => {
    mocks.state.updateProjectGroup.mockResolvedValue(false)
    render(<IntakeLinkRoomToWork source={ROOM_VIEW} />)
    await openPicker()

    fireEvent.click(screen.getByRole('option', { name: '인증서 교체' }))

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe('The room could not be linked. Try again.')
    )
    expect(intake.loadWorkRoom).not.toHaveBeenCalled()
  })

  it('offers nothing for a mailbox or a room the connector gave no fetch key', () => {
    const { container: mailbox } = render(
      <IntakeLinkRoomToWork
        source={{ ...ROOM_VIEW, ref: 'mailbox', kind: 'mailbox', source: 'mail' }}
      />
    )
    const { container: keyless } = render(
      <IntakeLinkRoomToWork source={{ ...ROOM_VIEW, fetchKey: null }} />
    )

    expect(mailbox.innerHTML).toBe('')
    expect(keyless.innerHTML).toBe('')
    expect(intake.settings).not.toHaveBeenCalled()
  })
})
