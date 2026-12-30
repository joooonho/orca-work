// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { IntakeChangedEvent, IntakeStatusView } from '../../../../shared/intake-hub-types'

const mocks = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  openIntakePage: vi.fn()
}))

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) => selector(mocks.state)
}))

import { IntakeHubSidebarEntry } from './IntakeHubSidebarEntry'

type IntakeApiStub = {
  status: () => Promise<IntakeStatusView | undefined>
  onChanged: (callback: (event: IntakeChangedEvent) => void) => () => void
}

const roots: Root[] = []
let listener: ((event: IntakeChangedEvent) => void) | null = null

function availableStatus(pending: number): IntakeStatusView {
  return {
    available: true,
    tabCounts: { pending, registered: 0, excluded: 0, reverted: 0 }
  } as unknown as IntakeStatusView
}

function stubIntake(api: IntakeApiStub | undefined): void {
  ;(window as unknown as { api?: { intake?: IntakeApiStub } }).api = api ? { intake: api } : {}
}

async function render(): Promise<HTMLButtonElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => {
    root.render(
      <TooltipProvider>
        <IntakeHubSidebarEntry />
      </TooltipProvider>
    )
  })
  return container.querySelector<HTMLButtonElement>('[data-testid="intake-hub-nav"]')!
}

beforeEach(() => {
  mocks.state = { settings: {}, activeView: 'terminal', openIntakePage: mocks.openIntakePage }
  mocks.openIntakePage.mockReset()
  listener = null
})

afterEach(() => {
  for (const root of roots.splice(0)) {
    act(() => root.unmount())
  }
  document.body.innerHTML = ''
})

describe('IntakeHubSidebarEntry', () => {
  it('stays disabled on the web client, whose preload has no intake status', async () => {
    stubIntake({ status: async () => undefined, onChanged: () => () => {} })
    const button = await render()
    expect(button.getAttribute('aria-disabled')).toBe('true')
    await act(async () => button.click())
    expect(mocks.openIntakePage).not.toHaveBeenCalled()
  })

  it('stays disabled on a remote runtime', async () => {
    stubIntake({
      status: async () => ({ available: false, reason: 'remote-runtime' }),
      onChanged: () => () => {}
    })
    const button = await render()
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.querySelector('[data-testid="intake-hub-nav-badge"]')).toBeNull()
  })

  it('shows the pending count, follows intake:changed, and opens the hub', async () => {
    stubIntake({
      status: async () => availableStatus(2),
      onChanged: (callback) => {
        listener = callback
        return () => {
          listener = null
        }
      }
    })
    const button = await render()
    expect(button.getAttribute('aria-disabled')).toBe('false')
    expect(button.querySelector('[data-testid="intake-hub-nav-badge"]')?.textContent).toBe('2')

    await act(async () =>
      listener?.({ reason: 'candidates-changed', pendingCount: 5, runningRound: null })
    )
    expect(button.querySelector('[data-testid="intake-hub-nav-badge"]')?.textContent).toBe('5')

    await act(async () =>
      listener?.({ reason: 'candidates-changed', pendingCount: 0, runningRound: null })
    )
    expect(button.querySelector('[data-testid="intake-hub-nav-badge"]')).toBeNull()

    await act(async () => button.click())
    expect(mocks.openIntakePage).toHaveBeenCalledTimes(1)
  })
})
