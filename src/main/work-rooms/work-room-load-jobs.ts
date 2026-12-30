import type {
  WorkRoomIdentity,
  WorkRoomLoadJob,
  WorkRoomLoadStart
} from '../../shared/work-room-types'
import type { ConnectorOutcome } from '../intake/connector-output'
import type { ConnectorRoomSyncReport } from '../intake/connector-room-output'
import { toWorkRoomFailure } from './work-room-scope'

const MAX_FINISHED_JOBS = 50

/**
 * Background room-load jobs. A load can outlast the runtime socket's 30 s idle
 * limit, so the RPC returns a job at once and the CLI polls it, like `runNow`.
 */
export class WorkRoomLoadJobs {
  private readonly jobs = new Map<string, WorkRoomLoadJob>()
  private readonly runningByKey = new Map<string, string>()

  constructor(private readonly deps: { now: () => number; createJobId: () => string }) {}

  /** One load per room key at a time; asking again while it runs returns the running job. */
  start(
    request: { groupId: string; room: WorkRoomIdentity; key: string; days: number },
    run: () => Promise<ConnectorOutcome<ConnectorRoomSyncReport>>
  ): WorkRoomLoadStart {
    const runningId = this.runningByKey.get(request.key)
    const running = runningId ? this.jobs.get(runningId) : undefined
    if (running) {
      return { job: { ...running }, alreadyRunning: true }
    }
    const job: WorkRoomLoadJob = {
      id: this.deps.createJobId(),
      groupId: request.groupId,
      room: request.room,
      days: request.days,
      state: 'running',
      startedAt: this.deps.now()
    }
    this.jobs.set(job.id, job)
    this.runningByKey.set(request.key, job.id)
    void run()
      .then((outcome) => {
        if (outcome.ok) {
          const { coverage, added, durationMs } = outcome.value
          job.state = 'done'
          job.result = { coverage, added, durationMs }
        } else {
          const { reason, errorKind, message } = toWorkRoomFailure(outcome)
          job.state = 'failed'
          job.failure = { reason, errorKind, message }
        }
      })
      .catch((error: unknown) => {
        job.state = 'failed'
        job.failure = {
          reason: 'failed',
          errorKind: 'internal',
          message: error instanceof Error ? error.message : String(error)
        }
      })
      .finally(() => {
        job.finishedAt = this.deps.now()
        this.runningByKey.delete(request.key)
        this.prune()
      })
    return { job: { ...job }, alreadyRunning: false }
  }

  get(jobId: string): WorkRoomLoadJob | undefined {
    const job = this.jobs.get(jobId)
    return job ? { ...job } : undefined
  }

  private prune(): void {
    const finished = [...this.jobs.values()].filter((job) => job.state !== 'running')
    for (const job of finished.slice(0, Math.max(0, finished.length - MAX_FINISHED_JOBS))) {
      this.jobs.delete(job.id)
    }
  }
}
