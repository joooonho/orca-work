import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const electronMocks = vi.hoisted(() => ({
  BrowserWindow: { fromId: vi.fn() },
  ipcMain: { on: vi.fn(), removeListener: vi.fn(), emit: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp'), isPackaged: false }
}))
vi.mock('electron', () => electronMocks)

import { getDefaultWorkspaceSession } from '../../shared/constants'
import type { AgentStatusIpcPayload } from '../../shared/agent-status-types'
import type { OrchestrationWakeListener } from '../agent-hooks/orchestration-wake-poll'
import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'
import { WAKE_CONFIRM_TIMEOUT_MS } from './orchestration-wake-delivery'
import { ORCHESTRATION_METHODS } from './rpc/methods/orchestration'
import {
  hookCancelledLine,
  hookContextLine
} from './claude-transcript-delivery-trace.test-fixtures'

const WORKTREE_ID = 'repo-1::/tmp/worktree-a'
const TAB_ID = 'tab-1'
const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const PANE_KEY = `${TAB_ID}:${LEAF_ID}`
const WINDOW_ID = 1

type FakePolls = {
  registered: boolean
  open: boolean
  delivered: string[]
}

function wakePrompt(banner: string): string {
  return `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${banner}\n</system-reminder>`
}

function hookStatus(
  state: AgentStatusIpcPayload['state'],
  receivedAt: number,
  extra: Partial<AgentStatusIpcPayload> = {}
): AgentStatusIpcPayload {
  return {
    paneKey: PANE_KEY,
    state,
    prompt: '',
    agentType: 'claude',
    connectionId: null,
    receivedAt,
    stateStartedAt: receivedAt,
    tabId: TAB_ID,
    worktreeId: WORKTREE_ID,
    ...extra
  }
}

function sync(
  runtime: OrcaRuntimeService,
  ptyId: string | null,
  sleeping: boolean,
  agent = 'claude'
): void {
  if (ptyId === null) {
    runtime.onPtyExit('pty-1', 0)
  }
  runtime.syncWindowGraph(WINDOW_ID, {
    tabs: [
      {
        tabId: TAB_ID,
        worktreeId: WORKTREE_ID,
        title: 'Claude',
        activeLeafId: LEAF_ID,
        layout: null
      }
    ],
    leaves: [{ tabId: TAB_ID, worktreeId: WORKTREE_ID, leafId: LEAF_ID, paneRuntimeId: 1, ptyId }],
    sleepingAgentPanes: sleeping ? [{ paneKey: PANE_KEY, worktreeId: WORKTREE_ID, agent }] : []
  })
}

async function setup(options: { registered?: boolean; statuses?: AgentStatusIpcPayload[] } = {}) {
  const statuses = options.statuses ?? [hookStatus('done', Date.now())]
  const writes: { ptyId: string; data: string }[] = []
  const resumeSleepingAgents = vi.fn()
  const orchestrationHeldMessagesChanged = vi.fn()
  const runtime = new OrcaRuntimeService(
    {
      getWorkspaceSession: () => getDefaultWorkspaceSession(),
      getAllWorktreeMeta: () => ({}),
      getRepos: () => [],
      getSettings: () => ({})
    } as never,
    undefined,
    { getAgentStatusSnapshot: () => statuses }
  )
  const db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  runtime.setPtyController({
    write: (ptyId: string, data: string) => {
      writes.push({ ptyId, data })
      return true
    },
    kill: () => true,
    getForegroundProcess: async () => null
  } as never)
  runtime.setNotifier({ resumeSleepingAgents, orchestrationHeldMessagesChanged } as never)
  runtime.attachWindow(WINDOW_ID)
  electronMocks.BrowserWindow.fromId.mockReturnValue({ isDestroyed: () => false })
  const polls: FakePolls = { registered: options.registered ?? true, open: true, delivered: [] }
  const listener: OrchestrationWakeListener = runtime.attachOrchestrationWakePolls({
    isRegistered: (paneKey) => paneKey === PANE_KEY && polls.registered,
    hasOpenPoll: (paneKey) => paneKey === PANE_KEY && polls.open,
    deliver: (paneKey, banner) => {
      if (paneKey !== PANE_KEY || !polls.open) {
        return false
      }
      polls.open = false
      polls.delivered.push(banner)
      return true
    }
  })
  sync(runtime, 'pty-1', false)
  const [terminal] = (await runtime.listTerminals()).terminals
  const handle = terminal!.handle
  const goIdle = (): void => {
    runtime.onPtyData('pty-1', '\x1b]0;Codex working\x07', 100)
    runtime.onPtyData('pty-1', '\x1b]0;Codex done\x07', 101)
  }
  const send = (subject: string, type: 'status' | 'heartbeat' | 'dispatch' = 'status') =>
    db.insertMessage({ from: 'term_pm', to: handle, subject, type })
  return {
    runtime,
    db,
    writes,
    polls,
    listener,
    handle,
    statuses,
    resumeSleepingAgents,
    orchestrationHeldMessagesChanged,
    goIdle,
    send
  }
}

afterEach(() => {
  electronMocks.BrowserWindow.fromId.mockReset()
  vi.useRealTimers()
})

describe('idle wake (B): a pane whose Claude session long-polls is never typed into', () => {
  it('hands the message to the open poll at rest and confirms it from the woken turn', async () => {
    const { runtime, db, writes, polls, listener, handle, send } = await setup()
    const message = send('next step')

    runtime.deliverPendingMessagesForHandle(handle)

    expect(writes).toEqual([])
    expect(polls.delivered).toHaveLength(1)
    expect(polls.delivered[0]).toContain(`--id ${message.id}`)
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    // Why: an in-flight message is not handed to the hook reply path twice.
    expect(
      runtime.takeOrchestrationHookDelivery({
        paneKey: PANE_KEY,
        hookEventName: 'UserPromptSubmit'
      })
    ).toBeNull()

    listener.onClaudeHook({
      paneKey: PANE_KEY,
      hookEventName: 'UserPromptSubmit',
      prompt: wakePrompt(polls.delivered[0]),
      transcriptPath: null
    })
    expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull()
    expect(db.getMessageById(message.id)?.read).toBe(0)
  })

  it('wakes an idle receiver as soon as someone replies to it', async () => {
    const { runtime, db, writes, polls, handle } = await setup()
    const question = db.insertMessage({ from: handle, to: 'term_pm', subject: 'done' })
    const reply = ORCHESTRATION_METHODS.find((m) => m.name === 'orchestration.reply')!

    await reply.handler(reply.params!.parse({ id: question.id, body: 'thanks', from: 'term_pm' }), {
      runtime
    } as never)

    expect(writes).toEqual([])
    expect(polls.delivered).toHaveLength(1)
    expect(polls.delivered[0]).toContain('Subject: Re: done')
  })

  it('re-queues an unconfirmed wake and hands it to the next poll', async () => {
    vi.useFakeTimers()
    const { runtime, db, writes, polls, listener, handle, send } = await setup()
    const message = send('lost wake')
    runtime.deliverPendingMessagesForHandle(handle)
    expect(polls.delivered).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(WAKE_CONFIRM_TIMEOUT_MS)
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(writes).toEqual([])

    polls.open = true
    listener.onPollOpened(PANE_KEY)
    expect(polls.delivered).toHaveLength(2)
    expect(polls.delivered[1]).toContain(message.id)
  })

  it('leaves a working agent to the hook reply (A) instead of waking it', async () => {
    const { runtime, writes, polls, handle, send } = await setup({
      statuses: [hookStatus('working', Date.now())]
    })
    send('extra instruction')
    runtime.deliverPendingMessagesForHandle(handle)
    expect(polls.delivered).toEqual([])
    expect(writes).toEqual([])
    expect(
      runtime.takeOrchestrationHookDelivery({ paneKey: PANE_KEY, hookEventName: 'PostToolUse' })
        ?.banner
    ).toContain('extra instruction')
  })

  it('does not wake behind a question card, and the Stop after the card wakes it', async () => {
    const { runtime, writes, polls, listener, handle, statuses, goIdle, send } = await setup({
      statuses: [hookStatus('waiting', Date.now(), { toolName: 'AskUserQuestion' })]
    })
    send('report')
    runtime.deliverPendingMessagesForHandle(handle)
    goIdle()
    expect(polls.delivered).toEqual([])
    expect(writes).toEqual([])

    statuses[0] = hookStatus('done', Date.now() + 1)
    listener.onClaudeHook({
      paneKey: PANE_KEY,
      hookEventName: 'Stop',
      prompt: null,
      transcriptPath: null
    })
    expect(polls.delivered).toHaveLength(1)
    expect(polls.delivered[0]).toContain('Subject: report')
  })

  it('never wakes for heartbeats alone', async () => {
    const { runtime, polls, handle, send } = await setup()
    send('alive', 'heartbeat')
    runtime.deliverPendingMessagesForHandle(handle)
    expect(polls.delivered).toEqual([])
  })

  it('holds the message of an interrupted pane with no open waiter until its next prompt (A)', async () => {
    const { runtime, db, writes, polls, handle, goIdle, send } = await setup({
      statuses: [hookStatus('done', Date.now(), { interrupted: true })]
    })
    polls.open = false
    const message = send('after esc')

    runtime.deliverPendingMessagesForHandle(handle)
    goIdle()
    expect(writes).toEqual([])
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()

    expect(
      runtime.takeOrchestrationHookDelivery({
        paneKey: PANE_KEY,
        hookEventName: 'UserPromptSubmit'
      })?.banner
    ).toContain('after esc')
  })

  it('keeps terminal delivery for a pane that never polled (older hook config), after the grace', async () => {
    vi.useFakeTimers()
    const { db, writes, polls, goIdle, send } = await setup({ registered: false })
    const message = send('fallback')
    goIdle()

    // Why: a Claude pane gets time for its waiter to attach before Orca types into it.
    await vi.advanceTimersByTimeAsync(14_000)
    expect(writes).toEqual([])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(polls.delivered).toEqual([])
    expect(writes.some((w) => w.ptyId === 'pty-1' && w.data.includes('Subject: fallback'))).toBe(
      true
    )
    await vi.advanceTimersByTimeAsync(500)
    expect(writes.some((w) => w.data === '\r')).toBe(true)
    expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull()
  })

  it('types into a non-Claude pane at once, as before', async () => {
    const { writes, goIdle, send } = await setup({
      registered: false,
      statuses: [hookStatus('done', Date.now(), { agentType: 'codex' })]
    })
    send('codex gets terminal input')
    goIdle()
    expect(writes.some((w) => w.data.includes('Subject: codex gets terminal input'))).toBe(true)
  })
})

describe('dispatch to a just-launched Claude worker whose waiter has not attached yet', () => {
  async function freshClaudeWorker() {
    const ctx = await setup({ registered: false, statuses: [] })
    // Why: before its first prompt a fresh Claude has no hook status; only its title names it.
    ctx.runtime.onPtyData('pty-1', '\x1b]0;Claude Code\x07', 10)
    ctx.runtime.onPtyData('pty-1', '\x1b]0;✳ Claude Code\x07', 11)
    const task = ctx.db.createTask({ spec: 'fresh worker task' })
    const method = ORCHESTRATION_METHODS.find((m) => m.name === 'orchestration.dispatch')!
    const result = (await method.handler(
      method.params!.parse({ task: task.id, to: ctx.handle, inject: true, from: 'term_pm' }),
      { runtime: ctx.runtime }
    )) as { deliveredAs?: string }
    return { ...ctx, result }
  }

  it('holds the task for the SessionStart waiter instead of typing it', async () => {
    vi.useFakeTimers()
    const { writes, polls, listener, result } = await freshClaudeWorker()
    expect(result.deliveredAs).toBe('message')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(writes).toEqual([])

    polls.registered = true
    listener.onPollOpened(PANE_KEY)
    expect(polls.delivered).toHaveLength(1)
    expect(polls.delivered[0]).toContain('fresh worker task')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(writes.filter((w) => w.data.includes('fresh worker task'))).toEqual([])
  })

  it('falls back to the terminal when no waiter attaches within the grace', async () => {
    vi.useFakeTimers()
    const { writes, polls } = await freshClaudeWorker()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(polls.delivered).toEqual([])
    expect(writes.some((w) => w.data.includes('fresh worker task'))).toBe(true)
  })
})

describe('sleeping delivery (C): resume one Claude pane with the messages as its first prompt', () => {
  it('resumes only the addressed pane with the banner and confirms from the resumed prompt', async () => {
    // Why: hibernation clears the pane's hook status; only the renderer's record names the agent.
    const { runtime, db, writes, listener, handle, resumeSleepingAgents, send } = await setup({
      statuses: []
    })
    sync(runtime, null, true)
    const message = send('task for a slept worker', 'dispatch')

    runtime.deliverPendingMessagesForHandle(handle)

    expect(resumeSleepingAgents).toHaveBeenCalledTimes(1)
    const [worktreeId, target] = resumeSleepingAgents.mock.calls[0]!
    expect(worktreeId).toBe(WORKTREE_ID)
    expect(target.paneKey).toBe(PANE_KEY)
    expect(target.prompt).toContain(`--id ${message.id}`)
    expect(writes).toEqual([])
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()

    // Why (S3): the resume argument is submitted as a real user message.
    listener.onClaudeHook({
      paneKey: PANE_KEY,
      hookEventName: 'UserPromptSubmit',
      prompt: target.prompt,
      transcriptPath: null
    })
    expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull()
  })

  it("holds a failed resume's messages untyped in the bare shell until an agent runs there again (52)", async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const {
      runtime,
      db,
      writes,
      polls,
      listener,
      handle,
      resumeSleepingAgents,
      orchestrationHeldMessagesChanged,
      send
    } = await setup({
      statuses: [],
      registered: false
    })
    polls.open = false
    sync(runtime, null, true)
    const message = send('task for a slept worker', 'dispatch')
    runtime.deliverPendingMessagesForHandle(handle)
    expect(resumeSleepingAgents).toHaveBeenCalledTimes(1)

    // Why: the renderer respawns the pane with the resume command; Claude exits at startup and leaves a shell.
    sync(runtime, 'pty-2', false)
    const resumedPty = (
      runtime as unknown as { ptysById: Map<string, { launchAgent: string | null }> }
    ).ptysById.get('pty-2')!
    resumedPty.launchAgent = 'claude'
    runtime.onPtyData('pty-2', "error: unknown option '--- Orchestration Messages (1) ---\r\n", 200)
    runtime.onPtyData('pty-2', '\x1b]0;~/worktree-a\x07$ ', 201)

    // (a) the unconfirmed resume reverts after 150s and nothing is typed into the shell, grace included.
    await vi.advanceTimersByTimeAsync(150_000)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(writes).toEqual([])
    expect(resumeSleepingAgents).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('never confirmed its first prompt'), {
      handle,
      messageIds: [message.id]
    })
    // (b) the message stays undelivered rather than dropped.
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()
    expect(db.getUndeliveredUnreadMessages(handle).map((m) => m.id)).toEqual([message.id])
    // (53) the sidebar learns the pane has no agent and one message waiting, instead of showing "done".
    expect(orchestrationHeldMessagesChanged).toHaveBeenCalledWith({
      paneKey: PANE_KEY,
      heldMessageCount: 1,
      resumeFailed: true
    })

    // Why: a person starts Claude in that pane again; its title goes idle, then its SessionStart waiter attaches.
    runtime.onPtyData('pty-2', '\x1b]0;\u2733 Claude Code\x07', 300)
    polls.registered = true
    polls.open = true
    listener.onPollOpened(PANE_KEY)
    expect(polls.delivered).toHaveLength(1)
    expect(polls.delivered[0]).toContain(`--id ${message.id}`)
    listener.onClaudeHook({
      paneKey: PANE_KEY,
      hookEventName: 'UserPromptSubmit',
      prompt: wakePrompt(polls.delivered[0]),
      transcriptPath: null
    })
    expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(writes).toEqual([])
    // (53) once the relaunched agent took it, the notice is retracted.
    expect(orchestrationHeldMessagesChanged).toHaveBeenLastCalledWith({
      paneKey: PANE_KEY,
      heldMessageCount: 0,
      resumeFailed: false
    })
    warn.mockRestore()
  })

  it('stays quiet when the resumed Claude confirms its prompt', async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const {
      runtime,
      listener,
      handle,
      resumeSleepingAgents,
      orchestrationHeldMessagesChanged,
      send
    } = await setup({ statuses: [] })
    sync(runtime, null, true)
    send('task for a slept worker', 'dispatch')
    runtime.deliverPendingMessagesForHandle(handle)
    listener.onClaudeHook({
      paneKey: PANE_KEY,
      hookEventName: 'UserPromptSubmit',
      prompt: resumeSleepingAgents.mock.calls[0]![1].prompt,
      transcriptPath: null
    })
    await vi.advanceTimersByTimeAsync(150_000)
    expect(warn).not.toHaveBeenCalled()
    expect(orchestrationHeldMessagesChanged).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('does not resume a slept agent for heartbeats alone', async () => {
    const { runtime, handle, resumeSleepingAgents, send } = await setup({ statuses: [] })
    sync(runtime, null, true)
    send('alive', 'heartbeat')
    runtime.deliverPendingMessagesForHandle(handle)
    expect(resumeSleepingAgents).not.toHaveBeenCalled()
  })

  it('falls back to a plain targeted wake for an agent that is not Claude', async () => {
    const { runtime, handle, resumeSleepingAgents, send } = await setup({ statuses: [] })
    sync(runtime, null, true, 'codex')
    send('codex message')
    runtime.deliverPendingMessagesForHandle(handle)
    await vi.waitFor(() =>
      expect(resumeSleepingAgents).toHaveBeenCalledWith(WORKTREE_ID, { paneKey: PANE_KEY })
    )
  })
})

