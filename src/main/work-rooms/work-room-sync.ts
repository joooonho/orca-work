import type { WorkRoomCoverage, WorkRoomSyncReport } from '../../shared/work-room-types'
import {
  WORK_ROOM_AUTH_RETRY_DELAY_MS,
  WORK_ROOM_CATCH_UP_DAYS,
  WORK_ROOM_CATCH_UP_TIMEOUT_MS,
  WORK_ROOM_FORGET_TIMEOUT_MS,
  WORK_ROOM_LOAD_TIMEOUT_MS
} from '../../shared/work-room-timeouts'
import type { ConnectorOutcome } from '../intake/connector-output'
import type { ConnectorRoomCommands } from '../intake/connector-room-commands'
import type {
  ConnectorRoomForgetReport,
  ConnectorRoomSyncReport
} from '../intake/connector-room-output'
import { WORK_ROOM_LOGIN_HINT } from './work-room-scope'

type SyncOutcome = ConnectorOutcome<ConnectorRoomSyncReport>

export type WorkRoomSyncerDeps = {
  commands: () => ConnectorRoomCommands
  now: () => number
  sleep: (ms: number) => Promise<void>
}

function skipped(
  reason: Extract<WorkRoomSyncReport, { status: 'skipped' }>['reason'],
  errorKind: string,
  message: string
): WorkRoomSyncReport {
  return { status: 'skipped', reason, errorKind, message }
}

function toSyncReport(outcome: SyncOutcome): WorkRoomSyncReport {
  if (outcome.ok) {
    const { added, durationMs } = outcome.value
    return { status: 'synced', added, durationMs }
  }
  if (outcome.exitClass === 'auth-required') {
    return skipped('auth-required', outcome.errorKind, WORK_ROOM_LOGIN_HINT)
  }
  if (outcome.errorKind === 'busy') {
    return skipped('busy', outcome.errorKind, outcome.message)
  }
  return skipped('failed', outcome.errorKind, outcome.message)
}

/**
 * Runs room-sync and room-forget for each room key, one at a time per key and
 * in parallel across keys. The connector's room lock would turn a second
 * command on the same room into `busy`, so Orca never sends one.
 */
export class WorkRoomSyncer {
  private readonly tails = new Map<string, Promise<void>>()
  private readonly catchUps = new Map<string, Promise<SyncOutcome>>()
  private readonly loading = new Set<string>()
  private readonly seen = new Map<string, { coverage: WorkRoomCoverage; at: number }>()

  constructor(private readonly deps: WorkRoomSyncerDeps) {}

  /** The coverage this app last saw for the key; nothing is asked of the connector. */
  coverageOf(key: string): { coverage: WorkRoomCoverage; at: number } | null {
    return this.seen.get(key) ?? null
  }

  noteCoverage(key: string, coverage: WorkRoomCoverage | null): void {
    if (coverage) {
      this.seen.set(key, { coverage, at: this.deps.now() })
    }
  }

  private enqueue<T>(
    key: string,
    job: () => Promise<ConnectorOutcome<T>>
  ): Promise<ConnectorOutcome<T>> {
    const run = (this.tails.get(key) ?? Promise.resolve()).then(job).catch(
      (error: unknown): ConnectorOutcome<T> => ({
        ok: false,
        exitCode: null,
        exitClass: 'failed',
        errorKind: 'internal',
        message: error instanceof Error ? error.message : String(error)
      })
    )
    const tail = run.then(() => undefined)
    this.tails.set(key, tail)
    void tail.then(() => {
      if (this.tails.get(key) === tail) {
        this.tails.delete(key)
      }
    })
    return run
  }

  /** R1 §7: one retry, since the hub may have been mid-rewrite of the cookie file. */
  private async sync(key: string, days: number, timeoutMs: number): Promise<SyncOutcome> {
    const commands = this.deps.commands()
    let outcome = await commands.roomSync(key, days, timeoutMs)
    if (!outcome.ok && outcome.exitClass === 'auth-required') {
      await this.deps.sleep(WORK_ROOM_AUTH_RETRY_DELAY_MS)
      outcome = await commands.roomSync(key, days, timeoutMs)
    }
    if (outcome.ok) {
      this.noteCoverage(key, outcome.value.coverage)
    }
    return outcome
  }

  private catchUp(key: string): Promise<SyncOutcome> {
    const pending = this.catchUps.get(key)
    if (pending) {
      return pending
    }
    const started = this.enqueue(key, () =>
      this.sync(key, WORK_ROOM_CATCH_UP_DAYS, WORK_ROOM_CATCH_UP_TIMEOUT_MS)
    )
    this.catchUps.set(key, started)
    void started.then(() => {
      if (this.catchUps.get(key) === started) {
        this.catchUps.delete(key)
      }
    })
    return started
  }

  /** Catches every key up at once; a key still syncing after `budgetMs` is searched as cached. */
  async catchUpWithin(
    keys: readonly string[],
    budgetMs: number
  ): Promise<Map<string, WorkRoomSyncReport>> {
    const reports = await Promise.all(
      [...new Set(keys)].map(async (key): Promise<[string, WorkRoomSyncReport]> => {
        if (this.loading.has(key)) {
          return [
            key,
            skipped(
              'busy',
              'room-load-running',
              'room-load is still loading this room; showing the cached messages.'
            )
          ]
        }
        const outcome = await new Promise<SyncOutcome | 'budget'>((resolve) => {
          const timer = setTimeout(() => resolve('budget'), budgetMs)
          timer.unref?.()
          void this.catchUp(key).then((value) => {
            clearTimeout(timer)
            resolve(value)
          })
        })
        return [
          key,
          outcome === 'budget'
            ? skipped(
                'budget',
                'budget',
                `Catching up took over ${Math.round(budgetMs / 1000)} s; it goes on in the background for the next call. Showing the cached messages.`
              )
            : toSyncReport(outcome)
        ]
      })
    )
    return new Map(reports)
  }

  /** Loads `days` of history; waits behind a catch-up of the same room instead of colliding with it. */
  async load(key: string, days: number): Promise<SyncOutcome> {
    this.loading.add(key)
    try {
      return await this.enqueue(key, () => this.sync(key, days, WORK_ROOM_LOAD_TIMEOUT_MS))
    } finally {
      this.loading.delete(key)
    }
  }

  async forget(key: string): Promise<ConnectorOutcome<ConnectorRoomForgetReport>> {
    const outcome = await this.enqueue(key, () =>
      this.deps.commands().roomForget(key, WORK_ROOM_FORGET_TIMEOUT_MS)
    )
    if (outcome.ok) {
      this.seen.delete(key)
    }
    return outcome
  }
}
