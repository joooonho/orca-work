// @vitest-environment happy-dom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  WorkRoomSendChangedEvent,
  WorkRoomSendOpenTarget,
  WorkRoomSendRecord,
  WorkRoomSendState
} from '../../../shared/work-room-send-types'

const mocks = vi.hoisted(() => ({
  state: {
    projectGroups: [{ id: 'w1', name: '샘플 결제 포털 인증서' }],
    settings: { notifications: { customSoundId: 'system', customSoundVolume: null } },
    openIntakePage: vi.fn(),
    openWorkSendHistory: vi.fn()
  },
  playSound: vi.fn(async () => false),
  blockedToast: vi.fn()
}))

vi.mock('@/store', () => ({
  useAppStore: Object.assign(() => undefined, { getState: () => mocks.state })
}))
vi.mock('@/lib/desktop-notification-sound', () => ({
  playDesktopNotificationSound: mocks.playSound
}))
vi.mock('@/lib/blocked-notification-fallback', () => ({
  showBlockedNotificationFallbackToast: mocks.blockedToast
}))

import { i18n } from '@/i18n/i18n'
import { useWorkRoomSendNotifications } from './useWorkRoomSendNotifications'

function record(state: WorkRoomSendState, overrides: Partial<WorkRoomSendRecord> = {}) {
  return {
    id: 'send-1',
    workId: 'w1',
    room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
    mode: 'review',
    reviewReason: 'requested',
    state,
    text: '본문',
    editedText: null,
    sentText: '본문\n\n[AI 작성]',
    cmid: 1,
    createdAt: 1,
    decidedAt: null,
    attemptedAt: null,
    sentAt: null,
    portal: null,
    error: null,
    ...overrides
  } as WorkRoomSendRecord
}

let changed: ((event: WorkRoomSendChangedEvent) => void)[]
let openRequested: ((target: WorkRoomSendOpenTarget) => void)[]
const dispatch = vi.fn()

function emit(state: WorkRoomSendState, previousState: WorkRoomSendState | null): void {
  act(() => {
    for (const listener of changed) {
      listener({ groupId: 'w1', send: record(state), previousState, pendingCount: 1 })
    }
  })
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  changed = []
  openRequested = []
  dispatch.mockReset()
  dispatch.mockResolvedValue({ delivered: true })
  mocks.playSound.mockClear()
  mocks.blockedToast.mockClear()
  mocks.state.openIntakePage.mockReset()
  mocks.state.openWorkSendHistory.mockReset()
  Object.assign(window, {
    api: {
      notifications: { dispatch },
      workRoomSends: {
        onChanged: (callback: (event: WorkRoomSendChangedEvent) => void) => {
          changed.push(callback)
          return () => {
            changed = changed.filter((entry) => entry !== callback)
          }
        },
        onOpenRequested: (callback: (target: WorkRoomSendOpenTarget) => void) => {
          openRequested.push(callback)
          return () => {
            openRequested = openRequested.filter((entry) => entry !== callback)
          }
        }
      }
    }
  })
})

afterEach(() => {
  cleanup()
})

describe('useWorkRoomSendNotifications', () => {
  it('notifies a new draft with the Work and the room, leading to Messages to send', async () => {
    renderHook(() => useWorkRoomSendNotifications())

    emit('pending-review', null)

    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(1))
    expect(dispatch).toHaveBeenCalledWith({
      source: 'work-room-send',
      workRoomSend: {
        title: 'Draft to review: 샘플 결제 포털 인증서',
        body: 'A message for 샘플 결제 포털 TF is waiting for you in Messages to send.',
        open: { view: 'drafts' },
        dedupeKey: 'work-room-send:w1:draft'
      }
    })
  })

  it('notifies a send that failed or whose outcome is unknown, leading to the Work’s history', async () => {
    renderHook(() => useWorkRoomSendNotifications())

    emit('failed', 'sending')
    emit('unknown', 'sending')

    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(2))
    expect(dispatch.mock.calls.map(([args]) => args.workRoomSend)).toEqual([
      {
        title: 'Message not sent: 샘플 결제 포털 인증서',
        body: 'Nothing went out to 샘플 결제 포털 TF.',
        open: { view: 'history', groupId: 'w1' },
        dedupeKey: 'work-room-send:w1:outcome'
      },
      {
        title: 'Check the messenger: 샘플 결제 포털 인증서',
        body: 'Could not confirm whether the message reached 샘플 결제 포털 TF. Check the messenger before sending again.',
        open: { view: 'history', groupId: 'w1' },
        dedupeKey: 'work-room-send:w1:outcome'
      }
    ])
  })

  it('stays quiet for a direct send starting, a sent message, and a discarded draft', async () => {
    renderHook(() => useWorkRoomSendNotifications())

    emit('sending', null)
    emit('sending', 'pending-review')
    emit('sent', 'sending')
    emit('discarded', 'pending-review')

    await Promise.resolve()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('plays the custom sound only once the notification shows, and points at blocked notifications', async () => {
    mocks.state.settings.notifications.customSoundId = 'ding'
    renderHook(() => useWorkRoomSendNotifications())

    emit('pending-review', null)
    await waitFor(() => expect(mocks.playSound).toHaveBeenCalledWith('ding', null))

    dispatch.mockResolvedValue({ delivered: false, reason: 'disabled' })
    emit('failed', 'sending')
    await waitFor(() => expect(dispatch).toHaveBeenCalledTimes(2))
    expect(mocks.playSound).toHaveBeenCalledTimes(1)

    dispatch.mockResolvedValue({ delivered: false, reason: 'blocked-by-system' })
    emit('unknown', 'sending')
    await waitFor(() => expect(mocks.blockedToast).toHaveBeenCalledTimes(1))
    mocks.state.settings.notifications.customSoundId = 'system'
  })

  it('opens what a clicked notification asks for', () => {
    renderHook(() => useWorkRoomSendNotifications())

    act(() => openRequested.forEach((listener) => listener({ view: 'drafts' })))
    act(() => openRequested.forEach((listener) => listener({ view: 'history', groupId: 'w1' })))

    expect(mocks.state.openIntakePage).toHaveBeenCalledWith('drafts')
    expect(mocks.state.openWorkSendHistory).toHaveBeenCalledWith('w1')
  })

  it('lets go of both subscriptions on unmount', () => {
    const { unmount } = renderHook(() => useWorkRoomSendNotifications())
    unmount()

    expect(changed).toEqual([])
    expect(openRequested).toEqual([])
  })
})
