// Why this file exists: `orca work room-link` must add one room to the list the
// Store holds when it saves, so a room the screen links meanwhile survives, and
// `room-unlink` must clear the cache through the same Store hook (E2) the screen uses.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { rmSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { IntakeSourceView } from '../shared/intake-hub-types'
import type { WorkLinkedSource } from '../shared/work-linked-sources'
import { connectWorkRoomCacheRelease } from './work-rooms/work-room-cache-release'
import { WorkRoomLinker } from './work-rooms/work-room-links'
import { WorkRoomService } from './work-rooms/work-room-service'
import {
  coverage,
  createFakeRoomConnector,
  createGate,
  linkedRoom,
  syncReport
} from './work-rooms/work-room-test-doubles'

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

const FAKE_CONNECTOR = fileURLToPath(
  new URL('./intake/__fixtures__/fake-portal-connector.mjs', import.meta.url)
)

const PORTAL_TF: IntakeSourceView = {
  ref: 'group-88123',
  label: '샘플 결제 포털 TF',
  kind: 'group',
  source: 'messenger',
  hasNew: false,
  fetchKey: 'room:5678',
  latest: null,
  counts: { pending: 0, registered: 0, excluded: 0 }
}

// Why (43): past the connector's recent rooms, so only `sources --all` lists it.
const OLD_ROOM: IntakeSourceView = {
  ...PORTAL_TF,
  ref: 'group-901',
  label: '작년 프로젝트방',
  fetchKey: 'room:901'
}

async function setup(linked: WorkLinkedSource[]) {
  vi.resetModules()
  const { Store, initDataPath } = await import('./persistence')
  initDataPath()
  const store = new Store()
  store.updateIntakeSettings({ connectorPath: FAKE_CONNECTOR })
  const group = store.createProjectGroup({ name: '인증서', createdFrom: 'manual' })
  store.updateProjectGroup(group.id, { linkedSources: linked })
  const connector = createFakeRoomConnector()
  const rooms = new WorkRoomService({ store, runConnector: connector.runner, log: () => {} })
  connectWorkRoomCacheRelease(store, rooms)
  const gate = createGate()
  const allSources = vi.fn(async () => ({
    ok: true as const,
    sources: [PORTAL_TF, OLD_ROOM],
    errors: [],
    complete: true
  }))
  const linker = new WorkRoomLinker({
    store,
    intake: {
      sources: () => gate.promise.then(() => ({ ok: true, sources: [PORTAL_TF], errors: [] })),
      allSources
    },
    // Why: the runtime's `projectGroup.update` path, which writes the Store before it awaits anything.
    ops: {
      setWorkLinkedSources: async (groupId, linkedSources) =>
        store.updateProjectGroup(groupId, { linkedSources })
    },
    rooms
  })
  const refs = () =>
    store
      .getProjectGroups()
      .find((entry) => entry.id === group.id)
      ?.linkedSources?.map((source) => source.ref)
  return { store, group, connector, linker, gate, refs, rooms, allSources }
}

describe('room-link and room-unlink against the real Store', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-work-room-link-test-'))
  })

  afterEach(() => {
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('keeps a room the screen saved while the connector listed rooms, then loads the new room', async () => {
    const { store, group, connector, linker, gate, refs } = await setup([])
    connector.script('room-sync', { stdout: syncReport('room:5678') })
    const screenRoom = linkedRoom('direct-2291', 'buddy:1234')

    const started = linker.link({ groupId: group.id, query: '샘플 결제 포털 TF' })
    // The desktop IPC path: the edit form or the hub button saves the whole list.
    store.updateProjectGroup(group.id, { linkedSources: [screenRoom] })
    gate.release()
    await vi.waitFor(() => {
      const status = started.ok ? linker.linkStatus(started.job.id) : started
      expect(status).toMatchObject({ ok: true, job: { state: 'done' } })
    })

    expect(refs()).toEqual(['direct-2291', 'group-88123'])
    await vi.waitFor(() =>
      expect(connector.commands()).toEqual(['room-sync --key room:5678 --days 14 --json'])
    )
  })

  it('links a room past the recent list, then syncs, lists, searches and reads it by its key alone', async () => {
    const { group, connector, linker, gate, refs, rooms, allSources } = await setup([])
    connector.script('room-sync', { stdout: syncReport('room:901') })
    connector.script('room-search', {
      stdout: {
        query: '인증서',
        hits: [],
        matched: 0,
        truncated: false,
        coverage: { 'room:901': coverage(10) }
      }
    })
    connector.script('room-read', {
      stdout: {
        key: 'room:901',
        coverage: coverage(10),
        messages: [],
        truncated: false,
        nextBefore: null
      }
    })
    gate.release()

    const started = linker.link({ groupId: group.id, query: '작년 프로젝트' })
    await vi.waitFor(() => {
      const status = started.ok ? linker.linkStatus(started.job.id) : started
      expect(status).toMatchObject({ ok: true, job: { state: 'done' } })
    })

    expect(allSources).toHaveBeenCalledTimes(1)
    expect(refs()).toEqual(['group-901'])
    await vi.waitFor(() =>
      expect(connector.commands()).toEqual(['room-sync --key room:901 --days 14 --json'])
    )
    expect(rooms.rooms(group.id)).toMatchObject({
      ok: true,
      rooms: [{ ref: 'group-901', label: '작년 프로젝트방', kind: 'group' }]
    })
    expect(await rooms.search({ groupId: group.id, query: '인증서' })).toMatchObject({ ok: true })
    expect(
      await rooms.read({ groupId: group.id, room: 'group-901', mode: { before: '10' } })
    ).toMatchObject({ ok: true })
    // Why: after the link nothing reads the room list; every call goes by the stored fetchKey.
    expect(connector.commands().every((line) => line.includes('room:901'))).toBe(true)
  })

  it('clears an unlinked room cache through the Store hook, unless another open Work links it', async () => {
    const direct = linkedRoom('direct-2291', 'buddy:1234')
    const group = linkedRoom('group-88123', 'room:5678')
    const { store, connector, linker, refs, group: work } = await setup([direct, group])
    const other = store.createProjectGroup({ name: '배포', createdFrom: 'manual' })
    store.updateProjectGroup(other.id, { linkedSources: [group] })
    connector.script('room-forget', { stdout: { key: 'buddy:1234', removed: true } })

    expect(await linker.unlink({ groupId: work.id, room: 'direct-2291' })).toMatchObject({
      ok: true,
      cacheReleased: true
    })
    expect(await linker.unlink({ groupId: work.id, room: 'group-88123' })).toMatchObject({
      ok: true,
      cacheReleased: false
    })

    expect(refs()).toBeUndefined()
    await vi.waitFor(() =>
      expect(connector.commands()).toEqual(['room-forget --key buddy:1234 --json'])
    )
  })
})
