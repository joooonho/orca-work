import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { WorkRoomSendRecord } from '../../shared/work-room-send-types'
import type { RuntimeClient } from '../runtime-client'
import { WORK_GROUP_ID_ENV } from './work-group-resolution'
import { WORK_ROOM_SEND_HANDLERS } from './work-room-sends'

type Answer = (params: Record<string, unknown>) => unknown

function clientWith(answers: Record<string, Answer | Answer[]>) {
  const queues = new Map(
    Object.entries(answers).map(([method, answer]) => [method, [answer].flat()])
  )
  const call = vi.fn(async (method: string, params?: unknown) => {
    const queue = queues.get(method)
    if (!queue) {
      throw new Error(`unexpected method ${method}`)
    }
    const answer = queue.length > 1 ? queue.shift()! : queue[0]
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
  command: string,
  flags: Record<string, string | boolean>,
  client: RuntimeClient,
  options: { json?: boolean; cwd?: string } = {}
): Promise<string> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    await WORK_ROOM_SEND_HANDLERS[command]({
      flags: new Map(Object.entries(flags)),
      client,
      cwd: options.cwd ?? '/elsewhere',
      json: options.json ?? false,
      rawArgs: []
    })
    return log.mock.calls.map((entry) => String(entry[0])).join('\n')
  } finally {
    log.mockRestore()
  }
}

function record(overrides: Partial<WorkRoomSendRecord> = {}): WorkRoomSendRecord {
  return {
    id: 'send-1',
    workId: 'w-env',
    room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
    mode: 'direct',
    reviewReason: null,
    state: 'sending',
    text: '배포는 18시입니다.',
    editedText: null,
    sentText: null,
    cmid: 1_792_030_000_000,
    createdAt: Date.UTC(2026, 9, 15, 0, 0),
    decidedAt: null,
    attemptedAt: null,
    sentAt: null,
    portal: null,
    error: null,
    ...overrides
  }
}

const SENT = record({
  state: 'sent',
  sentText: '배포는 18시입니다.\n\n[AI 작성]',
  portal: { status: 200, code: '200', messageId: '99887766', body: {}, bodyTruncated: false }
})

describe('orca work room-send: arguments', () => {
  let dir = ''

  beforeEach(() => {
    vi.stubEnv(WORK_GROUP_ID_ENV, 'w-env')
    vi.stubEnv('ORCA_PANE_KEY', '')
    dir = mkdtempSync(join(tmpdir(), 'orca-room-send-cli-'))
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
    process.exitCode = undefined
  })

  it('takes exactly one of --text and --text-file, a room, and a non-empty message', async () => {
    const { client, call } = clientWith({})

    const refused: Record<string, string | boolean>[] = [
      { room: 'group-88123' },
      { room: 'group-88123', text: 'a', 'text-file': 'b.md' }
    ]
    for (const flags of refused) {
      await expect(run('work room-send', flags, client)).rejects.toThrow(
        'Pass exactly one of --text <message> or --text-file <path>'
      )
    }
    await expect(
      run('work room-send', { room: 'group-88123', text: '  \n ' }, client)
    ).rejects.toThrow('The message is empty')
    await expect(run('work room-send', { text: '안녕하세요' }, client)).rejects.toThrow(
      'Missing required --room'
    )
    await expect(
      run('work room-send', { room: 'group-88123', 'text-file': 'missing.md' }, client, {
        cwd: dir
      })
    ).rejects.toThrow('Cannot read --text-file')
    expect(call).not.toHaveBeenCalled()
  })

  it('reads a multi-line message from --text-file relative to the cwd and passes --review', async () => {
    writeFileSync(join(dir, 'reply.md'), '﻿첫째 줄\n"둘째" 줄\n')
    const { client, call } = clientWith({
      'work.roomSend': () => ({
        ok: true,
        send: record({ mode: 'review', reviewReason: 'requested', state: 'pending-review' })
      })
    })

    await run(
      'work room-send',
      { room: 'group-88123', 'text-file': 'reply.md', review: true },
      client,
      {
        cwd: dir
      }
    )

    expect(call.mock.calls).toEqual([
      [
        'work.roomSend',
        { groupId: 'w-env', room: 'group-88123', text: '첫째 줄\n"둘째" 줄\n', review: true },
        { timeoutMs: 30_000 }
      ]
    ])
  })
})

