import { describe, expect, it } from 'vitest'
import {
  buildAgentDraftLaunchPlan,
  buildAgentResumeStartupPlan,
  buildAgentStartupPlan
} from './tui-agent-startup'
import { tokenizeStartupCommand } from './tui-agent-startup-shell'
import {
  hasAppendSystemPromptFlag,
  launchesClaudeCode,
  ORCA_AGENT_DELEGATION_PROMPT,
  planOrcaDelegationPromptArgs
} from './orca-agent-delegation-prompt'

function delegation(): string {
  return planOrcaDelegationPromptArgs({ agent: 'claude', shell: 'posix', existing: [] })
}

function countAppendSystemPromptFlags(command: string | undefined): number {
  return (command ?? '').split('--append-system-prompt').length - 1
}

describe('orca delegation prompt flag', () => {
  it('only targets agents that start Claude Code', () => {
    expect(launchesClaudeCode('claude')).toBe(true)
    expect(launchesClaudeCode('claude-agent-teams')).toBe(true)
    expect(launchesClaudeCode('openclaude')).toBe(false)
    expect(launchesClaudeCode('codex')).toBe(false)
  })

  it('recognizes both append flags, with or without =, but not lookalikes', () => {
    expect(hasAppendSystemPromptFlag(['--append-system-prompt', 'x'], 'posix')).toBe(true)
    expect(hasAppendSystemPromptFlag("claude '--append-system-prompt-file' /a", 'posix')).toBe(true)
    expect(hasAppendSystemPromptFlag('claude --append-system-prompt=x', 'posix')).toBe(true)
    expect(hasAppendSystemPromptFlag('claude --system-prompt x', 'posix')).toBe(false)
    expect(hasAppendSystemPromptFlag("claude 'mention --append-system-prompt here'", 'posix')).toBe(
      false
    )
  })
})

describe('Orca delegation system prompt', () => {
  it('has a dispatched task end with worker_done, and keeps reply for other messages', () => {
    const [dispatched, other] = ORCA_AGENT_DELEGATION_PROMPT.split('dispatch 가 아닌 메시지')
    expect(dispatched).toContain('반드시 `orca orchestration send --type worker_done`')
    expect(dispatched).toContain('`reply` 만으로는')
    expect(other).toContain('`orca orchestration reply`')
  })

  const SAME_FLAG = `--append-system-prompt '${ORCA_AGENT_DELEGATION_PROMPT}'`

  it('adds the delegation once to a fresh Claude launch, carrying the sentence intact', () => {
    const plan = buildAgentStartupPlan({
      agent: 'claude',
      prompt: 'fix it',
      cmdOverrides: {},
      agentArgs: '--dangerously-skip-permissions',
      platform: 'linux'
    })
    expect(countAppendSystemPromptFlags(plan?.launchCommand)).toBe(1)
    const tokens = tokenizeStartupCommand(plan?.launchCommand ?? '', 'posix')
    expect(tokens.ok && tokens.tokens).toEqual([
      'claude',
      '--append-system-prompt',
      ORCA_AGENT_DELEGATION_PROMPT,
      '--dangerously-skip-permissions',
      'fix it'
    ])
  })

  it('adds nothing when the user args already append a system prompt (agentDefaultArgs)', () => {
    for (const agentArgs of [
      `--dangerously-skip-permissions ${SAME_FLAG}`,
      '--append-system-prompt-file /tmp/delegation.md',
      '--append-system-prompt=custom'
    ]) {
      const plan = buildAgentStartupPlan({
        agent: 'claude',
        prompt: '',
        cmdOverrides: {},
        agentArgs,
        platform: 'linux',
        allowEmptyPromptLaunch: true
      })
      expect(countAppendSystemPromptFlags(plan?.launchCommand)).toBe(1)
      expect(plan?.launchCommand).not.toContain(delegation())
    }
  })

  it('adds nothing when the command override already appends a system prompt', () => {
    const override = 'claude --append-system-prompt-file ~/.orca/delegation.md'
    const plan = buildAgentStartupPlan({
      agent: 'claude',
      prompt: '',
      cmdOverrides: { claude: override },
      platform: 'linux',
      allowEmptyPromptLaunch: true
    })
    expect(plan?.launchCommand).toBe(override)
  })

  it('adds the delegation once to native draft launches', () => {
    const plan = buildAgentDraftLaunchPlan({
      agent: 'claude',
      draft: 'review this',
      cmdOverrides: {},
      platform: 'linux'
    })
    expect(plan?.launchCommand).toBe(`claude ${delegation()} --prefill 'review this'`)
  })

  it('never adds the delegation to non-Claude agents', () => {
    for (const agent of ['codex', 'openclaude', 'gemini', 'opencode'] as const) {
      const plan = buildAgentStartupPlan({
        agent,
        prompt: 'fix it',
        cmdOverrides: {},
        platform: 'linux'
      })
      expect(plan?.launchCommand).not.toContain('--append-system-prompt')
    }
    const resumed = buildAgentResumeStartupPlan({
      agent: 'codex',
      providerSession: { key: 'session_id', id: 's1' },
      cmdOverrides: {},
      agentCommand: 'codex --profile captured',
      platform: 'linux'
    })
    expect(resumed?.launchCommand).toBe("codex --profile captured 'resume' 's1'")
  })

  it('adds the delegation to a stored pre-delegation command on resume, once', () => {
    const plan = buildAgentResumeStartupPlan({
      agent: 'claude',
      providerSession: { key: 'session_id', id: 's1' },
      cmdOverrides: {},
      agentCommand: "claude '--dangerously-skip-permissions'",
      platform: 'linux'
    })
    expect(plan?.launchCommand).toBe(
      `claude '--dangerously-skip-permissions' ${delegation()} '--resume' 's1'`
    )
    expect(plan?.launchConfig.agentCommand).toBe(
      `claude '--dangerously-skip-permissions' ${delegation()}`
    )
  })

  it('keeps a stored command that already carries a system-prompt flag as is on resume', () => {
    const launched = buildAgentStartupPlan({
      agent: 'claude',
      prompt: '',
      cmdOverrides: {},
      platform: 'linux',
      allowEmptyPromptLaunch: true
    })
    for (const agentCommand of [
      launched?.launchConfig.agentCommand ?? '',
      `claude '--dangerously-skip-permissions' '--append-system-prompt' '${ORCA_AGENT_DELEGATION_PROMPT}'`
    ]) {
      const plan = buildAgentResumeStartupPlan({
        agent: 'claude',
        providerSession: { key: 'session_id', id: 's1' },
        cmdOverrides: {},
        agentCommand,
        platform: 'linux'
      })
      expect(plan?.launchCommand).toBe(`${agentCommand} '--resume' 's1'`)
      expect(countAppendSystemPromptFlags(plan?.launchCommand)).toBe(1)
    }
  })

  it('adds the delegation once to a resume without a stored command', () => {
    const plan = buildAgentResumeStartupPlan({
      agent: 'claude',
      providerSession: { key: 'session_id', id: 's1' },
      cmdOverrides: {},
      agentArgs: SAME_FLAG,
      platform: 'linux'
    })
    expect(countAppendSystemPromptFlags(plan?.launchCommand)).toBe(1)
    const fresh = buildAgentResumeStartupPlan({
      agent: 'claude',
      providerSession: { key: 'session_id', id: 's1' },
      cmdOverrides: {},
      platform: 'linux'
    })
    expect(fresh?.launchCommand).toBe(`claude ${delegation()} '--resume' 's1'`)
  })
})
