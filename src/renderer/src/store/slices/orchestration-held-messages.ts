import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import type { OrchestrationHeldMessagesPayload } from '../../../../shared/orchestration-held-messages'

export type HeldOrchestrationMessages = {
  count: number
  /** The pane's hibernated agent never came back, so a shell is all that is left there. */
  resumeFailed: boolean
}

/** Main-reported orchestration mail waiting in panes that have no agent to take it (53). */
export type OrchestrationHeldMessagesSlice = {
  heldOrchestrationMessagesByPaneKey: Record<string, HeldOrchestrationMessages>
  setHeldOrchestrationMessages: (payload: OrchestrationHeldMessagesPayload) => void
  clearHeldOrchestrationMessagesByTabPrefix: (tabIdPrefix: string) => void
}

export const createOrchestrationHeldMessagesSlice: StateCreator<
  AppState,
  [],
  [],
  OrchestrationHeldMessagesSlice
> = (set) => ({
  heldOrchestrationMessagesByPaneKey: {},
  setHeldOrchestrationMessages: ({ paneKey, heldMessageCount, resumeFailed }) => {
    set((s) => {
      const current = s.heldOrchestrationMessagesByPaneKey[paneKey]
      if (heldMessageCount <= 0) {
        if (!current) {
          return s
        }
        const next = { ...s.heldOrchestrationMessagesByPaneKey }
        delete next[paneKey]
        return { heldOrchestrationMessagesByPaneKey: next }
      }
      if (current && current.count === heldMessageCount && current.resumeFailed === resumeFailed) {
        return s
      }
      return {
        heldOrchestrationMessagesByPaneKey: {
          ...s.heldOrchestrationMessagesByPaneKey,
          [paneKey]: { count: heldMessageCount, resumeFailed }
        }
      }
    })
  },
  clearHeldOrchestrationMessagesByTabPrefix: (tabIdPrefix) => {
    const prefix = `${tabIdPrefix}:`
    set((s) => {
      const keys = Object.keys(s.heldOrchestrationMessagesByPaneKey).filter((key) =>
        key.startsWith(prefix)
      )
      if (keys.length === 0) {
        return s
      }
      const next = { ...s.heldOrchestrationMessagesByPaneKey }
      for (const key of keys) {
        delete next[key]
      }
      return { heldOrchestrationMessagesByPaneKey: next }
    })
  }
})
