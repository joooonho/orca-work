import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ProjectGroup } from '../../shared/types'
import type { WorkRoomSendChangedEvent } from '../../shared/work-room-send-types'
import type { ConnectorRunner, ConnectorRunResult } from '../intake/connector-process'
import { createMemoryIntake, type MemoryIntake } from '../intake/intake-test-doubles'
import { WorkRoomSendService } from './work-room-send-service'
import type { FakeGate } from './work-room-test-doubles'

// Test-only: a portal-connector-send that records every run and, unless scripted, answers like the contract.

export type FakeSendAnswer =
  | { stdout: unknown; exitCode?: number }
  | { run: Partial<ConnectorRunResult> }
  /** Holds the run until the gate is released, then answers `next` or like the contract. */
  | { gate: FakeGate; next?: FakeSendAnswer }

export type FakeSendRun = { key: string; cmid: number; stdin: string; dryRun: boolean }

export type FakeSender = {
  runner: ConnectorRunner
  runs: FakeSendRun[]
  /** Real sends only; a dry-run never posts. */
  sends(): FakeSendRun[]
  script(kind: 'dry-run' | 'send', ...answers: FakeSendAnswer[]): void
}

function flag(args: readonly string[], name: string): string {
  return args[args.indexOf(name) + 1] ?? ''
}

function contractAnswer(request: FakeSendRun, messageId: number): FakeSendAnswer {
  return {
    stdout: {
      ok: true,
      contractVersion: 1,
      key: request.key,
      kind: request.key.startsWith('room:') ? 'group' : 'direct',
      cmid: request.cmid,
      dryRun: request.dryRun,
      sentText: `${request.stdin.trim()}\n\n[AI 작성]`,
      chars: request.stdin.trim().length,
      portal: request.dryRun ? null : { status: 200, code: '200', messageId, body: { code: '200' } }
    }
  }
}

async function settle(
  answer: FakeSendAnswer,
  fallback: FakeSendAnswer
): Promise<ConnectorRunResult> {
  if ('gate' in answer) {
    await answer.gate.promise
    return settle(answer.next ?? fallback, fallback)
  }
  const base = {
    exitCode: 0,
    stdout: '',
    stderr: '',
    timedOut: false,
    spawnError: null,
    durationMs: 1
  }
  if ('run' in answer) {
    return { ...base, ...answer.run }
  }
  return { ...base, exitCode: answer.exitCode ?? 0, stdout: `${JSON.stringify(answer.stdout)}\n` }
}

export function createFakeSender(): FakeSender {
  const runs: FakeSendRun[] = []
  const scripts = { 'dry-run': [] as FakeSendAnswer[], send: [] as FakeSendAnswer[] }
  return {
    runs,
    sends: () => runs.filter((entry) => !entry.dryRun),
    script(kind, ...answers) {
      scripts[kind].push(...answers)
    },
    runner: async (request) => {
      const entry: FakeSendRun = {
        key: flag(request.args, '--key'),
        cmid: Number(flag(request.args, '--cmid')),
        stdin: request.stdin ?? '',
        dryRun: request.args.includes('--dry-run')
      }
      runs.push(entry)
      const queue = scripts[entry.dryRun ? 'dry-run' : 'send']
      const fallback = contractAnswer(entry, 9000 + runs.length)
      return settle(queue.shift() ?? fallback, fallback)
    }
  }
}

export type SendBench = {
  service: WorkRoomSendService
  memory: MemoryIntake
  sender: FakeSender
  events: WorkRoomSendChangedEvent[]
  /** The folder holding portal-connector and portal-connector-send. */
  dir: string
  cleanup(): void
}

/** A memory store whose connector folder holds both binaries, unless `withSendBinary` is false. */
export function createSendBench(
  groups: ProjectGroup[],
  options: {
    withSendBinary?: boolean
    grants?: ConstructorParameters<typeof WorkRoomSendService>[0]['grants']
  } = {}
): SendBench {
  const dir = mkdtempSync(join(tmpdir(), 'orca-room-send-'))
  writeFileSync(join(dir, 'portal-connector'), '')
  if (options.withSendBinary !== false) {
    writeFileSync(join(dir, 'portal-connector-send'), '')
  }
  const memory = createMemoryIntake({ connectorPath: join(dir, 'portal-connector') })
  memory.groups = groups
  const sender = createFakeSender()
  const events: WorkRoomSendChangedEvent[] = []
  let clock = 1_792_030_000_000
  let ids = 0
  const service = new WorkRoomSendService({
    store: memory,
    runConnector: sender.runner,
    grants: options.grants,
    now: () => (clock += 1000),
    createId: () => `send-${(ids += 1)}`,
    onChanged: (event) => events.push(event)
  })
  return {
    service,
    memory,
    sender,
    events,
    dir,
    cleanup: () => rmSync(dir, { recursive: true, force: true })
  }
}

/** Lets queued sends and their store writes run. */
export async function settleSends(): Promise<void> {
  for (let round = 0; round < 10; round += 1) {
    await new Promise((resolve) => setImmediate(resolve))
  }
}
