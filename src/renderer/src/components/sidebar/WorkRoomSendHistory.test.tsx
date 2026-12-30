// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  WorkRoomSendChangedEvent,
  WorkRoomSendRecord,
  WorkRoomSendsView
} from '../../../../shared/work-room-send-types'

const mocks = vi.hoisted(() => ({
  state: { openIntakePage: vi.fn() }
}))

vi.mock('@/store', () => {
  const useAppStore = Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state }
  )
  return { useAppStore }
})

import { i18n } from '@/i18n/i18n'
import { WorkRoomSendHistory } from './WorkRoomSendHistory'

function record(overrides: Partial<WorkRoomSendRecord> = {}): WorkRoomSendRecord {
  return {
    id: 'send-1',
    workId: 'w1',
    room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
    mode: 'direct',
    reviewReason: null,
    state: 'sent',
    text: '배포는 18시입니다. 점검 공지는 따로 보내겠습니다.',
    editedText: null,
    sentText: '배포는 18시입니다. 점검 공지는 따로 보내겠습니다.\n\n[AI 작성]',
    cmid: 1,
    createdAt: Date.UTC(2026, 9, 15, 3, 0),
    decidedAt: Date.UTC(2026, 9, 15, 3, 0),
    attemptedAt: Date.UTC(2026, 9, 15, 3, 0),
    sentAt: Date.UTC(2026, 9, 15, 3, 1),
    portal: {
      status: 200,
      code: '200',
      messageId: '99887766',
      body: { code: '200', data: { id: 99887766 } },
      bodyTruncated: false
    },
    error: null,
    ...overrides
  }
}

const SENT = record()
const UNKNOWN = record({
  id: 'send-2',
  mode: 'review',
  reviewReason: 'requested',
  state: 'unknown',
  editedText: '고친 본문',
  sentAt: null,
  portal: {
    status: 502,
    code: null,
    messageId: null,
    body: '<html>bad gateway',
    bodyTruncated: true
  },
  error: { kind: 'server', message: '포털이 502 로 응답했습니다', delivered: 'unknown' }
})

let view: WorkRoomSendsView
let listeners: ((event: WorkRoomSendChangedEvent) => void)[]
const list = vi.fn(async (_args: { groupId: string }): Promise<unknown> => ({ ok: true, ...view }))

beforeEach(async () => {
  await i18n.changeLanguage('en')
  view = {
    group: { id: 'w1', name: '샘플 결제 포털 인증서', status: 'in-progress' },
    pending: [record({ id: 'draft-1', state: 'pending-review', mode: 'review' })],
    recent: [UNKNOWN, SENT]
  }
  listeners = []
  list.mockClear()
  mocks.state.openIntakePage.mockReset()
  Object.assign(window, {
    api: {
      workRoomSends: {
        list,
        onChanged: (callback: (event: WorkRoomSendChangedEvent) => void) => {
          listeners.push(callback)
          return () => {}
        }
      }
    }
  })
})

afterEach(() => {
  cleanup()
})

function rows(): HTMLElement[] {
  return screen.getAllByTestId('work-room-send-history-row')
}

