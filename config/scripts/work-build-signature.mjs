// Content signature of everything a `pnpm work:start` build is made from.
import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'

const WORK_BUILD_INPUTS = [
  'build-plugins',
  'config/tsconfig.cli.json',
  'electron.vite.config.ts',
  'package.json',
  'pnpm-lock.yaml',
  'src/cli',
  'src/main',
  'src/preload',
  'src/relay',
  'src/renderer',
  'src/shared',
  'src/types'
]

const READ_BATCH_SIZE = 64

async function listInputFiles(absolutePath) {
  let stats
  try {
    stats = await stat(absolutePath)
  } catch {
    return []
  }
  if (!stats.isDirectory()) {
    return [absolutePath]
  }
  const entries = await readdir(absolutePath, { withFileTypes: true })
  const nested = await Promise.all(
    entries
      .filter((entry) => entry.name !== 'node_modules' && !entry.name.startsWith('.'))
      .map((entry) => {
        const entryPath = path.join(absolutePath, entry.name)
        return entry.isFile() ? [entryPath] : listInputFiles(entryPath)
      })
  )
  return nested.flat()
}

/**
 * Why contents, not mtimes: a prebuild may finish long before the restart, and a checkout or pull
 * in between can leave newer mtimes on identical files or older ones on changed files.
 */
export async function computeWorkBuildSignature(repoRoot, inputs = WORK_BUILD_INPUTS) {
  const hash = createHash('sha256')
  const listed = await Promise.all(
    inputs.map((input) => listInputFiles(path.join(repoRoot, input)))
  )
  const files = listed.flat().sort()
  for (let start = 0; start < files.length; start += READ_BATCH_SIZE) {
    // Why batches: this runs while the app is down, and opening ~9,000 files one by one takes seconds.
    const batch = files.slice(start, start + READ_BATCH_SIZE)
    const contents = await Promise.all(batch.map((file) => readFile(file)))
    batch.forEach((file, index) => {
      const name = path.relative(repoRoot, file).split(path.sep).join('/')
      hash.update(`${name}\0${contents[index].length}\0`)
      hash.update(contents[index])
    })
  }
  return hash.digest('hex')
}
