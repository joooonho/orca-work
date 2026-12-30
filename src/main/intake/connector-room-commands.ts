import type { IntakeSettings } from '../../shared/intake-types'
import type { WorkRoomMessageId } from '../../shared/work-room-message-id'
import { resolveConnectorExecutable } from './connector-commands'
import type { ConnectorOutcome } from './connector-output'
import type { ConnectorRunner } from './connector-process'
import {
  interpretRoomAttachRun,
  interpretRoomForgetRun,
  interpretRoomReadRun,
  interpretRoomSearchRun,
  interpretRoomSyncRun,
  type ConnectorRoomAttachReport,
  type ConnectorRoomForgetReport,
  type ConnectorRoomReadReport,
  type ConnectorRoomSearchReport,
  type ConnectorRoomSyncReport
} from './connector-room-output'

export type ConnectorRoomSearchQuery = {
  keys: readonly string[]
  query: string
  since?: string
  until?: string
  context?: number
  limit?: number
}

/** Exactly one way to pick messages; the connector refuses a mix. */
export type ConnectorRoomReadMode =
  | { around: WorkRoomMessageId; context?: number }
  | { since: string; until?: string; limit?: number }
  | { before: WorkRoomMessageId; limit?: number }

/**
 * The connector's room-cache commands (23 R1). They take no state-folder lock,
 * so unlike the hub's commands they never wait behind an intake round.
 */
export type ConnectorRoomCommands = {
  roomSync(
    key: string,
    days: number,
    timeoutMs: number
  ): Promise<ConnectorOutcome<ConnectorRoomSyncReport>>
  roomSearch(
    query: ConnectorRoomSearchQuery,
    timeoutMs: number
  ): Promise<ConnectorOutcome<ConnectorRoomSearchReport>>
  roomRead(
    key: string,
    mode: ConnectorRoomReadMode,
    timeoutMs: number
  ): Promise<ConnectorOutcome<ConnectorRoomReadReport>>
  roomForget(key: string, timeoutMs: number): Promise<ConnectorOutcome<ConnectorRoomForgetReport>>
  /** Saves one message's attachment into `outDir`, which Orca owns and picks. */
  roomAttach(
    key: string,
    messageId: WorkRoomMessageId,
    outDir: string,
    timeoutMs: number
  ): Promise<ConnectorOutcome<ConnectorRoomAttachReport>>
}

function optional(flag: string, value: string | number | undefined): string[] {
  return value === undefined ? [] : [flag, String(value)]
}

function readModeArgs(mode: ConnectorRoomReadMode): string[] {
  if ('around' in mode) {
    return ['--around', mode.around, ...optional('--context', mode.context)]
  }
  if ('since' in mode) {
    return [
      '--since',
      mode.since,
      ...optional('--until', mode.until),
      ...optional('--limit', mode.limit)
    ]
  }
  return ['--before', mode.before, ...optional('--limit', mode.limit)]
}

export function createConnectorRoomCommands(
  settings: Pick<IntakeSettings, 'connectorPath'>,
  run: ConnectorRunner
): ConnectorRoomCommands {
  const invoke = async <T>(
    args: string[],
    timeoutMs: number,
    interpret: (result: Awaited<ReturnType<ConnectorRunner>>) => ConnectorOutcome<T>
  ): Promise<ConnectorOutcome<T>> => {
    const executable = resolveConnectorExecutable(settings)
    if (!executable.ok) {
      return executable
    }
    return interpret(await run({ executablePath: executable.path, args, timeoutMs }))
  }
  return {
    roomSync: (key, days, timeoutMs) =>
      invoke(
        ['room-sync', '--key', key, '--days', String(days), '--json'],
        timeoutMs,
        interpretRoomSyncRun
      ),
    roomSearch: (query, timeoutMs) =>
      invoke(
        [
          'room-search',
          '--keys',
          query.keys.join(','),
          // Why `=`: the connector reads a separate value that starts with `--` as a missing value.
          `--query=${query.query}`,
          ...optional('--since', query.since),
          ...optional('--until', query.until),
          ...optional('--context', query.context),
          ...optional('--limit', query.limit),
          '--json'
        ],
        timeoutMs,
        interpretRoomSearchRun
      ),
    roomRead: (key, mode, timeoutMs) =>
      invoke(
        ['room-read', '--key', key, ...readModeArgs(mode), '--json'],
        timeoutMs,
        interpretRoomReadRun
      ),
    roomForget: (key, timeoutMs) =>
      invoke(['room-forget', '--key', key, '--json'], timeoutMs, interpretRoomForgetRun),
    roomAttach: (key, messageId, outDir, timeoutMs) =>
      invoke(
        ['room-attach', '--key', key, '--id', messageId, '--out', outDir, '--json'],
        timeoutMs,
        interpretRoomAttachRun
      )
  }
}
