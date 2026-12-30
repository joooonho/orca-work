import type {
  IntakeConnectorCallResult,
  IntakeReadView,
  IntakeSourcesView
} from '../../shared/intake-hub-types'
import type {
  IntakeCandidate,
  IntakeRound,
  IntakeRoundLookup,
  IntakeRunningRound,
  IntakeRunNowResult,
  IntakeSettings
} from '../../shared/intake-types'
import {
  INTAKE_RUN_NOW_WAIT_DEFAULT_MS,
  INTAKE_STATUS_RPC_TIMEOUT_MS
} from '../../shared/intake-timeouts'
import type { CommandHandler } from '../dispatch'
import {
  getOptionalNonNegativeIntegerFlag,
  getOptionalPositiveIntegerFlag,
  getOptionalStringFlag,
  getRequiredStringFlag
} from '../flags'
import { printResult } from '../format'
import {
  formatAccept,
  formatIntakeCandidate,
  formatIntakeRound,
  formatRead,
  formatRevert,
  formatRunNowWait,
  formatRunningRound,
  formatRunStart,
  formatSettings,
  formatSources,
  formatStatus,
  type AcceptResult,
  type IntakeStatus,
  type RevertResult,
  type RunNowWaitResult
} from '../intake-format'
import { RuntimeClientError, type RuntimeClient, type RuntimeRpcSuccess } from '../runtime-client'

export const RUN_NOW_POLL_INTERVAL_MS = 2000

const STATES = ['pending', 'registered', 'attached', 'dismissed', 'reverted', 'excluded', 'all']

/** Polls with short calls: one call held open for a whole pull would hit the runtime's 30 s socket idle timeout. */
async function waitForIntakeRound(
  client: RuntimeClient,
  roundId: string,
  timeoutMs: number
): Promise<RuntimeRpcSuccess<IntakeRoundLookup>> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const lookup = await client.call<IntakeRoundLookup>('intake.round', { roundId })
    const remainingMs = deadline - Date.now()
    if (lookup.result.state === 'finished' || remainingMs <= 0) {
      return lookup
    }
    await new Promise((resolve) =>
      setTimeout(resolve, Math.min(RUN_NOW_POLL_INTERVAL_MS, remainingMs))
    )
  }
}

