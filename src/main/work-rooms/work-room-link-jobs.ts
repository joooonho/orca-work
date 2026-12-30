import type {
  WorkRoomLinkFailure,
  WorkRoomLinkJob,
  WorkRoomLinkView
} from '../../shared/work-room-types'

const MAX_FINISHED_JOBS = 50

export type WorkRoomLinkOutcome =
  | { ok: true; view: WorkRoomLinkView }
  | { ok: false; failure: WorkRoomLinkFailure }

type LinkJobRequest = Pick<WorkRoomLinkJob, 'groupId' | 'target'>

/** Takes a WorkRoomFailure as is; its `ok` never reaches the job's failure. */
export function linkRefused({
  reason,
  errorKind,
  message,
  candidates
}: WorkRoomLinkFailure & { ok?: false }): Extract<WorkRoomLinkOutcome, { ok: false }> {
  return {
    ok: false,
    failure: { reason, errorKind, message, ...(candidates ? { candidates } : {}) }
  }
}

/**
 * Background room-link jobs. Listing the connector's rooms can outlast the
 * runtime socket's 30 s idle limit, so the RPC returns a job and the CLI polls it.
 */
export class WorkRoomLinkJobs {
  private readonly jobs = new Map<string, WorkRoomLinkJob>()

  constructor(private readonly deps: { now: () => number; createJobId: () => string }) {}

  /** A link decided without the connector, e.g. a --room the Work already links. */
  record(request: LinkJobRequest, outcome: WorkRoomLinkOutcome): WorkRoomLinkJob {
    const job = this.create(request)
    this.finish(job, outcome)
    return { ...job }
  }

  start(request: LinkJobRequest, run: () => Promise<WorkRoomLinkOutcome>): WorkRoomLinkJob {
    const job = this.create(request)
    void run()
      .catch(
        (error: unknown): WorkRoomLinkOutcome => ({
          ok: false,
          failure: {
            reason: 'failed',
            errorKind: 'internal',
            message: error instanceof Error ? error.message : String(error)
          }
        })
      )
      .then((outcome) => this.finish(job, outcome))
    return { ...job }
  }

  get(jobId: string): WorkRoomLinkJob | undefined {
    const job = this.jobs.get(jobId)
    return job ? { ...job } : undefined
  }

  private create(request: LinkJobRequest): WorkRoomLinkJob {
    const job: WorkRoomLinkJob = {
      id: this.deps.createJobId(),
      groupId: request.groupId,
      target: request.target,
      state: 'running',
      startedAt: this.deps.now()
    }
    this.jobs.set(job.id, job)
    return job
  }

  private finish(job: WorkRoomLinkJob, outcome: WorkRoomLinkOutcome): void {
    if (outcome.ok) {
      job.state = 'done'
      job.result = outcome.view
    } else {
      job.state = 'failed'
      job.failure = outcome.failure
    }
    job.finishedAt = this.deps.now()
    const finished = [...this.jobs.values()].filter((entry) => entry.state !== 'running')
    for (const stale of finished.slice(0, Math.max(0, finished.length - MAX_FINISHED_JOBS))) {
      this.jobs.delete(stale.id)
    }
  }
}
