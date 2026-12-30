import { describe, expect, it, vi } from 'vitest'
import {
  resolveClaudeSessionLink,
  type ClaudeSessionFile,
  type ClaudeSessionLinkSource
} from './claude-session-link'

// Shapes taken from the real ~/.claude/sessions files of 2026-11-17.
const ASSISTANT_SCREEN: ClaudeSessionFile = {
  pid: 45460,
  sessionId: '5328cc9a-2021-4c0e-9e1f-a962794ce2b9',
  kind: 'interactive',
  jobId: null,
  parkedJobId: '0a0b0c0d',
  procStart: 'Mon Nov 16 09:38:05 2026'
}
const ASSISTANT_HOSTED: ClaudeSessionFile = {
  pid: 63296,
  sessionId: '0a0b0c0d-3e13-486d-b08f-1b63887ce0e4',
  kind: 'bg',
  jobId: '0a0b0c0d',
  parkedJobId: null,
  procStart: 'Tue Nov 17 07:13:47 2026'
}
// The 1234 job kept its id across a /clear, so jobId no longer prefixes the session id.
const PM_1234_HOSTED: ClaudeSessionFile = {
  pid: 86142,
  sessionId: 'ca11cb6c-d9a5-4bb3-b041-fef7ceb967e2',
  kind: 'bg',
  jobId: '9486dc77',
  parkedJobId: null,
  procStart: 'Tue Nov 17 01:58:45 2026'
}
const PM_1234_SCREEN: ClaudeSessionFile = {
  pid: 27957,
  sessionId: 'ac0d8f02-b0b8-4024-83f6-3931e2bbd1b8',
  kind: 'interactive',
  jobId: null,
  parkedJobId: '9486dc77',
  procStart: 'Tue Nov 17 00:11:36 2026'
}

const ASSISTANT_ENV = {
  ORCA_TERMINAL_HANDLE: 'term_629d1cb7',
  ORCA_PANE_KEY: '62c25e40-1392-4e86-96e9-d9bb955bc4f3:b312c5cd-b3dc-42e2-be52-d9500920a6f6',
  ORCA_TAB_ID: '62c25e40-1392-4e86-96e9-d9bb955bc4f3',
  ORCA_WORKTREE_ID: 'folder:f5785172',
  ORCA_WORKSPACE_ID: 'folder:f5785172',
  ORCA_PROJECT_GROUP_ID: '5d2c5a55'
}

function source(
  files: ClaudeSessionFile[],
  options: {
    continuedIn?: Record<string, string>
    alive?: number[]
    env?: Record<number, Record<string, string>>
  } = {}
): ClaudeSessionLinkSource {
  const alive = new Set(options.alive ?? files.map((file) => file.pid))
  return {
    listSessionFiles: async () => files,
    readContinuedIn: async (sessionId) => options.continuedIn?.[sessionId] ?? null,
    isProcessAlive: async (pid) => alive.has(pid),
    readProcessOrcaEnv: async (pid) => options.env?.[pid] ?? null
  }
}

