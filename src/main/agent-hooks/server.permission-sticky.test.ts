import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentHookServer, _internals } from './server'
import { makePaneKey } from '../../shared/stable-pane-id'

vi.mock('../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../telemetry/cohort-classifier', () => ({
  getCohortAtEmit: vi.fn(() => ({ nth_repo_added: 2 }))
}))

const PANE = makePaneKey('tab-1', '11111111-1111-4111-8111-111111111111')

// Why: the 12-09 worker command — rtk-rewrite.sh rewrites it via PreToolUse updatedInput, so the prompt shows another command.
const ORIGINAL = 'git rev-parse HEAD; git status --short | head'
const REWRITTEN = 'git rev-parse HEAD; rtk git status --short | head'

type Hook = (payload: Record<string, unknown>) => Promise<void>

async function withServer(
  run: (post: Hook, server: AgentHookServer) => Promise<void>
): Promise<void> {
  const server = new AgentHookServer()
  await server.start({ env: 'production' })
  try {
    const env = server.buildPtyEnv()
    const post: Hook = async (payload) => {
      const res = await fetch(`http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}/hook/claude`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
        },
        body: JSON.stringify({
          paneKey: PANE,
          tabId: 'tab-1',
          worktreeId: 'wt-1',
          env: 'production',
          payload
        })
      })
      expect(res.status).toBe(204)
    }
    await run(post, server)
  } finally {
    server.stop()
  }
}

function snapshot(server: AgentHookServer) {
  const [entry] = server.getStatusSnapshot()
  return {
    state: entry?.state,
    toolName: entry?.toolName,
    toolInput: entry?.toolInput,
    interrupted: entry?.interrupted
  }
}

function bash(command: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { tool_name: 'Bash', tool_input: { command }, ...extra }
}

async function startTurnAndAsk(post: Hook, preInput: string, permissionInput: string) {
  await post({ hook_event_name: 'UserPromptSubmit', prompt: 'task' })
  await post({ hook_event_name: 'PreToolUse', ...bash(preInput, { tool_use_id: 'toolu_X' }) })
  await post({ hook_event_name: 'PermissionRequest', ...bash(permissionInput) })
}

async function readFiles(post: Hook, ids: string[]) {
  for (const id of ids) {
    const tool = { tool_name: 'Read', tool_input: { file_path: `/repo/${id}.ts` }, tool_use_id: id }
    await post({ hook_event_name: 'PreToolUse', ...tool })
    await post({ hook_event_name: 'PostToolUse', ...tool, tool_response: 'text' })
  }
}

