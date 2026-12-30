import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ConnectorRunRequest, ConnectorRunResult } from './connector-process'
import { createConnectorSendCommand, resolveSendExecutable } from './connector-send-commands'
import { interpretSendRun } from './connector-send-output'
import { readIntakeFixture } from './intake-test-doubles'

function run(stdout: string, extra: Partial<ConnectorRunResult> = {}): ConnectorRunResult {
  return {
    exitCode: 0,
    stdout,
    stderr: '',
    timedOut: false,
    spawnError: null,
    durationMs: 1,
    ...extra
  }
}

const fixture = (name: string, exitCode: number) =>
  run(readIntakeFixture(`send-${name}.json`), { exitCode })

describe('interpretSendRun (contract §5)', () => {
  it('reads a send: the text it sent and the portal message number', () => {
    expect(interpretSendRun(fixture('ok', 0), { dryRun: false })).toEqual({
      ok: true,
      report: {
        key: 'room:5678',
        kind: 'group',
        cmid: 1792030000000,
        dryRun: false,
        sentText: '배포는 오늘 18시에 진행합니다.\n\n[AI 작성]',
        chars: 29,
        portal: {
          status: 200,
          code: '200',
          messageId: '99887766',
          body: { code: '200', data: { messageId: 99887766 } },
          bodyTruncated: false
        }
      }
    })
  })

  it('reads a send whose portal answer has no message number as sent', () => {
    expect(interpretSendRun(fixture('ok-no-message-id', 0), { dryRun: false })).toMatchObject({
      ok: true,
      report: { portal: { status: 200, code: '200', messageId: null, bodyTruncated: false } }
    })
  })

  it('reads a dry-run, which has no portal answer', () => {
    expect(interpretSendRun(fixture('dry-run', 0), { dryRun: true })).toMatchObject({
      ok: true,
      report: { dryRun: true, portal: null, sentText: expect.stringContaining('[AI 작성]') }
    })
  })

  it('keeps too-long with its limit, and reads the contractVersion a failure carries as data', () => {
    expect(interpretSendRun(fixture('too-long', 2), { dryRun: true })).toEqual({
      ok: false,
      error: {
        kind: 'too-long',
        message: '본문이 4000자를 넘습니다 (4120자)',
        delivered: 'no',
        limit: 4000
      },
      portal: null
    })
  })

  // Why: §5's table decides `delivered` in the connector; Orca takes it as given, whatever error.kind is.
  it.each([
    ['network-unknown', 1, 'network', 'unknown'],
    ['server-5xx', 1, 'server', 'unknown'],
    ['server-2xx-not-json', 1, 'server', 'unknown'],
    ['server-code', 1, 'server', 'no'],
    ['blocked', 1, 'blocked', 'no'],
    ['auth-required', 10, 'auth-required', 'no']
  ])('takes delivered from %s as the connector wrote it', (name, exitCode, kind, delivered) => {
    expect(interpretSendRun(fixture(name, exitCode), { dryRun: false })).toMatchObject({
      ok: false,
      error: { kind, delivered }
    })
  })

  it('keeps a portal answer without code or message number, and a cut body as a string', () => {
    expect(interpretSendRun(fixture('blocked', 1), { dryRun: false })).toMatchObject({
      portal: {
        status: 403,
        code: null,
        messageId: null,
        body: expect.stringContaining('Request Rejected'),
        bodyTruncated: true
      }
    })
    expect(interpretSendRun(fixture('server-code', 1), { dryRun: false })).toMatchObject({
      portal: {
        status: 200,
        code: 'E1001',
        messageId: null,
        body: { code: 'E1001', message: '대화방에 참여하지 않은 사용자입니다' },
        bodyTruncated: false
      }
    })
  })

  it('reads a send failure without `delivered` as unknown, whatever its kind', () => {
    const body = (kind: string) => JSON.stringify({ ok: false, error: { kind, message: 'x' } })

    for (const kind of ['network', 'server', 'usage']) {
      expect(interpretSendRun(run(body(kind), { exitCode: 1 }), { dryRun: false })).toMatchObject({
        error: { delivered: 'unknown' }
      })
      expect(interpretSendRun(run(body(kind), { exitCode: 1 }), { dryRun: true })).toMatchObject({
        error: { delivered: 'no' }
      })
    }
  })

  it('treats a send it cannot read back as unknown, since it may have posted', () => {
    const cases: ConnectorRunResult[] = [
      run('', { exitCode: null, timedOut: true, stderr: 'posting…' }),
      run('not json', { exitCode: 0 }),
      run(JSON.stringify({ ok: true, sentText: 'x' })),
      run('', { spawnError: 'connector output exceeded 16777216 bytes', exitCode: null })
    ]

    for (const result of cases) {
      expect(interpretSendRun(result, { dryRun: false })).toMatchObject({
        ok: false,
        error: { delivered: 'unknown' }
      })
      expect(interpretSendRun(result, { dryRun: true })).toMatchObject({
        ok: false,
        error: { delivered: 'no' }
      })
    }
  })

  it('knows a binary that never started sent nothing', () => {
    const result = run('', {
      exitCode: null,
      spawnError: 'spawn /opt/portal-connector-send EACCES'
    })

    expect(interpretSendRun(result, { dryRun: false })).toMatchObject({
      ok: false,
      error: { kind: 'spawn', delivered: 'no' }
    })
  })

  it('refuses a dry-run of an unknown contract, but never calls a real send unsent', () => {
    const newer = (dryRun: boolean) =>
      JSON.stringify({
        ...JSON.parse(readIntakeFixture(dryRun ? 'send-dry-run.json' : 'send-ok.json')),
        contractVersion: 2
      })

    expect(interpretSendRun(run(newer(true)), { dryRun: true })).toMatchObject({
      ok: false,
      error: { kind: 'contract', delivered: 'no' }
    })
    expect(interpretSendRun(run(newer(false)), { dryRun: false })).toMatchObject({ ok: true })
  })

  it('reports a real send answered as a dry-run as not sent, and the reverse as unknown', () => {
    expect(interpretSendRun(fixture('dry-run', 0), { dryRun: false })).toMatchObject({
      ok: false,
      error: { kind: 'contract', delivered: 'no' }
    })
    expect(interpretSendRun(fixture('ok', 0), { dryRun: true })).toMatchObject({
      ok: false,
      error: { kind: 'contract', delivered: 'unknown' }
    })
  })
})

