// Loads the app's own daemon discovery and shutdown code into a plain Node script.
import path from 'node:path'
import { build } from 'esbuild'

/**
 * Why bundle the sources here instead of reading out/: `out/` may hold an older build or none, and
 * the scripts must identify and stop daemons by exactly the rules the app uses.
 */
export async function loadDaemonControl(repoRoot) {
  const result = await build({
    stdin: {
      contents:
        "export * from './running-daemon-inventory'\nexport * from './stop-running-daemons'\n",
      resolveDir: path.join(repoRoot, 'src', 'main', 'daemon'),
      loader: 'ts'
    },
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'esm',
    write: false,
    logLevel: 'silent'
  })
  const source = Buffer.from(result.outputFiles[0].contents).toString('base64')
  return import(`data:text/javascript;base64,${source}`)
}
