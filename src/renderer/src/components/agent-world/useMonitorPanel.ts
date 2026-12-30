import { useCallback, useEffect, useMemo, useReducer } from 'react'
import type { WorldResident } from '../../../../shared/agent-world-model'
import {
  MONITOR_CLOSED,
  monitorCameraShot,
  monitorPanelReducer,
  type MonitorPanelState
} from './monitor-panel-state'
import {
  MONITOR_FLY_MS,
  MONITOR_PANEL_MS,
  monitorAnchor,
  monitorClosePose,
  monitorSidePose,
  projectMonitorRect,
  type CameraPose,
  type ScreenRect
} from './world-monitor'

export type MonitorShot = { pose: CameraPose; key: string }

export type MonitorPanelControls = {
  state: MonitorPanelState
  resident: WorldResident | null
  /** Camera shot the rig should hold, or null for free orbit. */
  shot: MonitorShot | null
  /** Where the monitor sits on screen at the close-up, for the grow/shrink animation. */
  screenRect: ScreenRect | null
  open: (paneKey: string) => void
  close: () => void
}

/** Drives the click-an-agent monitor flow: timers between phases, Esc, and camera shots. */
export function useMonitorPanel(residents: readonly WorldResident[]): MonitorPanelControls {
  const [state, dispatch] = useReducer(monitorPanelReducer, MONITOR_CLOSED)
  const resident = useMemo(
    () => (state.id ? (residents.find((r) => r.paneKey === state.id) ?? null) : null),
    [residents, state.id]
  )
  const open = useCallback((paneKey: string) => dispatch({ type: 'select', id: paneKey }), [])
  const close = useCallback(() => dispatch({ type: 'close' }), [])

  useEffect(() => {
    const wait =
      state.phase === 'flying'
        ? { ms: MONITOR_FLY_MS, event: { type: 'arrived' } as const }
        : state.phase === 'expanding'
          ? { ms: MONITOR_PANEL_MS, event: { type: 'expanded' } as const }
          : state.phase === 'collapsing'
            ? { ms: MONITOR_PANEL_MS, event: { type: 'collapsed' } as const }
            : null
    if (!wait) {
      return
    }
    const timer = setTimeout(() => dispatch(wait.event), wait.ms)
    return () => clearTimeout(timer)
  }, [state])

  // Why: the agent left the layout (pane closed) — fold the panel away instead of showing a ghost.
  useEffect(() => {
    if (state.id && !resident) {
      dispatch({ type: 'close' })
    }
  }, [state.id, resident])

  useEffect(() => {
    if (state.phase === 'closed') {
      return
    }
    const onKey = (event: KeyboardEvent): void => {
      // Why: Esc inside the live terminal belongs to the agent (interrupt), not the panel.
      if (event.key !== 'Escape' || (event.target as HTMLElement | null)?.closest?.('.xterm')) {
        return
      }
      event.preventDefault()
      dispatch({ type: 'close' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state.phase])

  const anchor = useMemo(() => (resident ? monitorAnchor(resident) : null), [resident])
  const kind = monitorCameraShot(state.phase)
  const shot = useMemo<MonitorShot | null>(() => {
    if (!anchor || kind === 'free') {
      return null
    }
    const pose = kind === 'side' ? monitorSidePose(anchor) : monitorClosePose(anchor)
    return { pose, key: `${state.id}:${kind}` }
  }, [anchor, kind, state.id])
  const screenRect = useMemo(
    () =>
      anchor
        ? projectMonitorRect(anchor, monitorClosePose(anchor), {
            width: window.innerWidth,
            height: window.innerHeight
          })
        : null,
    [anchor]
  )
  return { state, resident, shot, screenRect, open, close }
}
