import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from './orchestration/db'
import {
  getAgentHibernationHoldReasons,
  snapshotOrchestrationForHibernation
} from './agent-hibernation-holds'

const WORKER_PANE = 'tab-w:11111111-1111-4111-8111-111111111111'
const REMINTED_WORKER_PANE = 'tab-x:11111111-1111-4111-8111-111111111111'
const OTHER_PANE = 'tab-o:22222222-2222-4222-8222-222222222222'

describe('agent hibernation orchestration holds', () => {
  let db: OrchestrationDb | null = null

  afterEach(() => {
    db?.close()
    db = null
  })

  function createDb(): OrchestrationDb {
    db = new OrchestrationDb(':memory:')
    return db
  }

  function reasonsFor(d: OrchestrationDb, handle: string | null, paneKey: string | null) {
    return getAgentHibernationHoldReasons(d, snapshotOrchestrationForHibernation(d), {
      handle,
      paneKey
    })
  }

  it('holds a worker with an unfinished task and the PM that dispatched it', () => {
    const d = createDb()
    const task = d.createTask({ spec: 'do it', createdByTerminalHandle: 'term_pm' })
    d.createDispatchContext(task.id, 'term_worker', WORKER_PANE)

    expect(reasonsFor(d, 'term_worker', WORKER_PANE)).toEqual(['task'])
    // Why: a reminted handle still points at the same pane leaf.
    expect(reasonsFor(d, 'term_new', REMINTED_WORKER_PANE)).toEqual(['task'])
    expect(reasonsFor(d, 'term_pm', OTHER_PANE)).toEqual(['coordinator'])
    expect(reasonsFor(d, 'term_idle', OTHER_PANE)).toEqual([])
  })

  it('keeps holding a worker that is blocked on a decision gate', () => {
    const d = createDb()
    const task = d.createTask({ spec: 'needs a decision' })
    d.createDispatchContext(task.id, 'term_worker', WORKER_PANE)
    d.updateTaskStatus(task.id, 'blocked')

    expect(reasonsFor(d, 'term_worker', WORKER_PANE)).toEqual(['task'])
  })

  it('releases a worker once its dispatch completes', () => {
    const d = createDb()
    const task = d.createTask({ spec: 'done soon', createdByTerminalHandle: 'term_pm' })
    const ctx = d.createDispatchContext(task.id, 'term_worker', WORKER_PANE)
    d.completeDispatch(ctx.id)
    d.updateTaskStatus(task.id, 'completed')

    expect(reasonsFor(d, 'term_worker', WORKER_PANE)).toEqual([])
    expect(reasonsFor(d, 'term_pm', OTHER_PANE)).toEqual([])
  })

  it('holds the active run coordinator and a terminal with undelivered messages', () => {
    const d = createDb()
    d.createCoordinatorRun({ spec: 'run', coordinatorHandle: 'term_coord' })
    d.insertMessage({ from: 'term_coord', to: 'term_reader', subject: 'answer' })

    expect(reasonsFor(d, 'term_coord', OTHER_PANE)).toEqual(['coordinator'])
    expect(reasonsFor(d, 'term_reader', OTHER_PANE)).toEqual(['message'])
  })

  it('releases a terminal whose messages were delivered', () => {
    const d = createDb()
    const msg = d.insertMessage({ from: 'term_pm', to: 'term_reader', subject: 'fyi' })
    d.markAsDelivered([msg.id])

    expect(reasonsFor(d, 'term_reader', OTHER_PANE)).toEqual([])
    expect(reasonsFor(d, null, null)).toEqual([])
  })
})
