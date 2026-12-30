import { describe, expect, it } from 'vitest'
import {
  resolveClaudeSessionLink,
  type ClaudeSessionFile,
  type ClaudeSessionLinkSource
} from '../../shared/claude-session-link'
import { makePaneKey } from '../../shared/stable-pane-id'
import { createHookPaneAttributionResolver } from './hook-pane-attribution'
import { AgentHookServer } from './server'

// Claude Code teammates (`sample-release2`, `sample-defect2`) run in-process inside the
// leader (team config `backendType: "in-process"`). Their hooks therefore come from
// the leader's daemon process: the leader's session_id, the openapi PM's
// ORCA_PANE_KEY inherited by the daemon, an `agent_id`, and the teammate's own cwd.
const VAULT = '/vault'
const OPENAPI_FOLDER = `${VAULT}/ACME/9월 이슈/샘플 openapi 추가 제공`
const TEAMMATE_CWD = `${VAULT}/Acme/Acme 3.0 이슈/26년 11월 이슈`
// Why: a teammate reading another Work's folder; its cwd alone (37) would keep it on the openapi pane.
const TEAMMATE_CWD_IN_OPENAPI = `${OPENAPI_FOLDER}/참고`
const LEADER_SESSION = '0a0b0c0d-3e13-486d-b08f-1b63887ce0e4'

const ASSISTANT_PANE = makePaneKey('tab-assistant', '11111111-1111-4111-8111-111111111111')
const OPENAPI_PANE = makePaneKey('tab-openapi', '22222222-2222-4222-8222-222222222222')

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
    sessionId: LEADER_SESSION,
    kind: 'bg',
    jobId: '0a0b0c0d',
    parkedJobId: null,
    procStart: null
  },
  {
    pid: 12200,
    sessionId: '6acb7a94-3aca-4005-94ba-98a047f63c2a',
    kind: 'interactive',
    jobId: null,
    parkedJobId: '07e0d146',
    procStart: null
  }
]

const source: ClaudeSessionLinkSource = {
  listSessionFiles: async () => SESSION_FILES,
  readContinuedIn: async () => null,
  isProcessAlive: async () => true,
  readProcessOrcaEnv: async (pid) =>
    pid === 45460
      ? { ORCA_PANE_KEY: ASSISTANT_PANE, ORCA_WORKTREE_ID: 'folder:assistant' }
      : pid === 12200
        ? { ORCA_PANE_KEY: OPENAPI_PANE, ORCA_WORKTREE_ID: 'folder:openapi' }
        : null
}

async function post(server: AgentHookServer, payload: object): Promise<void> {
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
      payload
    })
  })
  expect(response.status).toBe(204)
}

describe('teammate hook events of a daemon-hosted leader', () => {
  it('land on the leader tab and leave the openapi PM pane alone', async () => {
    const server = new AgentHookServer()
    server.setPaneAttributionResolver(
      createHookPaneAttributionResolver({
        listLocalWorkspaces: async () => [
          { worktreeId: 'folder:assistant', path: VAULT },
          { worktreeId: 'folder:openapi', path: OPENAPI_FOLDER }
        ],
        listAgentPaneKeys: async (worktreeId) =>
          worktreeId === 'folder:assistant' ? [ASSISTANT_PANE] : [OPENAPI_PANE],
        resolveSessionLink: (sessionId) => resolveClaudeSessionLink(source, { sessionId })
      })
    )
    await server.start({ env: 'production' })
    try {
      // The openapi PM's own interactive session: it stays on its pane.
      await post(server, {
        hook_event_name: 'UserPromptSubmit',
        prompt: 'openapi 스펙 정리',
        session_id: '6acb7a94-3aca-4005-94ba-98a047f63c2a',
        cwd: OPENAPI_FOLDER
      })
      // The leader asks for the split, then teammates work and stop.
      await post(server, {
        hook_event_name: 'UserPromptSubmit',
        prompt: '각 항목은 하위 팀원들한테 분담해서 조사해',
        session_id: LEADER_SESSION,
        cwd: VAULT
      })
      const teammates = [
        { agentId: 'sample-release2@session-0a0b0c0d', cwd: TEAMMATE_CWD },
        { agentId: 'sample-defect2@session-0a0b0c0d', cwd: TEAMMATE_CWD_IN_OPENAPI }
      ]
      const emitted: { paneKey: string; agentId: string | undefined }[] = []
      server.setListener((event) => {
        emitted.push({ paneKey: event.paneKey, agentId: event.toolAgentId })
      })
      for (const { agentId, cwd } of teammates) {
        await post(server, {
          hook_event_name: 'PreToolUse',
          tool_name: 'Bash',
          tool_input: { command: 'curl -s -o fv.json https://issue.example/rest' },
          agent_id: agentId,
          agent_type: 'general-purpose',
          session_id: LEADER_SESSION,
          cwd
        })
        await post(server, {
          hook_event_name: 'SubagentStop',
          agent_id: agentId,
          agent_type: 'general-purpose',
          session_id: LEADER_SESSION,
          cwd
        })
      }
      const teammateEvents = emitted.filter((event) => event.agentId)
      expect(teammateEvents.length).toBeGreaterThan(0)
      expect(teammateEvents.every((event) => event.paneKey === ASSISTANT_PANE)).toBe(true)
      const byPane = new Map(server.getStatusSnapshot().map((entry) => [entry.paneKey, entry]))
      expect([...byPane.keys()].sort()).toEqual([ASSISTANT_PANE, OPENAPI_PANE].sort())
      expect(byPane.get(ASSISTANT_PANE)).toMatchObject({
        worktreeId: 'folder:assistant',
        prompt: '각 항목은 하위 팀원들한테 분담해서 조사해'
      })
      expect(byPane.get(OPENAPI_PANE)).toMatchObject({
        worktreeId: 'folder:openapi',
        prompt: 'openapi 스펙 정리'
      })
    } finally {
      server.stop()
    }
  })
})
