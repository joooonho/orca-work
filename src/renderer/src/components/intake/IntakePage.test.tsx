// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  WorkRoomPendingDraft,
  WorkRoomSendChangedEvent
} from '../../../../shared/work-room-send-types'

const mocks = vi.hoisted(() => ({
  state: {
    intakeScreenRequest: null as 'drafts' | null,
    closeIntakePage: vi.fn(),
    clearIntakeScreenRequest: vi.fn(),
    setContextualToursBlockingSurfaceVisible: vi.fn()
  }
}))

vi.mock('@/store', () => {
  const useAppStore = Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state }
  )
  return { useAppStore }
})

// Why: the hub's own screens and their connector calls are not under test here.
vi.mock('./use-intake-hub', () => ({
  useIntakeHub: () => ({
    status: { available: true, tabCounts: { pending: 2, registered: 0, excluded: 0, reverted: 0 } },
    rounds: [],
    runningRound: null,
    sources: { phase: 'loading' },
    probing: false,
    candidatesVersion: 0,
    runNowError: null,
    refreshStatus: vi.fn(),
    refreshSources: vi.fn(),
    runNow: vi.fn()
  })
}))
vi.mock('./IntakeHubView', () => ({ IntakeHubView: () => <div data-testid="hub-view" /> }))
vi.mock('./IntakeLoginDialog', () => ({ IntakeLoginDialog: () => null }))

import { i18n } from '@/i18n/i18n'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConfirmationDialogProvider } from '@/components/confirmation-dialog'
import IntakePage from './IntakePage'

function draft(id: string, workName: string): WorkRoomPendingDraft {
  return {
    work: { id: `w-${id}`, name: workName },
    send: {
      id,
      workId: `w-${id}`,
      room: { ref: 'direct-2291', label: '김민수', kind: 'direct' },
      mode: 'review',
      reviewReason: 'requested',
      state: 'pending-review',
      text: '본문',
      editedText: null,
      sentText: '본문\n\n[AI 작성]',
      cmid: 1,
      createdAt: 1,
      decidedAt: null,
      attemptedAt: null,
      sentAt: null,
      portal: null,
      error: null
    }
  }
}

let drafts: WorkRoomPendingDraft[]
let listeners: ((event: WorkRoomSendChangedEvent) => void)[]

function renderPage() {
  return render(
    <TooltipProvider>
      <ConfirmationDialogProvider>
        <IntakePage />
      </ConfirmationDialogProvider>
    </TooltipProvider>
  )
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  drafts = [draft('send-1', '인증서'), draft('send-2', '포털 점검')]
  listeners = []
  mocks.state.intakeScreenRequest = null
  mocks.state.clearIntakeScreenRequest.mockReset()
  Object.assign(window, {
    api: {
      workRoomSends: {
        listPending: vi.fn(async () => ({ ok: true, drafts })),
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

describe('IntakePage: Messages to send', () => {
  it("counts every Work's drafts in the hub header and keeps the count current", async () => {
    renderPage()

    await waitFor(() => expect(screen.getByTestId('intake-sends-count').textContent).toBe('2'))
    drafts = drafts.slice(1)
    act(() =>
      listeners.forEach((listener) =>
        listener({
          groupId: 'w-send-1',
          send: { ...draft('send-1', '인증서').send, state: 'discarded' },
          previousState: 'pending-review',
          pendingCount: 0
        })
      )
    )
    await waitFor(() => expect(screen.getByTestId('intake-sends-count').textContent).toBe('1'))
  })

  it('opens the drafts from the header button', async () => {
    renderPage()

    fireEvent.click(await screen.findByTestId('intake-open-sends'))

    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))
    expect(screen.getByRole('heading', { name: 'Messages to send' })).toBeTruthy()
  })

  it('lands on the drafts when a notification asked for them', async () => {
    mocks.state.intakeScreenRequest = 'drafts'
    renderPage()

    await waitFor(() => expect(screen.getAllByTestId('work-room-draft')).toHaveLength(2))
    expect(mocks.state.clearIntakeScreenRequest).toHaveBeenCalled()
  })
})
