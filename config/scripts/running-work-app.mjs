// Tells whether an Orca app is running on a profile, without trusting any single trace of it.
import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { isPortFree } from './electron-dev-launch-prep.mjs'

function readProcessTable() {
  return execFileSync('ps', ['-axww', '-o', 'pid=,command='], {
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 32 * 1024 * 1024
  })
}

function parseProcessTable(output) {
  return output.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line)
    return match ? [{ pid: Number(match[1]), command: match[2] }] : []
  })
}

function profileSpellings(userDataPath) {
  const spellings = new Set([userDataPath, path.resolve(userDataPath)])
  try {
    spellings.add(realpathSync(userDataPath))
  } catch {
    // A profile that does not exist has no app either; the other checks still run.
  }
  return [...spellings]
}

/** Chromium passes the profile to every helper process, whichever command started the app. */
function usesProfile(command, spellings) {
  return spellings.some((profile) => {
    const flag = `--user-data-dir=${profile}`
    const end = command.indexOf(flag) + flag.length
    return command.includes(flag) && (end === command.length || command.startsWith(' --', end))
  })
}

function readRuntimePid(userDataPath) {
  try {
    const { pid } = JSON.parse(readFileSync(path.join(userDataPath, 'orca-runtime.json'), 'utf8'))
    return Number.isInteger(pid) && pid > 0 ? pid : null
  } catch {
    return null
  }
}

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

/**
 * Why a reason and not a boolean: a wrong "not running" would end agents under a live app, so every
 * sign counts and an unreadable process table counts too.
 * @returns {Promise<string | null>} why the app counts as running, or null when it is not
 */
export async function findRunningWorkApp({
  userDataPath,
  debugPort,
  platform = process.platform,
  readProcesses = readProcessTable,
  isPortAvailable = isPortFree
}) {
  const runtimePid = readRuntimePid(userDataPath)
  if (platform === 'win32') {
    if (runtimePid !== null && isAlive(runtimePid)) {
      return `pid ${runtimePid}`
    }
  } else {
    let processes
    try {
      processes = parseProcessTable(readProcesses())
    } catch (error) {
      return `could not list processes (${error?.message ?? error})`
    }
    const spellings = profileSpellings(userDataPath)
    const owner = processes.find(
      ({ pid, command }) =>
        usesProfile(command, spellings) ||
        // Why the name check: a crashed app leaves its pid behind, and the pid may be reused.
        (pid === runtimePid && /electron|orca/i.test(command))
    )
    if (owner) {
      return `pid ${owner.pid}`
    }
  }
  // Why the port too: it opens before the app has helpers or runtime metadata.
  return (await isPortAvailable(debugPort)) ? null : `port ${debugPort} is in use`
}
