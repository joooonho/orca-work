// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'
import type { WorkRoomGrantView } from '../../../../shared/work-room-grant-views'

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
import { WorkRoomGrantsControl } from './WorkRoomGrantsControl'

const ROOM: WorkLinkedSource = {
  connectorId: 'portal-connector',
  source: 'messenger',
  allowDirectSend: false,
  linkedAt: 1,
  kind: 'direct',
  ref: 'direct-2291',
  label: '김민수',
  fetchKey: 'buddy:1'
}

const GRANT: WorkRoomGrantView = {
  id: 'grant-1',
  room: 'direct-2291',
  level: 'send',
  origin: 'grant',
  purpose: null,
  paneKey: 'tab:pm',
  handle: 'term_pm',
  state: 'live',
  createdAt: 1,
  expiresAt: null
}

const api = {
  list: vi.fn(),
  terminals: vi.fn(),
  grant: vi.fn(),
  revoke: vi.fn()
}

function renderControl(options: { unsaved?: boolean } = {}) {
  return render(
    <ConfirmationDialogProvider>
      <WorkRoomGrantsControl groupId="w1" room={ROOM} saved={options.unsaved ? undefined : ROOM} />
    </ConfirmationDialogProvider>
  )
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  for (const fn of Object.values(api)) {
    fn.mockReset()
  }
  api.list.mockResolvedValue({ ok: true, group: { id: 'w1', name: 'W' }, grants: [GRANT] })
  api.terminals.mockResolvedValue({
    ok: true,
    terminals: [{ handle: 'term_pm', title: 'PM', workspaceLabel: '문서함', agent: true }]
  })
  api.revoke.mockResolvedValue({ ok: true, group: { id: 'w1', name: 'W' }, room: '', revoked: [] })
  Object.assign(window, { api: { workRoomGrants: api } })
})

afterEach(() => {
  cleanup()
})

describe('room receivers on a linked room chip (36)', () => {
  it('counts the receivers and lists them by terminal with their level', async () => {
    renderControl()

    await waitFor(() =>
      expect(screen.getByTestId('work-room-grants').textContent).toContain('1 notified')
    )
    fireEvent.click(screen.getByTestId('work-room-grants'))

    const rows = await screen.findByTestId('work-room-grant-rows')
    expect(rows.textContent).toContain('PM')
    expect(rows.textContent).toContain('Notice + direct send')
    expect(rows.textContent).toContain('문서함')
  })

  it('revokes a receiver at once through its own call', async () => {
    renderControl()
    fireEvent.click(await screen.findByTestId('work-room-grants'))

    fireEvent.click(await screen.findByLabelText('Stop notifying PM'))

    await waitFor(() =>
      expect(api.revoke).toHaveBeenCalledWith({
        groupId: 'w1',
        room: 'direct-2291',
        grantId: 'grant-1'
      })
    )
  })

  it('is disabled for a room linked in this edit and not saved yet', () => {
    renderControl({ unsaved: true })

    expect((screen.getByTestId('work-room-grants') as HTMLButtonElement).disabled).toBe(true)
    expect(api.list).not.toHaveBeenCalled()
  })
})
