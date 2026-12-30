import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseArgs, validateCommandAndFlags } from '../args'
import type { RuntimeClient } from '../runtime-client'
import { WORK_COMMAND_SPECS } from '../specs/work'
import { WORK_GROUP_ID_ENV } from './work-group-resolution'
import { WORK_ROOM_HANDLERS } from './work-rooms'

const SAVED = {
  ok: true,
  room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
  id: '100001',
  path: '/data/work-room-attachments/w1/room-10001/100001-Daily_Meal_20261023.png',
  name: 'Daily_Meal_20261023.png',
  size: 12978,
  image: true,
  reused: false
}

function clientWith(result: unknown) {
  const call = vi.fn(async () => ({ id: 'r', ok: true, result, _meta: {} }))
  return { client: { call, isRemote: false } as unknown as RuntimeClient, call }
}

/** Parses argv the way `orca` does, then runs the handler with the parsed flags. */
async function run(argv: string[], client: RuntimeClient): Promise<string> {
  const parsed = parseArgs(argv, [['work', 'room-attach']])
  validateCommandAndFlags(WORK_COMMAND_SPECS, parsed)
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    await WORK_ROOM_HANDLERS['work room-attach']({
      flags: parsed.flags,
      client,
      cwd: '/elsewhere',
      json: parsed.flags.get('json') === true,
      rawArgs: argv
    })
    return log.mock.calls.map((entry) => String(entry[0])).join('\n')
  } finally {
    log.mockRestore()
  }
}

describe('orca work room-attach', () => {
  beforeEach(() => {
    vi.stubEnv(WORK_GROUP_ID_ENV, 'w-env')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    process.exitCode = undefined
  })

  it('parses --room, --id, and --group and calls work.roomAttach with the room-call timeout', async () => {
    const { client, call } = clientWith(SAVED)

    await run(
      ['work', 'room-attach', '--room', 'group-88123', '--id', '100001', '--group', 'w1'],
      client
    )

    expect(call).toHaveBeenCalledWith(
      'work.roomAttach',
      { groupId: 'w1', room: 'group-88123', id: '100001' },
      { timeoutMs: 30000 }
    )
  })

  it('passes a 19-digit --id on to the last digit', async () => {
    const { client, call } = clientWith(SAVED)

    await run(
      ['work', 'room-attach', '--room', 'group-88123', '--id', '1000000000000000002'],
      client
    )

    expect(call.mock.calls[0]).toEqual([
      'work.roomAttach',
      { groupId: 'w-env', room: 'group-88123', id: '1000000000000000002' },
      { timeoutMs: 30000 }
    ])
  })

  it('refuses a missing or non-numeric --id, and an unknown flag, before calling the runtime', async () => {
    const { client, call } = clientWith(SAVED)

    await expect(run(['work', 'room-attach', '--room', 'group-88123'], client)).rejects.toThrow(
      'Missing required --id <messageId>'
    )
    await expect(
      run(['work', 'room-attach', '--room', 'group-88123', '--id', 'abc'], client)
    ).rejects.toThrow('--id')
    await expect(
      run(['work', 'room-attach', '--room', 'group-88123', '--id', '0'], client)
    ).rejects.toThrow('--id')
    await expect(
      run(['work', 'room-attach', '--room', 'group-88123', '--id', '1', '--out', '/tmp'], client)
    ).rejects.toThrow('Unknown flag --out for command: work room-attach')
    expect(call).not.toHaveBeenCalled()
  })

  it('prints the saved path and, for an image, how to see it', async () => {
    const { client } = clientWith(SAVED)

    const output = await run(['work', 'room-attach', '--room', 'group-88123', '--id', '1'], client)

    expect(output).toBe(
      [
        'Saved Daily_Meal_20261023.png (13KB) from message 100001 in 샘플 결제 포털 TF (room=group-88123):',
        SAVED.path,
        'It is an image: open this path with Read to see it.'
      ].join('\n')
    )
    expect(process.exitCode).toBeUndefined()
  })

  it('says a file was reused, and adds no image line for a plain file', async () => {
    const { client } = clientWith({
      ...SAVED,
      name: '견적서.xlsx',
      size: 1258291,
      image: false,
      reused: true
    })

    const output = await run(['work', 'room-attach', '--room', 'group-88123', '--id', '1'], client)

    expect(output.split('\n')[0]).toBe(
      'Already saved 견적서.xlsx (1.2MB) from message 100001 in 샘플 결제 포털 TF (room=group-88123):'
    )
    expect(output).not.toContain('Read')
  })

  it('carries the connector result as is in --json', async () => {
    const { client } = clientWith(SAVED)

    const output = await run(
      ['work', 'room-attach', '--room', 'group-88123', '--id', '1', '--json'],
      client
    )

    expect((JSON.parse(output) as { result: unknown }).result).toEqual(SAVED)
  })

  it('prints a refused call and exits 1', async () => {
    const { client } = clientWith({
      ok: false,
      reason: 'too-large',
      errorKind: 'too-large',
      message: 'The attachment of message 1 is over the 50 MiB limit, so it was not fetched.'
    })

    const output = await run(['work', 'room-attach', '--room', 'group-88123', '--id', '1'], client)

    expect(output).toBe(
      'too-large (too-large): The attachment of message 1 is over the 50 MiB limit, so it was not fetched.'
    )
    expect(process.exitCode).toBe(1)
  })
})
