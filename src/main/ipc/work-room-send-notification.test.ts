import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const listeners = new Map<string, (...args: unknown[]) => void>()
  return {
    handlers: new Map<string, (event: unknown, args: unknown) => unknown>(),
    listeners,
    notificationCtor: vi.fn(function () {
      return {
        show: vi.fn(),
        close: vi.fn(),
        on: (name: string, listener: (...args: unknown[]) => void) => listeners.set(name, listener),
        once: vi.fn(),
        removeListener: vi.fn()
      }
    }),
    getAllWindows: vi.fn((): unknown[] => [])
  }
})

vi.mock('electron', () => ({
  ipcMain: {
    removeHandler: (channel: string) => mocks.handlers.delete(channel),
    handle: (channel: string, handler: (event: unknown, args: unknown) => unknown) =>
      mocks.handlers.set(channel, handler)
  },
  Notification: Object.assign(mocks.notificationCtor, { isSupported: () => true }),
  BrowserWindow: { getAllWindows: mocks.getAllWindows },
  app: { focus: vi.fn() },
  shell: { openExternal: vi.fn() }
}))

vi.mock('./notification-authorization-status', () => ({
  readNotificationAuthorizationStatus: () => Promise.resolve('authorized')
}))

vi.mock('../tray/system-tray', () => ({ setTrayAttention: vi.fn() }))

import { registerNotificationHandlers } from './notifications'

const DRAFT_NOTICE = {
  source: 'work-room-send',
  workRoomSend: {
    title: '검수할 메시지: 샘플 결제 포털 인증서',
    body: '샘플 결제 포털 TF 에 보낼 초안이 기다립니다.',
    open: { view: 'drafts' },
    dedupeKey: 'work-room-send:w1:drafts'
  }
}

function register(enabled: boolean, dispatchMobileNotification = vi.fn()) {
  registerNotificationHandlers(
    {
      getSettings: () => ({
        notifications: {
          enabled,
          agentTaskComplete: false,
          terminalBell: false,
          suppressWhenFocused: true,
          customSoundId: 'system'
        }
      })
    } as never,
    { dispatchMobileNotification } as never
  )
  return dispatchMobileNotification
}

function dispatch(args: unknown): Promise<unknown> {
  return Promise.resolve(mocks.handlers.get('notifications:dispatch')!({}, args))
}

beforeEach(() => {
  mocks.handlers.clear()
  mocks.listeners.clear()
  mocks.notificationCtor.mockClear()
  mocks.getAllWindows.mockReset().mockReturnValue([])
})

describe('work room send notifications', () => {
  it("shows the renderer's copy on the desktop only, even with agent notifications off", async () => {
    const mobile = register(true)

    expect(await dispatch(DRAFT_NOTICE)).toEqual({ delivered: true })
    expect(mocks.notificationCtor).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '검수할 메시지: 샘플 결제 포털 인증서',
        body: '샘플 결제 포털 TF 에 보낼 초안이 기다립니다.'
      })
    )
    expect(mobile).not.toHaveBeenCalled()
  })

  it('shows nothing while the user has notifications off', async () => {
    register(false)

    expect(await dispatch(DRAFT_NOTICE)).toEqual({ delivered: false, reason: 'disabled' })
    expect(mocks.notificationCtor).not.toHaveBeenCalled()
  })

  it('brings the window forward on the target when clicked', async () => {
    const send = vi.fn()
    const focus = vi.fn()
    mocks.getAllWindows.mockReturnValue([
      {
        isDestroyed: () => false,
        isFocused: () => false,
        isMinimized: () => false,
        restore: vi.fn(),
        focus,
        webContents: { send }
      }
    ])
    register(true)
    const history = {
      ...DRAFT_NOTICE,
      workRoomSend: {
        ...DRAFT_NOTICE.workRoomSend,
        open: { view: 'history', groupId: 'w1' },
        dedupeKey: 'work-room-send:w1:outcome'
      }
    }

    await dispatch(history)
    mocks.listeners.get('click')!()

    expect(focus).toHaveBeenCalled()
    expect(send).toHaveBeenCalledWith('workRoomSends:openRequested', {
      view: 'history',
      groupId: 'w1'
    })
  })

  it('collapses a burst with one key, but not notices with different keys', async () => {
    register(true)

    expect(await dispatch(DRAFT_NOTICE)).toEqual({ delivered: true })
    expect(await dispatch(DRAFT_NOTICE)).toEqual({ delivered: false, reason: 'cooldown' })
    expect(
      await dispatch({
        ...DRAFT_NOTICE,
        workRoomSend: { ...DRAFT_NOTICE.workRoomSend, dedupeKey: 'work-room-send:w2:drafts' }
      })
    ).toEqual({ delivered: true })
  })
})
