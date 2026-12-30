import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import Database from '../../sqlite/sync-database'
import { MAX_ORCHESTRATION_DELIVERY_ATTEMPTS, OrchestrationDb } from './db'

describe('messages.delivery_attempts (v7, 59 PR-1)', () => {
  let tempDir: string | null = null
  let db: OrchestrationDb | null = null

  afterEach(() => {
    // Why: Windows keeps the SQLite file locked until the handle closes.
    db?.close()
    db = null
    if (tempDir) {
      rmSync(tempDir, { recursive: true, force: true })
      tempDir = null
    }
  })

  function openV6Snapshot(): OrchestrationDb {
    tempDir = mkdtempSync(join(tmpdir(), 'orca-db-v6-'))
    const path = join(tempDir, 'test.db')
    new OrchestrationDb(path).close()
    const raw = new Database(path)
    raw.exec('ALTER TABLE messages DROP COLUMN delivery_attempts')
    raw
      .prepare(
        `INSERT INTO messages (id, from_handle, to_handle, subject) VALUES ('msg_v6', 'a', 'c', 'old')`
      )
      .run()
    raw.pragma('user_version = 6')
    raw.close()
    return new OrchestrationDb(path)
  }

  it('adds the column to a v6 database with existing rows at 0', () => {
    db = openV6Snapshot()
    expect(db.getMessageById('msg_v6')?.delivery_attempts).toBe(0)
    expect(db.getUndeliveredUnreadMessages('c').map((m) => m.id)).toEqual(['msg_v6'])
  })

  it('stops handing out a message past the attempt cap but keeps it for check', () => {
    db = openV6Snapshot()
    const msg = db.insertMessage({ from: 'w', to: 'c', subject: 'retry me' })
    for (let i = 1; i < MAX_ORCHESTRATION_DELIVERY_ATTEMPTS; i += 1) {
      db.recordDeliveryAttempt([msg.id])
    }
    expect(db.getUndeliveredUnreadMessages('c').map((m) => m.id)).toContain(msg.id)
    expect(db.getDeliveryCappedMessages('c')).toEqual([])

    db.recordDeliveryAttempt([msg.id])
    expect(db.getMessageById(msg.id)?.delivery_attempts).toBe(MAX_ORCHESTRATION_DELIVERY_ATTEMPTS)
    expect(db.getUndeliveredUnreadMessages('c').map((m) => m.id)).not.toContain(msg.id)
    expect(db.getDeliveryCappedMessages('c').map((m) => m.id)).toEqual([msg.id])
    expect(db.getUnreadMessages('c').map((m) => m.id)).toContain(msg.id)

    db.markAsRead([msg.id])
    expect(db.getDeliveryCappedMessages('c')).toEqual([])
  })
})
