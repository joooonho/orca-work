import { useCallback, useMemo, useState } from 'react'
import type { WorldLayout } from '../../../../shared/agent-world-model'
import {
  emptyDeskAt,
  normalizeInstruction,
  toAgentWorldCommand,
  type EmptyDesk,
  type WorldCommandRequest
} from './world-commands'
import { InstructionFeed } from './world-instructions'
import { worldNow, type WorldSimulation } from './world-simulation'

export type WorldMenu =
  | { kind: 'agent'; paneKey: string; x: number; y: number }
  | { kind: 'desk'; desk: EmptyDesk; x: number; y: number }

export type WorldCommands = {
  menu: WorldMenu | null
  feed: InstructionFeed
  openAgentMenu: (paneKey: string, x: number, y: number) => void
  openDeskMenu: (floor: number, podIndex: number, seatIndex: number, x: number, y: number) => void
  close: () => void
  /** Runs a request; false when the target can't take it (nothing was sent). */
  run: (request: WorldCommandRequest) => boolean
}

/**
 * Menus and execution for in-world commands. Real commands relay to the main
 * window (which owns the store); demo commands only touch the demo office.
 */
export function useWorldCommands(
  layout: WorldLayout,
  sim: WorldSimulation,
  demo: boolean,
  demoCommand: (request: WorldCommandRequest) => void
): WorldCommands {
  const [menu, setMenu] = useState<WorldMenu | null>(null)
  const feed = useMemo(() => new InstructionFeed(), [])
  const openAgentMenu = useCallback((paneKey: string, x: number, y: number) => {
    setMenu({ kind: 'agent', paneKey, x, y })
  }, [])
  const openDeskMenu = useCallback(
    (floor: number, podIndex: number, seatIndex: number, x: number, y: number) => {
      const desk = emptyDeskAt(layout, floor, podIndex, seatIndex)
      setMenu(desk ? { kind: 'desk', desk, x, y } : null)
    },
    [layout]
  )
  const close = useCallback(() => setMenu(null), [])
  const run = useCallback(
    (request: WorldCommandRequest): boolean => {
      const text = request.kind === 'send-instruction' ? normalizeInstruction(request.text) : ''
      if (text === null) {
        return false
      }
      const normalized = request.kind === 'send-instruction' ? { ...request, text } : request
      if (demo) {
        demoCommand(normalized)
      } else {
        const command = toAgentWorldCommand(normalized, layout.residents)
        if (!command) {
          return false
        }
        void window.api.dashboard.worldCommand(command)
      }
      if (normalized.kind === 'send-instruction') {
        feed.show(sim, normalized.paneKey, normalized.text, worldNow())
      }
      return true
    },
    [demo, demoCommand, layout.residents, feed, sim]
  )
  return { menu, feed, openAgentMenu, openDeskMenu, close, run }
}
