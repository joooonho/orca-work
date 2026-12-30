// @vitest-environment happy-dom

import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderWorkspacePathStatusReason } from '../../../shared/folder-workspace-path-status'
import { useAppStore } from '@/store'
import { useFolderWorkspacePathStatusCacheExpiryTick } from './folder-workspace-path-status-cache-expiry'
import { createVisibleFolderWorkspacePathStatusesSelector } from './visible-folder-workspace-path-statuses'

const initialState = useAppStore.getInitialState()
const START = 100_000

let root: Root | null = null
let renders = 0
let lastTick = 0

function Probe(): null {
  const [selectVisible] = useState(createVisibleFolderWorkspacePathStatusesSelector)
  const statuses = useAppStore((s) => selectVisible(s.folderWorkspacePathStatuses))
  lastTick = useFolderWorkspacePathStatusCacheExpiryTick(statuses)
  renders++
  return null
}

function writeStatus(reason?: FolderWorkspacePathStatusReason): void {
  act(() => {
    useAppStore.setState({
      folderWorkspacePathStatuses: {
        key: {
          status: { path: '/workspace', exists: reason === undefined, reason },
          checkedAt: Date.now(),
          requestSnapshot: 'snapshot'
        }
      }
    })
  })
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START)
  writeStatus()
  root = createRoot(document.createElement('div'))
  act(() => root?.render(<Probe />))
  renders = 0
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  vi.useRealTimers()
  useAppStore.setState(initialState, true)
})

describe('visible folder workspace path statuses', () => {
  it('does not re-render when only checkedAt is renewed', () => {
    advance(5_000)
    writeStatus()
    expect(renders).toBe(0)
  })

  it('re-renders when the status changes', () => {
    writeStatus('missing')
    expect(renders).toBe(1)
  })

  it('expires at the renewed time rather than the original one', () => {
    advance(5_000)
    writeStatus()

    advance(5_002)
    expect(lastTick).toBe(0)
    expect(renders).toBe(0)

    advance(5_000)
    expect(lastTick).toBe(1)
  })

  it('re-renders when an expired entry comes back with the same status', () => {
    advance(10_001)
    expect(lastTick).toBe(1)
    renders = 0

    writeStatus()
    expect(renders).toBe(1)
  })
})
