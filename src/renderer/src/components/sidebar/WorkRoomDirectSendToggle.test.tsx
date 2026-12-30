// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'

const mocks = vi.hoisted(() => ({
  state: { setContextualToursBlockingSurfaceVisible: vi.fn() },
  toastError: vi.fn()
}))

vi.mock('@/store', () => {
  const useAppStore = Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state }
  )
  return { useAppStore }
})

vi.mock('sonner', () => ({ toast: { error: mocks.toastError } }))

import { i18n } from '@/i18n/i18n'
import { ConfirmationDialogProvider } from '@/components/confirmation-dialog'
import { WorkMessengerRoomsField } from './WorkMessengerRoomsField'

const BASE = {
  connectorId: 'portal-connector',
  source: 'messenger',
  allowDirectSend: false,
  linkedAt: 1
} as const
const DIRECT: WorkLinkedSource = {
  ...BASE,
  kind: 'direct',
  ref: 'direct-2291',
  label: '김민수',
  fetchKey: 'buddy:1'
}
const GROUP: WorkLinkedSource = {
  ...BASE,
  kind: 'group',
  ref: 'group-88123',
  label: '샘플 결제 포털 TF',
  fetchKey: 'room:5678'
}
const NEW_ROOM: WorkLinkedSource = {
  ...BASE,
  kind: 'direct',
  ref: 'direct-77',
  label: '이서연',
  fetchKey: 'buddy:77'
}

const setDirectSend = vi.fn()

function renderField(
  value: WorkLinkedSource[],
  savedWork?: { id: string; linkedSources: WorkLinkedSource[] }
) {
  return render(
    <ConfirmationDialogProvider>
      <WorkMessengerRoomsField value={value} onChange={() => {}} savedWork={savedWork} />
    </ConfirmationDialogProvider>
  )
}

function toggle(ref: string): HTMLElement {
  const found = screen
    .getAllByTestId('work-room-direct-send')
    .find((element) => element.dataset.room === ref)
  if (!found) {
    throw new Error(`no toggle for ${ref}`)
  }
  return found
}

function checked(element: HTMLElement): boolean {
  return element.getAttribute('aria-checked') === 'true'
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  setDirectSend.mockReset()
  setDirectSend.mockImplementation(
    async (args: { groupId: string; room: string; allow: boolean }) => ({
      ok: true,
      groupId: args.groupId,
      room: { ref: args.room, label: '', kind: 'direct' },
      allowDirectSend: args.allow
    })
  )
  mocks.toastError.mockClear()
  Object.assign(window, { api: { workRoomSends: { setDirectSend } } })
})

afterEach(() => {
  cleanup()
})

describe('Direct send for all agents switch on a linked room chip', () => {
  it('is absent where the Work is not saved yet (creation)', () => {
    renderField([DIRECT])

    expect(screen.queryByTestId('work-room-direct-send')).toBeNull()
  })

  it('asks before turning it on, then saves at once through its own call', async () => {
    renderField([DIRECT, GROUP], { id: 'w1', linkedSources: [DIRECT, GROUP] })
    expect(checked(toggle('direct-2291'))).toBe(false)

    fireEvent.click(toggle('direct-2291'))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain(
      'Every agent of this Work will be able to send messages to 김민수 without your review.'
    )
    fireEvent.click(within(dialog).getByRole('button', { name: 'Turn on' }))

    await waitFor(() =>
      expect(setDirectSend).toHaveBeenCalledWith({
        groupId: 'w1',
        room: 'direct-2291',
        allow: true
      })
    )
    await waitFor(() => expect(checked(toggle('direct-2291'))).toBe(true))
  })

  it('says plainly that a group room means everyone in it sees the message', async () => {
    renderField([GROUP], { id: 'w1', linkedSources: [GROUP] })

    fireEvent.click(toggle('group-88123'))
    const dialog = await screen.findByRole('dialog')

    expect(dialog.textContent).toContain(
      '샘플 결제 포털 TF is a group room. Every agent of this Work will be able to post messages everyone in it sees, without your review.'
    )
  })

  it('leaves it off when the user cancels', async () => {
    renderField([DIRECT], { id: 'w1', linkedSources: [DIRECT] })

    fireEvent.click(toggle('direct-2291'))
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' })
    )

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(setDirectSend).not.toHaveBeenCalled()
    expect(checked(toggle('direct-2291'))).toBe(false)
  })

  it('turns it off without asking', async () => {
    const on = { ...DIRECT, allowDirectSend: true }
    renderField([DIRECT], { id: 'w1', linkedSources: [on] })
    expect(checked(toggle('direct-2291'))).toBe(true)

    fireEvent.click(toggle('direct-2291'))

    await waitFor(() =>
      expect(setDirectSend).toHaveBeenCalledWith({
        groupId: 'w1',
        room: 'direct-2291',
        allow: false
      })
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(checked(toggle('direct-2291'))).toBe(false))
  })

  it('is held for a room linked in this edit until the Work is saved, and says so', () => {
    renderField([DIRECT, NEW_ROOM], { id: 'w1', linkedSources: [DIRECT] })

    expect((toggle('direct-77') as HTMLButtonElement).disabled).toBe(true)
    expect((toggle('direct-2291') as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByTestId('work-messenger-unsaved-note').textContent).toBe(
      'Save the Work first to turn on direct send for all agents or pick who is notified for a newly linked room.'
    )
  })

  it('stays as it was and says why when the save is refused', async () => {
    setDirectSend.mockResolvedValue({
      ok: false,
      reason: 'room-not-linked',
      errorKind: 'room-not-linked',
      message: 'gone'
    })
    const on = { ...DIRECT, allowDirectSend: true }
    renderField([DIRECT], { id: 'w1', linkedSources: [on] })

    fireEvent.click(toggle('direct-2291'))

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        'This room is no longer linked to the Work. Reopen the Work to see its rooms.'
      )
    )
    expect(checked(toggle('direct-2291'))).toBe(true)
  })
})
