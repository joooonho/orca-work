import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IntakeRevertNeedsConfirmationError } from '../intake/intake-revert'

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, args?: unknown) => unknown>()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, args?: unknown) => unknown) =>
      handlers.set(channel, handler),
    removeHandler: (channel: string) => handlers.delete(channel)
  }
}))

import { registerIntakeHandlers } from './intake'

const PASSWORD = 'hunter2-비밀'

function fakeIntake() {
  return {
    status: vi.fn().mockResolvedValue({ available: true }),
    getSettings: vi.fn().mockReturnValue({ connectorId: 'portal-connector' }),
    listRounds: vi.fn().mockReturnValue([]),
    getRunningRound: vi.fn().mockReturnValue(null),
    getRound: vi.fn(),
    listCandidates: vi.fn().mockReturnValue([]),
    runNow: vi.fn().mockReturnValue({ id: 'round-1', alreadyRunning: false }),
    accept: vi.fn().mockResolvedValue({ candidate: { id: 'c1' }, writtenFiles: [] }),
    dismiss: vi.fn(),
    revert: vi.fn(),
    revertRound: vi.fn().mockResolvedValue({ reverted: [], failed: [] }),
    detach: vi.fn(),
    sources: vi.fn().mockResolvedValue({ ok: true, sources: [], errors: [] }),
    allSources: vi.fn().mockResolvedValue({ ok: true, sources: [], errors: [], complete: true }),
    read: vi.fn().mockResolvedValue({ ok: true }),
    login: vi.fn().mockResolvedValue({ ok: true, state: 'authenticated', account: 'sample' }),
    createFromConversation: vi.fn(),
    previewFolder: vi.fn(),
    workRooms: {
      load: vi.fn().mockReturnValue({ ok: true, job: { id: 'job-1' }, alreadyRunning: false })
    }
  }
}

let intake: ReturnType<typeof fakeIntake> | null
let activeRuntimeEnvironmentId: string | null

function call(channel: string, args?: unknown): Promise<unknown> {
  return Promise.resolve().then(() => handlers.get(channel)!(null, args))
}

beforeEach(() => {
  handlers.clear()
  intake = fakeIntake()
  activeRuntimeEnvironmentId = null
  registerIntakeHandlers(
    { getSettings: () => ({ activeRuntimeEnvironmentId }) } as never,
    { getIntakeService: () => intake } as never
  )
})

describe('intake IPC', () => {
  it('is unavailable while a remote runtime is focused or the runtime has no intake', async () => {
    activeRuntimeEnvironmentId = 'env-1'
    expect(await call('intake:status')).toEqual({ available: false, reason: 'remote-runtime' })
    await expect(call('intake:runNow')).rejects.toThrow('intake_unavailable')
    await expect(call('intake:login', { username: 'a', password: PASSWORD })).rejects.toThrow(
      'intake_unavailable'
    )

    activeRuntimeEnvironmentId = null
    intake = null
    expect(await call('intake:status')).toEqual({ available: false, reason: 'remote-runtime' })
    await expect(call('intake:sources')).rejects.toThrow('intake_unavailable')
    await expect(call('intake:allSources')).rejects.toThrow('intake_unavailable')
  })

  it('passes validated arguments and lets hub calls wait for a queued command', async () => {
    await call('intake:status', { probe: true })
    await call('intake:list', { tab: 'registered' })
    await call('intake:accept', { candidateId: 'c1', as: 'work', date: null, title: '교체' })
    await call('intake:read', { roomRef: 'direct-2291' })
    await call('intake:allSources')
    await call('intake:createFromConversation', { roomRef: 'direct-2291', refs: ['88213'] })

    expect(intake!.status).toHaveBeenCalledWith({ probe: true, waitMs: expect.any(Number) })
    expect(intake!.status.mock.calls[0][0].waitMs).toBeGreaterThan(60_000)
    expect(intake!.listCandidates).toHaveBeenCalledWith({ tab: 'registered' })
    expect(intake!.accept).toHaveBeenCalledWith({
      candidateId: 'c1',
      as: 'work',
      date: null,
      title: '교체'
    })
    expect(intake!.read).toHaveBeenCalledWith('direct-2291', { waitMs: expect.any(Number) })
    expect(intake!.allSources).toHaveBeenCalledWith({ waitMs: expect.any(Number) })
    expect(intake!.sources).not.toHaveBeenCalled()
    expect(intake!.createFromConversation).toHaveBeenCalledWith({
      roomRef: 'direct-2291',
      refs: ['88213']
    })
  })

  it('rejects malformed input with an error code only', async () => {
    await expect(call('intake:list', { tab: 'everything' })).rejects.toThrow(
      'invalid_intake_list_args'
    )
    await expect(call('intake:read', { roomRef: '--json' })).rejects.toThrow(
      'invalid_intake_read_args'
    )
    await expect(
      call('intake:createFromConversation', { roomRef: 'direct-2291', refs: [], excerpt: 'x' })
    ).rejects.toThrow('invalid_intake_conversation_args')
    expect(intake!.read).not.toHaveBeenCalled()
  })

  it('never repeats the password, even when the login input is malformed', async () => {
    const error = await call('intake:login', { username: '', password: PASSWORD }).catch(
      (failure: Error) => failure
    )
    expect((error as Error).message).toBe('invalid_intake_login_args')

    await call('intake:login', { username: ' sample ', password: PASSWORD })
    expect(intake!.login).toHaveBeenCalledWith(
      { username: 'sample', password: PASSWORD },
      { waitMs: expect.any(Number) }
    )
  })

  it('answers a revert that needs a person with its reasons instead of an error', async () => {
    intake!.revert.mockRejectedValueOnce(
      new IntakeRevertNeedsConfirmationError(['terminals-open'], '1 terminal(s) are open')
    )

    expect(await call('intake:revert', { candidateId: 'c1' })).toMatchObject({
      ok: false,
      needsConfirmation: ['terminals-open']
    })

    intake!.revert.mockResolvedValueOnce({ candidate: { id: 'c1' } })
    expect(await call('intake:revert', { candidateId: 'c1', force: true })).toMatchObject({
      ok: true,
      candidate: { candidate: { id: 'c1' } }
    })
    expect(await call('intake:revert', { roundId: 'round-1' })).toMatchObject({
      ok: true,
      round: { reverted: [] }
    })
    intake!.revert.mockRejectedValueOnce(new Error('intake_candidate_busy: c1'))
    await expect(call('intake:revert', { candidateId: 'c1' })).rejects.toThrow('busy')
  })

  it("starts a linked room's load, and answers not-available on a remote runtime", async () => {
    const args = { groupId: 'w1', room: 'group-88123', days: 7 }
    expect(await call('intake:workRoomLoad', args)).toMatchObject({
      ok: true,
      job: { id: 'job-1' }
    })
    expect(intake!.workRooms.load).toHaveBeenCalledWith(args)

    await expect(
      call('intake:workRoomLoad', { groupId: 'w1', room: '--help', days: 7 })
    ).rejects.toThrow('invalid_intake_work_room_load_args')
    await expect(call('intake:workRoomLoad', { ...args, days: 0 })).rejects.toThrow(
      'invalid_intake_work_room_load_args'
    )

    activeRuntimeEnvironmentId = 'env-1'
    expect(await call('intake:workRoomLoad', args)).toMatchObject({
      ok: false,
      reason: 'not-available'
    })
    expect(intake!.workRooms.load).toHaveBeenCalledTimes(1)
  })
})
