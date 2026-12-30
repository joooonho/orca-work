import { afterEach, describe, expect, it, vi } from 'vitest'
import { makePaneKey } from '../../shared/stable-pane-id'
import { AgentHookServer } from './server'
import {
  buildOrchestrationHookOutput,
  resolveOrchestrationHookResponse,
  type OrchestrationHookDeliveryProvider
} from './orchestration-hook-response'

const PANE = makePaneKey('tab-1', '11111111-1111-4111-8111-111111111111')
const OTHER_PANE = makePaneKey('tab-2', '22222222-2222-4222-8222-222222222222')
const BANNER = '\n--- Orchestration Messages (1) ---\nSubject: hello\n---\n'

describe('buildOrchestrationHookOutput', () => {
  it('uses additionalContext for PostToolUse and UserPromptSubmit', () => {
    expect(buildOrchestrationHookOutput('PostToolUse', BANNER)).toEqual({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: BANNER }
    })
    expect(buildOrchestrationHookOutput('UserPromptSubmit', BANNER)).toEqual({
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: BANNER }
    })
  })
})

describe('resolveOrchestrationHookResponse', () => {
  const provider = vi.fn<OrchestrationHookDeliveryProvider>(() => ({ banner: BANNER }))
  const optedIn = { orcaDelivery: '1' }

  afterEach(() => {
    provider.mockClear()
  })

  it('answers only opted-in Claude delivery events from the lead agent', () => {
    const base = { source: 'claude', body: optedIn, provider }
    expect(
      resolveOrchestrationHookResponse({
        ...base,
        normalized: { paneKey: PANE, hookEventName: 'PostToolUse' }
      })
    ).toEqual({
      body: JSON.stringify(buildOrchestrationHookOutput('PostToolUse', BANNER))
    })
    expect(provider).toHaveBeenCalledWith({
      paneKey: PANE,
      hookEventName: 'PostToolUse',
      toolUseId: null,
      transcriptPath: null
    })

    // Why: Stop blocks render the banner as an error and cap at 8; the reply must never steer a permission decision.
    for (const hookEventName of [
      'PreToolUse',
      'PermissionRequest',
      'Stop',
      'StopFailure',
      undefined
    ]) {
      expect(
        resolveOrchestrationHookResponse({ ...base, normalized: { paneKey: PANE, hookEventName } })
      ).toBeNull()
    }
    // Why: a subagent's PostToolUse context would land in the child's transcript.
    expect(
      resolveOrchestrationHookResponse({
        ...base,
        normalized: { paneKey: PANE, hookEventName: 'PostToolUse', toolAgentId: 'agent-1' }
      })
    ).toBeNull()
    expect(provider).toHaveBeenCalledTimes(1)
  })

  it('never consumes messages for scripts that do not print the reply', () => {
    const normalized = { paneKey: PANE, hookEventName: 'PostToolUse' }
    expect(
      resolveOrchestrationHookResponse({ source: 'claude', body: {}, normalized, provider })
    ).toBeNull()
    expect(
      resolveOrchestrationHookResponse({
        source: 'claude',
        body: { orcaDelivery: '0' },
        normalized,
        provider
      })
    ).toBeNull()
    expect(
      resolveOrchestrationHookResponse({ source: 'codex', body: optedIn, normalized, provider })
    ).toBeNull()
    expect(provider).not.toHaveBeenCalled()
  })

  it('returns null when nothing is pending and fails open when the provider throws', () => {
    const normalized = { paneKey: PANE, hookEventName: 'UserPromptSubmit' }
    expect(
      resolveOrchestrationHookResponse({
        source: 'claude',
        body: optedIn,
        normalized,
        provider: () => null
      })
    ).toBeNull()
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(
      resolveOrchestrationHookResponse({
        source: 'claude',
        body: optedIn,
        normalized,
        provider: () => {
          throw new Error('db closed')
        }
      })
    ).toBeNull()
    errorSpy.mockRestore()
  })
})

