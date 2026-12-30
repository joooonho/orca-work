import { describe, expect, it, vi } from 'vitest'
import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import { createAgentPermissionAnsweredInference } from './agent-permission-answered-inference'

const PANE_KEY = 'tab-1:11111111-1111-4111-8111-111111111111'

function makeEntry(overrides: Partial<AgentStatusEntry> = {}): AgentStatusEntry {
  return {
    state: 'waiting',
    prompt: 'task',
    updatedAt: 1_000,
    stateStartedAt: 900,
    agentType: 'claude',
    paneKey: PANE_KEY,
    stateHistory: [],
    toolName: 'Bash',
    ...overrides
  }
}

function makeInference(entry: AgentStatusEntry | undefined) {
  const observePermissionPromptInput = vi.fn()
  const inference = createAgentPermissionAnsweredInference({
    paneKey: PANE_KEY,
    getStatusEntry: () => entry,
    observePermissionPromptInput,
    now: () => 2_000
  })
  return { inference, observePermissionPromptInput }
}

describe('createAgentPermissionAnsweredInference', () => {
  it('forwards every key typed into a real permission wait with the wait start as baseline', () => {
    const { inference, observePermissionPromptInput } = makeInference(makeEntry())
    for (const key of ['\x1b[B', '\t', 'x', '\r']) {
      inference.observeSentTerminalInput(key)
    }
    expect(observePermissionPromptInput.mock.calls.map(([request]) => request)).toEqual(
      ['\x1b[B', '\t', 'x', '\r'].map((data) => ({
        paneKey: PANE_KEY,
        data,
        baselineStateStartedAt: 900
      }))
    )
  })

  it('stays off the IPC path for AskUserQuestion cards, other states, other agents and stale rows', () => {
    for (const entry of [
      makeEntry({ toolName: 'AskUserQuestion' }),
      makeEntry({ state: 'working' }),
      makeEntry({ agentType: 'codex' }),
      makeEntry({ updatedAt: 2_000 - 31 * 60 * 1000 }),
      undefined
    ]) {
      const { inference, observePermissionPromptInput } = makeInference(entry)
      inference.observeSentTerminalInput('1')
      expect(observePermissionPromptInput).not.toHaveBeenCalled()
    }
  })

  it('ignores empty input', () => {
    const { inference, observePermissionPromptInput } = makeInference(makeEntry())
    inference.observeSentTerminalInput('')
    expect(observePermissionPromptInput).not.toHaveBeenCalled()
  })
})
