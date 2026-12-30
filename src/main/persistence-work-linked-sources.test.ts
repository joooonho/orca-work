// Why this file exists: `linkedSources` must survive every write path end to end
// (RPC update → Store → flush → reload through the load-time normalizer → RPC list).
// A field any hop forgets vanishes on restart with no type or lint error. The CLI
// half, from the `projectGroup.list` reply to printed output, is in
// src/cli/handlers/work-linked-sources-output.test.ts (separate tsconfig project).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { rmSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { ProjectGroup } from '../shared/types'
import type { WorkLinkedSource } from '../shared/work-linked-sources'
import { RpcDispatcher } from './runtime/rpc/dispatcher'
import type { OrcaRuntimeService } from './runtime/orca-runtime'
import { REPO_METHODS } from './runtime/rpc/methods/repo'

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

const DIRECT: WorkLinkedSource = {
  connectorId: 'portal-connector',
  source: 'messenger',
  kind: 'direct',
  ref: 'direct-2291',
  label: '김민수',
  fetchKey: 'buddy:1234',
  allowDirectSend: true,
  linkedAt: 1_760_000_000_000
}

const GROUP_ROOM: WorkLinkedSource = {
  connectorId: 'portal-connector',
  source: 'messenger',
  kind: 'group',
  ref: 'group-88123',
  label: '샘플 결제 포털 TF',
  fetchKey: 'room:5678',
  allowDirectSend: false,
  linkedAt: 1_760_000_000_500
}

/** The RPC boundary in front of the real Store; the runtime methods only forward. */
function rpcOver(store: TestStore): RpcDispatcher {
  const runtime = {
    getRuntimeId: () => 'test-runtime',
    listProjectGroups: () => store.getProjectGroups(),
    updateProjectGroup: async (
      groupId: string,
      updates: Parameters<TestStore['updateProjectGroup']>[1]
    ) => store.updateProjectGroup(groupId, updates)
  } as unknown as OrcaRuntimeService
  return new RpcDispatcher({ runtime, methods: REPO_METHODS })
}

async function rpcUpdate(store: TestStore, groupId: string, updates: unknown): Promise<void> {
  const response = await rpcOver(store).dispatch({
    id: 'req-1',
    authToken: 'tok',
    method: 'projectGroup.update',
    params: { groupId, updates }
  })
  expect(response).not.toHaveProperty('error')
}

/** What `orca work show` / `work context` receive over the socket. */
async function rpcListedGroup(store: TestStore, groupId: string): Promise<ProjectGroup> {
  const response = await rpcOver(store).dispatch({
    id: 'req-1',
    authToken: 'tok',
    method: 'projectGroup.list'
  })
  const wire = JSON.parse(JSON.stringify(response)) as { result: { groups: ProjectGroup[] } }
  return wire.result.groups.find((group) => group.id === groupId)!
}

function findGroup(store: TestStore, groupId: string): ProjectGroup | undefined {
  return store.getProjectGroups().find((group) => group.id === groupId)
}

describe('Work linked sources write path', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-linked-sources-test-'))
  })

  afterEach(() => {
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('keeps linked sources through save, reload, other-field updates, and the list RPC', async () => {
    let store = await createStore()
    const group = store.createProjectGroup({ name: '샘플 결제 포털', createdFrom: 'manual' })
    const { allowDirectSend: _omitted, ...groupRoomWithoutFlag } = GROUP_ROOM
    await rpcUpdate(store, group.id, { linkedSources: [DIRECT, groupRoomWithoutFlag] })
    // Why (23 S2): only the screen turns direct sending on; a room the RPC links starts with it off.
    expect(findGroup(store, group.id)?.linkedSources).toEqual([
      { ...DIRECT, allowDirectSend: false },
      GROUP_ROOM
    ])
    // The screen's IPC writes the Store directly; a later RPC rewrite keeps what it set.
    store.updateProjectGroup(group.id, { linkedSources: [DIRECT, GROUP_ROOM] })
    await rpcUpdate(store, group.id, {
      linkedSources: [{ ...DIRECT, allowDirectSend: false }, groupRoomWithoutFlag]
    })

    store = await restart(store)
    expect(findGroup(store, group.id)?.linkedSources).toEqual([DIRECT, GROUP_ROOM])

    // Each of these is a separate save the edit pane, status menu, or intake marker sends.
    await rpcUpdate(store, group.id, { name: '샘플 결제 포털 인증서' })
    await rpcUpdate(store, group.id, { status: 'on-hold' })
    await rpcUpdate(store, group.id, { referenceFolderPaths: ['/vault/공통'] })
    await rpcUpdate(store, group.id, { startDate: '2026-10-01', dueDate: '2026-10-31' })
    await rpcUpdate(store, group.id, { color: '#3b82f6' })
    await rpcUpdate(store, group.id, { isCollapsed: true, tabOrder: 4, intakeSeenAt: 9 })
    const folder = store.createFolderWorkspace({
      projectGroupId: group.id,
      folderPath: '/vault/샘플 포털'
    })
    store.updateFolderWorkspace(folder.id, { folderPath: '/vault/샘플 포털-인증서' })

    store = await restart(store)
    expect(findGroup(store, group.id)).toMatchObject({
      name: '샘플 결제 포털 인증서',
      status: 'on-hold',
      linkedSources: [DIRECT, GROUP_ROOM]
    })

    expect((await rpcListedGroup(store, group.id)).linkedSources).toEqual([DIRECT, GROUP_ROOM])
  })

  it('clears the field with an empty list', async () => {
    let store = await createStore()
    const group = store.createProjectGroup({ name: '정리', createdFrom: 'manual' })
    await rpcUpdate(store, group.id, { linkedSources: [DIRECT] })
    await rpcUpdate(store, group.id, { linkedSources: [] })

    store = await restart(store)
    expect(findGroup(store, group.id)).not.toHaveProperty('linkedSources')
    expect(await rpcListedGroup(store, group.id)).not.toHaveProperty('linkedSources')
  })

  it('normalizes rows already on disk when loading', async () => {
    const first = await createStore()
    const group = first.createProjectGroup({ name: '디스크', createdFrom: 'manual' })
    first.flush()

    const file = join(testState.dir, 'orca-data.json')
    const data = JSON.parse(readFileSync(file, 'utf-8')) as { projectGroups: ProjectGroup[] }
    data.projectGroups.find((entry) => entry.id === group.id)!.linkedSources = [
      { ...DIRECT, extra: 'dropped' },
      { ...DIRECT, label: '중복' },
      { ...GROUP_ROOM, ref: '--help' },
      { ...GROUP_ROOM, fetchKey: undefined }
    ] as unknown as WorkLinkedSource[]
    writeFileSync(file, JSON.stringify(data))

    const reloaded = await createStore()
    expect(findGroup(reloaded, group.id)?.linkedSources).toEqual([DIRECT])
  })

  it('stores linked sources a main-process caller passes at creation', async () => {
    const store = await createStore()
    const group = store.createProjectGroup({
      name: '수락',
      createdFrom: 'manual',
      linkedSources: [DIRECT, DIRECT]
    })

    const reloaded = await restart(store)
    expect(findGroup(reloaded, group.id)?.linkedSources).toEqual([DIRECT])
  })
})
