// Whether node_modules matches pnpm-lock.yaml. Run directly, it exits 1 and prints the reason when
// `pnpm install` is needed.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

function readOrNull(filePath) {
  try {
    return readFileSync(filePath, 'utf8')
  } catch {
    return null
  }
}

/**
 * Returns why `pnpm install` is needed, or null when the installed tree is current.
 * Why compare contents: pnpm keeps the lockfile it installed from (patch hashes included), while
 * mtimes also change on every pull that only touches package.json scripts.
 */
export function getPendingInstallReason(repoRoot) {
  const wanted = readOrNull(path.join(repoRoot, 'pnpm-lock.yaml'))
  if (wanted === null) {
    return 'pnpm-lock.yaml is missing'
  }
  const installed = readOrNull(path.join(repoRoot, 'node_modules', '.pnpm', 'lock.yaml'))
  if (installed === null) {
    return 'dependencies are not installed'
  }
  return installed === wanted ? null : 'pnpm-lock.yaml differs from the installed dependencies'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reason = getPendingInstallReason(path.resolve(import.meta.dirname, '../..'))
  if (reason) {
    console.log(reason)
    process.exit(1)
  }
}