describe('resolveSendExecutable (contract §1)', () => {
  let dir = ''

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-send-binary-'))
    writeFileSync(join(dir, 'portal-connector'), '')
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('finds portal-connector-send next to the configured connector', () => {
    writeFileSync(join(dir, 'portal-connector-send'), '')

    expect(resolveSendExecutable({ connectorPath: join(dir, 'portal-connector') })).toEqual({
      ok: true,
      path: join(dir, 'portal-connector-send')
    })
  })

  it('looks for the .exe on Windows', () => {
    writeFileSync(join(dir, 'portal-connector-send.exe'), '')

    expect(
      resolveSendExecutable({ connectorPath: join(dir, 'portal-connector.exe') }, 'win32')
    ).toEqual({
      ok: true,
      path: join(dir, 'portal-connector-send.exe')
    })
  })

  it('answers send-unavailable when the binary is missing, and not-configured without a connector', () => {
    expect(resolveSendExecutable({ connectorPath: join(dir, 'portal-connector') })).toMatchObject({
      ok: false,
      errorKind: 'send-unavailable',
      message: expect.stringContaining(join(dir, 'portal-connector-send'))
    })
    expect(resolveSendExecutable({ connectorPath: '' })).toMatchObject({
      ok: false,
      errorKind: 'not-configured'
    })
  })
})

describe('createConnectorSendCommand', () => {
  function recording(stdout: string) {
    const requests: ConnectorRunRequest[] = []
    const send = createConnectorSendCommand('/opt/portal-connector-send', async (request) => {
      requests.push(request)
      return run(stdout)
    })
    return { send, requests }
  }

  it('passes the body on stdin only, with the key and cmid, and 30 s for a send', async () => {
    const { send, requests } = recording(readIntakeFixture('send-ok.json'))

    await send({ fetchKey: 'room:5678', text: '본문\n둘째 줄', cmid: 42, dryRun: false })

    expect(requests).toEqual([
      {
        executablePath: '/opt/portal-connector-send',
        args: ['--key', 'room:5678', '--cmid', '42', '--json'],
        stdin: '본문\n둘째 줄',
        timeoutMs: 30_000
      }
    ])
  })

  it('adds --dry-run for a check, with a shorter limit that fits inside the RPC call', async () => {
    const { send, requests } = recording(readIntakeFixture('send-dry-run.json'))

    await send({ fetchKey: 'buddy:1234', text: '본문', cmid: 42, dryRun: true })

    expect(requests[0]).toMatchObject({
      args: ['--key', 'buddy:1234', '--cmid', '42', '--dry-run', '--json'],
      timeoutMs: 10_000
    })
  })
})
