import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../caller-process-ancestry', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  realCallerProcessProbe: { listAncestors: () => [], readClaudeSession: () => null }
}))
const printResult = vi.hoisted(() => vi.fn())
vi.mock('../format', () => ({ printResult }))

import { formatWorkerRead, ORCHESTRATION_WORKER_HANDLERS } from './orchestration-workers'

const call = vi.fn()

async function run(command: string, flags: Record<string, string>) {
  await ORCHESTRATION_WORKER_HANDLERS[command]({
    flags: new Map(Object.entries(flags)),
    client: { call, isRemote: false },
    cwd: '/tmp',
    json: false
  } as never)
}

describe('orchestration worker commands', () => {
  beforeEach(() => {
    call.mockReset()
    printResult.mockReset()
  })

  it('worker-start passes the flags on and does not claim a queued task arrived', async () => {
    call.mockResolvedValue({
      result: {
        taskId: 'task_1',
        dispatchId: 'ctx_1',
        handle: 'term_w',
        created: true,
        delivery: { state: 'queued', via: 'hook-or-terminal-input' }
      }
    })
    await run('orchestration worker-start', { worktree: 'id:w', spec: 'do it', from: 'term_pm' })
    expect(call).toHaveBeenCalledWith(
      'orchestration.workerStart',
      expect.objectContaining({ worktree: 'id:w', spec: 'do it', from: 'term_pm' })
    )
    const [result, , format] = printResult.mock.calls[0]
    expect(format(result.result)).toMatch(/^Started worker term_w .*queued; .*may type it/)
  })

  it('worker-read shows the note, the turns and the last error', async () => {
    const text = formatWorkerRead({
      handle: 'term_w',
      dispatch: {
        id: 'ctx_1',
        taskId: 'task_1',
        status: 'dispatched',
        note: 'half way',
        noteAt: '2026-12-22T05:00:00.000Z'
      },
      source: 'transcript',
      turns: [
        {
          startedAt: '2026-12-22T05:00:00.000Z',
          prompt: 'go',
          entries: [
            { kind: 'text', text: 'Looking.' },
            { kind: 'tool', name: 'Bash', input: 'ls' }
          ]
        }
      ],
      lastError: { at: null, text: 'Exit code 1' },
      truncated: false
    })
    for (const part of ['half way', 'Looking.', '[Bash] ls', 'Exit code 1', '[dispatched]']) {
      expect(text).toContain(part)
    }
  })
})
