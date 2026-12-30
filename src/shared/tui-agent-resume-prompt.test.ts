import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { buildAgentResumeStartupPlan } from './tui-agent-startup'
import { tokenizeStartupCommand, type AgentStartupShell } from './tui-agent-startup-shell'

// Why: the shape formatMessagesForInjection gives a resume prompt — it opens with `---`, spans lines, and quotes.
const BANNER = [
  '--- Orchestration Messages (1) ---',
  '──── From: TERM_PM (term_pm) (dispatch) ────',
  `Subject: PM's "resume" task`,
  'Body: 50% done & <next> | check ^ (later)!',
  '[Reply: orca orchestration reply --id msg_1 --from term_w --body "..."]',
  '---'
].join('\n')

function resumePlan(platform: NodeJS.Platform, shell?: AgentStartupShell, agentCommand = 'claude') {
  return buildAgentResumeStartupPlan({
    agent: 'claude',
    providerSession: { key: 'session_id', id: 's1' },
    cmdOverrides: {},
    agentCommand,
    platform,
    ...(shell ? { shell } : {}),
    prompt: `\n${BANNER}\n`
  })
}

describe('buildAgentResumeStartupPlan with a first prompt (49 C)', () => {
  it('appends `--` and the prompt as one quoted argument after the resume args', () => {
    const plan = buildAgentResumeStartupPlan({
      agent: 'claude',
      providerSession: { key: 'session_id', id: 's1' },
      cmdOverrides: {},
      agentCommand: "claude '--dangerously-skip-permissions' --append-system-prompt 'x'",
      platform: 'darwin',
      prompt: `\n${BANNER}\n`
    })
    const quoted = `'${BANNER.replaceAll("'", "'\\''")}'`
    expect(plan?.launchCommand).toBe(
      `claude '--dangerously-skip-permissions' --append-system-prompt 'x' '--resume' 's1' '--' ${quoted}`
    )
    // Why: the saved launch config is reused by later resumes, which must not replay this prompt.
    expect(plan?.launchConfig.agentCommand).not.toContain('Orchestration Messages')
  })

  it.each([
    { platform: 'linux' as const, shell: 'posix' as const },
    { platform: 'win32' as const, shell: 'powershell' as const },
    { platform: 'win32' as const, shell: 'cmd' as const }
  ])(
    'ends the $shell command with `--` then the whole banner as one argument (52)',
    ({ platform, shell }) => {
      const tokenized = tokenizeStartupCommand(resumePlan(platform, shell)!.launchCommand, shell)
      expect(tokenized.ok).toBe(true)
      const tokens = tokenized.ok ? tokenized.tokens : []
      // Why: without `--` Claude reads `--- Orchestration Messages (1) ---` as an unknown option and exits.
      expect(tokens.slice(-4)).toEqual(['--resume', 's1', '--', BANNER])
    }
  )

  it('quotes `--` on Windows so PowerShell hands it to the agent instead of eating it', () => {
    expect(resumePlan('win32', 'powershell')?.launchCommand).toContain(`'--resume' 's1' '--' '---`)
    // Why: the default Windows startup shell is PowerShell.
    expect(resumePlan('win32')?.launchCommand).toContain(`'--resume' 's1' '--' '---`)
    expect(resumePlan('win32', 'cmd')?.launchCommand).toContain(`"--resume" "s1" "--" "---`)
  })

  it.skipIf(process.platform === 'win32')(
    'reaches the program as `--` and the exact banner through a real POSIX shell',
    () => {
      const command = resumePlan('linux', 'posix', `printf '%s\\0'`)!.launchCommand
      const argv = execFileSync('/bin/sh', ['-c', command], { encoding: 'utf8' })
        .split('\0')
        .slice(0, -1)
      expect(argv.slice(-4)).toEqual(['--resume', 's1', '--', BANNER])
    }
  )

  it('ignores a prompt for agents that take no prompt argument on resume', () => {
    const withPrompt = buildAgentResumeStartupPlan({
      agent: 'codex',
      providerSession: { key: 'session_id', id: 's1' },
      cmdOverrides: {},
      platform: 'linux',
      prompt: BANNER
    })
    expect(withPrompt?.launchCommand).toBe("codex 'resume' 's1'")
  })

  it('leaves the command unchanged for an empty prompt', () => {
    const plan = buildAgentResumeStartupPlan({
      agent: 'claude',
      providerSession: { key: 'session_id', id: 's1' },
      cmdOverrides: {},
      agentCommand: 'claude',
      platform: 'linux',
      prompt: '   '
    })
    expect(plan?.launchCommand.endsWith("'--resume' 's1'")).toBe(true)
  })
})
