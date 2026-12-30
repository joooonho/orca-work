// Why this file exists: the CLI half of the linkedSources round trip, from the
// persisted row through the Store's load normalizer and the `projectGroup.list`
// reply to printed output. The write half (RPC update → Store → reload) is in
// src/main/persistence-work-linked-sources.test.ts (separate tsconfig project).
import { describe, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../runtime-client'
import { normalizeProjectGroups } from '../../shared/project-groups'
import type { ProjectGroup } from '../../shared/types'
import type { WorkLinkedSource } from '../../shared/work-linked-sources'
import { WORK_HANDLERS } from './work'
import { WORK_SESSION_CONTEXT_HANDLERS } from './work-session-context'

const DIRECT: WorkLinkedSource = {
  connectorId: 'portal-connector',
  source: 'messenger',
  kind: 'direct',
  ref: 'direct-2291',
  label: '김민수',
  fetchKey: 'buddy:1234',
  allowDirectSend: true,
  linkedAt: 1_760_000_000_000
}

const GROUP_ROOM: WorkLinkedSource = {
  connectorId: 'portal-connector',
  source: 'messenger',
  kind: 'group',
  ref: 'group-88123',
  label: '샘플 결제 포털 TF',
  fetchKey: 'room:5678',
  allowDirectSend: false,
  linkedAt: 1_760_000_000_500
}

/** A Work as `orca-data.json` holds it after a name, status, and schedule edit. */
const PERSISTED_WORK = {
  id: 'work-1',
  name: '샘플 결제 포털 인증서',
  parentPath: null,
  parentGroupId: null,
  createdFrom: 'manual',
  tabOrder: 4,
  isCollapsed: true,
  color: '#3b82f6',
  status: 'on-hold',
  startDate: '2026-10-01',
  dueDate: '2026-10-31',
  createdAt: 1,
  updatedAt: 2,
  linkedSources: [DIRECT, { ...GROUP_ROOM, extra: 'not persisted' }]
}

function clientFor(groups: ProjectGroup[]): RuntimeClient {
  const call = vi.fn(async (method: string) => {
    switch (method) {
      case 'projectGroup.list':
        // Why: the reply crosses a socket as JSON, so only serializable fields reach the CLI.
        return JSON.parse(JSON.stringify({ result: { groups } })) as unknown
      case 'folderWorkspace.list':
        return { result: { folderWorkspaces: [] } }
      case 'repo.list':
        return { result: { repos: [] } }
      case 'worktree.list':
        return { result: { worktrees: [], truncated: false } }
      case 'scheduleItem.list':
        return { result: { items: [] } }
      default:
        throw new Error(`unexpected method ${method}`)
    }
  })
  return { call, isRemote: false } as unknown as RuntimeClient
}

async function runCli(
  handler: (typeof WORK_HANDLERS)[string],
  groups: ProjectGroup[],
  json: boolean
): Promise<string> {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    await handler({
      flags: new Map([['group', 'work-1']]),
      client: clientFor(groups),
      cwd: '/elsewhere',
      json,
      rawArgs: []
    })
    return log.mock.calls.map((call) => String(call[0])).join('\n')
  } finally {
    log.mockRestore()
  }
}

const EXPECTED_BLOCK = [
  'Linked sources:',
  '  - 김민수 (direct)  ref=direct-2291  direct send: on',
  '  - 샘플 결제 포털 TF (group)  ref=group-88123  direct send: off',
  '  Search and read: orca work room-search --query <words> · orca work room-read --room <ref> --around <id>'
].join('\n')

describe('linked sources in CLI output', () => {
  const loaded = normalizeProjectGroups([PERSISTED_WORK])

  it('work show --json carries every linked source field as stored', async () => {
    const output = JSON.parse(await runCli(WORK_HANDLERS['work show'], loaded, true)) as {
      result: { group: { linkedSources: WorkLinkedSource[] } }
    }
    expect(output.result.group.linkedSources).toEqual([DIRECT, GROUP_ROOM])
  })

  it('work show and work context print one line per linked source', async () => {
    expect(await runCli(WORK_HANDLERS['work show'], loaded, false)).toContain(EXPECTED_BLOCK)
    expect(await runCli(WORK_SESSION_CONTEXT_HANDLERS['work context'], loaded, false)).toContain(
      EXPECTED_BLOCK
    )
  })

  it('work context --json carries the linked sources too', async () => {
    const output = JSON.parse(
      await runCli(WORK_SESSION_CONTEXT_HANDLERS['work context'], loaded, true)
    ) as { group: { linkedSources: WorkLinkedSource[] } }
    expect(output.group.linkedSources).toEqual([DIRECT, GROUP_ROOM])
  })

  it('omits the block and reports an empty list for a Work with nothing linked', async () => {
    const unlinked = normalizeProjectGroups([{ ...PERSISTED_WORK, linkedSources: undefined }])
    expect(await runCli(WORK_HANDLERS['work show'], unlinked, false)).not.toContain(
      'Linked sources:'
    )
    expect(
      await runCli(WORK_SESSION_CONTEXT_HANDLERS['work context'], unlinked, false)
    ).not.toContain('Linked sources:')
    const output = JSON.parse(await runCli(WORK_HANDLERS['work show'], unlinked, true)) as {
      result: { group: { linkedSources: WorkLinkedSource[] } }
    }
    expect(output.result.group.linkedSources).toEqual([])
  })
})
