// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useWorkRoomDrafts } from './use-work-room-drafts'

const original = (window as unknown as { api?: unknown }).api

describe('useWorkRoomDrafts', () => {
  afterEach(() => {
    ;(window as unknown as { api?: unknown }).api = original
  })

  it('does not crash when the preload bridge lacks the onChanged listener (reload skew)', () => {
    ;(window as unknown as { api: unknown }).api = {
      workRoomSends: { listPending: vi.fn().mockResolvedValue([]) }
    }
    const view = renderHook(() => useWorkRoomDrafts())
    expect(() => view.unmount()).not.toThrow()
  })
})
