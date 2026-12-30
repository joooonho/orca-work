import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import type { ConnectorRunRequest, ConnectorRunResult } from './connector-process'
import { createConnectorRoomCommands } from './connector-room-commands'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('./__fixtures__/fake-portal-connector.mjs', import.meta.url)
)

const MESSAGE = {
  id: 88201,
  at: '2026-10-02T09:11:00+09:00',
  senderSeq: 7,
  sender: '김민수',
  mine: false,
  text: '인증서가 10/2 에 만료됩니다'
}
const COVERAGE = {
  from: '2026-10-05T08:30:00+09:00',
  to: '2026-10-12T15:00:00+09:00',
  count: 400,
  reachedPortalEnd: false
}

function recording(stdout: unknown, exitCode = 0) {
  const requests: ConnectorRunRequest[] = []
  const commands = createConnectorRoomCommands(
    { connectorPath: FAKE_CONNECTOR },
    async (request): Promise<ConnectorRunResult> => {
      requests.push(request)
      return {
        exitCode,
        stdout: `${JSON.stringify(stdout)}\n`,
        stderr: '',
        timedOut: false,
        spawnError: null,
        durationMs: 1
      }
    }
  )
  return { commands, requests }
}

describe('connector room commands', () => {
  it('calls room-sync with the key and days and reads its report', async () => {
    const report = {
      key: 'buddy:4520',
      coverage: COVERAGE,
      added: { newer: 400, older: 0 },
      reachedPortalEnd: false,
      durationMs: 812
    }
    const { commands, requests } = recording(report)

    const outcome = await commands.roomSync('buddy:4520', 7, 5000)

    expect(requests[0]).toMatchObject({
      executablePath: FAKE_CONNECTOR,
      args: ['room-sync', '--key', 'buddy:4520', '--days', '7', '--json'],
      timeoutMs: 5000
    })
    expect(outcome).toEqual({ ok: true, exitCode: 0, value: report })
  })

  it('passes the query as one --query= argument so a dash-led query is never read as a flag', async () => {
    const { commands, requests } = recording({
      query: '--help 인증서',
      hits: [{ key: 'room:5678', message: MESSAGE, before: [], after: [] }],
      matched: 1,
      truncated: false,
      coverage: { 'room:5678': COVERAGE, 'buddy:1': null }
    })

    const outcome = await commands.roomSearch(
      { keys: ['room:5678', 'buddy:1'], query: '--help 인증서', since: '2026-10-01', limit: 5 },
      6000
    )

    expect(requests[0].args).toEqual([
      'room-search',
      '--keys',
      'room:5678,buddy:1',
      '--query=--help 인증서',
      '--since',
      '2026-10-01',
      '--limit',
      '5',
      '--json'
    ])
    expect(outcome.ok && outcome.value.coverage['buddy:1']).toBeNull()
    // Why: an older connector omits senderSeq; the message must still parse.
    expect(outcome.ok && outcome.value.hits[0].message.senderSeq).toBe(7)
  })

  it('keeps a message whose portal 4.0 sender number is too long for a JavaScript number', async () => {
    const { commands } = recording({
      key: 'room:5678',
      coverage: null,
      messages: [{ ...MESSAGE, senderSeq: Number('1000000000000000001') }, MESSAGE],
      truncated: false,
      nextBefore: null
    })

    const outcome = await commands.roomRead('room:5678', { since: '2026-12-16' }, 6000)

    expect(outcome.ok && outcome.value.messages.map((m) => m.senderSeq)).toEqual([null, 7])
  })

  it('maps each read mode to its own flags only', async () => {
    const body = {
      key: 'room:5678',
      coverage: null,
      messages: [],
      truncated: false,
      nextBefore: null
    }
    const { commands, requests } = recording(body)

    await commands.roomRead('room:5678', { around: '88201', context: 2 }, 1000)
    await commands.roomRead('room:5678', { since: '2026-10-01', until: '2026-10-03' }, 1000)
    await commands.roomRead('room:5678', { before: '88201', limit: 10 }, 1000)

    expect(requests.map((request) => request.args)).toEqual([
      ['room-read', '--key', 'room:5678', '--around', '88201', '--context', '2', '--json'],
      [
        'room-read',
        '--key',
        'room:5678',
        '--since',
        '2026-10-01',
        '--until',
        '2026-10-03',
        '--json'
      ],
      ['room-read', '--key', 'room:5678', '--before', '88201', '--limit', '10', '--json']
    ])
  })

  it('keeps attachment and event when present, and the message itself when they are missing or unknown', async () => {
    const attachment = { name: 'Daily_Meal_20261023.png', size: 12978, ext: 'png', image: true }
    const { commands } = recording({
      key: 'room:10001',
      coverage: COVERAGE,
      messages: [
        { ...MESSAGE, id: 1, text: attachment.name, attachment },
        { ...MESSAGE, id: 2, text: '', empty: true, event: 'ROOMLEAVE' },
        { ...MESSAGE, id: 3 },
        { ...MESSAGE, id: 4, event: 'ROOMRENAME', attachment: { name: 'x' } }
      ],
      truncated: false,
      nextBefore: null
    })

    const outcome = await commands.roomRead('room:10001', { before: '10' }, 1000)

    expect(outcome.ok).toBe(true)
    const messages = outcome.ok ? outcome.value.messages : []
    expect(messages.map((message) => message.id)).toEqual(['1', '2', '3', '4'])
    expect(messages[0].attachment).toEqual(attachment)
    expect(messages[1]).toMatchObject({ empty: true, event: 'ROOMLEAVE' })
    expect(messages[2]).not.toHaveProperty('attachment')
    expect(messages[2]).not.toHaveProperty('event')
    // Why: an unknown event or a malformed attachment is dropped, never left as undefined in --json.
    expect(Object.keys(messages[3])).not.toContain('event')
    expect(Object.keys(messages[3])).not.toContain('attachment')
  })

  it('reads busy (exit 1) and auth-required (exit 10) as failures the caller can tell apart', async () => {
    const busy = await recording(
      { error: { kind: 'busy', message: '같은 방의 room-sync(pid 4242)가 돌고 있습니다' } },
      1
    ).commands.roomSync('buddy:1', 7, 1000)
    const auth = await recording(
      { error: { kind: 'auth-required', message: '로그인이 필요합니다' } },
      10
    ).commands.roomSync('buddy:1', 7, 1000)
    const notFound = await recording(
      { error: { kind: 'not-found', message: '캐시에 없는 메시지' } },
      1
    ).commands.roomRead('buddy:1', { around: '5' }, 1000)

    expect(busy).toMatchObject({ ok: false, exitClass: 'failed', errorKind: 'busy' })
    expect(auth).toMatchObject({
      ok: false,
      exitClass: 'auth-required',
      errorKind: 'auth-required'
    })
    expect(notFound).toMatchObject({ ok: false, errorKind: 'not-found' })
  })

  it('calls room-attach with the key, the id, and the folder, and reads the saved file', async () => {
    const saved = {
      path: '/data/w1/room-10001/100001-Daily_Meal_20261023.png',
      name: 'Daily_Meal_20261023.png',
      size: 12978,
      image: true,
      reused: false
    }
    const { commands, requests } = recording(saved)

    const outcome = await commands.roomAttach(
      'room:10001',
      '100001',
      '/data/w1/room-10001',
      25000
    )

    expect(requests[0]).toMatchObject({
      args: [
        'room-attach',
        '--key',
        'room:10001',
        '--id',
        '100001',
        '--out',
        '/data/w1/room-10001',
        '--json'
      ],
      timeoutMs: 25000
    })
    expect(outcome).toEqual({ ok: true, exitCode: 0, value: saved })
    const tooLarge = await recording(
      { error: { kind: 'too-large', message: '50 MiB 초과' } },
      1
    ).commands.roomAttach('room:1', '1', '/data', 1000)
    expect(tooLarge).toMatchObject({ ok: false, errorKind: 'too-large' })
  })

  it('rejects a report that does not match the contract', async () => {
    const outcome = await recording({ key: 'buddy:1', removed: 'yes' }).commands.roomForget(
      'buddy:1',
      1000
    )

    expect(outcome).toMatchObject({ ok: false, errorKind: 'invalid-output' })
  })

  it('never starts the connector when no path is configured', async () => {
    const requests: ConnectorRunRequest[] = []
    const commands = createConnectorRoomCommands({ connectorPath: null }, async (request) => {
      requests.push(request)
      throw new Error('must not run')
    })

    expect(await commands.roomForget('buddy:1', 1000)).toMatchObject({
      ok: false,
      errorKind: 'not-configured'
    })
    expect(requests).toEqual([])
  })
})