export const INTAKE_HANDLERS: Record<string, CommandHandler> = {
  'intake status': async ({ client, json }) => {
    const result = await client.call<{ status: IntakeStatus }>(
      'intake.status',
      { probe: true },
      { timeoutMs: INTAKE_STATUS_RPC_TIMEOUT_MS }
    )
    printResult(result, json, (value) => formatStatus(value.status))
  },
  'intake config': async ({ flags, client, json }) => {
    const undatedItem = getOptionalStringFlag(flags, 'undated-item')
    if (undatedItem && undatedItem !== 'review' && undatedItem !== 'exclude') {
      throw new RuntimeClientError('invalid_argument', '--undated-item must be review or exclude')
    }
    const update = {
      connectorPath: getOptionalStringFlag(flags, 'connector-path'),
      baseFolder: getOptionalStringFlag(flags, 'base-folder'),
      subPathFormat: getOptionalStringFlag(flags, 'sub-path-format'),
      weekStartDay: getOptionalNonNegativeIntegerFlag(flags, 'week-start'),
      undatedItem
    }
    const result = await client.call<{ settings: IntakeSettings }>('intake.config', update)
    printResult(result, json, (value) => formatSettings(value.settings))
  },
  'intake rounds': async ({ flags, client, json }) => {
    const result = await client.call<{ rounds: IntakeRound[]; running: IntakeRunningRound | null }>(
      'intake.rounds',
      { limit: getOptionalPositiveIntegerFlag(flags, 'limit') }
    )
    printResult(result, json, (value) =>
      value.rounds.length === 0 && !value.running
        ? '(no rounds yet)'
        : [
            ...(value.running ? [formatRunningRound(value.running)] : []),
            ...value.rounds.map(formatIntakeRound)
          ].join('\n')
    )
  },
  'intake list': async ({ flags, client, json }) => {
    const state = getOptionalStringFlag(flags, 'state')
    if (state && !STATES.includes(state)) {
      throw new RuntimeClientError(
        'invalid_argument',
        `--state must be one of ${STATES.join(', ')}`
      )
    }
    const result = await client.call<{ candidates: IntakeCandidate[] }>('intake.list', {
      ...(state ? { state } : {}),
      ...(getOptionalStringFlag(flags, 'round')
        ? { roundId: getOptionalStringFlag(flags, 'round') }
        : {})
    })
    printResult(result, json, (value) =>
      value.candidates.length === 0
        ? '(no candidates)'
        : value.candidates.map(formatIntakeCandidate).join('\n')
    )
  },
  'intake run-now': async ({ flags, client, json }) => {
    const wait = flags.get('wait') === true
    const timeoutMs = getOptionalPositiveIntegerFlag(flags, 'timeout-ms')
    if (timeoutMs !== undefined && !wait) {
      throw new RuntimeClientError('invalid_argument', '--timeout-ms needs --wait')
    }
    const source = getOptionalStringFlag(flags, 'source')
    if (source && source !== 'messenger' && source !== 'mail') {
      throw new RuntimeClientError('invalid_argument', '--source must be messenger or mail')
    }
    const started = source
      ? await client.call<{ run: IntakeRunNowResult }>('intake.runNow', { source })
      : await client.call<{ run: IntakeRunNowResult }>('intake.runNow')
    if (!wait) {
      printResult(started, json, (value) => formatRunStart(value.run))
      return
    }
    const { run } = started.result
    if (!json) {
      console.log(formatRunStart(run))
    }
    const budgetMs = timeoutMs ?? INTAKE_RUN_NOW_WAIT_DEFAULT_MS
    const lookup = await waitForIntakeRound(client, run.id, budgetMs)
    printResult<RunNowWaitResult>({ ...lookup, result: { run, ...lookup.result } }, json, (value) =>
      formatRunNowWait(value, budgetMs)
    )
    if (lookup.result.state === 'running') {
      // Why: a script chaining `run-now --wait && intake list` must not read a round that has not finished.
      process.exitCode = 1
    }
  },
  'intake accept': async ({ flags, client, json }) => {
    const as = getOptionalStringFlag(flags, 'as')
    if (as && as !== 'work' && as !== 'item' && as !== 'attach') {
      throw new RuntimeClientError('invalid_argument', '--as must be work, item or attach')
    }
    const optional = (name: string, key: string) =>
      getOptionalStringFlag(flags, name) ? { [key]: getOptionalStringFlag(flags, name) } : {}
    const result = await client.call<AcceptResult>('intake.accept', {
      candidateId: getRequiredStringFlag(flags, 'id'),
      ...(as ? { as } : {}),
      ...optional('work', 'workId'),
      ...optional('title', 'title'),
      ...optional('date', 'date'),
      ...optional('time', 'time')
    })
    printResult(result, json, formatAccept)
  },
  'intake dismiss': async ({ flags, client, json }) => {
    const result = await client.call<{ candidate: IntakeCandidate }>('intake.dismiss', {
      candidateId: getRequiredStringFlag(flags, 'id')
    })
    printResult(result, json, (value) => `dismissed ${value.candidate.id}`)
  },
  'intake sources': async ({ client, json }) => {
    const result = await client.call<{ sources: IntakeConnectorCallResult<IntakeSourcesView> }>(
      'intake.sources',
      undefined,
      { timeoutMs: INTAKE_STATUS_RPC_TIMEOUT_MS }
    )
    printResult(result, json, (value) => formatSources(value.sources))
  },
  'intake read': async ({ flags, client, json }) => {
    const result = await client.call<{ read: IntakeConnectorCallResult<IntakeReadView> }>(
      'intake.read',
      { roomRef: getRequiredStringFlag(flags, 'room') },
      { timeoutMs: INTAKE_STATUS_RPC_TIMEOUT_MS }
    )
    printResult(result, json, (value) => formatRead(value.read))
  },
  'intake revert': async ({ flags, client, json }) => {
    const candidateId = getOptionalStringFlag(flags, 'id')
    const roundId = getOptionalStringFlag(flags, 'round')
    if (Boolean(candidateId) === Boolean(roundId)) {
      throw new RuntimeClientError('invalid_argument', 'Pass exactly one of --id or --round')
    }
    const result = await client.call<{
      candidate?: RevertResult
      round?: { reverted: RevertResult[]; failed: { candidateId: string; message: string }[] }
    }>('intake.revert', {
      ...(candidateId ? { candidateId } : { roundId }),
      ...(flags.get('force') === true ? { force: true } : {})
    })
    printResult(result, json, (value) =>
      value.candidate
        ? formatRevert(value.candidate)
        : [
            ...(value.round?.reverted ?? []).map(formatRevert),
            ...(value.round?.failed ?? []).map(
              (entry) => `not reverted ${entry.candidateId}: ${entry.message}`
            )
          ].join('\n') || '(nothing registered in that round)'
    )
  }
}
