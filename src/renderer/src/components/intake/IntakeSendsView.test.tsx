// @vitest-environment happy-dom

import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  WorkRoomPendingDraft,
  WorkRoomSendChangedEvent,
  WorkRoomSendRecord
} from '../../../../shared/work-room-send-types'

const mocks = vi.hoisted(() => ({
  state: { setContextualToursBlockingSurfaceVisible: vi.fn() }
}))

vi.mock('@/store', () => {
  const useAppStore = Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state }
  )
  return { useAppStore }
})

import { i18n } from '@/i18n/i18n'
import { ConfirmationDialogProvider } from '@/components/confirmation-dialog'
import { IntakeSendsView } from './IntakeSendsView'
import { useWorkRoomDrafts } from './use-work-room-drafts'

function record(overrides: Partial<WorkRoomSendRecord> = {}): WorkRoomSendRecord {
  return {
    id: 'send-1',
    workId: 'w1',
    room: { ref: 'direct-2291', label: '김민수', kind: 'direct' },
    mode: 'review',
    reviewReason: 'requested',
    state: 'pending-review',
    text: '배포는 18시입니다.',
    editedText: null,
    sentText: '배포는 18시입니다.\n\n[AI 작성]',
    cmid: 1,
    createdAt: Date.UTC(2026, 9, 15, 3, 0),
    decidedAt: null,
    attemptedAt: null,
    sentAt: null,
    portal: null,
    error: null,
    ...overrides
  }
}

const DIRECT = record()
const GROUP = record({
  id: 'send-2',
  room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
  reviewReason: 'direct-send-off',
  createdAt: DIRECT.createdAt + 1000
})

let pending: WorkRoomPendingDraft[]
let listeners: ((event: WorkRoomSendChangedEvent) => void)[]
const api = {
  listPending: vi.fn(async () => ({ ok: true as const, drafts: pending })),
  approve: vi.fn(),
  discard: vi.fn(),
  onChanged: (callback: (event: WorkRoomSendChangedEvent) => void) => {
    listeners.push(callback)
    return () => {
      listeners = listeners.filter((entry) => entry !== callback)
    }
  }
}

function Harness(): React.JSX.Element {
  return <IntakeSendsView drafts={useWorkRoomDrafts()} />
}

function renderView() {
  return render(
    <ConfirmationDialogProvider>
      <Harness />
    </ConfirmationDialogProvider>
  )
}

/** Main's side of a state change: the record moves, the list follows, the event fires. */
function change(next: WorkRoomSendRecord, previousState: WorkRoomSendRecord['state'] | null) {
  pending = pending.filter((entry) => entry.send.id !== next.id || next.state === 'pending-review')
  act(() => {
    for (const listener of listeners) {
      listener({ groupId: next.workId, send: next, previousState, pendingCount: pending.length })
    }
  })
}

function card(sendId: string): HTMLElement {
  const found = screen
    .getAllByTestId('work-room-draft')
    .find((element) => element.dataset.send === sendId)
  if (!found) {
    throw new Error(`no card ${sendId}`)
  }
  return found
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  pending = [
    { work: { id: 'w1', name: '샘플 결제 포털 인증서' }, send: DIRECT },
    { work: { id: 'w1', name: '샘플 결제 포털 인증서' }, send: GROUP }
  ]
  listeners = []
  api.listPending.mockClear()
  api.approve.mockReset()
  api.discard.mockReset()
  Object.assign(window, { api: { workRoomSends: api } })
})

afterEach(() => {
  cleanup()
})

