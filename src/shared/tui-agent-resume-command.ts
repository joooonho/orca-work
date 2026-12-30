import type { TuiAgent } from './types'
import { quoteStartupArg, type AgentStartupShell } from './tui-agent-startup-shell'

/** `<base> '--resume' '<id>'`, plus `'--' '<prompt>'` for Claude. */
export function buildAgentResumeLaunchCommand(
  baseCommand: string,
  resumeArgv: readonly string[],
  target: { agent: TuiAgent; prompt?: string | null },
  shell: AgentStartupShell
): string {
  const resumeArgs = resumeArgv
    .slice(1)
    .map((arg) => quoteStartupArg(arg, shell))
    .join(' ')
  const resumeCommand = resumeArgs ? `${baseCommand} ${resumeArgs}` : baseCommand
  const prompt = target.prompt?.trim()
  if (!prompt || target.agent !== 'claude') {
    return resumeCommand
  }
  // Why (49 S3): `claude --resume <id> -- '<prompt>'` submits the prompt as a real user message, so a
  // slept agent gets orchestration messages without terminal typing. Other agents keep terminal delivery.
  // Why `--` (52): the banner starts with `--- Orchestration Messages`, which Claude's parser rejects as an
  // unknown option. Quoted like the other args so PowerShell passes it on instead of consuming it.
  return `${resumeCommand} ${quoteStartupArg('--', shell)} ${quoteStartupArg(prompt, shell)}`
}
