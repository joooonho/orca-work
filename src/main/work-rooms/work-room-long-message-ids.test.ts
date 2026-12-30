import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDefaultIntakeSettings } from '../../shared/intake-settings'
import type { WorkRoomGrant } from '../../shared/work-room-grants'
import { normalizeWorkRoomSendRecord } from '../../shared/work-room-send-records'
import type { WorkRoomSendRecord } from '../../shared/work-room-send-types'
import { interpretSendRun } from '../intake/connector-send-output'
import { roomEcho } from './create-work-room-watcher'
import { workRoomAttachmentSegment } from './work-room-attachments'
import { WorkRoomService } from './work-room-service'
import {
  coverage,
  createFakeRoomConnector,
  linkedRoom,
  syncReport,
  workWithRooms
} from './work-room-test-doubles'
import { WorkRoomCursorStore } from './work-room-watch-cursors'
import { WATCH_DEBOUNCE_MS, WATCH_POLL_MS, WorkRoomWatcher } from './work-room-watcher'

// Portal 4.0 ids (55): these three are one and the same value once read as a JavaScript number.
const A = '1000000000000000001'
const B = '1000000000000000002'
const C = '1000000000000000003'
const OLD = 100001

const CONNECTOR_PATH = fileURLToPath(
  new URL('../intake/__fixtures__/fake-portal-connector.mjs', import.meta.url)
)
const ROOM = linkedRoom('group-1', 'room:1', { notify: 'all' })

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'orca-long-ids-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

/** A message as the connector prints it: ids above 2^53-1 are strings, the rest numbers. */
function printed(id: string | number, text: string) {
  return {
    id,
    at: '2026-12-16T09:00:00+09:00',
    senderSeq: 7,
    sender: 'Kim',
    mine: false,
    text
  }
}

function readReport(messages: unknown[], nextBefore: string | number | null = null) {
  return {
    stdout: { key: 'room:1', coverage: coverage(3), messages, truncated: false, nextBefore }
  }
}

function setup() {
  const connector = createFakeRoomConnector()
  connector.script('room-sync', { stdout: syncReport('room:1') })
  const settings = { ...createDefaultIntakeSettings(), connectorPath: CONNECTOR_PATH }
  const service = new WorkRoomService({
    store: {
      getIntakeSettings: () => settings,
      getProjectGroups: () => [workWithRooms('w1', [ROOM])]
    },
    runConnector: connector.runner,
    sleep: async () => {},
    log: () => {},
    attachmentsRoot: root
  })
  const argsOf = (command: string) => connector.calls.filter(([name]) => name === command)
  return { connector, service, argsOf }
}

