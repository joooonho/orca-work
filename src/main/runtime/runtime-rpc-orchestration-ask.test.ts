import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createConnection } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'
import { readRuntimeMetadata } from './runtime-metadata'
import { OrcaRuntimeRpcServer } from './runtime-rpc'

async function waitFor(predicate: () => boolean, timeoutMs = 3_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error('timed out waiting for condition')
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

// Why (49 1-2 follow-up): an ask whose CLI was cut off must not swallow the answer that arrives later.
describe('orchestration.ask over the runtime socket', () => {
  it('keeps the socket alive and leaves a late reply unread for hook delivery once the asker hangs up', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'orca-runtime-ask-'))
    const runtime = new OrcaRuntimeService()
    const db = new OrchestrationDb(':memory:')
    runtime.setOrchestrationDb(db)
    vi.spyOn(runtime, 'deliverPendingMessagesForHandle').mockImplementation(() => {})
    const server = new OrcaRuntimeRpcServer({ runtime, userDataPath, keepaliveIntervalMs: 30 })
    await server.start()
    try {
      const metadata = readRuntimeMetadata(userDataPath)!
      const socket = createConnection(metadata.transports[0]!.endpoint)
      const frames: Record<string, unknown>[] = []
      let buffer = ''
      socket.setEncoding('utf8')
      socket.on('data', (chunk: string) => {
        buffer += chunk
        let newline = buffer.indexOf('\n')
        while (newline !== -1) {
          const raw = buffer.slice(0, newline).trim()
          buffer = buffer.slice(newline + 1)
          if (raw) {
            frames.push(JSON.parse(raw) as Record<string, unknown>)
          }
          newline = buffer.indexOf('\n')
        }
      })
      socket.on('error', () => {})
      await new Promise<void>((resolve) => socket.once('connect', () => resolve()))
      socket.write(
        `${JSON.stringify({
          id: 'req_ask',
          authToken: metadata.authToken,
          method: 'orchestration.ask',
          params: { to: 'term_pm', from: 'term_worker', question: 'go on?', timeoutMs: 60_000 }
        })}\n`
      )

      // Why: keepalive frames are what keep the CLI past the 30s idle cap.
      await waitFor(() => frames.filter((frame) => frame._keepalive === true).length >= 2)
      const question = db.getInbox().find((message) => message.type === 'decision_gate')!
      expect(question.to_handle).toBe('term_pm')

      socket.destroy()
      // Why: let the transport abort the handler before the reply lands.
      await new Promise((resolve) => setTimeout(resolve, 100))

      const reply = db.insertMessage({
        from: 'term_pm',
        to: 'term_worker',
        subject: 'Re: Question',
        body: 'yes, continue',
        threadId: question.id
      })
      runtime.notifyMessageArrived('term_worker', reply.type)
      await new Promise((resolve) => setTimeout(resolve, 100))

      const stored = db.getMessageById(reply.id)!
      expect(stored.read).toBe(0)
      // Why: still queued for the asker, so the hook reply (A) or an idle wake (B) delivers it.
      expect(db.getUndeliveredUnreadMessages('term_worker').map((m) => m.id)).toEqual([reply.id])
      expect(frames.some((frame) => frame.ok !== undefined)).toBe(false)
    } finally {
      db.close()
      await server.stop()
    }
  })
})
