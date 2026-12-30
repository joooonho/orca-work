import type { StateCreator } from 'zustand'
import type { AppState } from '../types'
import type { ScheduleItem, ScheduleItemUpdate } from '../../../../shared/types'
import { reorderScheduleItemsInDay } from '../../../../shared/schedule-items'
import { callRuntimeRpc } from '@/runtime/runtime-rpc-client'
import { getActiveRuntimeTarget } from '@/runtime/runtime-client-target'

export type ScheduleItemCreateInput = {
  title: string
  date: string
  time?: string
  projectGroupId?: string | null
  note?: string
  color?: string
}

export type ScheduleItemsSlice = {
  scheduleItems: ScheduleItem[]
  /** Refetches from the active runtime target; rides the same `repos:changed` broadcast as Works. */
  fetchScheduleItems: () => Promise<void>
  createScheduleItem: (input: ScheduleItemCreateInput) => Promise<ScheduleItem | null>
  updateScheduleItem: (scheduleItemId: string, updates: ScheduleItemUpdate) => Promise<boolean>
  /** Optimistic: the dropped chip must stay where it landed; each changed sortOrder is then persisted. */
  reorderScheduleItems: (isoDate: string, orderedIds: readonly string[]) => Promise<void>
  deleteScheduleItem: (scheduleItemId: string) => Promise<boolean>
}

const RPC_TIMEOUT_MS = 15_000

export const createScheduleItemsSlice: StateCreator<AppState, [], [], ScheduleItemsSlice> = (
  set,
  get
) => ({
  scheduleItems: [],

  fetchScheduleItems: async () => {
    try {
      const target = getActiveRuntimeTarget(get().settings)
      const items =
        target.kind === 'local'
          ? await window.api.scheduleItems.list()
          : (
              await callRuntimeRpc<{ items: ScheduleItem[] }>(
                target,
                'scheduleItem.list',
                undefined,
                { timeoutMs: RPC_TIMEOUT_MS, reuseRecentCompatibilityFailure: true }
              )
            ).items
      set({ scheduleItems: items })
    } catch (err) {
      console.error('Failed to fetch schedule items:', err)
    }
  },

  createScheduleItem: async (input) => {
    try {
      const target = getActiveRuntimeTarget(get().settings)
      const item =
        target.kind === 'local'
          ? await window.api.scheduleItems.create(input)
          : (
              await callRuntimeRpc<{ item: ScheduleItem }>(target, 'scheduleItem.create', input, {
                timeoutMs: RPC_TIMEOUT_MS
              })
            ).item
      set((state) => ({ scheduleItems: [...state.scheduleItems, item] }))
      return item
    } catch (err) {
      console.error('Failed to create schedule item:', err)
      return null
    }
  },

  updateScheduleItem: async (scheduleItemId, updates) => {
    try {
      const target = getActiveRuntimeTarget(get().settings)
      const item =
        target.kind === 'local'
          ? await window.api.scheduleItems.update({ scheduleItemId, updates })
          : (
              await callRuntimeRpc<{ item: ScheduleItem | null }>(
                target,
                'scheduleItem.update',
                { scheduleItemId, updates },
                { timeoutMs: RPC_TIMEOUT_MS }
              )
            ).item
      if (!item) {
        return false
      }
      set((state) => ({
        scheduleItems: state.scheduleItems.map((entry) => (entry.id === item.id ? item : entry))
      }))
      return true
    } catch (err) {
      console.error('Failed to update schedule item:', err)
      return false
    }
  },

  reorderScheduleItems: async (isoDate, orderedIds) => {
    const changes = reorderScheduleItemsInDay(get().scheduleItems, isoDate, orderedIds)
    if (changes.length === 0) {
      return
    }
    const sortOrderById = new Map(changes.map((change) => [change.id, change.sortOrder]))
    set((state) => ({
      scheduleItems: state.scheduleItems.map((entry) =>
        sortOrderById.has(entry.id) ? { ...entry, sortOrder: sortOrderById.get(entry.id) } : entry
      )
    }))
    for (const change of changes) {
      await get().updateScheduleItem(change.id, { sortOrder: change.sortOrder })
    }
  },

  deleteScheduleItem: async (scheduleItemId) => {
    try {
      const target = getActiveRuntimeTarget(get().settings)
      const deleted =
        target.kind === 'local'
          ? await window.api.scheduleItems.delete({ scheduleItemId })
          : (
              await callRuntimeRpc<{ deleted: boolean }>(
                target,
                'scheduleItem.delete',
                { scheduleItemId },
                { timeoutMs: RPC_TIMEOUT_MS }
              )
            ).deleted
      if (deleted) {
        set((state) => ({
          scheduleItems: state.scheduleItems.filter((entry) => entry.id !== scheduleItemId)
        }))
      }
      return deleted
    } catch (err) {
      console.error('Failed to delete schedule item:', err)
      return false
    }
  }
})
