import { describe, expect, it, vi } from 'vitest'
import { makePaneKey } from '../../shared/stable-pane-id'
import {
  createHookPaneAttributionResolver,
  readHookBodyCwd,
  type HookAttributionWorkspace
} from './hook-pane-attribution'
import { AgentHookServer } from './server'

const OPENAPI_PANE = makePaneKey('tab-openapi', '11111111-1111-4111-8111-111111111111')
const PM_1234_PANE = makePaneKey('tab-1234', '22222222-2222-4222-8222-222222222222')
const FOLDER_1234 = '/docs/[긴급수정] PROJ-1234'
const FOLDER_OPENAPI = '/docs/openapi'

const WORKSPACES: HookAttributionWorkspace[] = [
  { worktreeId: 'repo::/docs', path: '/docs' },
  { worktreeId: 'folder:19d369e5', path: FOLDER_1234 },
  { worktreeId: 'folder:2731b047', path: FOLDER_OPENAPI }
]

function resolverWith(agentPanes: Record<string, string[]>) {
  const listLocalWorkspaces = vi.fn(async () => WORKSPACES)
  const resolver = createHookPaneAttributionResolver({
    listLocalWorkspaces,
    listAgentPaneKeys: async (worktreeId) => agentPanes[worktreeId] ?? []
  })
  return { resolver, listLocalWorkspaces }
}

describe('createHookPaneAttributionResolver', () => {
  it('re-attributes the openapi pane key to the only agent pane of the session folder', async () => {
    const { resolver } = resolverWith({ 'folder:19d369e5': [PM_1234_PANE] })
    await expect(
      resolver({ paneKey: OPENAPI_PANE, worktreeId: 'folder:2731b047', cwd: FOLDER_1234 })
    ).resolves.toEqual({
      kind: 'reattribute',
      paneKey: PM_1234_PANE,
      worktreeId: 'folder:19d369e5',
      via: 'cwd'
    })
  })

  it('keeps events whose cwd is inside the pane workspace', async () => {
    const { resolver } = resolverWith({})
    await expect(
      resolver({
        paneKey: OPENAPI_PANE,
        worktreeId: 'folder:2731b047',
        cwd: `${FOLDER_OPENAPI}/notes`
      })
    ).resolves.toEqual({ kind: 'keep' })
  })

  it('drops events whose cwd names zero or two candidate panes', async () => {
    const none = resolverWith({}).resolver
    await expect(
      none({ paneKey: OPENAPI_PANE, worktreeId: 'folder:2731b047', cwd: FOLDER_1234 })
    ).resolves.toMatchObject({ kind: 'drop' })
    const two = resolverWith({ 'folder:19d369e5': [PM_1234_PANE, OPENAPI_PANE] }).resolver
    await expect(
      two({ paneKey: OPENAPI_PANE, worktreeId: 'folder:2731b047', cwd: FOLDER_1234 })
    ).resolves.toMatchObject({ kind: 'drop' })
    await expect(
      none({ paneKey: OPENAPI_PANE, worktreeId: 'folder:2731b047', cwd: '/tmp/elsewhere' })
    ).resolves.toMatchObject({ kind: 'drop' })
  })

  it('keeps events from unknown workspaces and reuses the workspace list briefly', async () => {
    const { resolver, listLocalWorkspaces } = resolverWith({})
    await expect(
      resolver({ paneKey: OPENAPI_PANE, worktreeId: 'remote::/x', cwd: FOLDER_1234 })
    ).resolves.toEqual({ kind: 'keep' })
    await resolver({ paneKey: OPENAPI_PANE, worktreeId: null, cwd: FOLDER_1234 })
    await resolver({ paneKey: OPENAPI_PANE, worktreeId: 'folder:2731b047', cwd: FOLDER_OPENAPI })
    expect(listLocalWorkspaces).toHaveBeenCalledTimes(1)
  })

  it('reads cwd from a string or object payload', () => {
    expect(readHookBodyCwd({ payload: JSON.stringify({ cwd: '/a' }) })).toBe('/a')
    expect(readHookBodyCwd({ payload: { cwd: '/b' } })).toBe('/b')
    expect(readHookBodyCwd({ payload: '{' })).toBeNull()
    expect(readHookBodyCwd({ payload: {} })).toBeNull()
  })
})

describe('AgentHookServer hook attribution (2026-11-17)', () => {
  async function post(server: AgentHookServer, paneKey: string, payload: object): Promise<void> {
    const env = server.buildPtyEnv()
    const response = await fetch(`http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}/hook/claude`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
      },
      body: JSON.stringify({
        paneKey,
        tabId: paneKey.split(':')[0],
        worktreeId: 'folder:2731b047',
        env: 'production',
        version: '1',
        payload
      })
    })
    expect(response.status).toBe(204)
  }

  const promptFrom1234 = (sessionId: string) => ({
    hook_event_name: 'UserPromptSubmit',
    prompt: 'PR 16267 리뷰',
    session_id: sessionId,
    cwd: FOLDER_1234
  })

  it('moves a daemon session status from the openapi pane to the 1234 PM pane', async () => {
    const server = new AgentHookServer()
    server.setPaneAttributionResolver(resolverWith({ 'folder:19d369e5': [PM_1234_PANE] }).resolver)
    await server.start({ env: 'production' })
    try {
      await post(server, OPENAPI_PANE, promptFrom1234('ca11cb6c'))
      const snapshot = server.getStatusSnapshot()
      expect(snapshot).toEqual([
        expect.objectContaining({
          paneKey: PM_1234_PANE,
          worktreeId: 'folder:19d369e5',
          prompt: 'PR 16267 리뷰'
        })
      ])
    } finally {
      server.stop()
    }
  })

  it('attaches an unplaceable daemon session event to no pane', async () => {
    const server = new AgentHookServer()
    server.setPaneAttributionResolver(resolverWith({}).resolver)
    await server.start({ env: 'production' })
    try {
      await post(server, OPENAPI_PANE, {
        hook_event_name: 'UserPromptSubmit',
        prompt: 'openapi 작업',
        session_id: 'openapi-session',
        cwd: FOLDER_OPENAPI
      })
      await post(server, OPENAPI_PANE, promptFrom1234('ca11cb6c'))
      expect(server.getStatusSnapshot()).toEqual([
        expect.objectContaining({ paneKey: OPENAPI_PANE, prompt: 'openapi 작업' })
      ])
    } finally {
      server.stop()
    }
  })
})
