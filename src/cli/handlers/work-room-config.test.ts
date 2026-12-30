import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../runtime-client'
import { WORK_GROUP_ID_ENV } from './work-group-resolution'
import { WORK_ROOM_CONFIG_HANDLERS } from './work-room-config'

type Answer = (params: Record<string, unknown>) => unknown

function clientWith(answers: Record<string, Answer>) {
  const call = vi.fn(async (method: string, params?: unknown) => {
    const answer = answers[method]
    if (!answer) {
      throw new Error(`unexpected method ${method}`)
    }
    return {
      id: 'r',
      ok: true,
      result: answer((params ?? {}) as Record<string, unknown>),
      _meta: {}
    }
  })
  return { client: { call, isRemote: false } as unknown as RuntimeClient, call }
}

async function run(
  flags: Record<string, string | boolean>,
  client: RuntimeClient,
  json = false
): Promise<string> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    await WORK_ROOM_CONFIG_HANDLERS['work room-config']({
      flags: new Map(Object.entries(flags)),
      client,
      cwd: '/elsewhere',
      json,
      rawArgs: []
    })
    return log.mock.calls.map((entry) => String(entry[0])).join('\n')
  } finally {
    log.mockRestore()
  }
}

const GROUP = { id: 'w-env', name: '인증서', status: 'in-progress' }
const IDENTITY = { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' }
const OFF = { allowDirectSend: false, notify: 'mentions', notifyKeywords: [] }

describe('orca work room-config', () => {
  beforeEach(() => {
    vi.stubEnv(WORK_GROUP_ID_ENV, 'w-env')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    process.exitCode = undefined
  })

  it('sends only the options given and prints each change as before → after', async () => {
    const { client, call } = clientWith({
      'work.roomConfig': () => ({
        ok: true,
        group: GROUP,
        room: { ...IDENTITY, ...OFF, allowDirectSend: true, notifyKeywords: ['배포', '장애'] },
        previous: OFF,
        changed: true
      })
    })

    const out = await run(
      { room: 'group-88123', 'direct-send': 'on', keywords: ' 배포, 장애,,배포' },
      client
    )

    expect(call).toHaveBeenCalledWith('work.roomConfig', {
      groupId: 'w-env',
      room: 'group-88123',
      allowDirectSend: true,
      notifyKeywords: ['배포', '장애']
    })
    expect(out).toBe(
      [
        'Room 샘플 결제 포털 TF (group, room=group-88123) in Work "인증서" (w-env): settings changed. Tell the user as is:',
        '  모든 에이전트 바로 보내기: 끔 → 켬',
        '  연결한 에이전트 알림: 멘션만 (그대로)',
        '  알림 키워드: 없음 → 배포, 장애',
        '  이제 이 일의 모든 에이전트가 이 방에 보내는 메시지는 사용자의 검토 없이 바로 나갑니다.'
      ].join('\n')
    )
    expect(process.exitCode).toBeUndefined()
  })

  it('clears the keywords with --clear-keywords and says when nothing changed', async () => {
    const { client, call } = clientWith({
      'work.roomConfig': () => ({
        ok: true,
        group: GROUP,
        room: { ...IDENTITY, ...OFF },
        previous: OFF,
        changed: false
      })
    })

    const out = await run({ room: 'group-88123', 'clear-keywords': true }, client)

    expect(call).toHaveBeenCalledWith('work.roomConfig', {
      groupId: 'w-env',
      room: 'group-88123',
      notifyKeywords: []
    })
    expect(out).toContain('nothing changed; the room already has these settings.')
    expect(out).toContain('  알림 키워드: 없음')
  })

  it('shows the current settings out of work rooms when no option is given, writing nothing', async () => {
    const { client, call } = clientWith({
      'work.rooms': () => ({
        ok: true,
        group: GROUP,
        rooms: [
          {
            ...IDENTITY,
            linkedAt: 1,
            allowDirectSend: true,
            notify: 'all',
            notifyKeywords: ['배포'],
            coverage: null,
            coverageSeenAt: null
          }
        ]
      })
    })

    const out = await run({ room: 'group-88123' }, client)

    expect(call.mock.calls.map(([method]) => method)).toEqual(['work.rooms'])
    expect(out).toContain(
      '  모든 에이전트 바로 보내기: 켬\n  연결한 에이전트 알림: 전체\n  알림 키워드: 배포'
    )
    expect(out).toContain(
      'Change only as the user tells you: orca work room-config --room group-88123'
    )

    const json = JSON.parse(await run({ room: 'group-88123' }, client, true))
    expect(json.result).toEqual({
      ok: true,
      group: GROUP,
      room: { ...IDENTITY, allowDirectSend: true, notify: 'all', notifyKeywords: ['배포'] }
    })
  })

  it('refuses a room the Work does not link and exits 1, with or without options', async () => {
    const { client } = clientWith({
      'work.rooms': () => ({ ok: true, group: GROUP, rooms: [] }),
      'work.roomConfig': () => ({
        ok: false,
        reason: 'room-not-linked',
        errorKind: 'room-not-linked',
        message: 'Room direct-1 is not linked to Work "인증서".'
      })
    })

    expect(await run({ room: 'direct-1' }, client)).toBe(
      'room-not-linked (room-not-linked): Room direct-1 is not linked to Work "인증서".'
    )
    expect(process.exitCode).toBe(1)
    process.exitCode = undefined
    expect(await run({ room: 'direct-1', notify: 'all' }, client)).toContain('room-not-linked')
    expect(process.exitCode).toBe(1)
  })

  it.each([
    [{ 'direct-send': 'yes' }, '--direct-send takes on or off'],
    [{ 'direct-send': true }, '--direct-send takes on or off'],
    [{ notify: 'loud' }, '--notify takes off, mentions, all'],
    [{ keywords: ' , ' }, '--clear-keywords'],
    [{ keywords: '배포', 'clear-keywords': true }, 'not both'],
    [{ keywords: Array.from({ length: 11 }, (_, index) => `k${index}`).join(',') }, 'at most 10']
  ])('refuses %o before calling the runtime', async (flags, message) => {
    const { client, call } = clientWith({})

    await expect(run({ room: 'group-88123', ...flags }, client)).rejects.toThrow(message)
    expect(call).not.toHaveBeenCalled()
  })
})
