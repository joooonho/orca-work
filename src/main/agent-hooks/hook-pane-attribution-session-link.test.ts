import { describe, expect, it, vi } from 'vitest'
import {
  resolveClaudeSessionLink,
  type ClaudeSessionFile,
  type ClaudeSessionLink
} from '../../shared/claude-session-link'
import { makePaneKey } from '../../shared/stable-pane-id'
import {
  createHookPaneAttributionResolver,
  readHookBodySessionId,
  type HookAttributionWorkspace,
  type HookPaneAttributionDeps
} from './hook-pane-attribution'
import { AgentHookServer } from './server'

// 2026-11-17 07:13: the assistant (vault-root folder) moved its session into the daemon
// that the openapi PM had started, so every daemon session posts the openapi pane key.
const VAULT = '/vault'
const OPENAPI_FOLDER = `${VAULT}/ACME/9월 이슈/샘플 openapi 추가 제공`
const FOLDER_1234 = `${VAULT}/ACME/11월 이슈/PROJ-1234`
const TEAMMATE_CWD = `${VAULT}/Acme/Acme 3.0 이슈/26년 11월 이슈`

const ASSISTANT_PANE = makePaneKey('tab-assistant', '11111111-1111-4111-8111-111111111111')
const OPENAPI_PANE = makePaneKey('tab-openapi', '22222222-2222-4222-8222-222222222222')
const PM_1234_PANE = makePaneKey('tab-1234-pm', '33333333-3333-4333-8333-333333333333')
const PM_1234_SECOND = makePaneKey('tab-1234-b', '44444444-4444-4444-8444-444444444444')

const WORKSPACES: HookAttributionWorkspace[] = [
  { worktreeId: 'folder:assistant', path: VAULT },
  { worktreeId: 'folder:openapi', path: OPENAPI_FOLDER },
  { worktreeId: 'folder:1234', path: FOLDER_1234 }
]
const AGENT_PANES: Record<string, string[]> = {
  'folder:assistant': [ASSISTANT_PANE],
  'folder:openapi': [OPENAPI_PANE],
  'folder:1234': [PM_1234_PANE, PM_1234_SECOND]
}

const linkTo = (paneKey: string, worktreeId: string): ClaudeSessionLink => ({
  ok: true,
  identity: {
    terminalHandle: 'term_x',
    paneKey,
    tabId: paneKey.split(':')[0],
    worktreeId,
    workspaceId: worktreeId,
    projectGroupId: null
  },
  hostedPid: 63296,
  sessionId: 'hosted',
  jobId: 'job',
  handoffPid: 45460
})
const DAEMON_WITHOUT_LINK: ClaudeSessionLink = {
  ok: false,
  reason: 'no-handoff',
  daemonHosted: true
}
const INTERACTIVE: ClaudeSessionLink = {
  ok: false,
  reason: 'not-daemon-hosted',
  daemonHosted: false
}
const NO_EVIDENCE: ClaudeSessionLink = {
  ok: false,
  reason: 'missing-fields',
  daemonHosted: null
}

function resolverWith(
  links: Record<string, ClaudeSessionLink>,
  extra: Partial<HookPaneAttributionDeps> = {}
) {
  const resolveSessionLink = vi.fn(async (sessionId: string) => links[sessionId] ?? NO_EVIDENCE)
  const resolver = createHookPaneAttributionResolver({
    listLocalWorkspaces: async () => WORKSPACES,
    listAgentPaneKeys: async (worktreeId) => AGENT_PANES[worktreeId] ?? [],
    resolveSessionLink,
    ...extra
  })
  return { resolver, resolveSessionLink }
}

