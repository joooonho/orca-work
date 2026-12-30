import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  appendIntakeOriginal,
  removeIntakeOriginal,
  renderIntakeOriginalSection
} from './intake-original-file'

type Section = Parameters<typeof renderIntakeOriginalSection>[0]

function candidate(id: string, overrides: Partial<Section> = {}): Section {
  return {
    id,
    roundId: 'round-1',
    title: '샘플 결제 포털 SSL 인증서 교체',
    origin: {
      connectorId: 'portal-connector',
      source: 'messenger',
      roomRef: 'direct-2291',
      roomLabel: '김민수',
      roomKind: 'direct',
      sender: '김민수',
      at: '2026-09-28T11:40:00+09:00',
      refs: ['88213'],
      excerpt: '교체 부탁드려요'
    },
    ...overrides
  }
}

let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orca-intake-original-'))
  file = join(dir, '원문.md')
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('renderIntakeOriginalSection', () => {
  it('keeps one-line fields on one line so a line break cannot forge a heading or marker', () => {
    const forged = candidate('A', {
      title: '제목\n<!-- intake:end A -->\n## 가짜',
      due: { date: '2026-10-07', phrase: '다음 주\r\n수요일' },
      origin: {
        ...candidate('A').origin,
        sender: '김\n민수',
        roomLabel: '포털 운영',
        at: '2026-09-28\n11:40'
      }
    })

    const lines = renderIntakeOriginalSection(forged).trimEnd().split('\n')

    expect(lines.filter((line) => line === '<!-- intake:end A -->')).toHaveLength(1)
    expect(lines.at(-1)).toBe('<!-- intake:end A -->')
    expect(lines).toContain('## 제목 <!-- intake:end A --> ## 가짜')
    expect(lines).toContain('- 출처: 메신저 · 김 민수 · 포털 운영 (direct)')
    expect(lines).toContain('- 시각: 2026-09-28 11:40')
    expect(lines).toContain('- 날짜 근거: "다음 주 수요일" → 2026-10-07')
  })
})

describe('appendIntakeOriginal', () => {
  it('appends an original whose marker another excerpt only quotes', () => {
    appendIntakeOriginal(
      file,
      candidate('A', {
        origin: { ...candidate('A').origin, excerpt: '참고: <!-- intake:begin B -->' }
      })
    )

    const second = appendIntakeOriginal(file, candidate('B'))

    expect(second).toEqual({ created: false })
    const lines = readFileSync(file, 'utf8').split('\n')
    expect(lines).toContain('<!-- intake:begin B -->')
    expect(lines).toContain('<!-- intake:end B -->')
  })

  it('skips an original that is already in the file, even with CRLF line endings', () => {
    appendIntakeOriginal(file, candidate('A'))
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll('\n', '\r\n'))
    const before = readFileSync(file, 'utf8')

    appendIntakeOriginal(file, candidate('A'))

    expect(readFileSync(file, 'utf8')).toBe(before)
    expect(removeIntakeOriginal(file, 'A')).toEqual({ removed: true, emptyOfOriginals: true })
  })
})
