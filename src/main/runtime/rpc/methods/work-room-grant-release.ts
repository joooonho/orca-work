import type { OrcaRuntimeService } from '../../orca-runtime'

/**
 * 36: a room grant lasts as long as the task it was given for, so an accepted
 * `worker_done` ends every grant its pane holds. Never fails the send.
 */
export function releaseRoomGrantsOfPane(
  runtime: Pick<OrcaRuntimeService, 'getIntakeService'>,
  paneKey: string | undefined
): void {
  try {
    // Why: test runtimes and remote serve have no intake service, hence the optional calls.
    runtime.getIntakeService?.()?.workRoomGrants?.releaseForPane(paneKey)
  } catch (error) {
    console.warn('[work-rooms] releasing grants on worker_done failed:', error)
  }
}