beforeEach(() => {
  _internals.resetCachesForTests()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Claude permission wait release', () => {
  it('clears on the approved PostToolUse when the input is unchanged', async () => {
    await withServer(async (post, server) => {
      await startTurnAndAsk(post, ORIGINAL, ORIGINAL)
      expect(snapshot(server).state).toBe('waiting')
      await post({
        hook_event_name: 'PostToolUse',
        ...bash(ORIGINAL, { tool_use_id: 'toolu_X', tool_response: { stdout: 'ok' } })
      })
      expect(snapshot(server).state).toBe('working')
    })
  })

  it('path A: clears when a PreToolUse hook rewrote the command the prompt shows', async () => {
    await withServer(async (post, server) => {
      await startTurnAndAsk(post, ORIGINAL, REWRITTEN)
      expect(snapshot(server)).toMatchObject({ state: 'waiting', toolInput: REWRITTEN })
      await post({
        hook_event_name: 'PostToolUse',
        ...bash(REWRITTEN, { tool_use_id: 'toolu_X', tool_response: { stdout: 'ok' } })
      })
      expect(snapshot(server).state).toBe('working')
      await readFiles(post, ['toolu_Y', 'toolu_Z'])
      expect(snapshot(server)).toMatchObject({ state: 'working', toolName: 'Read' })
    })
  })

  it('path A-order: a second prompt raised over a still-sticky first prompt inherits its own id', async () => {
    await withServer(async (post, server) => {
      // First prompt's id is unknowable (no PreToolUse seen), so it stays sticky.
      await post({ hook_event_name: 'UserPromptSubmit', prompt: 'task' })
      await post({ hook_event_name: 'PermissionRequest', ...bash('git push') })
      await post({ hook_event_name: 'PreToolUse', ...bash(ORIGINAL, { tool_use_id: 'toolu_2' }) })
      expect(snapshot(server)).toMatchObject({ state: 'waiting', toolInput: 'git push' })
      await post({ hook_event_name: 'PermissionRequest', ...bash(REWRITTEN) })
      await post({
        hook_event_name: 'PostToolUse',
        ...bash(REWRITTEN, { tool_use_id: 'toolu_2', tool_response: { stdout: 'ok' } })
      })
      expect(snapshot(server).state).toBe('working')
    })
  })

  it('does not inherit when two unfinished calls of the tool could own a rewritten prompt', async () => {
    await withServer(async (post, server) => {
      await post({ hook_event_name: 'UserPromptSubmit', prompt: 'task' })
      await post({
        hook_event_name: 'PreToolUse',
        ...bash('sleep 600', { tool_use_id: 'toolu_bg' })
      })
      await post({ hook_event_name: 'PreToolUse', ...bash(ORIGINAL, { tool_use_id: 'toolu_X' }) })
      await post({ hook_event_name: 'PermissionRequest', ...bash(REWRITTEN) })
      await post({
        hook_event_name: 'PostToolUse',
        ...bash(REWRITTEN, { tool_use_id: 'toolu_X', tool_response: { stdout: 'ok' } })
      })
      expect(snapshot(server)).toMatchObject({ state: 'waiting', toolInput: REWRITTEN })
    })
  })

  it('keeps the lead prompt visible while a parallel subagent works', async () => {
    await withServer(async (post, server) => {
      await startTurnAndAsk(post, ORIGINAL, REWRITTEN)
      await post({ hook_event_name: 'SubagentStart', agent_id: 'agent-1', agent_type: 'general' })
      for (const event of ['PreToolUse', 'PostToolUse']) {
        await post({
          hook_event_name: event,
          ...bash('pnpm test', {
            tool_use_id: 'toolu_child',
            agent_id: 'agent-1',
            agent_type: 'general'
          })
        })
      }
      expect(snapshot(server)).toMatchObject({ state: 'waiting', toolInput: REWRITTEN })
    })
  })

  it('subagent: a rewritten prompt clears through the matching agent_id', async () => {
    await withServer(async (post, server) => {
      await post({ hook_event_name: 'UserPromptSubmit', prompt: 'task' })
      await post({ hook_event_name: 'SubagentStart', agent_id: 'agent-1', agent_type: 'general' })
      const agent = { agent_id: 'agent-1', agent_type: 'general' }
      await post({
        hook_event_name: 'PreToolUse',
        ...bash(ORIGINAL, { tool_use_id: 'toolu_S', ...agent })
      })
      await post({ hook_event_name: 'PermissionRequest', ...bash(REWRITTEN, agent) })
      expect(snapshot(server).state).toBe('waiting')
      await post({
        hook_event_name: 'PostToolUse',
        ...bash(REWRITTEN, { tool_use_id: 'toolu_S', ...agent, tool_response: { stdout: 'ok' } })
      })
      expect(snapshot(server).state).toBe('working')
    })
  })
})

