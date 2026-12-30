import { describe, expect, it } from 'vitest'
import {
  WORK_LINKED_SOURCES_MAX,
  formatWorkLinkedSources,
  isConnectorRef,
  keepStoredDirectSend,
  workRoomNotifyMode,
  normalizeWorkLinkedSources,
  type WorkLinkedSource
} from './work-linked-sources'

const ROOM: WorkLinkedSource = {
  connectorId: 'portal-connector',
  source: 'messenger',
  kind: 'direct',
  ref: 'direct-2291',
  label: '김민수',
  fetchKey: 'buddy:1234',
  allowDirectSend: false,
  linkedAt: 10
}

function room(index: number, overrides: Partial<WorkLinkedSource> = {}): WorkLinkedSource {
  return { ...ROOM, ref: `group-${index}`, kind: 'group', fetchKey: `room:${index}`, ...overrides }
}

describe('isConnectorRef', () => {
  it('uses the intake roomRef rule: no leading dash or whitespace, at most 256 characters', () => {
    expect(isConnectorRef('direct-2291')).toBe(true)
    expect(isConnectorRef('buddy:1234')).toBe(true)
    expect(isConnectorRef('a'.repeat(256))).toBe(true)
    expect(isConnectorRef('a'.repeat(257))).toBe(false)
    expect(isConnectorRef('')).toBe(false)
    expect(isConnectorRef('-x')).toBe(false)
    expect(isConnectorRef('--key')).toBe(false)
    expect(isConnectorRef(' direct-1')).toBe(false)
    expect(isConnectorRef('direct 1')).toBe(false)
    expect(isConnectorRef(42)).toBe(false)
  })
})

describe('normalizeWorkLinkedSources', () => {
  it('returns an empty list for anything but an array', () => {
    expect(normalizeWorkLinkedSources(undefined)).toEqual([])
    expect(normalizeWorkLinkedSources(null)).toEqual([])
    expect(normalizeWorkLinkedSources(ROOM)).toEqual([])
  })

  it('keeps a valid row and rebuilds it without unknown keys', () => {
    expect(normalizeWorkLinkedSources([{ ...ROOM, secret: 'x' }])).toEqual([ROOM])
  })

  it('defaults allowDirectSend to false and accepts only a literal true', () => {
    const { allowDirectSend: _omitted, ...withoutFlag } = ROOM
    expect(normalizeWorkLinkedSources([withoutFlag])[0].allowDirectSend).toBe(false)
    expect(
      normalizeWorkLinkedSources([{ ...ROOM, allowDirectSend: 'true' }])[0].allowDirectSend
    ).toBe(false)
    expect(
      normalizeWorkLinkedSources([{ ...ROOM, allowDirectSend: true }])[0].allowDirectSend
    ).toBe(true)
  })

  it.each([
    ['missing connectorId', { connectorId: undefined }],
    ['blank connectorId', { connectorId: '  ' }],
    ['missing source', { source: undefined }],
    ['unknown kind', { kind: 'mailbox' }],
    ['missing ref', { ref: undefined }],
    ['dash-led ref', { ref: '-rf' }],
    ['ref with a space', { ref: 'direct 2291' }],
    ['over-long ref', { ref: 'a'.repeat(257) }],
    ['missing fetchKey', { fetchKey: undefined }],
    ['dash-led fetchKey', { fetchKey: '--all' }],
    ['non-string label', { label: 7 }],
    ['missing linkedAt', { linkedAt: undefined }],
    ['non-finite linkedAt', { linkedAt: Number.NaN }]
  ])('drops a row with %s', (_name, overrides) => {
    expect(normalizeWorkLinkedSources([{ ...ROOM, ...overrides }, room(1)])).toEqual([room(1)])
  })

  it('drops non-object rows', () => {
    expect(normalizeWorkLinkedSources(['direct-2291', null, 3, room(1)])).toEqual([room(1)])
  })

  it('trims the connector, source, and label but never the opaque refs', () => {
    expect(
      normalizeWorkLinkedSources([
        { ...ROOM, connectorId: ' portal-connector ', source: ' messenger ', label: '  김민수 ' }
      ])
    ).toEqual([ROOM])
  })

  it('keeps an empty label; the CLI falls back to the ref', () => {
    expect(normalizeWorkLinkedSources([{ ...ROOM, label: '' }])).toEqual([{ ...ROOM, label: '' }])
  })

  it('keeps the first row of each (connectorId, source, ref) and preserves order', () => {
    const sameRoomRelabelled = { ...ROOM, label: '김민수 (새 이름)', fetchKey: 'buddy:9' }
    const otherConnector = { ...ROOM, connectorId: 'other-portal' }
    const otherSource = { ...ROOM, source: 'mail' }
    expect(
      normalizeWorkLinkedSources([ROOM, room(1), sameRoomRelabelled, otherConnector, otherSource])
    ).toEqual([ROOM, room(1), otherConnector, otherSource])
  })

  it(`caps the list at ${WORK_LINKED_SOURCES_MAX} after dropping duplicates and bad rows`, () => {
    const rows = [
      ROOM,
      ROOM,
      { ...ROOM, ref: '-bad' },
      ...Array.from({ length: 40 }, (_, index) => room(index))
    ]
    const normalized = normalizeWorkLinkedSources(rows)
    expect(normalized).toHaveLength(WORK_LINKED_SOURCES_MAX)
    expect(normalized[0]).toEqual(ROOM)
    expect(normalized.at(-1)).toEqual(room(WORK_LINKED_SOURCES_MAX - 2))
  })
})

describe('formatWorkLinkedSources', () => {
  it('omits the block when nothing is linked', () => {
    expect(formatWorkLinkedSources(undefined)).toEqual([])
    expect(formatWorkLinkedSources([])).toEqual([])
  })

  it('prints one line per source with label, kind, ref, and whether direct sending is on', () => {
    expect(
      formatWorkLinkedSources([ROOM, { ...room(5), label: '', allowDirectSend: true }])
    ).toEqual([
      'Linked sources:',
      '  - 김민수 (direct)  ref=direct-2291  direct send: off',
      '  - group-5 (group)  ref=group-5  direct send: on',
      '  Search and read: orca work room-search --query <words> · orca work room-read --room <ref> --around <id>'
    ])
  })
})

describe('room notice settings', () => {
  it('keeps a valid mode and cleaned keywords, defaulting to mentions', () => {
    const [kept, plain] = normalizeWorkLinkedSources([
      { ...ROOM, notify: 'all', notifyKeywords: [' 배포 ', '배포', '', 'release'] },
      { ...ROOM, ref: 'group-2', fetchKey: 'k2', notify: 'loud', notifyKeywords: 'a, b' }
    ])
    expect(kept).toMatchObject({ notify: 'all', notifyKeywords: ['배포', 'release'] })
    expect(plain.notify).toBeUndefined()
    expect(plain.notifyKeywords).toEqual(['a', 'b'])
    expect(workRoomNotifyMode(plain)).toBe('mentions')
  })

  it('lets only the screen change them; agent writes keep the stored ones', () => {
    const stored = [{ ...ROOM, notify: 'off' as const }]
    const next = [{ ...ROOM, notify: 'all' as const }]
    expect(keepStoredDirectSend(next, stored)[0].notify).toBe('off')
    expect(keepStoredDirectSend(next, stored, false)[0].notify).toBe('all')
  })
})
