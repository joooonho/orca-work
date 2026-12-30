// `pnpm work:prebuild`: build the next version while the work app keeps running, so that the next
// `pnpm work:start` only swaps directories instead of building.
//
// Exits 3 without building when the upgrade also needs `pnpm install`.
import os from 'node:os'
import path from 'node:path'
import { repoRoot } from './electron-dev-launch-prep.mjs'
import { computeWorkBuildSignature } from './work-build-signature.mjs'
import { stageWorkBuild } from './work-build-stage.mjs'
import { findPrebuiltWorkBuild, isInstalledWorkBuildFresh } from './work-build-swap.mjs'
import { getPendingInstallReason } from './work-dependency-state.mjs'
import { scrubInheritedWorkLaunchEnv } from './work-launch-inherited-env.mjs'

function log(message) {
  console.error(`[orca-work] ${message}`)
}

async function main() {
  // Why: this is normally typed in a terminal of the running app, whose electron-vite env would
  // otherwise leak into the build.
  scrubInheritedWorkLaunchEnv(process.env, repoRoot)

  const installReason = getPendingInstallReason(repoRoot)
  if (installReason) {
    log(`Not prebuilding: ${installReason}.`)
    log(
      '`pnpm install` can replace Electron and node-pty files the running app and daemon still use.'
    )
    log('Stop the app first, then run `pnpm install` and `pnpm work:start`.')
    return 3
  }

  const outDir = path.join(repoRoot, 'out')
  const signature = await computeWorkBuildSignature(repoRoot)
  if (isInstalledWorkBuildFresh(outDir, signature)) {
    log('The installed build already matches the sources; nothing to prebuild.')
    return 0
  }
  if (findPrebuiltWorkBuild(outDir, signature)) {
    log('A matching build is already waiting for the next start.')
    return 0
  }

  // Why: leave the CPU to the running app and its agents.
  os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL)
  try {
    const { sourcesUnchanged } = await stageWorkBuild({ repoRoot, outDir, log })
    if (!sourcesUnchanged) {
      log('Sources changed during the build, so the next start would rebuild. Run this again.')
      return 1
    }
  } catch (error) {
    log(`Prebuild failed; the running app was not touched. ${error?.message ?? error}`)
    return 1
  }
  log('Ready. The next `pnpm work:start` switches to this build.')
  return 0
}

process.exit(await main())
