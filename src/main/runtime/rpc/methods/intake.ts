import { INTAKE_CONNECTOR_STATUS_TIMEOUT_MS } from '../../../../shared/intake-timeouts'
import type { IntakeService } from '../../../intake/intake-service'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { defineMethod, type RpcMethod } from '../core'
import {
  IntakeAcceptArgs,
  IntakeCandidateArgs,
  IntakeConfigArgs,
  IntakeListArgs,
  IntakeReadArgs,
  IntakeRevertArgs,
  IntakeRoundArgs,
  IntakeRoundsArgs,
  IntakeRunNowArgs,
  IntakeStatusArgs
} from './intake-schemas'

// Why: a CLI call shares the socket's 30 s idle limit, so it never queues behind a hub command.
const CLI_CONNECTOR_CALL = { waitMs: 0, timeoutMs: INTAKE_CONNECTOR_STATUS_TIMEOUT_MS }

function requireIntake(runtime: OrcaRuntimeService): IntakeService {
  const intake = runtime.getIntakeService()
  if (!intake) {
    // Why (22 §4-3): the connector's credentials live in the desktop keychain, so a remote runtime has no intake.
    throw new Error(
      'intake_unavailable: intake runs only in the desktop app, not on a remote runtime'
    )
  }
  return intake
}

export const INTAKE_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'intake.status',
    params: IntakeStatusArgs,
    handler: async (params, { runtime }) => {
      const intake = runtime.getIntakeService()
      return intake
        ? { status: await intake.status({ probe: params?.probe ?? false }) }
        : { status: { available: false, reason: 'remote-runtime' } }
    }
  }),
  defineMethod({
    name: 'intake.config',
    params: IntakeConfigArgs,
    handler: (params, { runtime }) => {
      const intake = requireIntake(runtime)
      const hasUpdate = params && Object.values(params).some((value) => value !== undefined)
      return { settings: hasUpdate ? intake.updateSettings(params) : intake.getSettings() }
    }
  }),
  defineMethod({
    name: 'intake.rounds',
    params: IntakeRoundsArgs,
    handler: (params, { runtime }) => {
      const intake = requireIntake(runtime)
      return { rounds: intake.listRounds(params?.limit), running: intake.getRunningRound() }
    }
  }),
  defineMethod({
    name: 'intake.round',
    params: IntakeRoundArgs,
    handler: (params, { runtime }) => requireIntake(runtime).getRound(params.roundId)
  }),
  defineMethod({
    name: 'intake.list',
    params: IntakeListArgs,
    handler: (params, { runtime }) => ({
      candidates: requireIntake(runtime).listCandidates(params ?? {})
    })
  }),
  defineMethod({
    name: 'intake.runNow',
    params: IntakeRunNowArgs,
    // Why: returns once the round starts; a pull (~150 s) outlives the 30 s socket idle timeout.
    handler: (params, { runtime }) => ({
      run: requireIntake(runtime).runNow({ source: params?.source })
    })
  }),
  defineMethod({
    name: 'intake.accept',
    params: IntakeAcceptArgs,
    handler: async (params, { runtime }) => requireIntake(runtime).accept(params)
  }),
  defineMethod({
    name: 'intake.dismiss',
    params: IntakeCandidateArgs,
    handler: (params, { runtime }) => ({
      candidate: requireIntake(runtime).dismiss(params.candidateId)
    })
  }),
  defineMethod({
    name: 'intake.sources',
    params: null,
    handler: async (_params, { runtime }) => ({
      sources: await requireIntake(runtime).sources(CLI_CONNECTOR_CALL)
    })
  }),
  defineMethod({
    name: 'intake.read',
    params: IntakeReadArgs,
    handler: async (params, { runtime }) => ({
      read: await requireIntake(runtime).read(params.roomRef, CLI_CONNECTOR_CALL)
    })
  }),
  defineMethod({
    name: 'intake.revert',
    params: IntakeRevertArgs,
    handler: async (params, { runtime }) => {
      const intake = requireIntake(runtime)
      return params.roundId
        ? { round: await intake.revertRound(params.roundId, params.force) }
        : {
            candidate: await intake.revert({
              candidateId: params.candidateId!,
              force: params.force
            })
          }
    }
  })
]
