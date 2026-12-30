import { describe, expect, it, vi } from 'vitest'
import { readTrustedEnvCallerIdentity, resolveCallerIdentity } from './caller-identity'
import type { CallerProcessProbe, ClaudeSessionRecord } from './caller-process-ancestry'
import type { RuntimeClient } from './runtime-client'

const OPENAPI_ENV = {
  ORCA_TERMINAL_HANDLE: 'term_24f692e6',
  ORCA_PANE_KEY: '0a896b7b-0000-4000-8000-000000000001:2a8c405e-0000-4000-8000-000000000002',
  ORCA_TAB_ID: '0a896b7b-0000-4000-8000-000000000001',
  ORCA_WORKTREE_ID: 'folder:2731b047',
  ORCA_WORKSPACE_ID: 'folder:2731b047',
  ORCA_PROJECT_GROUP_ID: 'group-openapi'
}

const PM_1234_TAB = '3ce6809b-b4da-40b7-a8a1-a774ceba2de4'
const PM_1234_LEAF = '2793b1af-0fa8-4e60-b03d-e1f05fc63049'
const FOLDER_1234 = '/docs/Acme 3.0/[긴급수정] PROJ-1234'

const trustedProbe: CallerProcessProbe = {
  listAncestors: () => [{ pid: 2, ppid: 1, args: 'claude --dangerously-skip-permissions' }],
  readClaudeSession: () => null
}

function daemonProbe(session: ClaudeSessionRecord | null): CallerProcessProbe {
  return {
    listAncestors: () => [
      { pid: 86142, ppid: 86137, args: 'claude bg-spare --bg-spare /tmp/x.claim.sock' },
      { pid: 60994, ppid: 12200, args: '/u/.local/bin/claude daemon run --origin transient' }
    ],
    readClaudeSession: (pid) => (pid === 86142 ? session : null)
  }
}

const session1234: ClaudeSessionRecord = {
  pid: 86142,
  sessionId: '9486dc77',
  cwd: FOLDER_1234
}

type FakeTerminal = { handle: string; worktreeId: string; agent: boolean; sleeping?: boolean }

function fakeClient(terminals: FakeTerminal[], options: { isRemote?: boolean } = {}) {
  const call = vi.fn(async (method: string, params?: Record<string, unknown>) => {
    switch (method) {
      case 'folderWorkspace.list':
        return {
          result: {
            folderWorkspaces: [
              { id: '19d369e5', folderPath: FOLDER_1234, projectGroupId: 'group-1234' },
              { id: '2731b047', folderPath: '/docs/openapi', projectGroupId: 'group-openapi' }
            ]
          }
        }
      case 'worktree.list':
        // The document folders sit inside this git checkout; the folder must win.
        return { result: { worktrees: [{ id: 'repo::/docs', path: '/docs' }] } }
      case 'terminal.list':
        return {
          result: {
            terminals: terminals.map((t) => ({
              handle: t.handle,
              worktreeId: t.worktreeId,
              sleeping: t.sleeping
            }))
          }
        }
      case 'terminal.isRunningAgent':
        return {
          result: {
            isRunningAgent: terminals.find((t) => t.handle === params?.terminal)?.agent ?? false
          }
        }
      case 'terminal.show':
        return {
          result: {
            terminal: { handle: params?.terminal, tabId: PM_1234_TAB, leafId: PM_1234_LEAF }
          }
        }
      default:
        throw new Error(`unexpected ${method}`)
    }
  })
  return { call, isRemote: options.isRemote ?? false } as unknown as RuntimeClient & {
    call: typeof call
  }
}

