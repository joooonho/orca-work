import { spawn, spawnSync, type ChildProcess } from 'node:child_process'

// Why: a pull JSON is tens of KB; anything near this cap is a runaway connector, not a report.
const MAX_STDOUT_BYTES = 16 * 1024 * 1024
const MAX_STDERR_CHARS = 16 * 1024
const FORCE_KILL_DELAY_MS = 2000
// Why: a grandchild that still holds stdout keeps 'close' from ever firing after the connector exits.
export const CONNECTOR_EXIT_SETTLE_GRACE_MS = 1500

export type ConnectorRunRequest = {
  executablePath: string
  args: readonly string[]
  timeoutMs: number
  stdin?: string
  env?: NodeJS.ProcessEnv
  /** Live stderr, so a caller can tell a slow LLM judgement from a hung keychain prompt. */
  onStderr?: (chunk: string) => void
}

export type ConnectorRunResult = {
  exitCode: number | null
  stdout: string
  /** The last MAX_STDERR_CHARS characters. */
  stderr: string
  timedOut: boolean
  /** Set when the process could not start or overflowed its output cap. */
  spawnError: string | null
  durationMs: number
}

export type ConnectorRunner = (request: ConnectorRunRequest) => Promise<ConnectorRunResult>

const runningConnectors = new Set<ChildProcess>()

function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  const pid = child.pid
  if (!pid) {
    child.kill(signal)
    return
  }
  try {
    process.kill(-pid, signal)
  } catch {
    child.kill(signal)
  }
}

function killTreeOnWindows(child: ChildProcess, wait: boolean): void {
  const args = ['/pid', String(child.pid), '/t', '/f']
  try {
    if (wait) {
      spawnSync('taskkill', args, { stdio: 'ignore', windowsHide: true, timeout: 2000 })
      return
    }
    const killer = spawn('taskkill', args, { stdio: 'ignore', windowsHide: true })
    killer.on('error', () => child.kill())
    killer.unref()
  } catch {
    child.kill()
  }
}

/** For app quit: the connector runs in its own process group, so it would outlive Orca. */
export function killRunningConnectors(): number {
  const children = [...runningConnectors]
  for (const child of children) {
    if (process.platform === 'win32') {
      killTreeOnWindows(child, true)
    } else {
      signalGroup(child, 'SIGKILL')
    }
  }
  return children.length
}

/** Runs the connector without a shell; stdout is the JSON contract, stderr is human logs. */
export const runConnectorProcess: ConnectorRunner = (request) => {
  const startedAt = Date.now()
  return new Promise((resolve) => {
    const stdoutChunks: Buffer[] = []
    let stdoutBytes = 0
    let stderr = ''
    let timedOut = false
    let spawnError: string | null = null
    let settled = false
    let closed = false
    const timers: ReturnType<typeof setTimeout>[] = []
    const later = (ms: number, run: () => void): void => {
      const timer = setTimeout(run, ms)
      timer.unref?.()
      timers.push(timer)
    }

    const child = spawn(request.executablePath, [...request.args], {
      // Why: a process group lets a timeout take down anything the connector spawned (the claude CLI).
      detached: process.platform !== 'win32',
      env: request.env ?? process.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    })
    runningConnectors.add(child)

    const settle = (exitCode: number | null): void => {
      if (settled) {
        return
      }
      settled = true
      for (const timer of timers) {
        clearTimeout(timer)
      }
      runningConnectors.delete(child)
      if (!closed && process.platform !== 'win32') {
        // Why: whatever still holds the pipe is an orphan of this run; the group outlives its leader.
        signalGroup(child, 'SIGKILL')
      }
      resolve({
        exitCode: timedOut ? null : exitCode,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr,
        timedOut,
        spawnError,
        durationMs: Date.now() - startedAt
      })
    }

    const killTree = (): void => {
      if (process.platform === 'win32') {
        killTreeOnWindows(child, false)
        return
      }
      signalGroup(child, 'SIGTERM')
      later(FORCE_KILL_DELAY_MS, () => {
        signalGroup(child, 'SIGKILL')
        // Why: neither 'exit' nor 'close' may come after SIGKILL (a stuck grandchild); the run still ends.
        later(CONNECTOR_EXIT_SETTLE_GRACE_MS, () => settle(null))
      })
    }

    later(request.timeoutMs, () => {
      timedOut = true
      killTree()
    })

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBytes += chunk.length
      if (stdoutBytes > MAX_STDOUT_BYTES) {
        if (!spawnError) {
          spawnError = `connector output exceeded ${MAX_STDOUT_BYTES} bytes`
          killTree()
        }
        return
      }
      stdoutChunks.push(chunk)
    })
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      stderr = `${stderr}${chunk}`.slice(-MAX_STDERR_CHARS)
      request.onStderr?.(chunk)
    })
    child.on('error', (error) => {
      spawnError ??= error.message
      closed = true
      settle(null)
    })
    child.on('exit', (code) => {
      later(CONNECTOR_EXIT_SETTLE_GRACE_MS, () => settle(typeof code === 'number' ? code : null))
    })
    child.on('close', (code) => {
      closed = true
      settle(typeof code === 'number' ? code : null)
    })
    // Why: an EPIPE from a connector that exits before reading stdin must not crash main.
    child.stdin?.on('error', () => {})
    child.stdin?.end(request.stdin ?? '')
  })
}
