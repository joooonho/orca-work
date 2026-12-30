import { describe, expect, it, vi } from 'vitest'
import { isRemoteWorkspace } from './create-startup-dead-agent-sweep'

vi.mock('../daemon/daemon-init', () => ({ listDaemonLivePtyIds: vi.fn() }))

type SweepStore = Parameters<typeof isRemoteWorkspace>[0]

const store = {
  getRepo: (id: string) =>
    ({
      local: { id },
      ssh: { id, connectionId: 'ssh-a' },
      runtime: { id, executionHostId: 'runtime:env-1' }
    })[id],
  getFolderWorkspace: (id: string) =>
    ({
      local: { id, projectGroupId: 'group-local' },
      ssh: { id, projectGroupId: 'group-local', connectionId: 'ssh-a' },
      'ssh-group': { id, projectGroupId: 'group-ssh' }
    })[id],
  getProjectGroups: () => [{ id: 'group-local' }, { id: 'group-ssh', connectionId: 'ssh-a' }]
} as unknown as SweepStore

describe('isRemoteWorkspace', () => {
  it.each([
    ['local::/work', false],
    ['worktree:local::/work', false],
    ['ssh::/work', true],
    ['worktree:ssh::/work', true],
    ['runtime::/work', true],
    ['folder:local', false],
    ['folder:ssh', true],
    ['folder:ssh-group', true]
  ])('%s -> %s', (workspaceId, expected) => {
    expect(isRemoteWorkspace(store, workspaceId)).toBe(expected)
  })
})
