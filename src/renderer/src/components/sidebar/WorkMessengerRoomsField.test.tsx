// @vitest-environment happy-dom

import React, { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { IntakeChangedEvent, IntakeSourceView } from '../../../../shared/intake-hub-types'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'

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
      React.useContext(OpenContext).open ? <div data-testid="room-popover">{children}</div> : null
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
import { WorkMessengerRoomsField } from './WorkMessengerRoomsField'

function view(overrides: Partial<IntakeSourceView>): IntakeSourceView {
  return {
    ref: 'group-88123',
    label: '샘플 결제 포털 TF',
    kind: 'group',
    source: 'messenger',
    hasNew: false,
    fetchKey: 'room:5678',
    latest: null,
    counts: { pending: 0, registered: 0, excluded: 0 },
    ...overrides
  }
}

const GROUP_VIEW = view({})
const DIRECT_VIEW = view({
  ref: 'direct-2291',
  label: '김민수',
  kind: 'direct',
  fetchKey: 'buddy:1'
})
const MAILBOX_VIEW = view({ ref: 'mailbox', label: '받은편지함', kind: 'mailbox', source: 'mail' })
// Why: past the connector's recent rooms; only [Search all rooms] lists it (43).
const OLD_VIEW = view({ ref: 'group-901', label: '작년 프로젝트방', fetchKey: 'room:901' })

function linked(viewOf: IntakeSourceView, linkedAt = 1): WorkLinkedSource {
  return {
    connectorId: 'portal-connector',
    source: viewOf.source,
    kind: viewOf.kind as WorkLinkedSource['kind'],
    ref: viewOf.ref,
    label: viewOf.label,
    fetchKey: viewOf.fetchKey!,
    allowDirectSend: false,
    linkedAt
  }
}

let listeners: ((event: IntakeChangedEvent) => void)[]
const intake = {
  settings: vi.fn(async () => ({ connectorId: 'portal-connector' })),
  sources: vi.fn(),
  allSources: vi.fn(),
  onChanged: vi.fn((listener: (event: IntakeChangedEvent) => void) => {
    listeners.push(listener)
    return () => {
      listeners = listeners.filter((entry) => entry !== listener)
    }
  })
}

function Harness({
  initial,
  onChange
}: {
  initial: WorkLinkedSource[]
  onChange: (next: WorkLinkedSource[]) => void
}): React.JSX.Element {
  const [value, setValue] = useState(initial)
  return (
    <WorkMessengerRoomsField
      value={value}
      onChange={(next) => {
        onChange(next)
        setValue(next)
      }}
    />
  )
}

function openPicker(): void {
  // Why: each linked chip also has a notice-mode select (a combobox); the picker is the one without a test id.
  const picker = screen.getAllByRole('combobox').find((el) => !el.dataset.testid)
  fireEvent.click(picker!)
}

describe('WorkMessengerRoomsField', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    listeners = []
    intake.settings.mockClear()
    intake.sources.mockReset()
    intake.allSources.mockReset()
    intake.allSources.mockResolvedValue({
      ok: true,
      sources: [GROUP_VIEW, DIRECT_VIEW, MAILBOX_VIEW, OLD_VIEW],
      errors: [],
      complete: true
    })
    intake.sources.mockResolvedValue({
      ok: true,
      sources: [GROUP_VIEW, DIRECT_VIEW, MAILBOX_VIEW],
      errors: []
    })
    Object.assign(window, { api: { intake } })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('asks the connector only once opened, never offers a mailbox, and links the picked room', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234)
    const onChange = vi.fn()
    render(<Harness initial={[]} onChange={onChange} />)
    expect(intake.sources).not.toHaveBeenCalled()

    openPicker()
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))
    expect(screen.queryByText('받은편지함')).toBeNull()
    expect(screen.queryByTestId('work-messenger-group-warning')).toBeNull()

    fireEvent.click(screen.getByRole('option', { name: /샘플 결제 포털 TF/ }))

    expect(onChange).toHaveBeenLastCalledWith([linked(GROUP_VIEW, 1234)])
    expect(screen.getByTestId('work-messenger-room-chips').textContent).toContain(
      '샘플 결제 포털 TF'
    )
    expect(screen.getByTestId('work-messenger-group-warning').textContent).toContain(
      "readable by this Work's agents"
    )
  })

  it('lists every room only when the user asks, then links a room past the recent ones', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234)
    const onChange = vi.fn()
    render(<Harness initial={[]} onChange={onChange} />)
    openPicker()
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))
    fireEvent.change(screen.getByPlaceholderText('Search rooms by name'), {
      target: { value: '작년' }
    })
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(intake.allSources).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Search all rooms, not just recent ones' }))

    await waitFor(() => expect(screen.getByText('Showing all 3 rooms.')).toBeTruthy())
    fireEvent.click(screen.getByRole('option', { name: /작년 프로젝트방/ }))
    expect(onChange).toHaveBeenLastCalledWith([linked(OLD_VIEW, 1234)])
    expect(intake.allSources).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: /Search all rooms/ })).toBeNull()

    // Why: a round's refresh must not swap every room back for the recent ones, nor list every room again.
    for (const listener of listeners) {
      listener({ reason: 'round-finished', pendingCount: 0, runningRound: null })
    }
    expect(intake.sources).toHaveBeenCalledTimes(1)
    expect(intake.allSources).toHaveBeenCalledTimes(1)
  })

  it('keeps the recent rooms and says why when every room cannot be listed', async () => {
    intake.allSources.mockResolvedValueOnce({
      ok: false,
      reason: 'failed',
      errorKind: 'all-sources-unsupported',
      message: 'old',
      exitCode: 2
    })
    render(<Harness initial={[]} onChange={vi.fn()} />)
    openPicker()
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))

    fireEvent.click(screen.getByRole('button', { name: /Search all rooms/ }))

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'The connector is too old to list every room. Update portal-connector to find older rooms.'
      )
    )
    expect(screen.getAllByRole('option')).toHaveLength(2)
  })

  it('says when the connector stopped at its page limit', async () => {
    intake.allSources.mockResolvedValueOnce({
      ok: true,
      sources: [GROUP_VIEW, OLD_VIEW],
      errors: [],
      complete: false
    })
    render(<Harness initial={[]} onChange={vi.fn()} />)
    openPicker()
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))

    fireEvent.click(screen.getByRole('button', { name: /Search all rooms/ }))

    await waitFor(() =>
      expect(
        screen.getByText('Showing the first 2 rooms; the connector stopped at its page limit.')
      ).toBeTruthy()
    )
  })

  it('narrows the list by name', async () => {
    render(<Harness initial={[]} onChange={vi.fn()} />)
    openPicker()
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))

    fireEvent.change(screen.getByPlaceholderText('Search rooms by name'), {
      target: { value: '김민' }
    })

    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['김민수1:1'])
  })

  it("unlinks with a chip's X or by picking the room again; the warning leaves with the last group room", async () => {
    const onChange = vi.fn()
    render(<Harness initial={[linked(GROUP_VIEW), linked(DIRECT_VIEW)]} onChange={onChange} />)
    expect(screen.getByTestId('work-messenger-group-warning')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Unlink 샘플 결제 포털 TF' }))
    expect(onChange).toHaveBeenLastCalledWith([linked(DIRECT_VIEW)])
    expect(screen.queryByTestId('work-messenger-group-warning')).toBeNull()

    openPicker()
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))
    fireEvent.click(screen.getByRole('option', { name: /김민수/ }))
    expect(onChange).toHaveBeenLastCalledWith([])
    expect(screen.queryByTestId('work-messenger-room-chips')).toBeNull()
  })

  it('stops at 30 rooms but still lets a linked one be unlinked', async () => {
    const thirty = [
      linked(DIRECT_VIEW),
      ...Array.from({ length: 29 }, (_, index) =>
        linked(view({ ref: `direct-${index}`, kind: 'direct', fetchKey: `buddy:${index}` }))
      )
    ]
    render(<Harness initial={thirty} onChange={vi.fn()} />)
    expect(screen.getByText('A Work links up to 30 rooms. Unlink one to add another.')).toBeTruthy()

    openPicker()
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))
    expect(
      (screen.getByRole('option', { name: /샘플 결제 포털 TF/ }) as HTMLButtonElement).disabled
    ).toBe(true)
    expect((screen.getByRole('option', { name: /김민수/ }) as HTMLButtonElement).disabled).toBe(
      false
    )
  })

  it('says a running round holds the connector, then lists the rooms once the round ends', async () => {
    intake.sources.mockResolvedValueOnce({
      ok: false,
      reason: 'busy',
      errorKind: 'round-running',
      message: 'round',
      exitCode: null
    })
    render(<Harness initial={[]} onChange={vi.fn()} />)
    openPicker()
    await waitFor(() =>
      expect(screen.getByText('A check is running. This refreshes when it finishes.')).toBeTruthy()
    )

    for (const listener of listeners) {
      listener({ reason: 'round-finished', pendingCount: 0, runningRound: null })
    }

    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))
    expect(intake.sources).toHaveBeenCalledTimes(2)
  })

  it('explains that rooms are listed only on this desktop when a remote runtime is focused', async () => {
    intake.sources.mockRejectedValueOnce(
      new Error("Error invoking remote method 'intake:sources': Error: intake_unavailable: remote")
    )
    render(<Harness initial={[linked(DIRECT_VIEW)]} onChange={vi.fn()} />)
    openPicker()

    await waitFor(() =>
      expect(
        screen.getByText('The integration hub runs only on this desktop, not on a remote runtime.')
      ).toBeTruthy()
    )
    expect(screen.getByRole('button', { name: 'Unlink 김민수' })).toBeTruthy()
  })

  it('says the same on the web client, whose preload answers intake calls with undefined', async () => {
    intake.sources.mockResolvedValueOnce(undefined)
    render(<Harness initial={[]} onChange={vi.fn()} />)
    openPicker()

    await waitFor(() =>
      expect(
        screen.getByText('The integration hub runs only on this desktop, not on a remote runtime.')
      ).toBeTruthy()
    )
  })
})
