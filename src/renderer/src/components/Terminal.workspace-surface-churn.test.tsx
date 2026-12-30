// @vitest-environment happy-dom

import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FolderWorkspace } from '../../../shared/types'
import { useAppStore } from '@/store'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ConfirmationDialogProvider } from './confirmation-dialog'

const paneEvents: string[] = []

vi.mock('./terminal-pane/TerminalPane', () => ({
  default: function TerminalPaneProbe(props: { tabId: string; isVisible: boolean }) {
    paneEvents.push(`render:${props.tabId}:${props.isVisible ? 'visible' : 'hidden'}`)
    useEffect(() => {
      paneEvents.push(`mount:${props.tabId}`)
      return () => {
        paneEvents.push(`unmount:${props.tabId}`)
      }
    }, [props.tabId])
    return null
  }
}))
vi.mock('./tab-bar/TabBar', () => ({ default: () => null }))

const initialState = useAppStore.getInitialState()

const makeFolder = (id: string): FolderWorkspace => ({
  id,
  projectGroupId: 'group-1',
  name: id,
  folderPath: `/work/${id}`,
  linkedTask: null,
  comment: '',
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 0,
  createdAt: 0,
  updatedAt: 0
})

// Why: store actions persist through window.api; every call resolves to null here.
const noopApi = new Proxy(
  {},
  { get: () => new Proxy(() => {}, { get: () => async () => null, apply: async () => null }) }
)

let root: Root | null = null
let container: HTMLDivElement | null = null

async function renderTerminalOnFolder(): Promise<void> {
  useAppStore.setState({
    folderWorkspaces: [makeFolder('a'), makeFolder('b')],
    activeView: 'terminal',
    workspaceSessionReady: true
  })
  useAppStore.getState().createTab('folder:a')
  useAppStore.getState().createTab('folder:b')
  const { default: Terminal } = await import('./Terminal')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => useAppStore.getState().setActiveFolderWorkspace('a'))
  act(() =>
    root?.render(
      <TooltipProvider>
        <ConfirmationDialogProvider>
          <Terminal />
        </ConfirmationDialogProvider>
      </TooltipProvider>
    )
  )
}

describe('Terminal surfaces under folder workspace activity', () => {
  beforeEach(() => {
    paneEvents.length = 0
    vi.stubGlobal('api', noopApi)
  })
  afterEach(() => {
    act(() => root?.unmount())
    root = null
    container?.remove()
    container = null
    useAppStore.setState(initialState, true)
    vi.unstubAllGlobals()
  })

  it('does not re-render or remount panes when folder unread or activity changes', async () => {
    await renderTerminalOnFolder()
    expect(paneEvents.some((event) => event.startsWith('mount:'))).toBe(true)
    const foldersBefore = useAppStore.getState().folderWorkspaces
    paneEvents.length = 0

    act(() => useAppStore.getState().markWorktreeUnread('folder:b'))
    act(() => useAppStore.getState().bumpWorktreeActivity('folder:b'))
    act(() => useAppStore.getState().bumpWorktreeActivity('folder:a'))
    act(() => useAppStore.getState().markWorktreeUnread('folder:a'))
    act(() => useAppStore.getState().clearWorktreeUnread('folder:a'))

    // The updates did land: each one rebuilt the folder workspace records.
    expect(useAppStore.getState().folderWorkspaces).not.toBe(foldersBefore)
    expect(useAppStore.getState().folderWorkspaces[1].isUnread).toBe(true)
    expect(paneEvents).toEqual([])
  })

  it('returns to a folder the same way whether or not it was active while away', async () => {
    const replayReturn = async (churnWhileAway: boolean): Promise<string[]> => {
      await renderTerminalOnFolder()
      act(() => useAppStore.getState().setActiveFolderWorkspace('b'))
      if (churnWhileAway) {
        act(() => useAppStore.getState().markWorktreeUnread('folder:a'))
        act(() => useAppStore.getState().bumpWorktreeActivity('folder:a'))
      }
      paneEvents.length = 0
      act(() => useAppStore.getState().setActiveFolderWorkspace('a'))
      // Tab ids are random per run; compare the shape of the events only.
      const events = paneEvents.map((event) => event.replace(/:[^:]+(:|$)/, ':<tab>$1'))
      act(() => root?.unmount())
      root = null
      useAppStore.setState(initialState, true)
      paneEvents.length = 0
      return events
    }

    const quiet = await replayReturn(false)
    const busy = await replayReturn(true)

    expect(quiet.some((event) => event.startsWith('mount:'))).toBe(false)
    expect(busy).toEqual(quiet)
  })
})
