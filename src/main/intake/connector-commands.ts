import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  INTAKE_CONNECTOR_ACK_TIMEOUT_MS,
  INTAKE_CONNECTOR_ALL_SOURCES_TIMEOUT_MS,
  INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS,
  INTAKE_CONNECTOR_PULL_TIMEOUT_MS,
  INTAKE_CONNECTOR_STATUS_TIMEOUT_MS
} from '../../shared/intake-timeouts'
import type { IntakeRoundSource, IntakeSettings } from '../../shared/intake-types'
import {
  interpretAckRun,
  interpretPullRun,
  interpretStatusRun,
  type ConnectorFailure,
  type ConnectorOutcome,
  type ConnectorPullReport,
  type ConnectorStatusReport
} from './connector-output'
import {
  interpretAllSourcesRun,
  interpretLoginRun,
  interpretReadRun,
  interpretSourcesRun,
  type ConnectorLoginReport,
  type ConnectorReadReport,
  type ConnectorSourcesReport
} from './connector-hub-output'
import type { ConnectorRunner } from './connector-process'

export function expandIntakeHomePath(value: string): string {
  if (value === '~') {
    return homedir()
  }
  return /^~[\\/]/.test(value) ? join(homedir(), value.slice(2)) : value
}

function unavailable(errorKind: string, message: string): ConnectorFailure {
  return { ok: false, exitCode: null, exitClass: 'failed', errorKind, message }
}

/** The configured binary, or why a round cannot start. */
export function resolveConnectorExecutable(
  settings: Pick<IntakeSettings, 'connectorPath'>
): { ok: true; path: string } | ConnectorFailure {
  if (!settings.connectorPath) {
    return unavailable(
      'not-configured',
      'no connector path; run `orca intake config --connector-path <path>`'
    )
  }
  const path = expandIntakeHomePath(settings.connectorPath)
  try {
    if (!statSync(path).isFile()) {
      return unavailable('connector-missing', `connector is not a file: ${path}`)
    }
  } catch {
    return unavailable('connector-missing', `connector not found: ${path}`)
  }
  return { ok: true, path }
}

export type ConnectorPullOptions = {
  /** Reads only this source; without it the connector reads both. */
  source?: IntakeRoundSource
  onStderr?: (chunk: string) => void
}

export type ConnectorCommands = {
  pull(options?: ConnectorPullOptions): Promise<ConnectorOutcome<ConnectorPullReport>>
  ack(cursor: string): Promise<ConnectorOutcome<{ acked: boolean }>>
  status(timeoutMs?: number): Promise<ConnectorOutcome<ConnectorStatusReport>>
  sources(timeoutMs?: number): Promise<ConnectorOutcome<ConnectorSourcesReport>>
  /** Every room, not just the 40 most recent; only for a person linking a room, never a round or the hub's refresh. */
  allSources(timeoutMs?: number): Promise<ConnectorOutcome<ConnectorSourcesReport>>
  read(roomRef: string, timeoutMs?: number): Promise<ConnectorOutcome<ConnectorReadReport>>
  /** The credentials go only to the connector's stdin, never to argv. */
  login(
    credentials: { username: string; password: string },
    timeoutMs?: number
  ): Promise<ConnectorOutcome<ConnectorLoginReport>>
}

export function createConnectorCommands(
  settings: Pick<IntakeSettings, 'connectorPath'>,
  run: ConnectorRunner
): ConnectorCommands {
  const withExecutable = async <T>(
    invoke: (path: string) => Promise<ConnectorOutcome<T>>
  ): Promise<ConnectorOutcome<T>> => {
    const executable = resolveConnectorExecutable(settings)
    return executable.ok ? invoke(executable.path) : executable
  }
  return {
    pull: ({ source, onStderr } = {}) =>
      withExecutable(async (path) =>
        interpretPullRun(
          await run({
            executablePath: path,
            args: ['pull', '--json', ...(source ? ['--source', source] : [])],
            timeoutMs: INTAKE_CONNECTOR_PULL_TIMEOUT_MS,
            onStderr
          })
        )
      ),
    ack: (cursor) =>
      withExecutable(async (path) =>
        interpretAckRun(
          await run({
            executablePath: path,
            args: ['ack', '--cursor', cursor],
            timeoutMs: INTAKE_CONNECTOR_ACK_TIMEOUT_MS
          })
        )
      ),
    status: (timeoutMs = INTAKE_CONNECTOR_STATUS_TIMEOUT_MS) =>
      withExecutable(async (path) =>
        interpretStatusRun(
          await run({ executablePath: path, args: ['status', '--json'], timeoutMs })
        )
      ),
    sources: (timeoutMs = INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS) =>
      withExecutable(async (path) =>
        interpretSourcesRun(
          await run({ executablePath: path, args: ['sources', '--json'], timeoutMs })
        )
      ),
    allSources: (timeoutMs = INTAKE_CONNECTOR_ALL_SOURCES_TIMEOUT_MS) =>
      withExecutable(async (path) =>
        interpretAllSourcesRun(
          await run({ executablePath: path, args: ['sources', '--json', '--all'], timeoutMs })
        )
      ),
    read: (roomRef, timeoutMs = INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS) =>
      withExecutable(async (path) =>
        interpretReadRun(
          await run({
            executablePath: path,
            args: ['read', '--room', roomRef, '--json'],
            timeoutMs
          })
        )
      ),
    login: (credentials, timeoutMs = INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS) =>
      withExecutable(async (path) =>
        interpretLoginRun(
          await run({
            executablePath: path,
            args: ['login', '--stdin'],
            timeoutMs,
            stdin: JSON.stringify({
              username: credentials.username,
              password: credentials.password
            })
          })
        )
      )
  }
}
