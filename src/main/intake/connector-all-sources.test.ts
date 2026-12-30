import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  INTAKE_CONNECTOR_ALL_SOURCES_TIMEOUT_MS,
  INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS
} from '../../shared/intake-timeouts'
import { createConnectorCommands } from './connector-commands'
import type { ConnectorRunRequest, ConnectorRunResult } from './connector-process'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('./__fixtures__/fake-portal-connector.mjs', import.meta.url)
)
const ROOM = {
  ref: 'group-901',
  label: '작년 프로젝트방',
  kind: 'group',
  source: 'messenger',
  fetchKey: 'room:901'
}

function answering(result: Partial<ConnectorRunResult>) {
  const run = vi.fn(
    async (_request: ConnectorRunRequest): Promise<ConnectorRunResult> => ({
      exitCode: 0,
      stdout: '',
      stderr: '',
      timedOut: false,
      spawnError: null,
      durationMs: 1,
      ...result
    })
  )
  return { run, commands: createConnectorCommands({ connectorPath: FAKE_CONNECTOR }, run) }
}

describe('connector sources --all', () => {
  it('adds --all and a longer limit to sources, and leaves the default call as it was', async () => {
    const { run, commands } = answering({
      stdout: JSON.stringify({ sources: [ROOM], complete: true })
    })

    await commands.sources()
    const all = await commands.allSources()

    expect(run.mock.calls.map(([request]) => [request.args, request.timeoutMs])).toEqual([
      [['sources', '--json'], INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS],
      [['sources', '--json', '--all'], INTAKE_CONNECTOR_ALL_SOURCES_TIMEOUT_MS]
    ])
    expect(INTAKE_CONNECTOR_ALL_SOURCES_TIMEOUT_MS).toBeGreaterThan(
      INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS
    )
    expect(all).toMatchObject({
      ok: true,
      value: { complete: true, sources: [{ ref: 'group-901' }] }
    })
  })

  it('reads a usage refusal, JSON or plain text, as an outdated connector', async () => {
    for (const stdout of [
      JSON.stringify({ error: { kind: 'usage', message: 'sources 가 모르는 인자입니다: --all' } }),
      ''
    ]) {
      const { commands } = answering({ exitCode: 2, stdout, stderr: 'unknown flag --all' })
      expect(await commands.allSources()).toMatchObject({
        ok: false,
        exitCode: 2,
        exitClass: 'usage',
        errorKind: 'all-sources-unsupported'
      })
    }
  })

  it('keeps busy, login, and timeout failures as they are', async () => {
    const busy = answering({
      exitCode: 1,
      stdout: JSON.stringify({ error: { kind: 'busy', message: 'pid 1 holds the lock' } })
    })
    expect(await busy.commands.allSources()).toMatchObject({ ok: false, errorKind: 'busy' })

    const loggedOut = answering({
      exitCode: 10,
      stdout: JSON.stringify({ error: { kind: 'auth-required', message: 'log in' } })
    })
    expect(await loggedOut.commands.allSources()).toMatchObject({
      ok: false,
      exitClass: 'auth-required'
    })

    const slow = answering({ exitCode: null, timedOut: true })
    expect(await slow.commands.allSources()).toMatchObject({ ok: false, errorKind: 'timeout' })
  })
})
