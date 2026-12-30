import { useEffect } from 'react'
import type { WorldFloor } from '../../../../shared/agent-world-model'
import { stepFloor, type FloorView } from './world-floor-nav'

const UP_KEYS = new Set(['ArrowUp', 'PageUp'])
const DOWN_KEYS = new Set(['ArrowDown', 'PageDown'])

function typingInto(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

/**
 * Elevator keys: ↑/PageUp goes up a floor, ↓/PageDown down, Home or Esc opens the
 * exterior overview, N jumps to the next agent that needs attention.
 */
export function useFloorKeys(
  view: FloorView,
  floors: readonly WorldFloor[],
  onFloorView: (view: FloorView) => void,
  enabled: boolean,
  onNextAttention: () => void
): void {
  useEffect(() => {
    if (!enabled) {
      return
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.altKey || event.ctrlKey || event.metaKey || typingInto(event.target)) {
        return
      }
      if (UP_KEYS.has(event.key) || DOWN_KEYS.has(event.key)) {
        event.preventDefault()
        onFloorView(stepFloor(view, UP_KEYS.has(event.key) ? 1 : -1, floors))
      } else if (event.key === 'Home' || (event.key === 'Escape' && view !== 'all')) {
        event.preventDefault()
        onFloorView('all')
      } else if (event.key === 'n' || event.key === 'N') {
        event.preventDefault()
        onNextAttention()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [view, floors, onFloorView, enabled, onNextAttention])
}
