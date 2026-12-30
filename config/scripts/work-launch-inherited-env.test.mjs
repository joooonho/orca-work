import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { scrubInheritedWorkLaunchEnv } from './work-launch-inherited-env.mjs'

const REPO_ROOT = path.resolve('/repos/orca-under-test')

// What an Orca terminal (here, the work app's) hands to a command typed in it.
function inheritedTerminalEnv() {
  return {
    PATH: '/usr/bin',
    HOME: '/Users/someone',
    REMOTE_DEBUGGING_PORT: '9472',
    ORCA_DEV_USER_DATA_PATH: '/tmp/orca-a',
    ORCA_USER_DATA_PATH: '/Users/someone/Library/Application Support/orca-work',
    ORCA_AGENT_HOOK_PORT: '51234',
    ORCA_AGENT_HOOK_TOKEN: 'token',
    ORCA_AGENT_HOOK_ENDPOINT: 'http://127.0.0.1:51234/hook',
    ORCA_AGENT_HOOK_VERSION: '3',
    ORCA_AGENT_HOOK_ENV: 'production',
    ORCA_TERMINAL_HANDLE: 'term_1',
    ORCA_PANE_KEY: 'tab:1',
    ORCA_TAB_ID: 'tab',
    ORCA_WORKTREE_ID: 'repo::/wt',
    ORCA_WORKTREE_PATH: '/wt',
    ORCA_ROOT_PATH: '/wt',
    ORCA_WORKSPACE_ID: 'ws',
    ORCA_PROJECT_GROUP_ID: 'group',
    ORCA_CLI_COMMAND: 'orca-dev',
    ORCA_APP_EXECUTABLE: '/Applications/Orca.app',
    ORCA_ORIG_ZDOTDIR: '/Users/someone',
    ORCA_SHELL_READY_MARKER: '1',
    ORCA_ATTRIBUTION_SHIM_DIR: '/shim',
    ORCA_DEV_MACOS_BUNDLE_ID: 'com.stablyai.orca.dev.other',
    ELECTRON_RUN_AS_NODE: '1',
    ELECTRON_RENDERER_URL: 'http://localhost:5173',
    NODE_ENV_ELECTRON_VITE: 'development',
    ELECTRON_CLI_ARGS: '[]',
    ELECTRON_ENTRY: 'out/main/index.js',
    ELECTRON_EXEC_PATH: '/electron',
    V8_INSPECTOR_PORT: '9229',
    V8_INSPECTOR_BRK_PORT: '9230'
  }
}

describe('scrubInheritedWorkLaunchEnv', () => {
  it('drops the parent app runtime identity but keeps deliberate launch inputs', () => {
    const env = inheritedTerminalEnv()
    const removed = scrubInheritedWorkLaunchEnv(env, REPO_ROOT)

    expect(env).toEqual({
      PATH: '/usr/bin',
      HOME: '/Users/someone',
      REMOTE_DEBUGGING_PORT: '9472',
      ORCA_DEV_USER_DATA_PATH: '/tmp/orca-a'
    })
    expect(removed).toEqual(
      Object.keys(inheritedTerminalEnv())
        .filter((key) => !(key in env))
        .sort()
    )
    expect(removed).toContain('ORCA_USER_DATA_PATH')
    expect(removed).toContain('ORCA_AGENT_HOOK_TOKEN')
  })

  it('removes any future ORCA_* variable by default', () => {
    const env = { ORCA_SOMETHING_NEW: '1', ORCA_DEV_USER_DATA_PATH: '/tmp/p' }
    expect(scrubInheritedWorkLaunchEnv(env, REPO_ROOT)).toEqual(['ORCA_SOMETHING_NEW'])
    expect(env).toEqual({ ORCA_DEV_USER_DATA_PATH: '/tmp/p' })
  })

  it('keeps dev instance identity seeded for this checkout', () => {
    const env = {
      ORCA_DEV_REPO_ROOT: `${REPO_ROOT}${path.sep}`,
      ORCA_DEV_INSTANCE_KEY: REPO_ROOT,
      ORCA_DEV_BRANCH: 'main',
      ORCA_DEV_WORKTREE_NAME: 'orca-under-test',
      ORCA_DEV_INSTANCE_LABEL: 'orca-under-test @ main',
      ORCA_DEV_DOCK_TITLE: 'Orca: main'
    }
    expect(scrubInheritedWorkLaunchEnv(env, REPO_ROOT)).toEqual([])
    expect(Object.keys(env)).toHaveLength(6)
  })

  it('drops dev instance identity seeded for another checkout', () => {
    const env = {
      ORCA_DEV_REPO_ROOT: path.resolve('/repos/other-tree'),
      ORCA_DEV_INSTANCE_KEY: 'other',
      ORCA_DEV_BRANCH: 'work/daily-stable',
      ORCA_DEV_WORKTREE_NAME: 'other-tree',
      ORCA_DEV_INSTANCE_LABEL: 'other-tree',
      ORCA_DEV_DOCK_TITLE: 'Orca: work/daily-stable'
    }
    expect(scrubInheritedWorkLaunchEnv(env, REPO_ROOT)).toEqual([
      'ORCA_DEV_BRANCH',
      'ORCA_DEV_DOCK_TITLE',
      'ORCA_DEV_INSTANCE_KEY',
      'ORCA_DEV_INSTANCE_LABEL',
      'ORCA_DEV_REPO_ROOT',
      'ORCA_DEV_WORKTREE_NAME'
    ])
    expect(env).toEqual({})
  })
})
