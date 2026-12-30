import { readFileSync } from 'node:fs'
import { createProjectGroup } from '../../shared/project-groups'
import {
  applyIntakeSettingsUpdate,
  createDefaultIntakeSettings
} from '../../shared/intake-settings'
import {
  addDismissedIntakeRefs,
  addIntakeCandidates,
  createEmptyIntakeState,
  recordIntakeRound,
  removeIntakeCandidates,
  updateIntakeCandidate
} from '../../shared/intake-state'
import type { IntakeSettings, IntakeState } from '../../shared/intake-types'
import {
  appendWorkRoomSendRecord,
  updateWorkRoomSendRecord
} from '../../shared/work-room-send-records'
import type { WorkRoomSendRecord } from '../../shared/work-room-send-types'
import type { FolderWorkspace, ProjectGroup, ScheduleItem, WorktreeMeta } from '../../shared/types'
import type { ConnectorCommands } from './connector-commands'
import { interpretAckRun, interpretPullRun } from './connector-output'
import type { ConnectorRunResult } from './connector-process'
import type { IntakeCandidateStore, IntakeWorkspaceOps } from './intake-workspace-ops'

// Test-only in-memory stand-ins for the persistence Store and the runtime workspace methods.

export type MemoryIntake = IntakeCandidateStore &
  IntakeWorkspaceOps & {
    events: string[]
    failNextFlush: boolean
    groups: ProjectGroup[]
    folders: FolderWorkspace[]
    items: ScheduleItem[]
    worktreeMeta: Record<string, WorktreeMeta>
    openTerminals: Record<string, number>
    sends: WorkRoomSendRecord[]
    state(): IntakeState
  }

