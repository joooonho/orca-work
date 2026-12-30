/**
 * Lifecycle of the monitor panel opened by clicking an agent:
 * closed → flying (camera dollies to the desk) → expanding (screen grows into
 * the panel) → open → collapsing (panel shrinks back into the screen) → closed.
 * Pure so the transitions are testable without timers or a canvas.
 */
export type MonitorPhase = 'closed' | 'flying' | 'expanding' | 'open' | 'collapsing'

export type MonitorPanelState = { phase: MonitorPhase; id: string | null }

export type MonitorPanelEvent =
  | { type: 'select'; id: string }
  | { type: 'arrived' }
  | { type: 'expanded' }
  | { type: 'close' }
  | { type: 'collapsed' }

export const MONITOR_CLOSED: MonitorPanelState = { phase: 'closed', id: null }

export function monitorPanelReducer(
  state: MonitorPanelState,
  event: MonitorPanelEvent
): MonitorPanelState {
  switch (event.type) {
    case 'select':
      if (state.phase === 'expanding' || state.phase === 'open') {
        // Why: swapping agents keeps the panel up and only changes its content.
        return { phase: 'open', id: event.id }
      }
      return { phase: 'flying', id: event.id }
    case 'arrived':
      return state.phase === 'flying' ? { ...state, phase: 'expanding' } : state
    case 'expanded':
      return state.phase === 'expanding' ? { ...state, phase: 'open' } : state
    case 'close':
      if (state.phase === 'flying') {
        return MONITOR_CLOSED
      }
      return state.phase === 'expanding' || state.phase === 'open'
        ? { ...state, phase: 'collapsing' }
        : state
    case 'collapsed':
      return state.phase === 'collapsing' ? MONITOR_CLOSED : state
  }
}

/** Which camera shot the phase wants: free orbit, the close-up, or the side strip. */
export function monitorCameraShot(phase: MonitorPhase): 'free' | 'close' | 'side' {
  if (phase === 'closed') {
    return 'free'
  }
  return phase === 'open' ? 'side' : 'close'
}

/** The panel is drawn while it grows, stays, or shrinks. */
export function monitorPanelVisible(phase: MonitorPhase): boolean {
  return phase === 'expanding' || phase === 'open' || phase === 'collapsing'
}
