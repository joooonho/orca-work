// Why this file exists: intake fields must survive the persistence write path end to end
// (Store update → flush → reload through the load-time normalizers). A field the
// normalizer does not rebuild vanishes on restart with no type or lint error.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { rmSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type {
  IntakeCandidate,
  IntakeProvenance,
  IntakeRound,
  IntakeState
} from '../shared/intake-types'
import { buildIntakeWorkCreateInput } from '../shared/intake-work-input'
import { INTAKE_RESOLVED_CANDIDATE_RETENTION_MS } from '../shared/intake-state'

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

async function createStore() {
  vi.resetModules()
  const { Store, initDataPath } = await import('./persistence')
  initDataPath()
  return new Store()
}

async function restart(store: Awaited<ReturnType<typeof createStore>>) {
  store.flush()
  return createStore()
}

function dataFile(): string {
  return join(testState.dir, 'orca-data.json')
}

function readPersistedIntake(): IntakeState {
  return (JSON.parse(readFileSync(dataFile(), 'utf-8')) as { intake: IntakeState }).intake
}

const CANDIDATE: Pick<IntakeCandidate, 'id' | 'roundId' | 'title' | 'origin'> = {
  id: 'messenger:direct-2291:88213-88215',
  roundId: 'round-1',
  title: '샘플 결제 포털 SSL 인증서 교체',
  origin: {
    connectorId: 'portal-connector',
    source: 'messenger',
    roomRef: 'direct-2291',
    roomLabel: '김민수',
    roomKind: 'direct',
    sender: '김민수',
    at: '2026-09-28T11:40:12+09:00',
    refs: ['88213', '88214', '88215'],
    excerpt: '샘플 결제 포털 인증서가 10/2에 만료됩니다.'
  }
}

const ITEM_PROVENANCE: IntakeProvenance = {
  kind: 'created-by-intake',
  connectorId: 'portal-connector',
  roundId: 'round-1',
  candidateId: `${CANDIDATE.id}#item0`,
  createdAt: 10,
  origins: [
    {
      ...CANDIDATE.origin,
      candidateId: `${CANDIDATE.id}#item0`,
      roundId: 'round-1',
      attachedAt: 10
    }
  ],
  writtenFiles: []
}

describe('Store intake write path', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-intake-test-'))
  })

  afterEach(() => {
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('keeps an intake Work intake-created, pending, and traceable across a restart', async () => {
    const store = await createStore()
    const input = buildIntakeWorkCreateInput(CANDIDATE, {
      now: 10,
      writtenFiles: ['/vault/교체/원문.md']
    })
    const created = store.createProjectGroup(input)
    expect(created).toMatchObject({ createdFrom: 'intake', status: 'pending' })

    const reloaded = await restart(store)
    expect(reloaded.getProjectGroups().find((group) => group.id === created.id)).toMatchObject({
      name: '샘플 결제 포털 SSL 인증서 교체',
      createdFrom: 'intake',
      status: 'pending',
      intakeProvenance: input.intakeProvenance
    })
  })

  it('lets a client update set only seenAt and rejects a malformed main-process write', async () => {
    const store = await createStore()
    const group = store.createProjectGroup(
      buildIntakeWorkCreateInput(CANDIDATE, {
        now: 10,
        createdFolders: ['/vault/26년 9월 이슈', '/vault/26년 9월 이슈/9월 24일 ~ 9월 30일'],
        baseFolder: '/vault'
      })
    )
    const original = group.intakeProvenance!
    expect(original.createdFolders).toHaveLength(2)
    expect(original.baseFolder).toBe('/vault')

    store.updateProjectGroup(group.id, {
      intakeSeenAt: 99,
      intakeProvenance: { ...original, createdFolders: ['/'], baseFolder: '/' }
    } as never)
    expect(() =>
      store.setProjectGroupIntakeProvenance(group.id, {
        kind: 'bogus'
      } as unknown as IntakeProvenance)
    ).toThrow('intake_provenance_invalid')

    const reloaded = await restart(store)
    expect(reloaded.getProjectGroups().find((g) => g.id === group.id)?.intakeProvenance).toEqual({
      ...original,
      seenAt: 99
    })
  })

  it('lets the main process replace and clear a Work provenance', async () => {
    const store = await createStore()
    const group = store.createProjectGroup({ name: '기존 일', createdFrom: 'manual' })
    const attached: IntakeProvenance = {
      ...ITEM_PROVENANCE,
      candidateId: 'mail:mailbox-Inbox:31894'
    }

    store.setProjectGroupIntakeProvenance(group.id, attached)
    expect(store.getProjectGroups().find((g) => g.id === group.id)?.intakeProvenance).toEqual(
      attached
    )
    store.setProjectGroupIntakeProvenance(group.id, null)

    const reloaded = await restart(store)
    expect(reloaded.getProjectGroups().find((g) => g.id === group.id)).not.toHaveProperty(
      'intakeProvenance'
    )
  })

  it('keeps a schedule item provenance from create across a restart and ignores seenAt without one', async () => {
    const store = await createStore()
    const item = store.createScheduleItem({
      title: '인증서 만료',
      date: '2026-10-02',
      intakeProvenance: ITEM_PROVENANCE
    })
    const plain = store.createScheduleItem({ title: '회의', date: '2026-10-03' })
    expect(item.intakeProvenance).toEqual(ITEM_PROVENANCE)
    store.updateScheduleItem(item.id, { intakeSeenAt: 20 })
    store.updateScheduleItem(plain.id, { intakeSeenAt: 20 })

    const reloaded = await restart(store)
    expect(reloaded.getScheduleItem(item.id)?.intakeProvenance).toEqual({
      ...ITEM_PROVENANCE,
      seenAt: 20
    })
    expect(reloaded.getScheduleItem(plain.id)).not.toHaveProperty('intakeProvenance')
  })
})

