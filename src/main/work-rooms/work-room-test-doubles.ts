import { createProjectGroup } from '../../shared/project-groups'
import type { ProjectGroup } from '../../shared/types'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import type { WorkStatus } from '../../shared/work-status'
import type { WorkRoomCoverage, WorkRoomMessage } from '../../shared/work-room-types'
import type { ConnectorRunner, ConnectorRunResult } from '../intake/connector-process'

// Test-only: a connector that records every argv and answers from a per-command script.

export type FakeAnswer =
  | { stdout: unknown; exitCode?: number; delayMs?: number }
  /** Holds the run until `release` is called on the returned handle. */
  | { gate: FakeGate; next: FakeAnswer }
  | { hang: true }

export type FakeGate = { promise: Promise<void>; release: () => void }

export function createGate(): FakeGate {
  let release = () => {}
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  return { promise, release }
}

export type FakeRoomConnector = {
  runner: ConnectorRunner
  /** Every argv, in the order the runs started. */
  calls: string[][]
  /** Queues answers for a command; the last one keeps answering. */
  script(command: string, ...answers: FakeAnswer[]): void
  commands(): string[]
}

function result(stdout: unknown, exitCode: number): ConnectorRunResult {
  return {
    exitCode,
    stdout: `${JSON.stringify(stdout)}\n`,
    stderr: '',
    timedOut: false,
    spawnError: null,
    durationMs: 1
  }
}

async function settle(answer: FakeAnswer): Promise<ConnectorRunResult> {
  if ('hang' in answer) {
    return new Promise(() => {})
  }
  if ('gate' in answer) {
    await answer.gate.promise
    return settle(answer.next)
  }
  if (answer.delayMs) {
    await new Promise((resolve) => setTimeout(resolve, answer.delayMs))
  }
  return result(answer.stdout, answer.exitCode ?? 0)
}

export function createFakeRoomConnector(): FakeRoomConnector {
  const calls: string[][] = []
  const scripts = new Map<string, FakeAnswer[]>()
  return {
    calls,
    script(command, ...answers) {
      scripts.set(command, [...(scripts.get(command) ?? []), ...answers])
    },
    commands: () => calls.map((args) => args.join(' ')),
    runner: async (request) => {
      calls.push([...request.args])
      const queue = scripts.get(request.args[0] ?? '') ?? []
      const answer = queue.length > 1 ? queue.shift() : queue[0]
      return settle(
        answer ?? {
          stdout: { error: { kind: 'usage', message: `unscripted ${request.args[0]}` } },
          exitCode: 2
        }
      )
    }
  }
}

export function linkedRoom(
  ref: string,
  fetchKey: string,
  overrides: Partial<WorkLinkedSource> = {}
): WorkLinkedSource {
  return {
    connectorId: 'portal-connector',
    source: 'messenger',
    kind: ref.startsWith('group-') ? 'group' : 'direct',
    ref,
    label: `room ${ref}`,
    fetchKey,
    allowDirectSend: false,
    linkedAt: 1,
    ...overrides
  }
}

export function workWithRooms(
  id: string,
  rooms: WorkLinkedSource[],
  status?: WorkStatus
): ProjectGroup {
  return {
    ...createProjectGroup({
      name: `Work ${id}`,
      createdFrom: 'manual',
      tabOrder: 0,
      linkedSources: rooms,
      status
    }),
    id
  }
}

export function message(id: number, text: string, extra: Partial<WorkRoomMessage> = {}) {
  return {
    id: String(id),
    at: '2026-10-10T09:00:00+09:00',
    senderSeq: 7,
    sender: '김민수',
    mine: false,
    text,
    ...extra
  }
}

export function coverage(count: number, extra: Partial<WorkRoomCoverage> = {}): WorkRoomCoverage {
  return {
    from: '2026-10-05T08:30:00+09:00',
    to: '2026-10-12T15:00:00+09:00',
    count,
    reachedPortalEnd: false,
    ...extra
  }
}

export function syncReport(key: string, count = 10, newer = 2) {
  return {
    key,
    coverage: coverage(count),
    added: { newer, older: 0 },
    reachedPortalEnd: false,
    durationMs: 812
  }
}

export const BUSY = {
  stdout: { error: { kind: 'busy', message: '같은 방의 room-sync(pid 4242)가 돌고 있습니다' } },
  exitCode: 1
}

export const AUTH_REQUIRED = {
  stdout: { error: { kind: 'auth-required', message: '로그인이 필요합니다' } },
  exitCode: 10
}
