import { describe, expect, it, vi } from 'vitest'
import type { ClaudeSessionFile, ClaudeSessionLinkSource } from '../shared/claude-session-link'
import { resolveCallerIdentity } from './caller-identity'
import {
  inspectCallerEnvTrust,
  type CallerAncestorProcess,
  type CallerProcessProbe,
  type ClaudeSessionRecord
} from './caller-process-ancestry'
import type { RuntimeClient } from './runtime-client'

// 2026-11-17 07:13: the assistant's session (screen pid 45460) moved into the daemon
// the openapi PM had started, so pid 63296 carries the openapi PM's env.
const VAULT = '/vault'
const OPENAPI_ENV = {
  ORCA_TERMINAL_HANDLE: 'term_24f692e6',
  ORCA_PANE_KEY: '0a896b7b-0000-4000-8000-000000000001:2a8c405e-0000-4000-8000-000000000002',
  ORCA_TAB_ID: '0a896b7b-0000-4000-8000-000000000001',
  ORCA_WORKTREE_ID: 'folder:2731b047',
  ORCA_WORKSPACE_ID: 'folder:2731b047',
  ORCA_PROJECT_GROUP_ID: 'group-openapi'
}
const ASSISTANT_ENV = {
  ORCA_TERMINAL_HANDLE: 'term_629d1cb7',
  ORCA_PANE_KEY: '62c25e40-1392-4e86-96e9-d9bb955bc4f3:b312c5cd-b3dc-42e2-be52-d9500920a6f6',
  ORCA_TAB_ID: '62c25e40-1392-4e86-96e9-d9bb955bc4f3',
  ORCA_WORKTREE_ID: 'folder:f5785172',
  ORCA_WORKSPACE_ID: 'folder:f5785172',
  ORCA_PROJECT_GROUP_ID: 'group-assistant'
}

// A teammate's Bash runs inside the leader process, which the daemon started from the
// versioned binary rather than as `claude bg-spare`.
const TEAMMATE_CHAIN: CallerAncestorProcess[] = [
  { pid: 91000, ppid: 63296, args: '/bin/zsh -c source /tmp/snapshot.sh && orca terminal whoami' },
  {
    pid: 63296,
    ppid: 63248,
    args: '/Users/me/.local/share/claude/versions/2.1.326 --session-id 0a0b0c0d-3e13-486d-b08f-1b63887ce0e4 --fork-session --resume /x'
  },
  {
    pid: 63248,
    ppid: 60994,
    args: '/Users/me/.local/share/claude/ClaudeCode.app/Contents/MacOS/claude --bg-pty-host /tmp/cc-daemon-501/c55c393d/pty/0a0b0c0d.sock 113 131 -- /x'
  },
  { pid: 60994, ppid: 12200, args: '/Users/me/.local/bin/claude daemon run --origin transient' },
  { pid: 12200, ppid: 99128, args: 'claude --dangerously-skip-permissions' }
]

const HOSTED_SESSION: ClaudeSessionRecord = {
  pid: 63296,
  sessionId: '0a0b0c0d-3e13-486d-b08f-1b63887ce0e4',
  cwd: VAULT
}

const SESSION_FILES: ClaudeSessionFile[] = [
  {
    pid: 45460,
    sessionId: '5328cc9a-2021-4c0e-9e1f-a962794ce2b9',
    kind: 'interactive',
    jobId: null,
    parkedJobId: '0a0b0c0d',
    procStart: null
  },
  {
    pid: 63296,
    sessionId: HOSTED_SESSION.sessionId,
    kind: 'bg',
    jobId: '0a0b0c0d',
    parkedJobId: null,
    procStart: null
  }
]

function linkSource(
  files: ClaudeSessionFile[],
  options: { alive?: boolean } = {}
): ClaudeSessionLinkSource {
  return {
    listSessionFiles: async () => files,
    readContinuedIn: async () => null,
    isProcessAlive: async () => options.alive ?? true,
    readProcessOrcaEnv: async (pid) => (pid === 45460 ? ASSISTANT_ENV : null)
  }
}

