import type { StateCreator } from 'zustand'
import type { AppState } from '../types'

/** Main-reported pane for each live terminal handle; names orchestration senders by their tab (53). */
export type RuntimeTerminalHandlesSlice = {
  runtimePaneKeyByTerminalHandle: Record<string, string>
  setRuntimePaneKeyByTerminalHandle: (next: Record<string, string>) => void
}

function sameRecord(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) {
    return false
  }
  return keys.every((key) => a[key] === b[key])
}

export const createRuntimeTerminalHandlesSlice: StateCreator<
  AppState,
  [],
  [],
  RuntimeTerminalHandlesSlice
> = (set) => ({
  runtimePaneKeyByTerminalHandle: {},
  setRuntimePaneKeyByTerminalHandle: (next) => {
    // Why: graph sync runs on every title/status burst; keep the reference so subscribers skip renders.
    set((s) =>
      sameRecord(s.runtimePaneKeyByTerminalHandle, next)
        ? s
        : { runtimePaneKeyByTerminalHandle: next }
    )
  }
})
