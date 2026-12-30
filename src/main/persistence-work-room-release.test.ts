// Why this file exists: E2 forgets a room's cache when a Work completes, unlinks
// the room, or is deleted. The desktop IPC handler calls the Store directly and
// the runtime (CLI, remote) goes through `projectGroup.update`, so the Store is
// the one place both paths share; these tests drive the real Store both ways.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { rmSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { WorkLinkedSource } from '../shared/work-linked-sources'
import { RpcDispatcher } from './runtime/rpc/dispatcher'
import type { OrcaRuntimeService } from './runtime/orca-runtime'
import { REPO_METHODS } from './runtime/rpc/methods/repo'
import type { WorkRoomAttachmentRelease } from './work-rooms/work-room-attachments'
import type { WorkRoomCacheKey } from './work-rooms/work-room-cache-release'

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

type TestStore = Awaited<ReturnType<typeof createStore>>

function room(ref: string, fetchKey: string): WorkLinkedSource {
  return {
    connectorId: 'portal-connector',
    source: 'messenger',
    kind: ref.startsWith('group-') ? 'group' : 'direct',
    ref,
    label: ref,
    fetchKey,
    allowDirectSend: false,
    linkedAt: 1
  }
}

const DIRECT = room('direct-2291', 'buddy:1234')
const GROUP = room('group-88123', 'room:5678')
const key = (fetchKey: string): WorkRoomCacheKey => ({ connectorId: 'portal-connector', fetchKey })

function recordReleases(store: TestStore): WorkRoomCacheKey[][] {
  const released: WorkRoomCacheKey[][] = []
  store.onWorkRoomsReleased((rooms) => released.push(rooms))
  return released
}

function recordAttachmentReleases(store: TestStore): WorkRoomAttachmentRelease[] {
  const released: WorkRoomAttachmentRelease[] = []
  store.onWorkRoomAttachmentsReleased((release) => released.push(release))
  return released
}

function work(store: TestStore, name: string, linkedSources: WorkLinkedSource[]) {
  const group = store.createProjectGroup({ name, createdFrom: 'manual' })
  store.updateProjectGroup(group.id, { linkedSources })
  return group
}

/** The runtime path: `orca work status --set completed` and remote clients land here. */
async function rpcUpdate(store: TestStore, groupId: string, updates: unknown): Promise<void> {
  const runtime = {
    getRuntimeId: () => 'test-runtime',
    updateProjectGroup: async (id: string, next: Parameters<TestStore['updateProjectGroup']>[1]) =>
      store.updateProjectGroup(id, next)
  } as unknown as OrcaRuntimeService
  const response = await new RpcDispatcher({ runtime, methods: REPO_METHODS }).dispatch({
    id: 'req-1',
    authToken: 'tok',
    method: 'projectGroup.update',
    params: { groupId, updates }
  })
  expect(response).not.toHaveProperty('error')
}

describe('Store releases room caches no unfinished Work links (E2)', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-work-room-release-test-'))
  })

  afterEach(() => {
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('releases every room when a Work completes, through the runtime path too', async () => {
    const store = await createStore()
    const group = work(store, '인증서', [DIRECT, GROUP])
    const released = recordReleases(store)

    await rpcUpdate(store, group.id, { status: 'completed' })

    expect(released).toEqual([[key('buddy:1234'), key('room:5678')]])
  })

  it('keeps a room another unfinished Work links, and releases it once that Work completes', async () => {
    const store = await createStore()
    const first = work(store, '인증서', [DIRECT, GROUP])
    const second = work(store, '배포', [{ ...GROUP, ref: 'group-88123', label: '다른 이름' }])
    const released = recordReleases(store)

    store.updateProjectGroup(first.id, { status: 'completed' })
    store.updateProjectGroup(second.id, { status: 'on-hold' })
    store.updateProjectGroup(second.id, { status: 'completed' })

    expect(released).toEqual([[key('buddy:1234')], [key('room:5678')]])
  })

  it('releases only the room an edit unlinks', async () => {
    const store = await createStore()
    const group = work(store, '인증서', [DIRECT, GROUP])
    const released = recordReleases(store)

    store.updateProjectGroup(group.id, { linkedSources: [GROUP] })
    store.updateProjectGroup(group.id, { name: '인증서 교체', status: 'on-hold' })

    expect(released).toEqual([[key('buddy:1234')]])
  })

  it('releases the rooms of a deleted Work that no other Work links', async () => {
    const store = await createStore()
    const doomed = work(store, '인증서', [DIRECT, GROUP])
    work(store, '배포', [DIRECT])
    const released = recordReleases(store)

    expect(store.deleteProjectGroup(doomed.id)).toBe(true)

    expect(released).toEqual([[key('room:5678')]])
  })

  it('releases nothing when a completed Work is reopened', async () => {
    const store = await createStore()
    const group = work(store, '인증서', [DIRECT])
    store.updateProjectGroup(group.id, { status: 'completed' })
    const released = recordReleases(store)

    store.updateProjectGroup(group.id, { status: 'in-progress' })

    expect(released).toEqual([])
  })

  it('still saves the update when a release listener throws', async () => {
    const store = await createStore()
    const group = work(store, '인증서', [DIRECT])
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    store.onWorkRoomsReleased(() => {
      throw new Error('connector exploded')
    })

    const updated = store.updateProjectGroup(group.id, { status: 'completed' })

    expect(updated?.status).toBe('completed')
    expect(store.getProjectGroups().find((entry) => entry.id === group.id)?.status).toBe(
      'completed'
    )
    expect(warn).toHaveBeenCalledWith(
      '[work-rooms] cache release listener failed:',
      expect.any(Error)
    )
    warn.mockRestore()
  })
})

describe("Store releases a Work's attachment folders (30 O3)", () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-work-room-attachment-release-test-'))
  })

  afterEach(() => {
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it("releases an unlinked room's folder of that Work even while another Work still links the room", async () => {
    const store = await createStore()
    const group = work(store, '인증서', [DIRECT, GROUP])
    work(store, '배포', [DIRECT])
    const caches = recordReleases(store)
    const attachments = recordAttachmentReleases(store)

    store.updateProjectGroup(group.id, { linkedSources: [GROUP] })
    store.updateProjectGroup(group.id, { name: '인증서 교체' })

    expect(caches).toEqual([])
    expect(attachments).toEqual([{ groupId: group.id, fetchKeys: ['buddy:1234'] }])
  })

  it('releases every room folder of a Work that completes, through the runtime path too', async () => {
    const store = await createStore()
    const group = work(store, '인증서', [DIRECT, GROUP])
    const attachments = recordAttachmentReleases(store)

    await rpcUpdate(store, group.id, { status: 'completed' })

    expect(attachments).toEqual([{ groupId: group.id, fetchKeys: ['buddy:1234', 'room:5678'] }])
  })

  it("releases a deleted Work's whole folder, rooms or not", async () => {
    const store = await createStore()
    const doomed = work(store, '인증서', [DIRECT])
    const empty = store.createProjectGroup({ name: '빈 일', createdFrom: 'manual' })
    const attachments = recordAttachmentReleases(store)

    store.deleteProjectGroup(doomed.id)
    store.deleteProjectGroup(empty.id)

    expect(attachments).toEqual([
      { groupId: doomed.id, fetchKeys: 'all' },
      { groupId: empty.id, fetchKeys: 'all' }
    ])
  })
})