describe('hook attribution through the Claude session link', () => {
  it('sends the 07:13 assistant session from the openapi pane back to the assistant tab', async () => {
    const { resolver } = resolverWith({ assistant: linkTo(ASSISTANT_PANE, 'folder:assistant') })
    await expect(
      resolver({
        source: 'claude',
        paneKey: OPENAPI_PANE,
        worktreeId: 'folder:openapi',
        cwd: VAULT,
        sessionId: 'assistant'
      })
    ).resolves.toEqual({
      kind: 'reattribute',
      paneKey: ASSISTANT_PANE,
      worktreeId: 'folder:assistant',
      via: 'session-link'
    })
  })

  it('places teammate events (leader session id, teammate cwd) on the leader tab', async () => {
    const { resolver } = resolverWith({ assistant: linkTo(ASSISTANT_PANE, 'folder:assistant') })
    await expect(
      resolver({
        source: 'claude',
        paneKey: OPENAPI_PANE,
        worktreeId: 'folder:openapi',
        cwd: TEAMMATE_CWD,
        sessionId: 'assistant'
      })
    ).resolves.toMatchObject({ kind: 'reattribute', paneKey: ASSISTANT_PANE })
  })

  it('moves an unlinked daemon session out of the vault-root pane into the deepest folder', async () => {
    // 37 kept this: the openapi folder is inside the assistant's vault-root folder.
    const { resolver } = resolverWith({ openapi: DAEMON_WITHOUT_LINK })
    await expect(
      resolver({
        source: 'claude',
        paneKey: ASSISTANT_PANE,
        worktreeId: 'folder:assistant',
        cwd: `${OPENAPI_FOLDER}/notes`,
        sessionId: 'openapi'
      })
    ).resolves.toEqual({
      kind: 'reattribute',
      paneKey: OPENAPI_PANE,
      worktreeId: 'folder:openapi',
      via: 'cwd'
    })
  })

  it('picks the linked tab among two agents in one folder, and no tab without a link', async () => {
    const { resolver } = resolverWith({
      linked: linkTo(PM_1234_SECOND, 'folder:1234'),
      unlinked: DAEMON_WITHOUT_LINK
    })
    const base = {
      source: 'claude',
      paneKey: OPENAPI_PANE,
      worktreeId: 'folder:openapi',
      cwd: FOLDER_1234
    }
    await expect(resolver({ ...base, sessionId: 'linked' })).resolves.toMatchObject({
      kind: 'reattribute',
      paneKey: PM_1234_SECOND
    })
    await expect(resolver({ ...base, sessionId: 'unlinked' })).resolves.toMatchObject({
      kind: 'drop'
    })
  })

  it('keeps an interactive session that cd-ed into another Work folder', async () => {
    const { resolver } = resolverWith({ interactive: INTERACTIVE })
    await expect(
      resolver({
        source: 'claude',
        paneKey: ASSISTANT_PANE,
        worktreeId: 'folder:assistant',
        cwd: OPENAPI_FOLDER,
        sessionId: 'interactive'
      })
    ).resolves.toEqual({ kind: 'keep' })
  })

  it('falls back to the cwd estimate when session files lack fields or the reader throws', async () => {
    const throwing = createHookPaneAttributionResolver({
      listLocalWorkspaces: async () => WORKSPACES,
      listAgentPaneKeys: async (worktreeId) => AGENT_PANES[worktreeId] ?? [],
      resolveSessionLink: async () => {
        throw new Error('EACCES')
      }
    })
    const args = {
      source: 'claude',
      paneKey: OPENAPI_PANE,
      worktreeId: 'folder:openapi',
      cwd: VAULT,
      sessionId: 'broken'
    }
    const expected = { kind: 'reattribute', paneKey: ASSISTANT_PANE, via: 'cwd' }
    await expect(throwing(args)).resolves.toMatchObject(expected)
    await expect(resolverWith({}).resolver(args)).resolves.toMatchObject(expected)
  })

  it('leaves other agents alone and refuses a linked pane this Orca does not own', async () => {
    const { resolver, resolveSessionLink } = resolverWith(
      { foreign: linkTo(ASSISTANT_PANE, 'folder:assistant') },
      { isKnownPaneKey: async () => false }
    )
    await expect(
      resolver({
        source: 'codex',
        paneKey: OPENAPI_PANE,
        worktreeId: 'folder:openapi',
        cwd: FOLDER_1234,
        sessionId: 'foreign'
      })
    ).resolves.toEqual({ kind: 'keep' })
    expect(resolveSessionLink).not.toHaveBeenCalled()
    await expect(
      resolver({
        source: 'claude',
        paneKey: OPENAPI_PANE,
        worktreeId: 'folder:openapi',
        cwd: VAULT,
        sessionId: 'foreign'
      })
    ).resolves.toMatchObject({ kind: 'drop' })
  })

  it('resolves each session link once per burst of hooks', async () => {
    let clock = 0
    const resolveSessionLink = vi.fn(async () => linkTo(ASSISTANT_PANE, 'folder:assistant'))
    const resolver = createHookPaneAttributionResolver(
      {
        listLocalWorkspaces: async () => WORKSPACES,
        listAgentPaneKeys: async () => [],
        resolveSessionLink
      },
      () => clock
    )
    const args = { paneKey: OPENAPI_PANE, worktreeId: 'folder:openapi', cwd: VAULT, sessionId: 's' }
    await resolver(args)
    await resolver(args)
    clock = 6_000
    await resolver(args)
    expect(resolveSessionLink).toHaveBeenCalledTimes(2)
  })

  it('reads session_id from the hook payload', () => {
    expect(readHookBodySessionId({ payload: JSON.stringify({ session_id: 'abc' }) })).toBe('abc')
    expect(readHookBodySessionId({ payload: {} })).toBeNull()
  })
})

