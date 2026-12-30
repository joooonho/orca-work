import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import Database from '../../sqlite/sync-database'
import { OrchestrationDb } from './db'

const PANE = 'tab-w:22222222-2222-4222-8222-222222222222'

describe('worker reports in the orchestration DB (v8, 59 PR-2)', () => {
  let tempDir: string | null = null
  let db: OrchestrationDb | null = null

  afterEach(() => {
    db?.close()
    db = null
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true })
      tempDir = null
    }
  })

  it('adds dispatch_contexts.coordinator_handle to a v7 database, old rows null', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'orca-db-v7-'))
    const path = join(tempDir, 'test.db')
    const seeded = new OrchestrationDb(path)
    const task = seeded.createTask({ spec: 'old' })
    const old = seeded.createDispatchContext(task.id, 'term_w')
    seeded.close()
    const raw = new Database(path)
    raw.exec('ALTER TABLE dispatch_contexts DROP COLUMN coordinator_handle')
    raw.pragma('user_version = 7')
    raw.close()

    db = new OrchestrationDb(path)
    expect(db.getDispatchContextById(old.id)?.coordinator_handle).toBeNull()
    const next = db.createTask({ spec: 'new' })
    expect(
      db.createDispatchContext(next.id, 'term_w2', undefined, { coordinatorHandle: 'term_pm' })
        .coordinator_handle
    ).toBe('term_pm')
  })

  it('closes the open dispatch when the task is marked failed, keeping the task failed', () => {
    db = new OrchestrationDb(':memory:')
    const task = db.createTask({ spec: 'doomed' })
    const ctx = db.createDispatchContext(task.id, 'term_w', PANE)

    const updated = db.updateTaskStatus(task.id, 'failed', 'gave up')

    expect(updated?.status).toBe('failed')
    expect(db.getDispatchContextById(ctx.id)?.status).toBe('failed')
    expect(db.getActiveDispatchForTerminal('term_w')).toBeUndefined()
    // Why: the lock is released, so the worker can take the next task.
    const next = db.createTask({ spec: 'next' })
    expect(() => db!.createDispatchContext(next.id, 'term_w', PANE)).not.toThrow()
  })

  it('finds an Orca report by its key', () => {
    db = new OrchestrationDb(':memory:')
    expect(db.hasOrcaReport('ctx_1:exited:exit')).toBe(false)
    db.insertMessage({
      from: 'orca',
      to: 'term_pm',
      subject: '[Orca] 작업자 종료',
      type: 'escalation',
      payload: JSON.stringify({ orcaReport: { key: 'ctx_1:exited:exit', kind: 'exited' } })
    })
    db.insertMessage({
      from: 'term_w',
      to: 'term_pm',
      subject: 'spoof',
      type: 'escalation',
      payload: JSON.stringify({ orcaReport: { key: 'ctx_2:exited:exit' } })
    })
    expect(db.hasOrcaReport('ctx_1:exited:exit')).toBe(true)
    // Why: only Orca's own reports count; a worker can't pre-empt one by copying the shape.
    expect(db.hasOrcaReport('ctx_2:exited:exit')).toBe(false)
  })

  it('tells whether the worker sent a rest message since the turn began', () => {
    db = new OrchestrationDb(':memory:')
    const raw = (db as unknown as { db: Database.Database }).db
    const at = (iso: string) => iso.replace('T', ' ').slice(0, 19)
    const insert = (from: string, type: string, createdAt: string, paneKey: string | null) =>
      raw
        .prepare(
          `INSERT INTO messages (id, from_handle, to_handle, subject, type, created_at, sender_pane_key)
           VALUES (?, ?, 'term_pm', 's', ?, ?, ?)`
        )
        .run(`msg_${Math.random()}`, from, type, at(createdAt), paneKey)
    const query = (sinceIso: string) =>
      db!.hasWorkerMessageSince({
        workerHandle: 'term_w',
        workerPaneKey: PANE,
        since: Date.parse(sinceIso)
      })

    insert('term_w', 'status', '2026-12-18T04:00:00Z', PANE)
    expect(query('2026-12-18T04:00:00.900Z')).toBe(true)
    expect(query('2026-12-18T04:00:01.000Z')).toBe(false)

    insert('term_w', 'heartbeat', '2026-12-18T04:05:00Z', PANE)
    expect(query('2026-12-18T04:04:00Z')).toBe(false)
    // Why: a reminted handle still counts when the pane matches.
    insert('term_new_handle', 'decision_gate', '2026-12-18T04:06:00Z', PANE)
    expect(query('2026-12-18T04:06:00Z')).toBe(true)
    insert(
      'term_other',
      'escalation',
      '2026-12-18T04:07:00Z',
      'tab-x:33333333-3333-4333-8333-333333333333'
    )
    expect(query('2026-12-18T04:07:00Z')).toBe(false)
  })
})