describe('WorkRoomSendHistory', () => {
  it('lists each send with its room, kind, way, state, and the start of its body', async () => {
    render(<WorkRoomSendHistory groupId="w1" />)

    await waitFor(() => expect(rows()).toHaveLength(2))
    expect(list).toHaveBeenCalledWith({ groupId: 'w1' })
    const unknown = within(rows()[0])
    expect(unknown.getByText('샘플 결제 포털 TF')).toBeTruthy()
    expect(unknown.getByText('Group')).toBeTruthy()
    expect(unknown.getByText('Reviewed')).toBeTruthy()
    expect(unknown.getByText('Check the messenger')).toBeTruthy()
    expect(unknown.getByText('고친 본문')).toBeTruthy()
    const sent = within(rows()[1])
    expect(sent.getByText('Direct')).toBeTruthy()
    expect(sent.getByText('Sent')).toBeTruthy()
  })

  it('opens a send to its whole body and the portal answer', async () => {
    render(<WorkRoomSendHistory groupId="w1" />)
    await waitFor(() => expect(rows()).toHaveLength(2))

    fireEvent.click(within(rows()[1]).getByRole('button'))
    const opened = within(rows()[1])
    expect(opened.getByTestId('work-room-send-history-body').textContent).toBe(
      '배포는 18시입니다. 점검 공지는 따로 보내겠습니다.\n\n[AI 작성]'
    )
    expect(opened.getByTestId('work-room-send-portal').textContent).toContain(
      'Portal answer: HTTP 200 · code 200 · message 99887766'
    )

    fireEvent.click(within(rows()[0]).getByRole('button'))
    const unknown = within(rows()[0])
    expect(unknown.getByTestId('work-room-send-portal').textContent).toContain(
      'HTTP 502 (the portal’s answer was cut at 4 KB)'
    )
    expect(unknown.getByText('The portal answered with an error.')).toBeTruthy()
  })

  // Why (contract §5-1): the portal answers 401 for unknown paths too, and the group send path is unverified.
  it('tells a group room auth-required apart from a 1:1 one in the opened record', async () => {
    const authFailure = {
      state: 'failed' as const,
      sentAt: null,
      portal: null,
      error: { kind: 'auth-required', message: '401', delivered: 'no' as const }
    }
    view = {
      ...view,
      recent: [
        record({ id: 'send-g', ...authFailure }),
        record({
          id: 'send-d',
          room: { ref: 'direct-2291', label: '김민수', kind: 'direct' },
          ...authFailure
        })
      ]
    }
    render(<WorkRoomSendHistory groupId="w1" />)
    await waitFor(() => expect(rows()).toHaveLength(2))

    fireEvent.click(within(rows()[0]).getByRole('button'))
    fireEvent.click(within(rows()[1]).getByRole('button'))

    expect(rows()[0].textContent).toContain(
      'The group-room send path is not verified yet, so this may be a path problem rather than the session'
    )
    expect(rows()[1].textContent).toContain(
      'The portal answered that the session is not valid (auth-required). Check the session in the integration hub.'
    )
    expect(rows()[1].textContent).not.toContain('group-room send path')
  })

  it('counts the waiting drafts and links to Messages to send', async () => {
    render(<WorkRoomSendHistory groupId="w1" />)

    await waitFor(() =>
      expect(screen.getByTestId('work-room-send-history-pending').textContent).toContain(
        'Drafts waiting for your review: 1'
      )
    )
    fireEvent.click(screen.getByTestId('work-room-send-history-open-drafts'))
    expect(mocks.state.openIntakePage).toHaveBeenCalledWith('drafts')
  })

  it("reloads on this Work's send changes only", async () => {
    render(<WorkRoomSendHistory groupId="w1" />)
    await waitFor(() => expect(rows()).toHaveLength(2))

    act(() =>
      listeners.forEach((listener) =>
        listener({ groupId: 'w2', send: SENT, previousState: 'sending', pendingCount: 0 })
      )
    )
    expect(list).toHaveBeenCalledTimes(1)
    view = { ...view, pending: [], recent: [record({ id: 'send-3' }), UNKNOWN, SENT] }
    act(() =>
      listeners.forEach((listener) =>
        listener({ groupId: 'w1', send: SENT, previousState: 'sending', pendingCount: 0 })
      )
    )

    await waitFor(() => expect(rows()).toHaveLength(3))
    expect(screen.queryByTestId('work-room-send-history-pending')).toBeNull()
  })

  it('shows nothing where sends are not available', async () => {
    list.mockResolvedValueOnce({ ok: false, reason: 'not-available', errorKind: 'x', message: '' })
    const { container } = render(<WorkRoomSendHistory groupId="w1" />)

    await waitFor(() => expect(list).toHaveBeenCalled())
    await waitFor(() => expect(container.innerHTML).toBe(''))
  })
})
