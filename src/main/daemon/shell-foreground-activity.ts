import { execFile } from 'node:child_process'
import { basename } from 'node:path'

const PS_MAX_BUFFER_BYTES = 32 * 1024 * 1024

type ShellProcessRow = { pid: number; ppid: number; pgid: number; tpgid: number; command: string }

export type ShellProcessTable = {
  byPid: ReadonlyMap<number, ShellProcessRow>
  childrenOf: ReadonlyMap<number, readonly ShellProcessRow[]>
}

export function parseShellProcessTable(output: string): ShellProcessTable {
  const byPid = new Map<number, ShellProcessRow>()
  const childrenOf = new Map<number, ShellProcessRow[]>()
  for (const line of output.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(.+?)\s*$/.exec(line)
    if (!match) {
      continue
    }
    const [pid, ppid, pgid, tpgid] = match.slice(1, 5).map(Number)
    const row = { pid, ppid, pgid, tpgid, command: match[5] }
    byPid.set(pid, row)
    childrenOf.set(ppid, [...(childrenOf.get(ppid) ?? []), row])
  }
  return { byPid, childrenOf }
}

/** Null when the platform has no `ps` or it failed. */
export function readShellProcessTable(timeoutMs: number): Promise<ShellProcessTable | null> {
  if (process.platform === 'win32') {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    execFile(
      'ps',
      ['-axo', 'pid=,ppid=,pgid=,tpgid=,comm='],
      { maxBuffer: PS_MAX_BUFFER_BYTES, timeout: timeoutMs, killSignal: 'SIGKILL' },
      (error, stdout) => resolve(error ? null : parseShellProcessTable(stdout))
    )
  })
}

/**
 * Whether a terminal whose foreground process is named like a shell is really at its prompt.
 * Why: `bash long-job.sh` also reports `bash`, and calling that idle would hide running work.
 * Null when the terminal's process is not in the table.
 */
export function isShellAtPrompt(table: ShellProcessTable, terminalPid: number): boolean | null {
  let shell = table.byPid.get(terminalPid)
  // macOS starts the shell through login(1), which stays as its parent.
  if (shell && basename(shell.command) === 'login') {
    shell = table.childrenOf.get(shell.pid)?.[0]
  }
  if (!shell) {
    return null
  }
  // Children also cover jobs the user sent to the background.
  return shell.pgid === shell.tpgid && !table.childrenOf.has(shell.pid)
}