describe('observePermissionPromptInput', () => {
  const answer = (server: AgentHookServer, data: string): boolean =>
    server.observePermissionPromptInput({ paneKey: PANE, data })

  it('path C: "1" resumes the turn before the long approved command finishes', async () => {
    await withServer(async (post, server) => {
      await startTurnAndAsk(post, 'pnpm build', 'pnpm build')
      expect(answer(server, '1')).toBe(true)
      expect(snapshot(server).state).toBe('working')
      await post({
        hook_event_name: 'PostToolUse',
        ...bash('pnpm build', { tool_use_id: 'toolu_X', tool_response: { stdout: 'ok' } })
      })
      expect(snapshot(server)).toMatchObject({ state: 'working', toolName: 'Bash' })
    })
  })

  it('path B: Tab feedback submitted on "No" resumes, so later tools show working', async () => {
    await withServer(async (post, server) => {
      await startTurnAndAsk(post, 'touch /tmp/x', 'touch /tmp/x')
      for (const key of ['\x1b[B', '\x1b[B', '\x1b[B', '\t', 's', 'k', 'i', 'p']) {
        expect(answer(server, key)).toBe(false)
      }
      expect(snapshot(server).state).toBe('waiting')
      expect(answer(server, '\r')).toBe(true)
      await readFiles(post, ['toolu_R'])
      expect(snapshot(server)).toMatchObject({ state: 'working', toolName: 'Read' })
    })
  })

  it('terminal send: "reason" + Enter after a Tab resumes, as does "1" + Enter', async () => {
    await withServer(async (post, server) => {
      await startTurnAndAsk(post, 'touch /tmp/x', 'touch /tmp/x')
      expect(answer(server, '\t')).toBe(false)
      expect(answer(server, 'do step 2 instead\r')).toBe(true)
      expect(snapshot(server).state).toBe('working')
    })
    _internals.resetCachesForTests()
    await withServer(async (post, server) => {
      await startTurnAndAsk(post, 'touch /tmp/x', 'touch /tmp/x')
      expect(answer(server, '1\r')).toBe(true)
      expect(snapshot(server).state).toBe('working')
    })
  })

  it('Esc ends the turn: Claude sends no Stop, so infer an interrupted done', async () => {
    await withServer(async (post, server) => {
      await startTurnAndAsk(post, 'touch /tmp/x', 'touch /tmp/x')
      expect(answer(server, '\x1b')).toBe(true)
      expect(snapshot(server)).toMatchObject({ state: 'done', interrupted: true })
      await post({ hook_event_name: 'UserPromptSubmit', prompt: 'next' })
      expect(snapshot(server).state).toBe('working')
    })
  })

  it('leaves ambiguous answers alone: a non-first digit, or Enter after Up wrapped', async () => {
    await withServer(async (post, server) => {
      await startTurnAndAsk(post, 'touch /tmp/x', 'touch /tmp/x')
      // "4" is No in a four-row menu but auto mode in a three-row one.
      expect(answer(server, '4')).toBe(false)
      expect(answer(server, '\x1b[A')).toBe(false)
      expect(answer(server, '\r')).toBe(false)
      expect(snapshot(server).state).toBe('waiting')
    })
  })

  it('arrow down then up returns to "Yes", so Enter resumes', async () => {
    await withServer(async (post, server) => {
      await startTurnAndAsk(post, 'touch /tmp/x', 'touch /tmp/x')
      expect(answer(server, '\x1b[B')).toBe(false)
      expect(answer(server, '\x1b[A')).toBe(false)
      expect(answer(server, '\r')).toBe(true)
      expect(snapshot(server).state).toBe('working')
    })
  })

  it('ignores input to AskUserQuestion cards, working panes, and a stale renderer baseline', async () => {
    await withServer(async (post, server) => {
      await post({ hook_event_name: 'UserPromptSubmit', prompt: 'task' })
      await post({
        hook_event_name: 'PreToolUse',
        tool_name: 'AskUserQuestion',
        tool_input: {
          questions: [{ question: 'Pick', options: [{ label: 'A' }, { label: 'B' }] }]
        },
        tool_use_id: 'toolu_Q'
      })
      expect(answer(server, '1')).toBe(false)
      await post({
        hook_event_name: 'PostToolUse',
        tool_name: 'AskUserQuestion',
        tool_use_id: 'toolu_Q'
      })
      expect(answer(server, '1')).toBe(false)
      await post({
        hook_event_name: 'PreToolUse',
        ...bash('touch /tmp/x', { tool_use_id: 'toolu_X' })
      })
      await post({ hook_event_name: 'PermissionRequest', ...bash('touch /tmp/x') })
      expect(
        server.observePermissionPromptInput({ paneKey: PANE, data: '1', baselineStateStartedAt: 1 })
      ).toBe(false)
      expect(snapshot(server).state).toBe('waiting')
    })
  })

  it('does not cancel a lead turn on Esc while a subagent still works', async () => {
    await withServer(async (post, server) => {
      await post({ hook_event_name: 'UserPromptSubmit', prompt: 'task' })
      await post({ hook_event_name: 'SubagentStart', agent_id: 'agent-1', agent_type: 'general' })
      const agent = { agent_id: 'agent-1', agent_type: 'general' }
      await post({
        hook_event_name: 'PreToolUse',
        ...bash('rm -rf dist', { tool_use_id: 'toolu_S', ...agent })
      })
      await post({ hook_event_name: 'PermissionRequest', ...bash('rm -rf dist', agent) })
      expect(answer(server, '\x1b')).toBe(false)
      expect(snapshot(server).state).toBe('waiting')
      expect(answer(server, '1')).toBe(true)
      expect(snapshot(server).state).toBe('working')
    })
  })
})
