import type { ConnectorFailure, ConnectorOutcome } from './connector-output'

/** Orca refuses before the connector would: a round holds the connector's lock for minutes. */
export const INTAKE_ROUND_RUNNING_ERROR_KIND = 'round-running'
/** Same kind the connector reports when another portal-connector command holds its lock. */
export const INTAKE_CONNECTOR_BUSY_ERROR_KIND = 'busy'

export function intakeLaneFailure(errorKind: string, message: string): ConnectorFailure {
  return { ok: false, exitCode: null, exitClass: 'failed', errorKind, message }
}

export function settleWithin<T>(promise: Promise<T>, ms: number, fallback: () => T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback()), ms)
    timer.unref?.()
    void promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(fallback())
      }
    )
  })
}

/** Orca's side of the connector lock: one command at a time, so a second never ends at once as busy. */
export class IntakeConnectorLane {
  private tail: Promise<void> = Promise.resolve()
  private pendingProbe: Promise<ConnectorOutcome<unknown>> | null = null

  constructor(private readonly isRoundRunning: () => boolean) {}

  /** Queues a command; it gives up as busy when its turn has not come within `waitMs`, and never rejects. */
  run<T>(
    job: () => Promise<ConnectorOutcome<T>>,
    options: { waitMs: number }
  ): Promise<ConnectorOutcome<T>> {
    if (this.isRoundRunning()) {
      return Promise.resolve(roundRunning())
    }
    let state: 'queued' | 'started' | 'gave-up' = 'queued'
    const turn = this.tail.then(async (): Promise<ConnectorOutcome<T>> => {
      if (state === 'gave-up') {
        return busy()
      }
      state = 'started'
      if (this.isRoundRunning()) {
        return roundRunning()
      }
      try {
        return await job()
      } catch (error) {
        // Why (R4-2): a rejected command is an unknown answer, not a reason to stall the queue.
        return intakeLaneFailure('internal', error instanceof Error ? error.message : String(error))
      }
    })
    this.tail = turn.then(
      () => undefined,
      () => undefined
    )
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (state === 'queued') {
          state = 'gave-up'
          resolve(busy())
        }
      }, options.waitMs)
      timer.unref?.()
      void turn.then((outcome) => {
        clearTimeout(timer)
        if (state !== 'gave-up') {
          resolve(outcome)
        }
      })
    })
  }

  /** Concurrent session probes share one connector run. */
  probe<T>(
    job: () => Promise<ConnectorOutcome<T>>,
    options: { waitMs: number }
  ): Promise<ConnectorOutcome<T>> {
    const shared = (this.pendingProbe ??= this.run(job, options).finally(() => {
      this.pendingProbe = null
    }))
    return shared as Promise<ConnectorOutcome<T>>
  }

  /** Resolves once the queued commands are done or `capMs` passed (R4-3): a hung probe must not hold a round. */
  settled(capMs: number): Promise<void> {
    return settleWithin(this.tail, capMs, () => undefined)
  }
}

function roundRunning(): ConnectorFailure {
  return intakeLaneFailure(
    INTAKE_ROUND_RUNNING_ERROR_KIND,
    'an intake round is running; try again when it finishes'
  )
}

function busy(): ConnectorFailure {
  return intakeLaneFailure(
    INTAKE_CONNECTOR_BUSY_ERROR_KIND,
    'another connector command is still running; try again shortly'
  )
}