describe('hook reply (A): a busy agent gets the message, but delivered waits for evidence (59 PR-1)', () => {
  let dir: string | null = null
  afterEach(() => {
    if (dir) {
      rmSync(dir, { recursive: true, force: true })
      dir = null
    }
  })

  async function busyWorker() {
    const ctx = await setup({ statuses: [hookStatus('working', Date.now())] })
    dir = mkdtempSync(join(tmpdir(), 'orca-hook-confirm-'))
    const transcriptPath = join(dir, 'session.jsonl')
    writeFileSync(transcriptPath, '')
    const takeHook = (toolUseId: string) =>
      ctx.runtime.takeOrchestrationHookDelivery({
        paneKey: PANE_KEY,
        hookEventName: 'PostToolUse',
        toolUseId,
        transcriptPath
      })
    const nextHook = (): void =>
      ctx.listener.onClaudeHook({
        paneKey: PANE_KEY,
        hookEventName: 'PreToolUse',
        prompt: null,
        transcriptPath
      })
    return { ...ctx, transcriptPath, takeHook, nextHook }
  }

  it('confirms from the transcript at the next hook', async () => {
    const { db, transcriptPath, takeHook, nextHook, send } = await busyWorker()
    const message = send('extra instruction')
    const delivery = takeHook('toolu_1')
    expect(delivery?.banner).toContain(`--id ${message.id}`)
    expect(db.getMessageById(message.id)?.delivered_at).toBeNull()

    appendFileSync(transcriptPath, `${hookContextLine({ content: delivery!.banner })}\n`)
    nextHook()
    await vi.waitFor(() => expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull())
  })

  it('resends with a resent header after a cancelled hook, and check settles it', async () => {
    const { runtime, db, handle, transcriptPath, takeHook, nextHook, send } = await busyWorker()
    const message = send('dropped by a hook timeout')
    takeHook('toolu_1')
    appendFileSync(transcriptPath, `${hookCancelledLine({ toolUseId: 'toolu_1' })}\n`)
    nextHook()
    await vi.waitFor(() => expect(takeHook('toolu_2')?.banner).toContain(`[resent: ${message.id}`))

    const check = ORCHESTRATION_METHODS.find((m) => m.name === 'orchestration.check')!
    await check.handler(check.params!.parse({ terminal: handle }), { runtime } as never)
    expect(db.getMessageById(message.id)?.delivered_at).not.toBeNull()
    expect(db.getMessageById(message.id)?.read).toBe(1)
  })
})
