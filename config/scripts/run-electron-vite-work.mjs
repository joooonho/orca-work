// `pnpm work:start`: run the day-to-day Orca from the production renderer bundle
// (no Vite dev server, no React dev build, no StrictMode double effects) while
// keeping everything `pnpm dev` set up: the orca-dev profile, the orca-dev CLI,
// the dev Dock identity, and a fixed remote-debugging port.
//
// Stopping it (Ctrl+C, SIGTERM) leaves the terminal daemon and its agents running; the next start
// reattaches to them. Run `pnpm work:prebuild` first to keep that gap short, or `pnpm work:stop` to
// end the agents as well.
//
// Usage: pnpm work:start [--rebuild | --skip-build]
//   REMOTE_DEBUGGING_PORT  debug port (default 9378)
//   ORCA_DEV_USER_DATA_PATH  profile override (default: the orca-dev profile)
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import {
  getDevUserDataPath,
  isPortFree,
  prepareDevCliWrapper,
  prepareMacDevElectronApp,
  repoRoot,
  runElectronViteCli,
  seedDevInstanceIdentityEnv
} from './electron-dev-launch-prep.mjs'
import { describeAgentsLeftRunning } from './agents-left-running-notice.mjs'
import { computeWorkBuildSignature } from './work-build-signature.mjs'
import { stageWorkBuild } from './work-build-stage.mjs'
import {
  findPrebuiltWorkBuild,
  hasRunnableApp,
  installPrebuiltWorkBuild,
  isInstalledWorkBuildFresh,
  rollBackUnfinishedSwap
} from './work-build-swap.mjs'
import { scrubInheritedWorkLaunchEnv } from './work-launch-inherited-env.mjs'

// Why: typed inside an Orca terminal, this command inherits that app's runtime identity; the new
// app's terminals would otherwise point their orca CLI and agent hooks back at it.
const scrubbedEnvKeys = scrubInheritedWorkLaunchEnv(process.env, repoRoot)

const DEFAULT_DEBUG_PORT = 9378
const outDir = path.join(repoRoot, 'out')

const args = process.argv.slice(2)
const forceRebuild = args.includes('--rebuild')
const skipBuild = args.includes('--skip-build')
const unknownArgs = args.filter((arg) => arg !== '--rebuild' && arg !== '--skip-build')
if (unknownArgs.length > 0 || (forceRebuild && skipBuild)) {
  console.error('Usage: pnpm work:start [--rebuild | --skip-build]')
  process.exit(2)
}

function log(message) {
  console.error(`[orca-work] ${message}`)
}

if (scrubbedEnvKeys.length > 0) {
  log(`Ignoring inherited launch environment: ${scrubbedEnvKeys.join(', ')}`)
}

function parsePort(raw) {
  const port = Number.parseInt(raw, 10)
  return Number.isInteger(port) && port > 0 && port < 65536 && String(port) === raw.trim()
    ? port
    : null
}

/** Installs the finished build in `ready`; if that fails, the previous build stays launchable. */
function switchToReadyBuild() {
  const startedAt = Date.now()
  try {
    installPrebuiltWorkBuild(outDir)
    log(`Switched to the new build in ${Date.now() - startedAt}ms.`)
  } catch (error) {
    log(`Could not switch to the new build: ${error?.message ?? error}`)
    if (!hasRunnableApp(outDir)) {
      process.exit(1)
    }
    log('The previous build was put back; starting that one.')
  }
}

async function prepareWorkBuild() {
  const signature = await computeWorkBuildSignature(repoRoot)
  if (!forceRebuild) {
    if (isInstalledWorkBuildFresh(outDir, signature)) {
      log('Build output is up to date; skipping the build.')
      return
    }
    if (findPrebuiltWorkBuild(outDir, signature)) {
      log('Using the build made by `pnpm work:prebuild`.')
      switchToReadyBuild()
      return
    }
  }
  try {
    // Why tolerate a CLI failure: a stale CLI should not keep the app itself from starting.
    await stageWorkBuild({ repoRoot, outDir, log, tolerateCliFailure: true })
  } catch (error) {
    log(`Build failed: ${error?.message ?? error}`)
    log('out/ still holds the previous build; `pnpm work:start --skip-build` starts it.')
    process.exit(1)
  }
  switchToReadyBuild()
}

const envPort = process.env.REMOTE_DEBUGGING_PORT
const debugPort = envPort ? parsePort(envPort) : DEFAULT_DEBUG_PORT
if (debugPort === null) {
  log(`Invalid REMOTE_DEBUGGING_PORT=${JSON.stringify(envPort)}.`)
  process.exit(2)
}
// Why: unpackaged runs skip the single-instance lock, so a busy port usually means Orca is already
// up on this profile; a second instance would race it over the same session and runtime files.
if (!(await isPortFree(debugPort))) {
  log(
    `Port ${debugPort} is already in use — another Orca is probably running on this profile. Not starting a second instance.`
  )
  process.exit(1)
}

if (rollBackUnfinishedSwap(outDir)) {
  log('An earlier switch to a new build did not finish; the previous build was put back.')
}

if (skipBuild) {
  if (!hasRunnableApp(outDir)) {
    log('No build output found; run without --skip-build first.')
    process.exit(1)
  }
} else {
  await prepareWorkBuild()
}

if (!existsSync(path.join(repoRoot, 'out', 'cli', 'index.js'))) {
  log('out/cli/index.js is missing, so the orca-dev CLI will not work. Run `pnpm run build:cli`.')
}

prepareDevCliWrapper()
seedDevInstanceIdentityEnv()
prepareMacDevElectronApp()
log(`Profile: ${getDevUserDataPath()}`)
log(`Remote debugging on http://127.0.0.1:${debugPort}`)

// Why set here: after the env scrub above, and only for this launch. The app deletes it on startup so
// its terminals never see it (consumeKeepDaemonLaunchMarker).
process.env.ORCA_KEEP_DAEMON_ON_PARENT_SHUTDOWN = '1'

const require = createRequire(import.meta.url)
const electronViteCli = path.join(
  path.dirname(require.resolve('electron-vite/package.json')),
  'bin',
  'electron-vite.js'
)
// Why: preview only forwards REMOTE_DEBUGGING_PORT in dev mode, so pass the flag through to Electron explicitly.
runElectronViteCli(
  electronViteCli,
  ['preview', '--skipBuild', '--', `--remote-debugging-port=${debugPort}`],
  {
    beforeExit: async () => {
      const notice = await describeAgentsLeftRunning()
      if (notice) {
        log(notice)
      }
    }
  }
)
