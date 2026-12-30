import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findClaudeStartupDialog } from './claude-startup-dialog'
import { WORKER_START_TIMEOUT_MS, WorkerStartWatch } from './worker-start-watch'
import type { WorkerReport } from './worker-report'

const TRUST_SCREEN = [
  'Accessing workspace:',
  '/tmp/new-repo',
  'Quick safety check: Is this a project you created or one you trust?',
  '❯ 1. Yes, I trust this folder',
  '  2. No, exit',
  '',
  'Enter to confirm · Esc to cancel',
  ''
]
const DISPATCH = {
  dispatchId: 'ctx_1',
  taskId: 'task_1',
  workerHandle: 'term_w',
  workerPaneKey: 'tab:leaf'
}

describe('findClaudeStartupDialog', () => {
  it('recognises the trust dialog and startup menus by their live footer', () => {
    expect(findClaudeStartupDialog(TRUST_SCREEN)).toBe('trust')
    expect(
      findClaudeStartupDialog([
        'New MCP server found in .mcp.json: jira',
        '❯ 1. Use this MCP server',
        'Enter to confirm · Esc to cancel'
      ])
    ).toBe('startup-menu')
  })

  it('recognises the 2.1.355 trust dialog, which has no numbered choices', () => {
    expect(
      findClaudeStartupDialog([
        ' Trust this folder?',
        ' /tmp/new-repo',
        ' Files here can run code without asking. Learn more',
        ' ❯ No, exit',
        '   Yes, I trust this folder',
        '',
        ' enter to confirm · esc to cancel',
        ''
      ])
    ).toBe('trust')
  })

  it('ignores a shell, an idle prompt and dialog words quoted above a prompt', () => {
    expect(findClaudeStartupDialog([])).toBeNull()
    expect(findClaudeStartupDialog(['~/repo $'])).toBeNull()
    expect(findClaudeStartupDialog([...TRUST_SCREEN, '❯ ', '? for shortcuts'])).toBeNull()
  })
})

describe('WorkerStartWatch', () => {
  let reports: WorkerReport[]
  let screen: () => Promise<string[]>
  let open: boolean
  let watch: WorkerStartWatch

  beforeEach(() => {
    vi.useFakeTimers()
    reports = []
    screen = async () => []
    open = true
    watch = new WorkerStartWatch({
      isDispatchOpen: () => open,
      readScreen: () => screen(),
      report: (report) => reports.push(report)
    })
  })
  afterEach(() => vi.useRealTimers())

  it('releases the terminal and reports nothing once the waiter registers', async () => {
    watch.begin(DISPATCH)
    expect(watch.holdsTerminalInput('tab:leaf')).toBe(true)
    watch.forgetPane('tab:leaf')
    expect(watch.holdsTerminalInput('tab:leaf')).toBe(false)
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS)
    expect(reports).toEqual([])
  })

  it('reports start-blocked for a trust dialog after 180 seconds and keeps holding', async () => {
    screen = async () => TRUST_SCREEN
    watch.begin(DISPATCH)
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS - 1)
    expect(reports).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(reports).toEqual([
      { kind: 'start-blocked', dispatch: DISPATCH, turnKey: 'start', startupDialog: 'trust' }
    ])
    expect(watch.holdsTerminalInput('tab:leaf')).toBe(true)
  })

  it('reports never-ready for any other screen, even an unreadable one', async () => {
    screen = async () => {
      throw new Error('terminal_gone')
    }
    watch.begin(DISPATCH)
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS)
    expect(reports.map((report) => report.kind)).toEqual(['never-ready'])
  })

  it('lets go of the terminal once the dispatch is closed', () => {
    watch.begin(DISPATCH)
    open = false
    expect(watch.holdsTerminalInput('tab:leaf')).toBe(false)
  })

  it('stays quiet when the dispatch was closed meanwhile', async () => {
    watch.begin(DISPATCH)
    open = false
    await vi.advanceTimersByTimeAsync(WORKER_START_TIMEOUT_MS)
    expect(reports).toEqual([])
  })
})