describe('resolveClaudeSessionLink', () => {
  it('follows jobId to the parked interactive claude and returns its env identity', async () => {
    const link = await resolveClaudeSessionLink(
      source([ASSISTANT_SCREEN, ASSISTANT_HOSTED, PM_1234_HOSTED, PM_1234_SCREEN], {
        env: { 45460: ASSISTANT_ENV }
      }),
      { sessionId: ASSISTANT_HOSTED.sessionId }
    )
    expect(link).toEqual({
      ok: true,
      identity: {
        terminalHandle: 'term_629d1cb7',
        paneKey: ASSISTANT_ENV.ORCA_PANE_KEY,
        tabId: ASSISTANT_ENV.ORCA_TAB_ID,
        worktreeId: 'folder:f5785172',
        workspaceId: 'folder:f5785172',
        projectGroupId: '5d2c5a55'
      },
      hostedPid: 63296,
      sessionId: ASSISTANT_HOSTED.sessionId,
      jobId: '0a0b0c0d',
      handoffPid: 45460
    })
  })

  it('matches jobId against parkedJobId even when the session id no longer starts with it', async () => {
    const link = await resolveClaudeSessionLink(
      source([ASSISTANT_SCREEN, ASSISTANT_HOSTED, PM_1234_HOSTED, PM_1234_SCREEN], {
        env: { 27957: { ORCA_PANE_KEY: 'tab-1234:leaf' } }
      }),
      { pid: 86142 }
    )
    expect(link).toMatchObject({ ok: true, handoffPid: 27957, jobId: '9486dc77' })
  })

  it('follows a chain of continued-in transcripts to the session that has a process', async () => {
    const link = await resolveClaudeSessionLink(
      source([PM_1234_HOSTED, PM_1234_SCREEN], {
        continuedIn: { 'old-1': 'old-2', 'old-2': PM_1234_HOSTED.sessionId },
        env: { 27957: { ORCA_PANE_KEY: 'tab-1234:leaf' } }
      }),
      { sessionId: 'old-1' }
    )
    expect(link).toMatchObject({ ok: true, hostedPid: 86142, handoffPid: 27957 })
  })

  it('stops on a continued-in cycle', async () => {
    const readContinuedIn = vi.fn(async (id: string) => (id === 'a' ? 'b' : 'a'))
    const link = await resolveClaudeSessionLink(
      { ...source([]), readContinuedIn },
      { sessionId: 'a' }
    )
    expect(link).toEqual({ ok: false, reason: 'no-session-file', daemonHosted: null })
    expect(readContinuedIn).toHaveBeenCalledTimes(2)
  })

  it('reports an interactive session as not daemon-hosted', async () => {
    await expect(
      resolveClaudeSessionLink(source([ASSISTANT_SCREEN]), { pid: 45460 })
    ).resolves.toEqual({ ok: false, reason: 'not-daemon-hosted', daemonHosted: false })
  })

  it('fails when the handing-off claude has exited', async () => {
    await expect(
      resolveClaudeSessionLink(
        source([ASSISTANT_SCREEN, ASSISTANT_HOSTED], {
          alive: [63296],
          env: { 45460: ASSISTANT_ENV }
        }),
        { pid: 63296 }
      )
    ).resolves.toEqual({ ok: false, reason: 'handoff-ended', daemonHosted: true })
  })

  it('fails without a hand-off, with two live hand-offs, or without ORCA env', async () => {
    await expect(
      resolveClaudeSessionLink(source([ASSISTANT_HOSTED]), { pid: 63296 })
    ).resolves.toMatchObject({ ok: false, reason: 'no-handoff' })
    const twin = { ...ASSISTANT_SCREEN, pid: 45461 }
    await expect(
      resolveClaudeSessionLink(source([ASSISTANT_SCREEN, twin, ASSISTANT_HOSTED]), { pid: 63296 })
    ).resolves.toMatchObject({ ok: false, reason: 'ambiguous-handoff' })
    await expect(
      resolveClaudeSessionLink(source([ASSISTANT_SCREEN, ASSISTANT_HOSTED]), { pid: 63296 })
    ).resolves.toMatchObject({ ok: false, reason: 'no-orca-env' })
  })

  it('never takes another daemon-hosted process as the hand-off', async () => {
    const otherHosted = { ...ASSISTANT_HOSTED, pid: 70000, parkedJobId: '0a0b0c0d' }
    await expect(
      resolveClaudeSessionLink(
        source([otherHosted, ASSISTANT_HOSTED], { env: { 70000: ASSISTANT_ENV } }),
        {
          pid: 63296
        }
      )
    ).resolves.toMatchObject({ ok: false, reason: 'no-handoff' })
  })

  it('degrades on missing fields or a throwing source instead of throwing', async () => {
    await expect(
      resolveClaudeSessionLink(source([{ ...ASSISTANT_HOSTED, jobId: null }]), { pid: 63296 })
    ).resolves.toEqual({ ok: false, reason: 'missing-fields', daemonHosted: true })
    await expect(
      resolveClaudeSessionLink(source([{ ...ASSISTANT_HOSTED, kind: null }]), { pid: 63296 })
    ).resolves.toEqual({ ok: false, reason: 'missing-fields', daemonHosted: null })
    const broken: ClaudeSessionLinkSource = {
      ...source([]),
      listSessionFiles: async () => {
        throw new Error('EACCES')
      }
    }
    await expect(resolveClaudeSessionLink(broken, { pid: 63296 })).resolves.toEqual({
      ok: false,
      reason: 'no-session-file',
      daemonHosted: null
    })
  })
})
