// The line `pnpm work:start` leaves behind when the app is gone but its agents are not.
import path from 'node:path'
import { getDevUserDataPath, repoRoot } from './electron-dev-launch-prep.mjs'
import { loadDaemonControl } from './load-daemon-control.mjs'

function quoteForShell(value) {
  return `'${value.replaceAll("'", "'\\''")}'`
}

/** Why the override is spelled out: without it, work:stop would target the default profile. */
export function workStopCommand(profileOverride) {
  return profileOverride
    ? `ORCA_DEV_USER_DATA_PATH=${quoteForShell(profileOverride)} pnpm work:stop`
    : 'pnpm work:stop'
}

/** @returns {Promise<string | null>} null when nothing was left running */
export async function describeAgentsLeftRunning({
  userDataPath = getDevUserDataPath(),
  profileOverride = process.env.ORCA_DEV_USER_DATA_PATH,
  loadControl = () => loadDaemonControl(repoRoot)
} = {}) {
  const command = workStopCommand(profileOverride)
  try {
    const control = await loadControl()
    const daemons = await control.findRunningDaemons(path.join(userDataPath, 'daemon'))
    const usage = control.sumTerminalUsage(daemons.map((daemon) => daemon.usage))
    if (!usage) {
      return `Agents may still be running in the background. \`${command}\` ends them.`
    }
    const count = control.countTerminals(usage)
    return count === 0
      ? null
      : `Agents and terminals keep running in the background (${count} live). \`${command}\` ends them.`
  } catch {
    return `Could not check whether agents are still running. \`${command}\` shows and ends them.`
  }
}