export function createMemoryIntake(settings: Partial<IntakeSettings> = {}): MemoryIntake {
  let state = createEmptyIntakeState()
  let currentSettings: IntakeSettings = { ...createDefaultIntakeSettings(), ...settings }
  let clock = 1_000
  const tick = (): number => (clock += 1)
  const memory: MemoryIntake = {
    events: [],
    failNextFlush: false,
    groups: [],
    folders: [],
    items: [],
    worktreeMeta: {},
    openTerminals: {},
    sends: [],
    state: () => state,
    getIntakeState: () => state,
    getIntakeSettings: () => currentSettings,
    updateIntakeSettings: (update) =>
      (currentSettings = applyIntakeSettingsUpdate(currentSettings, update)),
    addIntakeCandidates: (candidates) => {
      memory.events.push('add')
      const result = addIntakeCandidates(state, candidates)
      state = result.state
      return result.added
    },
    removeIntakeCandidates: (ids) => {
      memory.events.push('remove')
      state = removeIntakeCandidates(state, ids)
    },
    updateIntakeCandidate: (id, changes) => {
      const result = updateIntakeCandidate(state, id, changes, tick())
      state = result.state
      return result.candidate
    },
    recordIntakeRound: (round) => {
      memory.events.push('round')
      state = recordIntakeRound(state, round)
    },
    addDismissedIntakeRefs: (keys) => {
      state = addDismissedIntakeRefs(state, keys)
    },
    flushOrThrow: () => {
      memory.events.push('flush')
      if (memory.failNextFlush) {
        memory.failNextFlush = false
        throw new Error('disk full')
      }
    },
    getProjectGroups: () => memory.groups,
    getWorkRoomSends: () => [...memory.sends],
    addWorkRoomSend: (record) => {
      memory.sends = appendWorkRoomSendRecord(memory.sends, record)
    },
    updateWorkRoomSend: (id, expected, changes) => {
      const update = updateWorkRoomSendRecord(memory.sends, id, expected, changes)
      if (!update) {
        return null
      }
      memory.sends = update.records
      return { record: update.record, previousState: update.previousState }
    },
    getFolderWorkspaces: () => memory.folders,
    getScheduleItems: () => memory.items,
    getAllWorktreeMeta: () => memory.worktreeMeta,
    countOpenTerminals: (workspaceKey) => memory.openTerminals[workspaceKey] ?? 0,
    createProjectGroup: async (input) => {
      const group = createProjectGroup({ ...input, tabOrder: memory.groups.length, now: tick() })
      memory.groups.push(group)
      return group
    },
    setWorkDueDate: async (groupId, dueDate) => {
      const group = memory.groups.find((entry) => entry.id === groupId)
      if (!group) {
        return null
      }
      if (dueDate) {
        group.dueDate = dueDate
      } else {
        delete group.dueDate
      }
      return group
    },
    setWorkLinkedSources: async (groupId, linkedSources) => {
      const group = memory.groups.find((entry) => entry.id === groupId)
      if (!group) {
        return null
      }
      group.linkedSources = linkedSources
      return group
    },
    deleteProjectGroup: async (groupId) => {
      const before = memory.groups.length
      memory.groups = memory.groups.filter((group) => group.id !== groupId)
      memory.folders = memory.folders.filter((folder) => folder.projectGroupId !== groupId)
      return { deleted: memory.groups.length < before }
    },
    createFolderWorkspace: async (input) => {
      const folder = {
        id: `folder-${memory.folders.length + 1}`,
        projectGroupId: input.projectGroupId,
        name: input.name,
        folderPath: input.folderPath,
        linkedTask: null,
        comment: '',
        isArchived: false,
        isUnread: false,
        isPinned: false,
        sortOrder: 0,
        lastActivityAt: 0,
        createdAt: tick(),
        updatedAt: tick()
      } as FolderWorkspace
      memory.folders.push(folder)
      return folder
    },
    createScheduleItem: async (input) => {
      const item: ScheduleItem = {
        id: `item-${memory.items.length + 1}`,
        title: input.title,
        date: input.date,
        ...(input.time ? { time: input.time } : {}),
        projectGroupId: input.projectGroupId ?? null,
        intakeProvenance: input.intakeProvenance,
        done: false,
        createdAt: tick(),
        updatedAt: tick()
      }
      memory.items.push(item)
      return item
    },
    deleteScheduleItem: async (itemId) => {
      const before = memory.items.length
      memory.items = memory.items.filter((item) => item.id !== itemId)
      return { deleted: memory.items.length < before }
    },
    setProjectGroupIntakeProvenance: (groupId, provenance) => {
      const group = memory.groups.find((entry) => entry.id === groupId)
      if (group) {
        if (provenance) {
          group.intakeProvenance = provenance
        } else {
          delete group.intakeProvenance
        }
      }
      return group ?? null
    },
    setScheduleItemIntakeProvenance: (itemId, provenance) => {
      const item = memory.items.find((entry) => entry.id === itemId)
      if (item) {
        if (provenance) {
          item.intakeProvenance = provenance
        } else {
          delete item.intakeProvenance
        }
      }
      return item ?? null
    }
  }
  return memory
}

function runOf(stdout: string, exitCode: number): ConnectorRunResult {
  return { exitCode, stdout, stderr: '', timedOut: false, spawnError: null, durationMs: 1 }
}

export function readIntakeFixture(name: string): string {
  return readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), 'utf8')
}

/** Connector commands answering from fixture JSON; acks are logged into `events`. */
export function fixtureConnector(
  events: string[],
  pull: { stdout: string; exitCode: number },
  ack: { stdout: string; exitCode: number } = {
    stdout: readIntakeFixture('ack-advanced.json'),
    exitCode: 0
  }
): ConnectorCommands {
  return {
    pull: async () => interpretPullRun(runOf(pull.stdout, pull.exitCode)),
    ack: async (cursor) => {
      events.push(`ack ${cursor}`)
      return interpretAckRun(runOf(ack.stdout, ack.exitCode))
    },
    status: async () => {
      throw new Error('status is not part of this fixture')
    },
    sources: async () => {
      throw new Error('sources is not part of this fixture')
    },
    allSources: async () => {
      throw new Error('allSources is not part of this fixture')
    },
    read: async () => {
      throw new Error('read is not part of this fixture')
    },
    login: async () => {
      throw new Error('login is not part of this fixture')
    }
  }
}
