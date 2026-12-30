// Builds the app and the CLI into out/.work-prebuilt without touching the files a running app uses.
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  constants,
  cpSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { computeWorkBuildSignature } from './work-build-signature.mjs'
import { BUILD_STAMP, CLI_LOADER, createCliLoader, workBuildPaths } from './work-build-swap.mjs'

const COMMONJS_PACKAGE_JSON = `${JSON.stringify({ name: 'orca-compiled-output', type: 'commonjs', private: true }, null, 2)}\n`

function runNode(args, repoRoot) {
  execFileSync(process.execPath, args, { cwd: repoRoot, stdio: 'inherit', env: process.env })
}

function compileCli(repoRoot, cliBuildDir) {
  const typescriptPackage = createRequire(import.meta.url).resolve('typescript/package.json')
  runNode(
    [
      path.join(path.dirname(typescriptPackage), 'bin', 'tsc'),
      '-p',
      path.join('config', 'tsconfig.cli.json'),
      '--outDir',
      cliBuildDir,
      '--composite',
      'false',
      '--incremental',
      'false'
    ],
    repoRoot
  )
}

function bundleApp(repoRoot, buildDir) {
  const builder = path.join(repoRoot, 'config', 'scripts', 'run-electron-vite-build.mjs')
  runNode([builder, '--outDir', buildDir], repoRoot)
}

function finishCliBuild(repoRoot, buildDir, cliBuildDir) {
  // Why the bundled main: it holds the plain-Node entries the CLI starts (codex grant), which tsc
  // does not emit. The CLI has always loaded its hook modules from there.
  rmSync(path.join(cliBuildDir, 'main'), { recursive: true, force: true })
  cpSync(path.join(buildDir, 'main'), path.join(cliBuildDir, 'main'), {
    recursive: true,
    mode: constants.COPYFILE_FICLONE
  })
  writeFileSync(path.join(cliBuildDir, 'package.json'), COMMONJS_PACKAGE_JSON)
  const cliEntry = path.join(cliBuildDir, 'cli', 'index.js')
  chmodSync(cliEntry, 0o755)
  execFileSync(process.execPath, [cliEntry, '--help'], { cwd: repoRoot, stdio: 'ignore' })
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

function removeAbandonedBuilds(prebuiltDir) {
  for (const name of readdirSync(prebuiltDir)) {
    const pid = Number(/^building-(\d+)$/.exec(name)?.[1])
    if (pid && (pid === process.pid || !isProcessAlive(pid))) {
      rmSync(path.join(prebuiltDir, name), { recursive: true, force: true })
    }
  }
}

/**
 * Leaves a complete build in out/.work-prebuilt/ready, or throws and leaves `ready` as it was.
 * Returns whether the sources stayed the same while it was building.
 */
export async function stageWorkBuild({
  repoRoot,
  outDir,
  log,
  tolerateCliFailure = false,
  steps = { compileCli, bundleApp, finishCliBuild }
}) {
  const { prebuiltDir, readyDir } = workBuildPaths(outDir)
  mkdirSync(prebuiltDir, { recursive: true })
  removeAbandonedBuilds(prebuiltDir)
  const buildDir = path.join(prebuiltDir, `building-${process.pid}`)
  const cliBuildDir = path.join(buildDir, 'cli-build')
  // Why before building: a file edited halfway through must make this build count as stale.
  const signature = await computeWorkBuildSignature(repoRoot)

  const buildCliStep = (step) => {
    try {
      step()
      return true
    } catch (error) {
      if (!tolerateCliFailure) {
        throw error
      }
      log(`CLI build failed; keeping the current orca CLI. ${error?.message ?? error}`)
      return false
    }
  }

  try {
    mkdirSync(buildDir, { recursive: true })
    log('Building the orca CLI...')
    let hasCli = buildCliStep(() => steps.compileCli(repoRoot, cliBuildDir))
    log('Building main, preload, and the production renderer bundle...')
    steps.bundleApp(repoRoot, buildDir)
    hasCli &&= buildCliStep(() => steps.finishCliBuild(repoRoot, buildDir, cliBuildDir))
    if (hasCli) {
      const buildId = `${signature.slice(0, 12)}-${Date.now().toString(36)}`
      mkdirSync(path.join(buildDir, path.dirname(CLI_LOADER)), { recursive: true })
      writeFileSync(path.join(buildDir, CLI_LOADER), createCliLoader(buildId), { mode: 0o755 })
    } else {
      rmSync(cliBuildDir, { recursive: true, force: true })
    }
    const stamp = { signature, builtAt: new Date().toISOString() }
    writeFileSync(path.join(buildDir, BUILD_STAMP), `${JSON.stringify(stamp)}\n`)
    rmSync(readyDir, { recursive: true, force: true })
    renameSync(buildDir, readyDir)
  } catch (error) {
    rmSync(buildDir, { recursive: true, force: true })
    throw error
  }
  return { sourcesUnchanged: (await computeWorkBuildSignature(repoRoot)) === signature }
}
