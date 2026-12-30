import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrchestrationDb } from '../../orchestration/db'
import { OrcaRuntimeService } from '../../orca-runtime'
import { ORCHESTRATION_METHODS } from './orchestration'
import type { WorkerReadResult } from './orchestration-worker-read'

describe('orchestration.workerRead', () => {
  let dir: string
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService
  let taskId: string
  let dispatchId: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'worker-read-'))
    db = new OrchestrationDb(':memory:')
    runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    taskId = db.createTask({ spec: 'work' }).id
    dispatchId = db.createDispatchContext(taskId, 'term_w').id
    db.recordProgressNote(dispatchId, 'half way')
  })
  afterEach(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  async function read(params: Record<string, unknown>): Promise<WorkerReadResult> {
    const method = ORCHESTRATION_METHODS.find((m) => m.name === 'orchestration.workerRead')!
    return (await method.handler(method.params!.parse(params), {
      runtime
    } as never)) as WorkerReadResult
  }

  it('summarises the transcript with the dispatch and its note', async () => {
    const path = join(dir, 'session.jsonl')
    writeFileSync(
      path,
      [
        { type: 'user', message: { content: 'go' } },
        { type: 'assistant', message: { content: [{ type: 'text', text: 'Working on it.' }] } }
      ]
        .map((entry) => JSON.stringify(entry))
        .join('\n')
    )
    vi.spyOn(runtime, 'getWorkerTranscriptPath').mockReturnValue(path)
    const terminal = vi.spyOn(runtime, 'readTerminal')
    for (const params of [{ task: taskId }, { dispatch: dispatchId }, { terminal: 'term_w' }]) {
      expect(await read(params)).toMatchObject({
        handle: 'term_w',
        source: 'transcript',
        dispatch: { id: dispatchId, status: 'dispatched', note: 'half way' },
        turns: [{ prompt: 'go', entries: [{ kind: 'text', text: 'Working on it.' }] }]
      })
    }
    expect(terminal).not.toHaveBeenCalled()
  })

  it('falls back to the terminal when the transcript is gone', async () => {
    vi.spyOn(runtime, 'getWorkerTranscriptPath').mockReturnValue(join(dir, 'missing.jsonl'))
    vi.spyOn(runtime, 'readTerminal').mockResolvedValue({ tail: ['a', 'b'] } as never)
    expect(await read({ task: taskId })).toMatchObject({ source: 'terminal', screen: 'a\nb' })
  })

  it('still shows the dispatch of a sleeping worker, without waking it', async () => {
    vi.spyOn(runtime, 'getWorkerTranscriptPath').mockReturnValue(null)
    vi.spyOn(runtime, 'readTerminal').mockRejectedValue(new Error('Terminal term_w is asleep'))
    const wake = vi.spyOn(runtime, 'wakeSleepingTerminalIfNeeded')
    expect(await read({ task: taskId })).toMatchObject({
      source: 'none',
      reason: 'Terminal term_w is asleep',
      dispatch: { note: 'half way' }
    })
    expect(wake).not.toHaveBeenCalled()
  })

  it('needs exactly one target and names an unknown one', async () => {
    await expect(read({})).rejects.toThrow('exactly one')
    await expect(read({ task: 'task_none' })).rejects.toThrow('never dispatched')
    await expect(read({ dispatch: 'ctx_none' })).rejects.toThrow('Dispatch not found')
  })
})
