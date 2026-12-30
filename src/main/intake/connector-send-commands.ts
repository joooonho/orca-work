import { statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { IntakeSettings } from '../../shared/intake-types'
import {
  WORK_ROOM_SEND_DRY_RUN_TIMEOUT_MS,
  WORK_ROOM_SEND_TIMEOUT_MS
} from '../../shared/work-room-timeouts'
import { expandIntakeHomePath } from './connector-commands'
import type { ConnectorRunner } from './connector-process'
import { interpretSendRun, type ConnectorSendOutcome } from './connector-send-output'

export const CONNECTOR_SEND_BINARY_NAME = 'portal-connector-send'

export type ConnectorSendUnavailable = {
  ok: false
  errorKind: 'not-configured' | 'send-unavailable'
  message: string
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** Contract §1: the send binary sits next to the read connector; it has no setting of its own. */
export function resolveSendExecutable(
  settings: Pick<IntakeSettings, 'connectorPath'>,
  platform: NodeJS.Platform = process.platform
): { ok: true; path: string } | ConnectorSendUnavailable {
  if (!settings.connectorPath) {
    return {
      ok: false,
      errorKind: 'not-configured',
      message: 'no connector path; run `orca intake config --connector-path <path>`'
    }
  }
  const name =
    platform === 'win32' ? `${CONNECTOR_SEND_BINARY_NAME}.exe` : CONNECTOR_SEND_BINARY_NAME
  const path = join(dirname(expandIntakeHomePath(settings.connectorPath)), name)
  if (isFile(path)) {
    return { ok: true, path }
  }
  return {
    ok: false,
    errorKind: 'send-unavailable',
    message: `${name} was not found next to the connector: ${path}`
  }
}

export type ConnectorSendRequest = {
  fetchKey: string
  text: string
  cmid: number
  dryRun: boolean
}

/** One run of the send binary; the caller never runs it again for the same message (contract §6). */
export type ConnectorSendCommand = (request: ConnectorSendRequest) => Promise<ConnectorSendOutcome>

export function createConnectorSendCommand(
  executablePath: string,
  run: ConnectorRunner
): ConnectorSendCommand {
  return async ({ fetchKey, text, cmid, dryRun }) =>
    interpretSendRun(
      await run({
        executablePath,
        args: [
          '--key',
          fetchKey,
          '--cmid',
          String(cmid),
          ...(dryRun ? ['--dry-run'] : []),
          '--json'
        ],
        // Why: stdin only, so the body never shows in the process list.
        stdin: text,
        timeoutMs: dryRun ? WORK_ROOM_SEND_DRY_RUN_TIMEOUT_MS : WORK_ROOM_SEND_TIMEOUT_MS
      }),
      { dryRun }
    )
}
