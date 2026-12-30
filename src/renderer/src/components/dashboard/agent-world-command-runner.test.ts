import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  find: vi.fn(),
  rpc: vi.fn(),
  launch: vi.fn(),
  toastError: vi.fn(),
  state: {
    settings: { disabledTuiAgents: [] as string[] },
    allWorktrees: () => [{ id: 'wt-1' }]
  }
}))

vi.mock('sonner', () => ({ toast: { error: mocks.toastError } }))
vi.mock('@/store', () => ({ useAppStore: { getState: () => mocks.state } }))
vi.mock('@/i18n/i18n', () => ({ translate: (_key: string, fallback: string) => fallback }))
vi.mock('@/runtime/runtime-rpc-client', () => ({
  callRuntimeRpc: mocks.rpc,
  getActiveRuntimeTarget: () => ({ kind: 'local' })
}))
vi.mock('@/lib/worktree-runtime-owner', () => ({ getSettingsForWorktreeRuntimeOwner: () => ({}) }))
vi.mock('@/lib/active-agent-note-send', () => ({ sendNotesToActiveAgentSession: mocks.send }))
vi.mock('@/lib/active-agent-note-target', () => ({ findActiveRuntimeTerminal: mocks.find }))
vi.mock('@/lib/launch-agent-in-new-tab', () => ({ launchAgentInNewTab: mocks.launch }))

import { runAgentWorldCommand } from './agent-world-command-runner'

const target = { worktreeId: 'wt-1', tabId: 'tab-1', leafId: 'leaf-1' }

describe('runAgentWorldCommand', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.state.settings.disabledTuiAgents = []
  })

  it('sends instructions through the notes send-to-agent path for that exact pane', async () => {
    mocks.send.mockResolvedValue({ status: 'sent' })
    await expect(
      runAgentWorldCommand({ kind: 'send-instruction', target, text: 'fix lint' })
    ).resolves.toBe(true)
    expect(mocks.send).toHaveBeenCalledWith({
      worktreeId: 'wt-1',
      prompt: 'fix lint',
      noteTarget: { tabId: 'tab-1', leafId: 'leaf-1' }
    })
    mocks.send.mockResolvedValue({ status: 'not-ready' })
    await expect(
      runAgentWorldCommand({ kind: 'send-instruction', target, text: 'fix lint' })
    ).resolves.toBe(false)
    expect(mocks.toastError).toHaveBeenCalledTimes(1)
  })

  it('interrupts with the runtime terminal send (Ctrl+C) on the resolved handle', async () => {
    mocks.find.mockResolvedValue({ handle: 'term_1' })
    mocks.rpc.mockResolvedValue({ send: { accepted: true } })
    await expect(runAgentWorldCommand({ kind: 'interrupt', target })).resolves.toBe(true)
    expect(mocks.rpc).toHaveBeenCalledWith(
      { kind: 'local' },
      'terminal.send',
      expect.objectContaining({ terminal: 'term_1', interrupt: true }),
      expect.anything()
    )
    mocks.find.mockResolvedValue(null)
    await expect(runAgentWorldCommand({ kind: 'interrupt', target })).resolves.toBe(false)
  })

  it('starts Claude in the worktree via the tab launcher, unless it is gone or disabled', async () => {
    mocks.launch.mockReturnValue({ tabId: 'tab-new' })
    const start = { kind: 'start-session' as const, worktreeId: 'wt-1', agent: 'claude' as const }
    await expect(runAgentWorldCommand(start)).resolves.toBe(true)
    expect(mocks.launch).toHaveBeenCalledWith({ agent: 'claude', worktreeId: 'wt-1' })
    await expect(runAgentWorldCommand({ ...start, worktreeId: 'wt-x' })).resolves.toBe(false)
    mocks.state.settings.disabledTuiAgents = ['claude']
    await expect(runAgentWorldCommand(start)).resolves.toBe(false)
    expect(mocks.launch).toHaveBeenCalledTimes(1)
  })
})