describe('AgentHookServer orchestration hook replies', () => {
  async function withServer(
    provider: OrchestrationHookDeliveryProvider,
    run: (
      post: (fields: Record<string, string>) => Promise<Response>,
      server: AgentHookServer
    ) => Promise<void>
  ): Promise<void> {
    const server = new AgentHookServer()
    server.setOrchestrationHookDeliveryProvider(provider)
    await server.start({ env: 'production' })
    try {
      const env = server.buildPtyEnv()
      const post = (fields: Record<string, string>): Promise<Response> =>
        fetch(`http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}/hook/claude`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
          },
          body: new URLSearchParams({ tabId: 'tab-1', ...fields }).toString()
        })
      await run(post, server)
    } finally {
      server.stop()
    }
  }

  function hookPayload(fields: Record<string, unknown>): string {
    return JSON.stringify({ session_id: 'session-1', ...fields })
  }

  it('returns the Claude hook JSON for a pending message and 204 otherwise', async () => {
    const pending = new Map<string, string>([[PANE, BANNER]])
    const provider: OrchestrationHookDeliveryProvider = ({ paneKey }) => {
      const banner = pending.get(paneKey)
      pending.delete(paneKey)
      return banner ? { banner } : null
    }
    await withServer(provider, async (post) => {
      const first = await post({
        paneKey: PANE,
        orcaDelivery: '1',
        payload: hookPayload({ hook_event_name: 'PostToolUse', tool_name: 'Bash' })
      })
      expect(first.status).toBe(200)
      expect(await first.json()).toEqual({
        hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: BANNER }
      })

      const second = await post({
        paneKey: PANE,
        orcaDelivery: '1',
        payload: hookPayload({ hook_event_name: 'PostToolUse', tool_name: 'Bash' })
      })
      expect(second.status).toBe(204)
      expect(await second.text()).toBe('')
    })
  })

  it('never answers Stop or PermissionRequest, so a pending message stays queued', async () => {
    const provider = vi.fn<OrchestrationHookDeliveryProvider>(() => ({ banner: BANNER }))
    await withServer(provider, async (post, server) => {
      for (const hook_event_name of ['PermissionRequest', 'PreToolUse', 'Stop']) {
        const response = await post({
          paneKey: PANE,
          orcaDelivery: '1',
          payload: hookPayload({ hook_event_name, tool_name: 'Bash', stop_hook_active: false })
        })
        expect(response.status).toBe(204)
        expect(await response.text()).toBe('')
      }
      expect(provider).not.toHaveBeenCalled()
      // Why: Stop must still flip the pane to done so push-on-idle delivery can take over.
      expect(server.getStatusSnapshot()).toEqual([
        expect.objectContaining({ paneKey: PANE, state: 'done' })
      ])
    })
  })

  it('asks the provider about the posting pane only', async () => {
    const provider = vi.fn<OrchestrationHookDeliveryProvider>(({ paneKey }) =>
      paneKey === OTHER_PANE ? { banner: BANNER } : null
    )
    await withServer(provider, async (post) => {
      const response = await post({
        paneKey: PANE,
        orcaDelivery: '1',
        payload: hookPayload({ hook_event_name: 'UserPromptSubmit', prompt: 'hi' })
      })
      expect(response.status).toBe(204)
      expect(provider).toHaveBeenCalledWith({
        paneKey: PANE,
        hookEventName: 'UserPromptSubmit',
        toolUseId: null,
        transcriptPath: null
      })
    })
  })

  it("names the hook's tool call and transcript so the hand-off can be confirmed", async () => {
    const provider = vi.fn<OrchestrationHookDeliveryProvider>(() => null)
    await withServer(provider, async (post) => {
      await post({
        paneKey: PANE,
        orcaDelivery: '1',
        payload: hookPayload({
          hook_event_name: 'PostToolUse',
          tool_name: 'Bash',
          tool_use_id: 'toolu_01abc',
          transcript_path: '/home/u/.claude/projects/p/session-1.jsonl'
        })
      })
      expect(provider).toHaveBeenCalledWith({
        paneKey: PANE,
        hookEventName: 'PostToolUse',
        toolUseId: 'toolu_01abc',
        transcriptPath: '/home/u/.claude/projects/p/session-1.jsonl'
      })
    })
  })
})
