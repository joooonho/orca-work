import { describe, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../dispatcher'
import type { RpcRequest } from '../core'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { INTAKE_METHODS } from './intake'

function makeRequest(method: string, params?: unknown): RpcRequest {
  return { id: 'req-1', authToken: 'tok', method, params }
}

function dispatcherWith(intake: Record<string, unknown> | null) {
  const runtime = {
    getRuntimeId: () => 'test-runtime',
    getIntakeService: () => intake
  } as unknown as OrcaRuntimeService
  return new RpcDispatcher({ runtime, methods: INTAKE_METHODS })
}

describe('intake RPC methods', () => {
  it('reports intake as unavailable on a runtime without it (remote serve)', async () => {
    const dispatcher = dispatcherWith(null)

    const status = await dispatcher.dispatch(makeRequest('intake.status'))
    const run = await dispatcher.dispatch(makeRequest('intake.runNow'))

    expect(status).toMatchObject({
      ok: true,
      result: { status: { available: false, reason: 'remote-runtime' } }
    })
    expect(run).toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('intake_unavailable') }
    })
  })

  it('routes each method to the intake service', async () => {
    const intake = {
      status: vi.fn().mockResolvedValue({ available: true }),
      getSettings: vi.fn().mockReturnValue({ connectorId: 'portal-connector' }),
      updateSettings: vi
        .fn()
        .mockReturnValue({ connectorId: 'portal-connector', connectorPath: '/bin/x' }),
      listRounds: vi.fn().mockReturnValue([]),
      getRunningRound: vi.fn().mockReturnValue({ id: 'round-2', trigger: 'manual', startedAt: 1 }),
      getRound: vi.fn().mockReturnValue({ state: 'finished', round: { id: 'round-1' } }),
      listCandidates: vi.fn().mockReturnValue([]),
      runNow: vi.fn().mockReturnValue({ id: 'round-1', alreadyRunning: false }),
      accept: vi.fn().mockResolvedValue({ candidate: { id: 'c1' } }),
      dismiss: vi.fn().mockReturnValue({ id: 'c1' }),
      revert: vi.fn().mockResolvedValue({ candidate: { id: 'c1' } }),
      revertRound: vi.fn().mockResolvedValue({ reverted: [], failed: [] })
    }
    const dispatcher = dispatcherWith(intake)

    await dispatcher.dispatch(makeRequest('intake.status', { probe: true }))
    await dispatcher.dispatch(makeRequest('intake.config'))
    await dispatcher.dispatch(makeRequest('intake.config', { connectorPath: '/bin/x' }))
    await dispatcher.dispatch(makeRequest('intake.list', { state: 'all', roundId: 'round-1' }))
    const rounds = await dispatcher.dispatch(makeRequest('intake.rounds', { limit: 3 }))
    const round = await dispatcher.dispatch(makeRequest('intake.round', { roundId: 'round-1' }))
    const run = await dispatcher.dispatch(makeRequest('intake.runNow'))
    await dispatcher.dispatch(
      makeRequest('intake.accept', { candidateId: 'c1', as: 'item', date: '2026-10-05' })
    )
    await dispatcher.dispatch(makeRequest('intake.dismiss', { candidateId: 'c1' }))
    await dispatcher.dispatch(makeRequest('intake.revert', { candidateId: 'c1', force: true }))
    await dispatcher.dispatch(makeRequest('intake.revert', { roundId: 'round-1' }))

    expect(intake.status).toHaveBeenCalledWith({ probe: true })
    expect(intake.getSettings).toHaveBeenCalledTimes(1)
    expect(intake.updateSettings).toHaveBeenCalledWith({ connectorPath: '/bin/x' })
    expect(intake.listCandidates).toHaveBeenCalledWith({ state: 'all', roundId: 'round-1' })
    expect(intake.listRounds).toHaveBeenCalledWith(3)
    expect(rounds).toMatchObject({ ok: true, result: { rounds: [], running: { id: 'round-2' } } })
    expect(intake.getRound).toHaveBeenCalledWith('round-1')
    expect(round).toMatchObject({
      ok: true,
      result: { state: 'finished', round: { id: 'round-1' } }
    })
    expect(run).toMatchObject({
      ok: true,
      result: { run: { id: 'round-1', alreadyRunning: false } }
    })
    expect(intake.accept).toHaveBeenCalledWith({
      candidateId: 'c1',
      as: 'item',
      date: '2026-10-05'
    })
    expect(intake.dismiss).toHaveBeenCalledWith('c1')
    expect(intake.revert).toHaveBeenCalledWith({ candidateId: 'c1', force: true })
    expect(intake.revertRound).toHaveBeenCalledWith('round-1', undefined)
  })

  it('reads sources and a room for the CLI without queueing past the socket idle limit', async () => {
    const intake = {
      sources: vi.fn().mockResolvedValue({ ok: false, reason: 'busy', errorKind: 'busy' }),
      read: vi.fn().mockResolvedValue({ ok: true, room: { ref: 'direct-2291' } })
    }
    const dispatcher = dispatcherWith(intake)

    const sources = await dispatcher.dispatch(makeRequest('intake.sources'))
    const read = await dispatcher.dispatch(makeRequest('intake.read', { roomRef: 'direct-2291' }))
    const flag = await dispatcher.dispatch(makeRequest('intake.read', { roomRef: '--help' }))

    expect(sources).toMatchObject({ ok: true, result: { sources: { reason: 'busy' } } })
    expect(read).toMatchObject({ ok: true, result: { read: { room: { ref: 'direct-2291' } } } })
    expect(flag).toMatchObject({ ok: false, error: { code: 'invalid_argument' } })
    const [options] = intake.sources.mock.calls[0]
    expect(options.waitMs).toBe(0)
    expect(options.timeoutMs).toBeLessThan(30_000)
    expect(intake.read).toHaveBeenCalledWith('direct-2291', options)
  })

  it('rejects malformed arguments at the boundary', async () => {
    const intake = { revert: vi.fn(), accept: vi.fn(), listCandidates: vi.fn(), getRound: vi.fn() }
    const dispatcher = dispatcherWith(intake)

    const both = await dispatcher.dispatch(
      makeRequest('intake.revert', { candidateId: 'c1', roundId: 'r1' })
    )
    const neither = await dispatcher.dispatch(makeRequest('intake.revert', {}))
    const badDate = await dispatcher.dispatch(
      makeRequest('intake.accept', { candidateId: 'c1', date: '10/5' })
    )
    const badState = await dispatcher.dispatch(makeRequest('intake.list', { state: 'archived' }))
    const noRound = await dispatcher.dispatch(makeRequest('intake.round', {}))

    for (const response of [both, neither, badDate, badState, noRound]) {
      expect(response).toMatchObject({ ok: false, error: { code: 'invalid_argument' } })
    }
    expect(intake.revert).not.toHaveBeenCalled()
    expect(intake.accept).not.toHaveBeenCalled()
    expect(intake.getRound).not.toHaveBeenCalled()
  })
})
