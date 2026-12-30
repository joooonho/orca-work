import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../runtime-client'
import { parseGrantUntil } from '../work-room-grant-args'
import { WORK_GROUP_ID_ENV } from './work-group-resolution'
import { WORK_ROOM_GRANT_HANDLERS } from './work-room-grant'

function clientWith(answer: (method: string, params: Record<string, unknown>) => unknown) {
  const call = vi.fn(async (method: string, params?: unknown) => ({
    id: 'r',
    ok: true,
    result: answer(method, (params ?? {}) as Record<string, unknown>),
    _meta: {}
  }))
  return { client: { call, isRemote: false } as unknown as RuntimeClient, call }
}

async function run(flags: Record<string, string | boolean>, client: RuntimeClient, json = false) {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    await WORK_ROOM_GRANT_HANDLERS['work room-grant']({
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

const GROUP = { id: 'w-env', name: '인증서' }
const GRANT = {
  id: 'grant-1',
  room: 'direct-2291',
  level: 'send',
  origin: 'grant',
  purpose: '배포 일정 협의',
  paneKey: 'tab1:pane',
  handle: 'term_me',
  state: 'live',
  createdAt: 1,
  expiresAt: null
}

describe('orca work room-grant', () => {
  beforeEach(() => {
    vi.stubEnv(WORK_GROUP_ID_ENV, 'w-env')
    vi.stubEnv('ORCA_PANE_KEY', 'tab1:pane')
    process.exitCode = undefined
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    process.exitCode = undefined
  })

  it('grants the calling terminal itself, sending its pane key and the purpose', async () => {
    const { client, call } = clientWith(() => ({
      ok: true,
      group: GROUP,
      room: 'direct-2291',
      grant: GRANT,
      previousLevel: 'read'
    }))

    const out = await run({ room: 'direct-2291', level: 'send', purpose: '배포 일정 협의' }, client)

    expect(call).toHaveBeenCalledWith('work.roomGrant', {
      groupId: 'w-env',
      room: 'direct-2291',
      level: 'send',
      purpose: '배포 일정 협의',
      callerPaneKey: 'tab1:pane'
    })
    expect(out).toContain('Granted send (was read) on room direct-2291 of Work "인증서" to term_me')
    expect(out).toContain("goes out without the user's review")
    expect(out).toContain('Purpose (repeated in every notice): 배포 일정 협의')
    expect(out).toContain('orca work room-grant --room direct-2291 --revoke')
    expect(process.exitCode).toBeUndefined()
  })

  it('names another terminal and an end time', async () => {
    const { client, call } = clientWith(() => ({ ok: true, group: GROUP, room: 'x', grant: GRANT }))

    await run({ room: 'group-1', level: 'read', terminal: 'term_w', until: '2h' }, client)

    expect(call.mock.calls[0][1]).toMatchObject({
      level: 'read',
      terminal: 'term_w',
      until: expect.any(Number)
    })
  })

  it('revokes the calling terminal and lists grants', async () => {
    const { client, call } = clientWith((method) =>
      method === 'work.roomRevoke'
        ? { ok: true, group: GROUP, room: 'direct-2291', revoked: [GRANT] }
        : { ok: true, group: GROUP, grants: [GRANT, { ...GRANT, state: 'sleeping', handle: null }] }
    )

    const revoked = await run({ room: 'direct-2291', revoke: true }, client)
    const listed = await run({ list: true }, client)

    expect(call.mock.calls[0]).toEqual([
      'work.roomRevoke',
      { groupId: 'w-env', room: 'direct-2291', callerPaneKey: 'tab1:pane' }
    ])
    expect(revoked).toContain('Revoked 1 grant(s) on room direct-2291')
    expect(call.mock.calls[1]).toEqual(['work.roomGrants', { groupId: 'w-env' }])
    expect(listed).toContain('- direct-2291  send  term_me')
    expect(listed).toContain('pane tab1:pane, asleep')
  })

  it('exits 1 on a refusal and prints why', async () => {
    const { client } = clientWith(() => ({
      ok: false,
      reason: 'not-found',
      errorKind: 'no-caller-terminal',
      message: 'This command was not run inside an Orca terminal'
    }))

    const out = await run({ room: 'direct-2291', level: 'read' }, client)

    expect(out).toContain('not run inside an Orca terminal')
    expect(process.exitCode).toBe(1)
  })

  it.each([
    [{ room: 'r' }],
    [{ room: 'r', level: 'read', revoke: true }],
    [{ room: 'r', revoke: true, purpose: 'x' }],
    [{ list: true, terminal: 'term_a' }],
    [{ room: 'r', level: 'admin' }],
    [{ room: 'r', level: 'read', until: 'tomorrow' }]
  ])('refuses %o before any call', async (flags) => {
    const { client, call } = clientWith(() => ({ ok: true }))

    await expect(run(flags, client)).rejects.toThrow()
    expect(call).not.toHaveBeenCalled()
  })
})

describe('parseGrantUntil', () => {
  const now = new Date(2026, 10, 16, 14, 0, 0).getTime()

  it('reads durations, a clock time and a date-time', () => {
    expect(parseGrantUntil('30m', now)).toBe(now + 30 * 60_000)
    expect(parseGrantUntil('+2h', now)).toBe(now + 2 * 3_600_000)
    expect(parseGrantUntil('1d', now)).toBe(now + 86_400_000)
    expect(parseGrantUntil('18:30', now)).toBe(new Date(2026, 10, 16, 18, 30).getTime())
    expect(parseGrantUntil('09:00', now)).toBe(new Date(2026, 10, 17, 9, 0).getTime())
    expect(parseGrantUntil('2026-11-16T18:00', now)).toBe(new Date(2026, 10, 16, 18, 0).getTime())
  })

  it('refuses the past and anything else', () => {
    expect(() => parseGrantUntil('2026-11-16T09:00', now)).toThrow('future')
    expect(() => parseGrantUntil('25:00', now)).toThrow()
    expect(() => parseGrantUntil(true, now)).toThrow()
  })
})
