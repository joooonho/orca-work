// Why this file exists: a Work icon must survive RPC update → Store → flush → reload
// through the load-time normalizer → RPC list, and reach every hop through sanitizeRepoIcon.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { rmSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { ProjectGroup } from '../shared/types'
import { MAX_REPO_ICON_DATA_URL_LENGTH, type RepoIcon } from '../shared/repo-icon'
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

const UPLOAD: RepoIcon = {
  type: 'image',
  src: 'data:image/png;base64,iVBORw0KGgo=',
  source: 'upload',
  label: 'logo.png'
}

describe('Work icon write path', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-work-icon-test-'))
  })

  afterEach(() => {
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('keeps each icon kind through save, reload, other-field updates, and the list RPC', async () => {
    let store = await createStore()
    const group = store.createProjectGroup({ name: '아이콘', createdFrom: 'manual' })

    await rpcUpdate(store, group.id, { icon: { type: 'lucide', name: ' Rocket ' } })
    expect(findGroup(store, group.id)?.icon).toEqual({ type: 'lucide', name: 'Rocket' })

    await rpcUpdate(store, group.id, { icon: { type: 'emoji', emoji: '🚀' } })
    store = await restart(store)
    expect(findGroup(store, group.id)?.icon).toEqual({ type: 'emoji', emoji: '🚀' })

    await rpcUpdate(store, group.id, { icon: UPLOAD })
    await rpcUpdate(store, group.id, { name: '아이콘 유지', color: '#3b82f6' })
    store = await restart(store)
    expect(findGroup(store, group.id)).toMatchObject({ name: '아이콘 유지', icon: UPLOAD })
    expect((await rpcListedGroup(store, group.id)).icon).toEqual(UPLOAD)
  })

  it('clears the icon with null', async () => {
    let store = await createStore()
    const group = store.createProjectGroup({ name: '정리', createdFrom: 'manual' })
    await rpcUpdate(store, group.id, { icon: { type: 'emoji', emoji: '📁' } })
    await rpcUpdate(store, group.id, { icon: null })

    store = await restart(store)
    expect(findGroup(store, group.id)).not.toHaveProperty('icon')
    expect(await rpcListedGroup(store, group.id)).not.toHaveProperty('icon')
  })

  it('ignores icons sanitizeRepoIcon rejects and keeps the stored one', async () => {
    const store = await createStore()
    const group = store.createProjectGroup({ name: '검증', createdFrom: 'manual' })
    await rpcUpdate(store, group.id, { icon: { type: 'lucide', name: 'Folder' } })

    const rejected: unknown[] = [
      { type: 'lucide', name: 'not a name' },
      { type: 'image', src: 'http://example.com/a.png', source: 'favicon' },
      {
        type: 'image',
        src: `data:image/png;base64,${'A'.repeat(MAX_REPO_ICON_DATA_URL_LENGTH)}`,
        source: 'upload'
      },
      'Folder'
    ]
    for (const icon of rejected) {
      await rpcUpdate(store, group.id, { icon })
    }
    store.updateProjectGroup(group.id, { icon: { type: 'emoji', emoji: '' } })

    expect(findGroup(store, group.id)?.icon).toEqual({ type: 'lucide', name: 'Folder' })
  })

  it('normalizes icons already on disk when loading', async () => {
    const first = await createStore()
    const valid = first.createProjectGroup({ name: '유효', createdFrom: 'manual' })
    const invalid = first.createProjectGroup({ name: '무효', createdFrom: 'manual' })
    first.flush()

    const file = join(testState.dir, 'orca-data.json')
    const data = JSON.parse(readFileSync(file, 'utf-8')) as {
      projectGroups: (Omit<ProjectGroup, 'icon'> & { icon?: unknown })[]
    }
    data.projectGroups.find((entry) => entry.id === valid.id)!.icon = {
      type: 'lucide',
      name: 'Star',
      extra: 'dropped'
    }
    data.projectGroups.find((entry) => entry.id === invalid.id)!.icon = {
      type: 'image',
      src: 'javascript:alert(1)',
      source: 'upload'
    }
    writeFileSync(file, JSON.stringify(data))

    const reloaded = await createStore()
    expect(findGroup(reloaded, valid.id)?.icon).toEqual({ type: 'lucide', name: 'Star' })
    expect(findGroup(reloaded, invalid.id)).not.toHaveProperty('icon')
  })
})
