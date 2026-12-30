// @vitest-environment happy-dom
import { act, StrictMode, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { IDisposable } from '@xterm/xterm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings, TerminalLayoutSnapshot } from '../../../../shared/types'
import { getDefaultSettings } from '../../../../shared/constants'
import type { PaneManager } from '@/lib/pane-manager/pane-manager'
import { isPaneReplaying, type ReplayingPanesRef } from './replay-guard'
import type { PrefetchedTerminalScrollback } from './terminal-scrollback-prefetch'

type DeliveryLog = { paneId: number; data: string; delivered: boolean }

const ptyMock = vi.hoisted(() => ({
  log: [] as DeliveryLog[]
}))

// Why: the real PTY connection needs main-process IPC; keep only its onData replay gate, which is the input path under test.
vi.mock('./pty-connection', async () => {
  const { isPaneReplaying: isReplaying } = await import('./replay-guard')
  return {
    connectPanePty: (
      pane: { id: number; terminal: { onData: (cb: (data: string) => void) => IDisposable } },
      _manager: unknown,
      deps: { replayingPanesRef: ReplayingPanesRef }
    ): IDisposable => {
      const disposable = pane.terminal.onData((data) => {
        ptyMock.log.push({
          paneId: pane.id,
          data,
          delivered: !isReplaying(deps.replayingPanesRef, pane.id)
        })
      })
      return { dispose: () => disposable.dispose() }
    }
  }
})

const { useTerminalPaneLifecycle } = await import('./use-terminal-pane-lifecycle')

const TAB_ID = 'tab-strict'
const WORKTREE_ID = 'repo::/work/strict'
const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const SCROLLBACK_REF = 'v1-0123456789abcdef0123456789abcdef'
const SAVED_SCROLLBACK = 'restored-line-from-last-session'

type HarnessHandle = {
  managerRef: React.RefObject<PaneManager | null>
  replayingPanesRef: ReplayingPanesRef
}

const settings: GlobalSettings = {
  ...getDefaultSettings('/home/test'),
  terminalGpuAcceleration: 'off'
}

function Harness({
  onReady,
  prefetchedScrollback
}: {
  onReady: (handle: HarnessHandle) => void
  prefetchedScrollback?: PrefetchedTerminalScrollback
}): React.JSX.Element {
  const [, setPaneTitles] = useState<Record<number, string>>({})
  const [, setRenamingPaneId] = useState<number | null>(null)
  const [, setPaneCount] = useState(0)
  const [, setPaneLayoutRevision] = useState(0)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const managerRef = useRef<PaneManager | null>(null)
  const replayingPanesRef = useRef(new Map<number, number>())
  const initialLayoutRef = useRef<TerminalLayoutSnapshot>({
    root: { type: 'leaf', leafId: LEAF_ID },
    activeLeafId: LEAF_ID,
    expandedLeafId: null,
    scrollbackRefsByLeafId: { [LEAF_ID]: SCROLLBACK_REF }
  })
  const noop = (): void => {}
  useTerminalPaneLifecycle({
    tabId: TAB_ID,
    worktreeId: WORKTREE_ID,
    cwd: '/work/strict',
    startup: null,
    isActive: true,
    isVisible: true,
    systemPrefersDark: true,
    settings,
    settingsRef: useRef(settings),
    requestOpenLinksInAppPreference: vi.fn(),
    effectiveMacOptionAsAlt: 'false',
    effectiveMacOptionAsAltRef: useRef('false' as const),
    initialLayoutRef,
    prefetchedScrollback,
    managerRef,
    containerRef,
    expandedStyleSnapshotRef: useRef(new Map()),
    paneFontSizesRef: useRef(new Map()),
    paneTransportsRef: useRef(new Map()),
    paneCwdRef: useRef(new Map()),
    paneMode2031Ref: useRef(new Map()),
    paneKittyKeyboardModesRef: useRef(new Map()),
    paneLastThemeModeRef: useRef(new Map()),
    panePtyBindingsRef: useRef(new Map()),
    replayingPanesRef,
    isActiveRef: useRef(true),
    isVisibleRef: useRef(true),
    onPtyExitRef: useRef(noop),
    onAgentExitedRef: useRef(noop),
    clearTabPtyId: noop,
    consumeSuppressedPtyExit: () => false,
    updateTabTitle: noop,
    setRuntimePaneTitle: noop,
    clearRuntimePaneTitle: noop,
    updateTabPtyId: noop,
    markWorktreeUnread: noop,
    markTerminalTabUnread: noop,
    markTerminalPaneUnread: noop,
    clearWorktreeUnread: noop,
    clearTerminalTabUnread: noop,
    clearTerminalPaneUnread: noop,
    onShowSessionRestoredBanner: noop,
    dispatchNotification: noop,
    setCacheTimerStartedAt: noop,
    syncPanePtyLayoutBinding: noop,
    clearExitedPanePtyLayoutBinding: noop,
    setTabPaneExpanded: noop,
    setTabCanExpandPane: noop,
    setExpandedPane: noop,
    syncExpandedLayout: noop,
    persistLayoutSnapshot: noop,
    setPaneTitles,
    paneTitlesRef: useRef({}),
    setRenamingPaneId,
    setPaneCount,
    setPaneLayoutRevision
  })
  onReady({ managerRef, replayingPanesRef })
  return <div ref={containerRef} style={{ width: '800px', height: '600px' }} />
}

/** happy-dom has no 2D canvas; xterm's DOM renderer and decoration ruler still draw into one. */
function createCanvasContextStub(): CanvasRenderingContext2D {
  const assigned = new Map<PropertyKey, unknown>()
  const noop = (): void => {}
  return new Proxy({} as CanvasRenderingContext2D, {
    get: (_target, property) => {
      if (assigned.has(property)) {
        return assigned.get(property)
      }
      if (property === 'measureText') {
        return () => ({ width: 10 })
      }
      if (property === 'getImageData' || property === 'createImageData') {
        return () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 })
      }
      // Why: Promise resolution probes `then`; a function there would make the stub look thenable.
      return property === 'then' ? undefined : noop
    },
    set: (_target, property, value) => {
      assigned.set(property, value)
      return true
    }
  })
}