function storedCandidate(id: string, overrides: Partial<IntakeCandidate> = {}): IntakeCandidate {
  return {
    ...CANDIDATE,
    id,
    kind: 'work',
    confidence: 'high',
    reviewReasons: [],
    state: 'pending',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides
  }
}

function storedRound(index: number): IntakeRound {
  return {
    id: `round-${index}`,
    connectorId: 'portal-connector',
    trigger: 'scheduled',
    startedAt: index,
    outcome: 'ok',
    read: { rooms: 1, mails: 0 },
    counts: { candidates: 0, excluded: 0, registered: 0, pending: 0 }
  }
}

describe('Store intake candidate store', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-intake-test-'))
  })

  afterEach(() => {
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('starts empty and keeps each candidate id once under the intake key across a restart', async () => {
    const store = await createStore()
    expect(store.getIntakeState()).toEqual({ candidates: [], rounds: [], dismissedRefs: [] })

    expect(store.addIntakeCandidates([storedCandidate('a')]).map((c) => c.id)).toEqual(['a'])
    // A round re-sent after a missed ack carries the same deterministic id.
    expect(store.addIntakeCandidates([storedCandidate('a'), storedCandidate('b')])).toHaveLength(1)
    store.updateIntakeCandidate('a', { state: 'dismissed' })
    store.recordIntakeRound(storedRound(1))
    store.addDismissedIntakeRefs(['ref-1'])

    const reloaded = await restart(store)
    const intake = reloaded.getIntakeState()
    expect(intake.candidates.map((c) => [c.id, c.state])).toEqual([
      ['a', 'dismissed'],
      ['b', 'pending']
    ])
    expect(intake.rounds.map((r) => r.id)).toEqual(['round-1'])
    expect(intake.dismissedRefs).toEqual(['ref-1'])
    expect(readPersistedIntake().candidates).toHaveLength(2)
  })

  it('applies retention on every write', async () => {
    const store = await createStore()
    for (let index = 0; index < 52; index += 1) {
      store.recordIntakeRound(storedRound(index))
    }
    store.addDismissedIntakeRefs(Array.from({ length: 2003 }, (_, index) => `ref-${index}`))

    const intake = store.getIntakeState()
    expect(intake.rounds).toHaveLength(50)
    expect(intake.rounds[0].id).toBe('round-2')
    expect(intake.dismissedRefs).toHaveLength(2000)
    expect(intake.dismissedRefs[0]).toBe('ref-3')
  })

  it('trims an oversized intake key when loading and rewrites the file', async () => {
    const expiredAt = Date.now() - INTAKE_RESOLVED_CANDIDATE_RETENTION_MS - 1
    mkdirSync(testState.dir, { recursive: true })
    writeFileSync(
      dataFile(),
      JSON.stringify({
        intake: {
          candidates: [
            storedCandidate('expired', { state: 'registered', updatedAt: expiredAt }),
            storedCandidate('open', { updatedAt: expiredAt })
          ],
          rounds: Array.from({ length: 55 }, (_, index) => storedRound(index)),
          dismissedRefs: Array.from({ length: 2001 }, (_, index) => `ref-${index}`)
        }
      }),
      'utf-8'
    )

    const store = await createStore()
    const intake = store.getIntakeState()
    expect(intake.candidates.map((c) => c.id)).toEqual(['open'])
    expect(intake.rounds).toHaveLength(50)
    expect(intake.dismissedRefs).toHaveLength(2000)

    store.flush()
    expect(readPersistedIntake().rounds).toHaveLength(50)
  })
})
