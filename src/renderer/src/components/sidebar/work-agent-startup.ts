import { buildAgentStartupPlan } from '@/lib/tui-agent-startup'
import { tuiAgentToAgentKind } from '@/lib/telemetry'
import type { WorktreeStartupPayload } from '@/lib/worktree-activation'
import { isTuiAgentEnabled } from '../../../../shared/tui-agent-selection'
import {
  resolveTuiAgentLaunchArgs,
  resolveTuiAgentLaunchEnv
} from '../../../../shared/tui-agent-launch-defaults'
import { resolveNativeChatSessionOptionDefaults } from '../../../../shared/native-chat-session-option-defaults'
import type { GlobalSettings, TuiAgent } from '../../../../shared/types'

export type WorkAgentStartup = {
  agent: TuiAgent
  startup: WorktreeStartupPayload
}

function getClientPlatform(): NodeJS.Platform {
  if (navigator.userAgent.includes('Windows')) {
    return 'win32'
  }
  return navigator.userAgent.includes('Mac') ? 'darwin' : 'linux'
}

/**
 * The agent a Work starts in its document folder and in every member worktree it
 * creates — the user's default TUI agent, launched with no prompt, so the Work is
 * ready to talk to (PM in the folder, a worker per project) the moment it appears.
 * `undefined` when the default agent is blank/disabled: those terminals stay a shell.
 */
export function buildWorkAgentStartup(
  settings: GlobalSettings | null | undefined
): WorkAgentStartup | undefined {
  const agent = settings?.defaultTuiAgent
  if (
    !settings ||
    !agent ||
    agent === 'blank' ||
    !isTuiAgentEnabled(agent, settings.disabledTuiAgents)
  ) {
    return undefined
  }
  const plan = buildAgentStartupPlan({
    agent,
    prompt: '',
    cmdOverrides: settings.agentCmdOverrides ?? {},
    agentArgs: resolveTuiAgentLaunchArgs(agent, settings.agentDefaultArgs),
    agentEnv: resolveTuiAgentLaunchEnv(agent, settings.agentDefaultEnv),
    sessionOptions: resolveNativeChatSessionOptionDefaults(
      settings.nativeChatSessionOptions,
      agent
    ),
    platform: getClientPlatform(),
    allowEmptyPromptLaunch: true
  })
  if (!plan) {
    return undefined
  }
  return {
    agent,
    startup: {
      command: plan.launchCommand,
      ...(plan.env ? { env: plan.env } : {}),
      launchConfig: plan.launchConfig,
      launchAgent: agent,
      ...(plan.sessionOptions ? { sessionOptions: plan.sessionOptions } : {}),
      ...(plan.startupCommandDelivery
        ? { startupCommandDelivery: plan.startupCommandDelivery }
        : {}),
      telemetry: {
        agent_kind: tuiAgentToAgentKind(agent),
        launch_source: 'sidebar',
        request_kind: 'new'
      }
    }
  }
}
