import { dialog, type BrowserWindow, type MessageBoxOptions } from 'electron'
import { countTerminals, type TerminalUsage } from './daemon/running-daemon-inventory'
import { isFullyStopped, type DaemonStopOutcome } from './daemon/stop-running-daemons'
import { translateMain } from './i18n/main-i18n'

const STOP_BUTTON_INDEX = 0
const CANCEL_BUTTON_INDEX = 1

/** Lines describing what will end; a null usage is stated as unknown, never shown as zero. */
export function describeTerminalsToStop(usage: TerminalUsage | null): string[] {
  if (!usage) {
    return [
      translateMain(
        'quitAndStopAgents.unknownCount',
        'Orca could not check how many agents are running. There may be some.'
      )
    ]
  }
  if (countTerminals(usage) === 0) {
    return [translateMain('quitAndStopAgents.nothingRunning', 'No terminals are running.')]
  }
  const lines = [
    translateMain('quitAndStopAgents.agentCount', 'Running agents: {{value0}}', {
      value0: usage.agents
    }),
    translateMain(
      'quitAndStopAgents.commandCount',
      'Terminals running another command: {{value0}}',
      { value0: usage.commands }
    ),
    translateMain('quitAndStopAgents.idleCount', 'Terminals waiting for input: {{value0}}', {
      value0: usage.idleShells
    })
  ]
  if (usage.unidentified > 0) {
    lines.push(
      translateMain(
        'quitAndStopAgents.unidentifiedCount',
        'Terminals Orca could not check: {{value0}}',
        { value0: usage.unidentified }
      )
    )
  }
  return lines
}

function showDialog(
  window: BrowserWindow | null,
  options: MessageBoxOptions
): Promise<Electron.MessageBoxReturnValue> {
  // Why: a sheet on a hidden or minimized window would never be seen.
  return window && !window.isDestroyed() && window.isVisible() && !window.isMinimized()
    ? dialog.showMessageBox(window, options)
    : dialog.showMessageBox(options)
}

export async function confirmStoppingAgents(
  window: BrowserWindow | null,
  usage: TerminalUsage | null
): Promise<boolean> {
  const { response } = await showDialog(window, {
    type: 'warning',
    buttons: [
      translateMain('quitAndStopAgents.confirm', 'Stop All and Quit'),
      translateMain('quitAndStopAgents.cancel', 'Cancel')
    ],
    defaultId: CANCEL_BUTTON_INDEX,
    cancelId: CANCEL_BUTTON_INDEX,
    noLink: true,
    message: translateMain('quitAndStopAgents.title', 'Stop all agents and quit Orca?'),
    detail: [
      ...describeTerminalsToStop(usage),
      '',
      translateMain(
        'quitAndStopAgents.scope',
        'Every terminal this Orca runs on this computer ends, including commands agents started in the background. Tabs are kept. The conversation of an agent that was working reopens with its tab next time, but you have to tell it to carry on. Reopen finished conversations from Agent Session History.'
      ),
      translateMain(
        'quitAndStopAgents.remoteScope',
        'Terminals on SSH hosts and remote Orca servers are not stopped.'
      )
    ].join('\n')
  })
  return response === STOP_BUTTON_INDEX
}

function describeLeftover(outcome: DaemonStopOutcome): string {
  if (outcome.status !== 'stopped') {
    return translateMain(
      'quitAndStopAgents.daemonLeft',
      'Terminal daemon v{{value0}} (pid {{value1}}) is still running.',
      { value0: outcome.protocolVersion, value1: outcome.pid ?? '?' }
    )
  }
  if (!outcome.descendantsChecked) {
    return translateMain(
      'quitAndStopAgents.commandsUnchecked',
      'Orca could not check whether commands started by the terminals have ended.'
    )
  }
  return translateMain('quitAndStopAgents.commandsLeft', 'Still running: pid {{value0}}', {
    value0: outcome.survivingPids.join(', ')
  })
}

/** Tells the user what outlived the stop; a null outcome means the stop itself failed. */
export async function reportAgentsLeftRunning(
  outcomes: readonly DaemonStopOutcome[] | null
): Promise<void> {
  const leftovers = outcomes?.filter((outcome) => !isFullyStopped(outcome))
  if (leftovers?.length === 0) {
    return
  }
  await showDialog(null, {
    type: 'error',
    message: translateMain('quitAndStopAgents.failedTitle', 'Some agents may still be running'),
    detail: leftovers
      ? leftovers.map(describeLeftover).join('\n')
      : translateMain('quitAndStopAgents.failed', 'Orca could not stop the terminal daemon.')
  })
}