function probe(sessionLinkSource?: ClaudeSessionLinkSource): CallerProcessProbe {
  return {
    listAncestors: () => TEAMMATE_CHAIN,
    readClaudeSession: (pid) => (pid === 63296 ? HOSTED_SESSION : null),
    sessionLinkSource
  }
}

/** The vault folder is the assistant's; two agents run there, so the cwd path cannot pick one. */
function fakeClient() {
  const call = vi.fn(async (method: string, params?: Record<string, unknown>) => {
    switch (method) {
      case 'folderWorkspace.list':
        return {
          result: {
            folderWorkspaces: [
              { id: 'f5785172', folderPath: VAULT, projectGroupId: 'group-assistant' },
              { id: '2731b047', folderPath: `${VAULT}/openapi`, projectGroupId: 'group-openapi' }
            ]
          }
        }
      case 'worktree.list':
        return { result: { worktrees: [] } }
      case 'terminal.list':
        return {
          result: {
            terminals: [
              { handle: 'term_629d1cb7', worktreeId: 'folder:f5785172' },
              { handle: 'term_other', worktreeId: 'folder:f5785172' }
            ]
          }
        }
      case 'terminal.isRunningAgent':
        return { result: { isRunningAgent: Boolean(params?.terminal) } }
      default:
        throw new Error(`unexpected ${method}`)
    }
  })
  return { call, isRemote: false } as unknown as RuntimeClient & { call: typeof call }
}

describe('resolveCallerIdentity through the Claude session link', () => {
  it('recognizes the versioned-binary daemon session and reads its session file', () => {
    expect(
      inspectCallerEnvTrust({
        ...probe(),
        readClaudeSession: (pid) => (pid === 63296 ? HOSTED_SESSION : null)
      })
    ).toMatchObject({ trusted: false, claudeSession: HOSTED_SESSION })
  })

  it('resolves the 07:13 assistant session to the assistant tab, not the openapi PM', async () => {
    const client = fakeClient()
    const identity = await resolveCallerIdentity(client, {
      env: OPENAPI_ENV,
      probe: probe(linkSource(SESSION_FILES))
    })
    expect(identity).toEqual({
      source: 'claude-session-link',
      terminalHandle: 'term_629d1cb7',
      paneKey: ASSISTANT_ENV.ORCA_PANE_KEY,
      tabId: ASSISTANT_ENV.ORCA_TAB_ID,
      worktreeId: 'folder:f5785172',
      workspaceId: 'folder:f5785172',
      projectGroupId: 'group-assistant',
      claudeSession: HOSTED_SESSION,
      sessionLink: {
        hostedPid: 63296,
        sessionId: HOSTED_SESSION.sessionId,
        jobId: '0a0b0c0d',
        handoffPid: 45460
      },
      rejectedEnv: { terminalHandle: 'term_24f692e6', paneKey: OPENAPI_ENV.ORCA_PANE_KEY }
    })
    // Why: the link needs no runtime round trip, so it also works when the folder has two agents.
    expect(client.call).not.toHaveBeenCalled()
  })

  it('falls back to the cwd estimate once the handing-off claude has exited', async () => {
    await expect(
      resolveCallerIdentity(fakeClient(), {
        env: OPENAPI_ENV,
        probe: probe(linkSource(SESSION_FILES, { alive: false })),
        explicitFlagHint: '--from <terminal-handle>'
      })
    ).rejects.toThrow(/2 terminals run an agent in folder:f5785172/)
  })

  it('falls back quietly when the session files lack the link fields or are unreadable', async () => {
    const stripped = SESSION_FILES.map((file) => ({ ...file, jobId: null, parkedJobId: null }))
    await expect(
      resolveCallerIdentity(fakeClient(), {
        env: OPENAPI_ENV,
        probe: probe(linkSource(stripped))
      })
    ).rejects.toMatchObject({ code: 'untrusted_caller_identity' })
    const unreadable: ClaudeSessionLinkSource = {
      ...linkSource(SESSION_FILES),
      listSessionFiles: async () => {
        throw new Error('EACCES')
      }
    }
    await expect(
      resolveCallerIdentity(fakeClient(), { env: OPENAPI_ENV, probe: probe(unreadable) })
    ).rejects.toMatchObject({ code: 'untrusted_caller_identity' })
  })
})
