// `pnpm work:stop`: end the agents and the terminal daemon that outlive the work app.
//
// Refuses while the app is running; use its menu item "Quit and Stop All Agents..." instead.
//
// Usage: pnpm work:stop [--yes]
//   ORCA_DEV_USER_DATA_PATH  profile override (default: the orca-dev profile)
//   REMOTE_DEBUGGING_PORT    debug port of the app to look for (default 9378)
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { getDevUserDataPath, repoRoot } from './electron-dev-launch-prep.mjs'
import { loadDaemonControl } from './load-daemon-control.mjs'
import { findRunningWorkApp } from './running-work-app.mjs'

export const EXIT_STOPPED = 0
export const EXIT_LEFTOVERS = 1
export const EXIT_USAGE = 2
export const EXIT_APP_RUNNING = 3
export const EXIT_NOT_CONFIRMED = 4

const DEFAULT_DEBUG_PORT = 9378

async function askOnTerminal(question) {
  const prompt = createInterface({ input: process.stdin, output: process.stderr })
  try {
    return /^y(es)?$/i.test((await prompt.question(question)).trim())
  } catch {
    // Ctrl+D or Ctrl+C at the prompt.
    return false
  } finally {
    prompt.close()
  }
}

function describeDaemon(control, daemon) {
  const identity = `daemon v${daemon.protocolVersion} (pid ${daemon.pid ?? 'unknown'})`
  if (!daemon.usage) {
    return `${identity}: did not answer, so its terminals could not be counted`
  }
  const { agents, commands, idleShells, unidentified } = daemon.usage
  return (
    `${identity}: ${control.countTerminals(daemon.usage)} live terminals ` +
    `(${agents} agents, ${commands} other commands, ${idleShells} waiting for input` +
    `${unidentified > 0 ? `, ${unidentified} unidentified` : ''})`
  )
}

function describeLeftover(outcome) {
  const identity = `daemon v${outcome.protocolVersion} (pid ${outcome.pid ?? 'unknown'})`
  if (outcome.status === 'caller-inside') {
    return `${identity}: not stopped, because this command runs in one of its terminals.`
  }
  const problems = []
  if (outcome.status === 'still-running') {
    problems.push('is still running')
  }
  if (outcome.survivingPids.length > 0) {
    problems.push(`left commands running: pid ${outcome.survivingPids.join(', ')}`)
  }
  if (!outcome.descendantsChecked) {
    problems.push('may have left commands running; the process list could not be read')
  }
  return `${identity}: ${problems.join('; ')}.`
}

export async function stopWorkAgents({
  userDataPath,
  debugPort,
  assumeYes,
  canPrompt,
  log,
  ask = askOnTerminal,
  loadControl = () => loadDaemonControl(repoRoot),
  findRunningApp = findRunningWorkApp
}) {
  const refuseIfAppRuns = async () => {
    const sign = await findRunningApp({ userDataPath, debugPort })
    if (sign) {
      log(`Orca is running on this profile (${sign}). Nothing was stopped.`)
      log('Use "Quit and Stop All Agents..." in the app menu instead.')
    }
    return sign !== null
  }

  log(`Profile: ${userDataPath}`)
  if (await refuseIfAppRuns()) {
    return EXIT_APP_RUNNING
  }
  const control = await loadControl()
  const runtimeDir = path.join(userDataPath, 'daemon')
  const daemons = await control.findRunningDaemons(runtimeDir)
  if (daemons.length === 0) {
    log('No terminal daemon is running; nothing to stop.')
    return EXIT_STOPPED
  }
  for (const daemon of daemons) {
    log(describeDaemon(control, daemon))
  }

  if (!assumeYes) {
    if (!canPrompt) {
      log('Cannot ask for confirmation here. Nothing was stopped; pass --yes to stop them.')
      return EXIT_NOT_CONFIRMED
    }
    if (!(await ask('[orca-work] Stop all of them? [y/N] '))) {
      log('Nothing was stopped.')
      return EXIT_NOT_CONFIRMED
    }
    // Why again: the app may have been started while the question was open.
    if (await refuseIfAppRuns()) {
      return EXIT_APP_RUNNING
    }
  }

  const outcomes = await control.stopRunningDaemons(runtimeDir)
  const leftovers = outcomes.filter((outcome) => !control.isFullyStopped(outcome))
  for (const outcome of leftovers) {
    log(describeLeftover(outcome))
  }
  const remaining = await control.findRunningDaemons(runtimeDir)
  if (leftovers.length > 0 || remaining.length > 0) {
    log('Not everything was stopped.')
    return EXIT_LEFTOVERS
  }
  log('Stopped. No daemon, agent, or command from its terminals is left.')
  return EXIT_STOPPED
}

function parsePort(raw) {
  const port = Number(raw)
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : null
}

async function main() {
  const log = (message) => console.error(`[orca-work] ${message}`)
  const args = process.argv.slice(2)
  const debugPort = parsePort(process.env.REMOTE_DEBUGGING_PORT || DEFAULT_DEBUG_PORT)
  if (args.some((arg) => arg !== '--yes') || debugPort === null) {
    console.error('Usage: [REMOTE_DEBUGGING_PORT=<port>] pnpm work:stop [--yes]')
    return EXIT_USAGE
  }
  return stopWorkAgents({
    userDataPath: getDevUserDataPath(),
    debugPort,
    assumeYes: args.includes('--yes'),
    canPrompt: Boolean(process.stdin.isTTY && process.stderr.isTTY),
    log
  })
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  process.exit(await main())
}