describe('orca work room-send: outcomes', () => {
  beforeEach(() => {
    vi.stubEnv(WORK_GROUP_ID_ENV, 'w-env')
    vi.stubEnv('ORCA_PANE_KEY', '')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.useRealTimers()
    process.exitCode = undefined
  })

  async function send(answers: Record<string, Answer | Answer[]>, flags = {}, json = false) {
    vi.useFakeTimers()
    const { client, call } = clientWith(answers)
    const running = run(
      'work room-send',
      { room: 'group-88123', text: '배포는 18시입니다.', ...flags },
      client,
      { json }
    )
    await vi.advanceTimersByTimeAsync(60_000)
    return { output: await running, call, exitCode: process.exitCode }
  }

  it('polls a direct send each second and prints the portal message number (exit 0)', async () => {
    const { output, call, exitCode } = await send({
      'work.roomSend': () => ({ ok: true, send: record() }),
      'work.roomSendStatus': [
        () => ({ ok: true, send: record({ attemptedAt: 1 }) }),
        () => ({ ok: true, send: SENT })
      ]
    })

    expect(call.mock.calls.map(([method]) => method)).toEqual([
      'work.roomSend',
      'work.roomSendStatus',
      'work.roomSendStatus'
    ])
    expect(output).toBe(
      'Sent to 샘플 결제 포털 TF (group, room=group-88123): portal message 99887766. Send send-1.'
    )
    expect(exitCode).toBe(0)
  })

  it('sends the calling terminal so its send grant can apply (36)', async () => {
    vi.stubEnv('ORCA_PANE_KEY', 'tab1:pane')
    const { call } = await send({
      'work.roomSend': () => ({ ok: true, send: SENT }),
      'work.roomSendStatus': () => ({ ok: true, send: SENT })
    })

    expect(call.mock.calls[0][1]).toMatchObject({ callerPaneKey: 'tab1:pane' })
  })

  it('says a --review draft waits for the user in Orca (exit 0)', async () => {
    const { output, exitCode } = await send(
      {
        'work.roomSend': () => ({
          ok: true,
          send: record({ mode: 'review', reviewReason: 'requested', state: 'pending-review' })
        })
      },
      { review: true }
    )

    expect(output).toContain(
      "Queued a draft for 샘플 결제 포털 TF (group, room=group-88123) for the user's review"
    )
    expect(output).toContain('Nothing goes out until the user sends it from the Orca screen')
    expect(output).not.toContain('Direct sending is off')
    expect(exitCode).toBe(0)
  })

  it('says why a direct send became a draft when direct sending is off (exit 3)', async () => {
    const { output, exitCode } = await send({
      'work.roomSend': () => ({
        ok: true,
        send: record({ mode: 'review', reviewReason: 'direct-send-off', state: 'pending-review' })
      })
    })

    expect(output.split('\n')[0]).toBe(
      'Direct sending is off for 샘플 결제 포털 TF (group, room=group-88123), so the message was not sent: it became a draft.'
    )
    expect(exitCode).toBe(3)
  })

  it('prints a failure with its code and asks not to retry (exit 1)', async () => {
    const { output, exitCode } = await send({
      'work.roomSend': () => ({ ok: true, send: record() }),
      'work.roomSendStatus': () => ({
        ok: true,
        send: record({
          state: 'failed',
          error: { kind: 'auth-required', message: '세션이 만료되었습니다', delivered: 'no' }
        })
      })
    })

    expect(output).toBe(
      [
        'Not sent to 샘플 결제 포털 TF (group, room=group-88123): auth-required: 세션이 만료되었습니다. Send send-1.',
        'Nothing went out. Do not retry on your own; tell the user.'
      ].join('\n')
    )
    expect(exitCode).toBe(1)
  })

  it('prints a refusal that recorded nothing (exit 1)', async () => {
    const { output, call, exitCode } = await send({
      'work.roomSend': () => ({
        ok: false,
        reason: 'room-not-linked',
        errorKind: 'room-not-linked',
        message: 'Room group-88123 is not linked to Work "인증서".'
      })
    })

    expect(output).toBe(
      'Not sent: room-not-linked (room-not-linked): Room group-88123 is not linked to Work "인증서".'
    )
    expect(call).toHaveBeenCalledTimes(1)
    expect(exitCode).toBe(1)
  })

  it('asks the agent to have the user clear the waiting drafts when there are too many (exit 1)', async () => {
    const { output, exitCode } = await send(
      {
        'work.roomSend': () => ({
          ok: false,
          reason: 'too-many-drafts',
          errorKind: 'too-many-drafts',
          message:
            'Work "인증서" already has 20 drafts waiting for the user\'s review (at most 20).'
        })
      },
      { review: true }
    )

    expect(output.split('\n')).toEqual([
      'Not sent: too-many-drafts (too-many-drafts): Work "인증서" already has 20 drafts waiting for the user\'s review (at most 20).',
      'Too many drafts are waiting for review. Ask the user to send or discard them first in Orca (Integration hub → Messages to send); do not draft more until then.'
    ])
    expect(exitCode).toBe(1)
  })

  it('tells the agent not to resend and to have the user check the messenger when unknown (exit 4)', async () => {
    const { output, exitCode } = await send({
      'work.roomSend': () => ({ ok: true, send: record() }),
      'work.roomSendStatus': () => ({
        ok: true,
        send: record({
          state: 'unknown',
          error: { kind: 'network', message: '응답을 받지 못했습니다', delivered: 'unknown' }
        })
      })
    })

    expect(output).toContain('Could not confirm whether the message reached 샘플 결제 포털 TF')
    expect(output).toContain('Do not send it again. Ask the user to check the messenger.')
    expect(exitCode).toBe(4)
  })

  it('stops waiting after about 45 s and points at room-sends (exit 5)', async () => {
    const { output, call, exitCode } = await send({
      'work.roomSend': () => ({ ok: true, send: record() }),
      'work.roomSendStatus': () => ({ ok: true, send: record({ attemptedAt: 1 }) })
    })

    const polls = call.mock.calls.filter(([method]) => method === 'work.roomSendStatus').length
    expect(polls).toBeGreaterThanOrEqual(44)
    expect(polls).toBeLessThanOrEqual(46)
    expect(output).toContain('Still sending to 샘플 결제 포털 TF')
    expect(output).toContain(
      'Do not send it again; check how it ended with `orca work room-sends`.'
    )
    expect(exitCode).toBe(5)
  })

  it('never reads a lost status call as "not sent" (exit 5)', async () => {
    const { output, exitCode } = await send({
      'work.roomSend': () => ({ ok: true, send: record() }),
      'work.roomSendStatus': () => {
        throw new Error('Orca is not running')
      }
    })

    expect(output).toContain('lost track: Orca is not running')
    expect(output).toContain('Do not send it again')
    expect(exitCode).toBe(5)
  })

  it('prints the outcome and the whole record with --json', async () => {
    const { output } = await send(
      {
        'work.roomSend': () => ({ ok: true, send: record() }),
        'work.roomSendStatus': () => ({ ok: true, send: SENT })
      },
      {},
      true
    )

    expect(JSON.parse(output)).toMatchObject({
      ok: true,
      result: { ok: true, outcome: 'sent', send: { id: 'send-1', state: 'sent' } }
    })
  })
})

