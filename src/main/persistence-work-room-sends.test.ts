// Why this file exists: the send log lives in its own top-level key (23 S2), so it
// must survive a restart, settle a send a quit cut off, and leave with its Work.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { rmSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  WORK_ROOM_SENDS_KEPT_PER_WORK,
  type WorkRoomSendRecord
} from '../shared/work-room-send-types'

const testState = { dir: '' }

vi.mock('./ssh/ssh-config-parser', () => ({
  loadUserSshConfig: vi.fn(),
  sshConfigHostsToTargets: vi.fn()
}))

vi.mock('electron', () => ({
  app: {
    getPath: () => testState.dir
  },
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (plaintext: string) => Buffer.from(plaintext, 'utf-8'),
    decryptString: (ciphertext: Buffer) => ciphertext.toString('utf-8')
  }
}))

vi.mock('./telemetry/client', () => ({
  track: vi.fn()
}))

vi.mock('./telemetry/cohort-classifier', () => ({
  getCohortAtEmit: vi.fn().mockReturnValue({ nth_repo_added: 2 })
}))

type TestStore = Awaited<ReturnType<typeof createStore>>

async function createStore() {
  vi.resetModules()
  const { Store, initDataPath } = await import('./persistence')
  initDataPath()
  return new Store()
}

async function restart(store: TestStore) {
  store.flush()
  return createStore()
}

function draft(workId: string, overrides: Partial<WorkRoomSendRecord> = {}): WorkRoomSendRecord {
  return {
    id: `send-${workId}`,
    workId,
    room: { ref: 'group-88123', label: '샘플 결제 포털 TF', kind: 'group' },
    mode: 'review',
    reviewReason: 'requested',
    state: 'pending-review',
    text: '배포는 18시입니다.',
    editedText: null,
    sentText: '배포는 18시입니다.\n\n[AI 작성]',
    cmid: 1_792_030_000_000,
    createdAt: 100,
    decidedAt: null,
    attemptedAt: null,
    sentAt: null,
    portal: null,
    error: null,
    ...overrides
  }
}

describe('Store keeps the Work room send log', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-work-room-sends-test-'))
  })

  afterEach(() => {
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('keeps records and their transitions across a restart', async () => {
    let store = await createStore()
    const work = store.createProjectGroup({ name: '인증서', createdFrom: 'manual' })
    store.addWorkRoomSend(draft(work.id))

    expect(
      store.updateWorkRoomSend(`send-${work.id}`, 'pending-review', {
        state: 'sending',
        decidedAt: 5
      })
    ).toMatchObject({ previousState: 'pending-review', record: { state: 'sending' } })
    store.updateWorkRoomSend(`send-${work.id}`, 'sending', { attemptedAt: 6 })
    store.updateWorkRoomSend(`send-${work.id}`, 'sending', { state: 'sent', sentAt: 7 })

    store = await restart(store)
    expect(store.getWorkRoomSends()).toEqual([
      draft(work.id, { state: 'sent', decidedAt: 5, attemptedAt: 6, sentAt: 7 })
    ])
  })

  it("removes a deleted Work's records, keeps another Work's, and keeps them when a Work completes", async () => {
    const store = await createStore()
    const doomed = store.createProjectGroup({ name: '삭제', createdFrom: 'manual' })
    const done = store.createProjectGroup({ name: '완료', createdFrom: 'manual' })
    store.addWorkRoomSend(draft(doomed.id))
    store.addWorkRoomSend(draft(done.id))

    store.updateProjectGroup(done.id, { status: 'completed' })
    store.deleteProjectGroup(doomed.id)

    expect(store.getWorkRoomSends().map((record) => record.workId)).toEqual([done.id])
  })

  it('keeps the newest finished records per Work and every pending draft', async () => {
    const store = await createStore()
    const work = store.createProjectGroup({ name: '많이', createdFrom: 'manual' })
    store.addWorkRoomSend(draft(work.id, { id: 'waiting', createdAt: 1 }))
    for (let index = 0; index <= WORK_ROOM_SENDS_KEPT_PER_WORK; index += 1) {
      store.addWorkRoomSend(
        draft(work.id, { id: `sent-${index}`, state: 'sent', createdAt: 10 + index })
      )
    }

    const ids = store.getWorkRoomSends().map((record) => record.id)
    expect(ids).toContain('waiting')
    expect(ids).not.toContain('sent-0')
    expect(ids).toHaveLength(WORK_ROOM_SENDS_KEPT_PER_WORK + 1)
  })

  it('normalizes the log on load and settles a send a quit cut off', async () => {
    const first = await createStore()
    const work = first.createProjectGroup({ name: '디스크', createdFrom: 'manual' })
    first.flush()

    const file = join(testState.dir, 'orca-data.json')
    const data = JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>
    data.workRoomSends = [
      {
        ...draft(work.id, { id: 'running', state: 'sending', mode: 'direct', attemptedAt: 3 }),
        x: 1
      },
      draft(work.id, { id: 'running' }),
      draft('gone-work', { id: 'orphan' }),
      { id: 'junk' }
    ]
    writeFileSync(file, JSON.stringify(data))

    const reloaded = await createStore()
    expect(reloaded.getWorkRoomSends()).toEqual([
      draft(work.id, {
        id: 'running',
        state: 'unknown',
        mode: 'direct',
        attemptedAt: 3,
        error: {
          kind: 'interrupted',
          message: 'Orca quit while the send was running; whether it went out is unknown.',
          delivered: 'unknown'
        }
      })
    ])
    reloaded.flush()
    const saved = JSON.parse(readFileSync(file, 'utf-8')) as { workRoomSends: unknown[] }
    expect(saved.workRoomSends).toEqual(reloaded.getWorkRoomSends())
  })

  it('starts empty on a profile written before the log existed', async () => {
    const store = await createStore()

    expect(store.getWorkRoomSends()).toEqual([])
  })
})
