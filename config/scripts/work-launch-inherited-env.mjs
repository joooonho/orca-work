// Which inherited environment variables `pnpm work:start` drops before launching.
// Typing the command inside an Orca terminal hands it that app's runtime identity.
import path from 'node:path'

// Why: an Orca terminal inherits its dev app's electron-vite env; ELECTRON_RENDERER_URL alone makes
// the window load that app's Vite dev server instead of out/renderer, and ELECTRON_RUN_AS_NODE
// boots Electron as plain Node.
const ELECTRON_RUNNER_KEYS = [
  'ELECTRON_RUN_AS_NODE',
  'ELECTRON_RENDERER_URL',
  'NODE_ENV_ELECTRON_VITE',
  'ELECTRON_CLI_ARGS',
  'ELECTRON_ENTRY',
  'ELECTRON_EXEC_PATH',
  'V8_INSPECTOR_PORT',
  'V8_INSPECTOR_BRK_PORT'
]

export const DEV_INSTANCE_IDENTITY_KEYS = [
  'ORCA_DEV_REPO_ROOT',
  'ORCA_DEV_INSTANCE_KEY',
  'ORCA_DEV_BRANCH',
  'ORCA_DEV_WORKTREE_NAME',
  'ORCA_DEV_INSTANCE_LABEL',
  'ORCA_DEV_DOCK_TITLE'
]

// Why: the profile override is a deliberate launch input (REMOTE_DEBUGGING_PORT is not ORCA_*).
const KEPT_ORCA_KEYS = new Set(['ORCA_DEV_USER_DATA_PATH'])

function isSameCheckoutIdentity(env, repoRoot) {
  return !env.ORCA_DEV_REPO_ROOT || path.resolve(env.ORCA_DEV_REPO_ROOT) === repoRoot
}

/**
 * Deletes inherited launch-identity variables from `env` in place and returns the removed names.
 * Every other ORCA_* value (ORCA_USER_DATA_PATH, ORCA_AGENT_HOOK_*, ORCA_TERMINAL_HANDLE, ...)
 * belongs to the app the command was typed in; left in place, the new app's terminals would
 * inherit it and their orca CLI and agent hooks would reach that app instead.
 */
export function scrubInheritedWorkLaunchEnv(env, repoRoot) {
  const keepDevIdentity = isSameCheckoutIdentity(env, repoRoot)
  const removed = []
  for (const key of Object.keys(env)) {
    const isElectronRunnerKey = ELECTRON_RUNNER_KEYS.includes(key)
    const isOrcaKey = key.startsWith('ORCA_') && !KEPT_ORCA_KEYS.has(key)
    // Why: identity seeded for another checkout would title this app after that tree.
    const isKeptIdentity = keepDevIdentity && DEV_INSTANCE_IDENTITY_KEYS.includes(key)
    if (isElectronRunnerKey || (isOrcaKey && !isKeptIdentity)) {
      delete env[key]
      removed.push(key)
    }
  }
  return removed.sort()
}