describe('AgentHookServer with the real link resolver (teammate events)', () => {
  const files: ClaudeSessionFile[] = [
    {
      pid: 45460,
      sessionId: '5328cc9a',
      kind: 'interactive',
      jobId: null,
      parkedJobId: '0a0b0c0d',
      procStart: null
    },
    {
      pid: 63296,
      sessionId: '0a0b0c0d-3e13',
      kind: 'bg',
      jobId: '0a0b0c0d',
      parkedJobId: null,
      procStart: null
    }
  ]
  const source = {
    listSessionFiles: async () => files,
    readContinuedIn: async () => null,
    isProcessAlive: async () => true,
    readProcessOrcaEnv: async (pid: number) =>
      pid === 45460 ? { ORCA_PANE_KEY: ASSISTANT_PANE, ORCA_WORKTREE_ID: 'folder:assistant' } : null
  }

  it('shows the teammate prompt on the assistant tab, not the openapi tab', async () => {
    const server = new AgentHookServer()
    server.setPaneAttributionResolver(
      createHookPaneAttributionResolver({
        listLocalWorkspaces: async () => WORKSPACES,
        listAgentPaneKeys: async (worktreeId) => AGENT_PANES[worktreeId] ?? [],
        resolveSessionLink: (sessionId) => resolveClaudeSessionLink(source, { sessionId })
      })
    )
    await server.start({ env: 'production' })
    try {
      const env = server.buildPtyEnv()
      const response = await fetch(`http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}/hook/claude`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
        },
        body: JSON.stringify({
          paneKey: OPENAPI_PANE,
          tabId: 'tab-openapi',
          worktreeId: 'folder:openapi',
          env: 'production',
          version: '1',
          payload: {
            hook_event_name: 'UserPromptSubmit',
            prompt: '<teammate-message teammate_id="team-lead">샘플 1 릴리즈 일정 점검 재집계',
            session_id: '0a0b0c0d-3e13',
            cwd: TEAMMATE_CWD
          }
        })
      })
      expect(response.status).toBe(204)
      expect(server.getStatusSnapshot()).toEqual([
        expect.objectContaining({ paneKey: ASSISTANT_PANE, worktreeId: 'folder:assistant' })
      ])
    } finally {
      server.stop()
    }
  })
})