describe('orca work room-sends', () => {
  beforeEach(() => {
    vi.stubEnv(WORK_GROUP_ID_ENV, 'w-env')
    vi.stubEnv('ORCA_PANE_KEY', '')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    process.exitCode = undefined
  })

  it('lists drafts waiting for review first, then recent sends with their outcome', async () => {
    const { client, call } = clientWith({
      'work.roomSends': () => ({
        ok: true,
        group: { id: 'w-env', name: '인증서', status: 'in-progress' },
        pending: [
          record({
            id: 'draft-1',
            mode: 'review',
            reviewReason: 'direct-send-off',
            state: 'pending-review',
            text: '첫 줄\n둘째 줄'
          })
        ],
        recent: [
          { ...SENT, id: 'sent-1' },
          record({
            id: 'failed-1',
            state: 'failed',
            error: { kind: 'too-long', message: '4000자를 넘습니다', delivered: 'no' }
          })
        ]
      })
    })

    const output = await run('work room-sends', { room: 'group-88123', limit: '5' }, client)

    expect(call).toHaveBeenCalledWith('work.roomSends', {
      groupId: 'w-env',
      room: 'group-88123',
      limit: 5
    })
    const lines = output.split('\n')
    expect(lines[0]).toBe('Work: 인증서 (w-env)')
    expect(lines[1]).toBe("Waiting for the user's review in Orca (1, oldest first):")
    expect(lines[2]).toMatch(/send draft-1 {2}\(direct sending off\)$/)
    expect(lines[3]).toBe('    첫 줄 ⏎ 둘째 줄')
    expect(lines[4]).toBe('Recent (2, newest first):')
    expect(lines[5]).toMatch(/^ {2}\[sent\] .* direct {2}send sent-1 {2}portal message 99887766$/)
    expect(lines[7]).toMatch(/\[failed\] .* too-long: 4000자를 넘습니다$/)
  })

  it('exits 1 on a refusal', async () => {
    const { client } = clientWith({
      'work.roomSends': () => ({
        ok: false,
        reason: 'not-available',
        errorKind: 'remote-runtime',
        message: 'Messenger messages are sent only by the desktop app, not by a remote runtime.'
      })
    })

    const output = await run('work room-sends', {}, client)

    expect(output).toContain('not-available (remote-runtime)')
    expect(process.exitCode).toBe(1)
  })
})