describe('resolveCallerIdentity', () => {
  it('uses the env identity verbatim when no daemon is an ancestor', async () => {
    const client = fakeClient([])
    const identity = await resolveCallerIdentity(client, { env: OPENAPI_ENV, probe: trustedProbe })
    expect(identity).toMatchObject({
      source: 'env',
      terminalHandle: 'term_24f692e6',
      projectGroupId: 'group-openapi'
    })
    expect(client.call).not.toHaveBeenCalled()
  })

  it('skips the process scan when the env carries no identity', async () => {
    const listAncestors = vi.fn(() => [])
    const identity = await resolveCallerIdentity(fakeClient([]), {
      env: {},
      probe: { listAncestors, readClaudeSession: () => null }
    })
    expect(identity.terminalHandle).toBeNull()
    expect(listAncestors).not.toHaveBeenCalled()
  })

  it('re-derives the 1234 PM from the session cwd when env names the openapi PM', async () => {
    const client = fakeClient([
      { handle: 'term_30f91497', worktreeId: 'folder:19d369e5', agent: true },
      { handle: 'term_shell', worktreeId: 'folder:19d369e5', agent: false },
      { handle: 'term_24f692e6', worktreeId: 'folder:2731b047', agent: true }
    ])
    const identity = await resolveCallerIdentity(client, {
      env: OPENAPI_ENV,
      probe: daemonProbe(session1234)
    })
    expect(identity).toEqual({
      source: 'claude-session',
      terminalHandle: 'term_30f91497',
      paneKey: `${PM_1234_TAB}:${PM_1234_LEAF}`,
      tabId: PM_1234_TAB,
      worktreeId: 'folder:19d369e5',
      workspaceId: 'folder:19d369e5',
      projectGroupId: 'group-1234',
      claudeSession: session1234,
      sessionLink: null,
      rejectedEnv: { terminalHandle: 'term_24f692e6', paneKey: OPENAPI_ENV.ORCA_PANE_KEY }
    })
  })

  it('ignores sleeping terminals as candidates', async () => {
    const client = fakeClient([
      { handle: 'term_30f91497', worktreeId: 'folder:19d369e5', agent: true },
      { handle: 'term_old', worktreeId: 'folder:19d369e5', agent: true, sleeping: true }
    ])
    const identity = await resolveCallerIdentity(client, {
      env: OPENAPI_ENV,
      probe: daemonProbe(session1234)
    })
    expect(identity.terminalHandle).toBe('term_30f91497')
  })

  it('fails with untrusted_caller_identity when no agent terminal is in the session folder', async () => {
    const client = fakeClient([
      { handle: 'term_shell', worktreeId: 'folder:19d369e5', agent: false }
    ])
    await expect(
      resolveCallerIdentity(client, { env: OPENAPI_ENV, probe: daemonProbe(session1234) })
    ).rejects.toMatchObject({ code: 'untrusted_caller_identity' })
  })

  it('fails rather than guess when two agent terminals share the session folder', async () => {
    const client = fakeClient([
      { handle: 'term_a', worktreeId: 'folder:19d369e5', agent: true },
      { handle: 'term_b', worktreeId: 'folder:19d369e5', agent: true }
    ])
    const failure = resolveCallerIdentity(client, {
      env: OPENAPI_ENV,
      probe: daemonProbe(session1234),
      explicitFlagHint: '--from <terminal-handle>'
    })
    await expect(failure).rejects.toMatchObject({ code: 'untrusted_caller_identity' })
    await expect(failure).rejects.toThrow(/term_a, term_b.*--from <terminal-handle>/s)
  })

  it('fails when the session left no session file', async () => {
    await expect(
      resolveCallerIdentity(fakeClient([]), { env: OPENAPI_ENV, probe: daemonProbe(null) })
    ).rejects.toMatchObject({ code: 'untrusted_caller_identity' })
  })

  it('fails when the session cwd is outside every Orca workspace', async () => {
    const client = fakeClient([])
    await expect(
      resolveCallerIdentity(client, {
        env: OPENAPI_ENV,
        probe: daemonProbe({ ...session1234, cwd: '/elsewhere' })
      })
    ).rejects.toMatchObject({ code: 'untrusted_caller_identity' })
  })

  it('fails against a remote runtime, whose paths the local session cwd cannot match', async () => {
    await expect(
      resolveCallerIdentity(fakeClient([], { isRemote: true }), {
        env: OPENAPI_ENV,
        probe: daemonProbe(session1234)
      })
    ).rejects.toMatchObject({ code: 'untrusted_caller_identity' })
  })
})

describe('readTrustedEnvCallerIdentity', () => {
  it('returns env as-is when trusted and drops it under the daemon', () => {
    expect(
      readTrustedEnvCallerIdentity({ env: OPENAPI_ENV, probe: trustedProbe }).terminalHandle
    ).toBe('term_24f692e6')
    const dropped = readTrustedEnvCallerIdentity({
      env: OPENAPI_ENV,
      probe: daemonProbe(session1234)
    })
    expect(dropped.terminalHandle).toBeNull()
    expect(dropped.worktreeId).toBeNull()
    expect(dropped.rejectedEnv?.terminalHandle).toBe('term_24f692e6')
  })
})