describe('Messages to send: a draft card', () => {
  it('shows the Work, the room and its kind, and why the draft came to review', async () => {
    renderView()

    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))
    const direct = within(card('send-1'))
    expect(direct.getByText('샘플 결제 포털 인증서')).toBeTruthy()
    expect(direct.getByText('김민수')).toBeTruthy()
    expect(direct.getByText('1:1')).toBeTruthy()
    expect(direct.getByText('The PM asked for your review.')).toBeTruthy()
    const group = within(card('send-2'))
    expect(group.getByText('Group')).toBeTruthy()
    expect(
      group.getByText('The PM tried to send directly, but direct sending is off for this room.')
    ).toBeTruthy()
  })

  it('lets the user edit the body, under which the [AI 작성] line cannot be edited', async () => {
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))
    const draft = within(card('send-1'))

    const body = draft.getByTestId('work-room-draft-body') as HTMLTextAreaElement
    expect(body.value).toBe('배포는 18시입니다.')
    expect(body.value).not.toContain('[AI 작성]')
    const mark = draft.getByTestId('work-room-draft-mark')
    expect(mark.textContent).toContain('[AI 작성]')
    expect(mark.querySelector('input, textarea, [contenteditable="true"]')).toBeNull()

    fireEvent.change(body, { target: { value: '배포는 19시로 미룹니다.' } })
    expect(body.value).toBe('배포는 19시로 미룹니다.')
  })

  it('sends an untouched 1:1 draft at once, without text and without asking', async () => {
    api.approve.mockResolvedValue({ ok: true, send: { ...DIRECT, state: 'sending' } })
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))

    fireEvent.click(within(card('send-1')).getByTestId('work-room-draft-send'))

    await waitFor(() => expect(api.approve).toHaveBeenCalledWith({ sendId: 'send-1' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sends the edited body as text', async () => {
    api.approve.mockResolvedValue({ ok: true, send: { ...DIRECT, state: 'sending' } })
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))
    const draft = within(card('send-1'))

    fireEvent.change(draft.getByTestId('work-room-draft-body'), {
      target: { value: '배포는 19시로 미룹니다.' }
    })
    fireEvent.click(draft.getByTestId('work-room-draft-send'))

    await waitFor(() =>
      expect(api.approve).toHaveBeenCalledWith({
        sendId: 'send-1',
        text: '배포는 19시로 미룹니다.'
      })
    )
  })

  it('asks once, naming the room, before sending to a group room', async () => {
    api.approve.mockResolvedValue({ ok: true, send: { ...GROUP, state: 'sending' } })
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))

    fireEvent.click(within(card('send-2')).getByTestId('work-room-draft-send'))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('샘플 결제 포털 TF')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.approve).not.toHaveBeenCalled()

    fireEvent.click(within(card('send-2')).getByTestId('work-room-draft-send'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send' }))

    await waitFor(() => expect(api.approve).toHaveBeenCalledWith({ sendId: 'send-2' }))
  })

  it('holds the buttons while sending and shows how the send ended', async () => {
    let answer: (value: unknown) => void = () => {}
    api.approve.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))
    const draft = within(card('send-1'))

    fireEvent.click(draft.getByTestId('work-room-draft-send'))
    await waitFor(() =>
      expect((draft.getByTestId('work-room-draft-send') as HTMLButtonElement).disabled).toBe(true)
    )
    expect((draft.getByTestId('work-room-draft-discard') as HTMLButtonElement).disabled).toBe(true)
    expect((draft.getByTestId('work-room-draft-body') as HTMLTextAreaElement).disabled).toBe(true)

    // The draft leaves the waiting list before the call answers; its card stays.
    change({ ...DIRECT, state: 'sending' }, 'pending-review')
    await act(async () => answer({ ok: true, send: { ...DIRECT, state: 'sending' } }))
    expect(within(card('send-1')).getByText('Sending…')).toBeTruthy()
    expect(
      (within(card('send-1')).getByTestId('work-room-draft-send') as HTMLButtonElement).disabled
    ).toBe(true)

    change({ ...DIRECT, state: 'sent', sentAt: 1 }, 'sending')
    await waitFor(() =>
      expect(within(card('send-1')).getByTestId('work-room-draft-outcome').textContent).toBe(
        'Sent.'
      )
    )
    expect(within(card('send-1')).queryByTestId('work-room-draft-send')).toBeNull()
  })

  // Why (contract §5-1): auth-required is told, never answered with a login prompt.
  it('says nothing went out and points at the session in the hub when the send failed auth-required', async () => {
    api.approve.mockResolvedValue({ ok: true, send: { ...DIRECT, state: 'sending' } })
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))
    fireEvent.click(within(card('send-1')).getByTestId('work-room-draft-send'))
    await waitFor(() => expect(api.approve).toHaveBeenCalled())

    change(
      {
        ...DIRECT,
        state: 'failed',
        error: { kind: 'auth-required', message: '세션이 만료되었습니다', delivered: 'no' }
      },
      'sending'
    )

    await waitFor(() =>
      expect(within(card('send-1')).getByTestId('work-room-draft-outcome').textContent).toBe(
        'Not sent; nothing went out. The portal answered that the session is not valid (auth-required). Check the session in the integration hub.'
      )
    )
    expect(within(card('send-1')).queryByTestId('work-room-draft-send')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('says a group room auth-required may be the unverified send path, not the session', async () => {
    api.approve.mockResolvedValue({ ok: true, send: { ...GROUP, state: 'sending' } })
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))
    fireEvent.click(within(card('send-2')).getByTestId('work-room-draft-send'))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(api.approve).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    change(
      {
        ...GROUP,
        state: 'failed',
        error: { kind: 'auth-required', message: '경로 문제일 수도 있습니다', delivered: 'no' }
      },
      'sending'
    )

    await waitFor(() =>
      expect(within(card('send-2')).getByTestId('work-room-draft-outcome').textContent).toContain(
        'The group-room send path is not verified yet, so this may be a path problem rather than the session'
      )
    )
    expect(within(card('send-2')).getByTestId('work-room-draft-outcome').textContent).toContain(
      'Check the session in the integration hub.'
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('asks the user to check the messenger when the outcome is unknown, offering no resend', async () => {
    api.approve.mockResolvedValue({ ok: true, send: { ...DIRECT, state: 'sending' } })
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))
    fireEvent.click(within(card('send-1')).getByTestId('work-room-draft-send'))
    await waitFor(() => expect(api.approve).toHaveBeenCalled())

    change(
      {
        ...DIRECT,
        state: 'unknown',
        error: { kind: 'network', message: 'timed out', delivered: 'unknown' }
      },
      'sending'
    )

    await waitFor(() =>
      expect(within(card('send-1')).getByTestId('work-room-draft-outcome').textContent).toContain(
        'Could not confirm whether the message was sent. Check the messenger'
      )
    )
    expect(within(card('send-1')).queryByTestId('work-room-draft-send')).toBeNull()
    expect(within(card('send-1')).getByTestId('work-room-draft-dismiss')).toBeTruthy()
  })

  it.each([
    [
      { reason: 'too-long', errorKind: 'too-long', message: "over Orca's limit", limit: 20_000 },
      'The message is over the limit of 20,000 characters. Shorten it and send again.'
    ],
    [
      // The number is read from `limit` only, never from the English message.
      {
        reason: 'too-long',
        errorKind: 'too-long',
        message: "over the messenger's limit of 4000 characters; nothing"
      },
      'The message is over the messenger limit. Shorten it and send again.'
    ],
    [
      { reason: 'room-not-linked', errorKind: 'room-not-linked', message: 'Room x' },
      'This room is no longer linked to the Work. Link it again to send, or discard the draft.'
    ],
    [
      { reason: 'not-configured', errorKind: 'send-unavailable', message: 'missing' },
      'portal-connector-send was not found next to the connector. Check the connector in the integration hub.'
    ],
    [
      { reason: 'not-configured', errorKind: 'not-configured', message: 'none' },
      'No connector is set up. Set it up in the integration hub first.'
    ]
  ])('keeps the draft waiting and says why when sending is refused (%o)', async (failure, copy) => {
    api.approve.mockResolvedValue({ ok: false, ...failure })
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))

    fireEvent.click(within(card('send-1')).getByTestId('work-room-draft-send'))

    await waitFor(() =>
      expect(within(card('send-1')).getByTestId('work-room-draft-refusal').textContent).toBe(copy)
    )
    expect(
      (within(card('send-1')).getByTestId('work-room-draft-send') as HTMLButtonElement).disabled
    ).toBe(false)
    expect(card('send-1').dataset.state).toBe('pending-review')
  })

  it("counts an edit past Orca's limit and, refused as too-long, shows the limit from the answer", async () => {
    await i18n.changeLanguage('ko')
    api.approve.mockResolvedValue({
      ok: false,
      reason: 'too-long',
      errorKind: 'too-long',
      message: "The text is over Orca's limit of 20000 characters",
      limit: 20_000
    })
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))
    const body = within(card('send-1')).getByTestId('work-room-draft-body')

    fireEvent.change(body, { target: { value: '가'.repeat(20_000) } })
    expect(within(card('send-1')).queryByTestId('work-room-draft-over-limit')).toBeNull()
    fireEvent.change(body, { target: { value: '가'.repeat(20_001) } })
    expect(within(card('send-1')).getByTestId('work-room-draft-over-limit').textContent).toBe(
      '20,001 / 20,000자, 한도를 넘었습니다'
    )
    // Nothing is cut: the whole edit goes to the send call.
    expect((body as HTMLTextAreaElement).value).toHaveLength(20_001)

    fireEvent.click(within(card('send-1')).getByTestId('work-room-draft-send'))

    await waitFor(() =>
      expect(within(card('send-1')).getByTestId('work-room-draft-refusal').textContent).toBe(
        '본문이 한도인 20,000자를 넘습니다. 줄여서 다시 보내세요.'
      )
    )
    expect(api.approve).toHaveBeenCalledWith({ sendId: 'send-1', text: '가'.repeat(20_001) })
    expect(
      (within(card('send-1')).getByTestId('work-room-draft-send') as HTMLButtonElement).disabled
    ).toBe(false)
    expect(
      (within(card('send-1')).getByTestId('work-room-draft-discard') as HTMLButtonElement).disabled
    ).toBe(false)
    expect((body as HTMLTextAreaElement).disabled).toBe(false)
    expect(card('send-1').dataset.state).toBe('pending-review')
  })

  it('discards a draft, which then leaves the screen', async () => {
    api.discard.mockResolvedValue({ ok: true, send: { ...DIRECT, state: 'discarded' } })
    renderView()
    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))

    fireEvent.click(within(card('send-1')).getByTestId('work-room-draft-discard'))
    await waitFor(() => expect(api.discard).toHaveBeenCalledWith({ sendId: 'send-1' }))
    change({ ...DIRECT, state: 'discarded' }, 'pending-review')

    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(1))
    expect(api.approve).not.toHaveBeenCalled()
  })
})

describe('Messages to send: the list', () => {
  it('says when nothing waits, and when this window cannot send', async () => {
    pending = []
    const first = renderView()
    await waitFor(() => expect(screen.getByTestId('intake-sends-empty')).toBeTruthy())
    first.unmount()

    // Why: the web client's preload answers list* calls with [].
    api.listPending.mockResolvedValueOnce([] as never)
    renderView()
    await waitFor(() =>
      expect(
        screen.getByText(
          'Messages can be sent only from this desktop, not on a remote runtime or the web client.'
        )
      ).toBeTruthy()
    )
  })

  it('adds a draft made elsewhere as soon as its event arrives', async () => {
    pending = []
    renderView()
    await waitFor(() => expect(screen.getByTestId('intake-sends-empty')).toBeTruthy())

    pending = [{ work: { id: 'w1', name: '샘플 결제 포털 인증서' }, send: DIRECT }]
    change(DIRECT, null)

    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(1))
  })
})