function flushImmediates(): Promise<void> {
  // Why: xterm schedules decoration refreshes with setImmediate; let them run before mocks are restored.
  return new Promise((resolve) => window.setImmediate(resolve))
}

function waitForParse(): Promise<void> {
  // Why: xterm's WriteBuffer parses on a later macrotask; give it a few turns to drain the live pane's replay writes.
  return new Promise((resolve) => window.setTimeout(resolve, 50))
}

describe('useTerminalPaneLifecycle under StrictMode', () => {
  let root: Root | null = null
  let host: HTMLDivElement | null = null
  let readTerminalScrollback: ReturnType<typeof vi.fn>

  beforeEach(() => {
    ptyMock.log.length = 0
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => createCanvasContextStub() as never
    )
    readTerminalScrollback = vi.fn(() => SAVED_SCROLLBACK)
    ;(window as unknown as { api: unknown }).api = {
      session: { readTerminalScrollback },
      ui: { writeClipboardText: vi.fn(async () => undefined) },
      platform: { get: () => ({ platform: 'darwin', osRelease: '24.0.0' }) }
    }
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    root = null
    host?.remove()
    host = null
    await flushImmediates()
    await new Promise((resolve) => window.setTimeout(resolve, 0))
    vi.restoreAllMocks()
  })

  async function mount(
    strict = true,
    prefetchedScrollback?: PrefetchedTerminalScrollback
  ): Promise<HarnessHandle> {
    let handle: HarnessHandle | null = null
    const harness = (
      <Harness onReady={(next) => (handle = next)} prefetchedScrollback={prefetchedScrollback} />
    )
    await act(async () => {
      root!.render(strict ? <StrictMode>{harness}</StrictMode> : harness)
    })
    if (!handle) {
      throw new Error('harness did not render')
    }
    return handle
  }

  it('delivers keystrokes to the surviving pane once its own scrollback replay has parsed', async () => {
    const handle = await mount()
    await waitForParse()

    const livePane = handle.managerRef.current?.getPanes()[0]
    expect(livePane?.id).toBe(1)
    // The surviving pane's own replay writes have parsed; nothing may still gate its input.
    expect(isPaneReplaying(handle.replayingPanesRef, 1)).toBe(false)

    livePane!.terminal.input('a')

    expect(ptyMock.log).toEqual([{ paneId: 1, data: 'a', delivered: true }])
  })

  it('control: a single (non-StrictMode) mount delivers keystrokes after replay', async () => {
    const handle = await mount(false)
    await waitForParse()

    handle.managerRef.current!.getPanes()[0]!.terminal.input('a')

    expect(ptyMock.log).toEqual([{ paneId: 1, data: 'a', delivered: true }])
  })

  function readPaneText(handle: HarnessHandle): string {
    const buffer = handle.managerRef.current!.getPanes()[0]!.terminal.buffer.active
    const lines: string[] = []
    for (let row = 0; row < buffer.length; row++) {
      lines.push(buffer.getLine(row)?.translateToString(true) ?? '')
    }
    return lines.join('\n')
  }

  it('draws the saved scrollback in the surviving pane', async () => {
    const handle = await mount()
    await waitForParse()

    expect(readPaneText(handle)).toContain(SAVED_SCROLLBACK)
  })

  it('uses prefetched scrollback for both StrictMode runs without the sync IPC read', async () => {
    const prefetched: PrefetchedTerminalScrollback = new Map([[SCROLLBACK_REF, SAVED_SCROLLBACK]])
    const handle = await mount(true, prefetched)
    await waitForParse()

    expect(readTerminalScrollback).not.toHaveBeenCalled()
    expect(readPaneText(handle)).toContain(SAVED_SCROLLBACK)
    // The mount owns the bytes only until its commit settles.
    expect(prefetched.size).toBe(0)
  })

  it('treats a prefetched empty snapshot as read and skips the sync IPC read', async () => {
    const handle = await mount(true, new Map([[SCROLLBACK_REF, null]]))
    await waitForParse()

    expect(readTerminalScrollback).not.toHaveBeenCalled()
    expect(readPaneText(handle)).not.toContain(SAVED_SCROLLBACK)
  })
})