describe('19-digit message ids', () => {
  it('reads neighbours apart, next to old numeric ids', async () => {
    const t = setup()
    t.connector.script(
      'room-read',
      readReport([printed(OLD, 'old'), printed(A, 'a'), printed(B, 'b')], OLD)
    )

    const read = await t.service.read({ groupId: 'w1', room: 'group-1', mode: { around: B } })

    expect(read).toMatchObject({
      ok: true,
      messages: [{ id: String(OLD) }, { id: A }, { id: B }],
      nextBefore: String(OLD)
    })
    expect(t.argsOf('room-read')[0]).toEqual(expect.arrayContaining(['--around', B]))
  })

  it('pages back from exactly the id the connector named', async () => {
    const t = setup()
    t.connector.script('room-read', readReport([printed(B, 'b')], B), readReport([printed(A, 'a')]))

    const first = await t.service.read({ groupId: 'w1', room: 'group-1', mode: { before: C } })
    if (!first.ok || first.nextBefore === null) {
      throw new Error('expected an older page')
    }
    await t.service.read({
      groupId: 'w1',
      room: 'group-1',
      mode: { before: first.nextBefore }
    })

    expect(t.argsOf('room-read').map((args) => args[args.indexOf('--before') + 1])).toEqual([C, B])
  })

  it('finds neighbours apart in a search', async () => {
    const t = setup()
    t.connector.script('room-search', {
      stdout: {
        query: 'x',
        hits: [
          {
            key: 'room:1',
            message: printed(B, 'b'),
            before: [printed(A, 'a')],
            after: [printed(C, 'c')]
          }
        ],
        matched: 1,
        truncated: false,
        coverage: { 'room:1': coverage(3) }
      }
    })

    expect(await t.service.search({ groupId: 'w1', query: 'x' })).toMatchObject({
      ok: true,
      hits: [{ message: { id: B }, before: [{ id: A }], after: [{ id: C }] }]
    })
  })

  it('fetches the attachment of the asked message, not of its neighbour', async () => {
    const t = setup()
    const path = join(root, 'w1', workRoomAttachmentSegment('room:1'), `${B}-a.txt`)
    t.connector.script('room-attach', {
      stdout: { path, name: 'a.txt', size: 1, image: false, reused: false }
    })

    const saved = await t.service.attach({ groupId: 'w1', room: 'group-1', id: B })

    expect(saved).toMatchObject({ ok: true, id: B, path })
    expect(t.argsOf('room-attach')[0]).toEqual(expect.arrayContaining(['--id', B]))
  })

  it('keeps the sent id through the stored record and echoes only that message', () => {
    const outcome = interpretSendRun(
      {
        exitCode: 0,
        stdout: JSON.stringify({
          ok: true,
          contractVersion: 1,
          key: 'room:1',
          kind: 'group',
          cmid: 1,
          dryRun: false,
          sentText: 'hi',
          chars: 2,
          portal: { status: 200, code: '200', messageId: A }
        }),
        stderr: '',
        timedOut: false,
        spawnError: null,
        durationMs: 1
      },
      { dryRun: false }
    )
    expect(outcome).toMatchObject({ ok: true, report: { portal: { messageId: A } } })

    const send = (messageId: unknown) =>
      normalizeWorkRoomSendRecord({
        id: `send-${String(messageId)}`,
        workId: 'w1',
        room: { connectorId: 'portal-connector', ref: 'group-1', label: 'r', kind: 'group' },
        mode: 'review',
        reviewReason: 'requested',
        state: 'sent',
        text: 'hi',
        editedText: null,
        sentText: 'hi',
        cmid: 1,
        createdAt: 1,
        decidedAt: 1,
        attemptedAt: 1,
        sentAt: 1,
        portal: { status: 200, code: '200', messageId, body: null, bodyTruncated: false },
        error: null
      })
    const stored = [send(A), send(OLD)].filter(
      (record): record is WorkRoomSendRecord => record !== undefined && record !== null
    )

    const { ids } = roomEcho(stored, 'w1', 'group-1')

    expect([...ids]).toEqual([A, String(OLD)])
    expect(ids.has(B)).toBe(false)
  })

  it('reports a neighbour once, across the 3.0 to 4.0 switch and a restart', async () => {
    const path = join(root, 'cursors.json')
    const files = new Map<string, string>([
      [
        path,
        // Written by an Orca that still kept ids as numbers.
        JSON.stringify({
          version: 2,
          rooms: {
            'portal-connector:room:1': { lastId: 999, lastAt: '2026-12-16T08:00:00+09:00' }
          },
          receivers: {
            'portal-connector:room:1#g1': { lastId: 999, lastAt: '2026-12-16T08:00:00+09:00' }
          }
        })
      ]
    ])
    const io = {
      read: (p: string) => files.get(p) ?? null,
      write: (p: string, text: string) => void files.set(p, text)
    }
    const t = setup()
    const deliver = vi.fn()
    let now = Date.parse('2026-12-16T01:00:00Z')
    const start = () =>
      new WorkRoomWatcher({
        listRooms: () => [
          {
            groupId: 'w1',
            room: ROOM,
            receivers: [
              {
                grant: {
                  id: 'g1',
                  workId: 'w1',
                  connectorId: 'portal-connector',
                  roomRef: 'group-1',
                  receiver: {
                    paneKey: 'tab:1',
                    handle: 'term_1',
                    agentSessionId: null,
                    worktreeId: null
                  },
                  level: 'read',
                  origin: 'link',
                  purpose: null,
                  createdAt: 1,
                  expiresAt: null
                } satisfies WorkRoomGrant,
                resolved: {
                  state: 'live',
                  terminal: { paneKey: 'tab:1', handle: 'term_1', worktreeId: 'folder:1' }
                }
              }
            ]
          }
        ],
        recent: (key, since, limit) => t.service.recent(key, since, limit),
        echo: () => ({ ids: new Set(), texts: new Set() }),
        deliver,
        cursors: new WorkRoomCursorStore(path, io),
        isForeground: () => true,
        now: () => now
      })
    const pass = async (watcher: WorkRoomWatcher, times: number) => {
      for (let i = 0; i < times; i += 1) {
        await watcher.tick()
        // Far enough for the poll interval, the debounce, and the cooldown alike.
        now += Math.max(WATCH_POLL_MS, WATCH_DEBOUNCE_MS) * 20
      }
    }

    // `998` sorts after a 19-digit id as text, so a plain string comparison would report it again.
    t.connector.script('room-read', readReport([printed(998, 'seen'), printed(A, 'first')]))
    await pass(start(), 3)
    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver.mock.calls[0][0].body).toContain('Kim (09:00): first')
    expect(deliver.mock.calls[0][0].body).not.toContain('seen')

    const next = setup()
    next.connector.script(
      'room-read',
      readReport([printed(998, 'seen'), printed(A, 'first'), printed(B, 'second')])
    )
    t.service.recent = next.service.recent.bind(next.service)
    await pass(start(), 3)

    expect(deliver).toHaveBeenCalledTimes(2)
    expect(deliver.mock.calls[1][0].body).toContain('Kim (09:00): second')
    expect(deliver.mock.calls[1][0].body).not.toContain('first')
    expect(JSON.parse(files.get(path)!).receivers['portal-connector:room:1#g1'].lastId).toBe(B)
  })
})
