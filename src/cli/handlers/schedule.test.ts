import { describe, expect, it } from 'vitest'
import { decorateScheduleItems, formatScheduleLine } from './schedule'

describe('schedule CLI formatting', () => {
  const groups = [{ id: 'g1', name: 'Acme' }]

  it('resolves the Work name and state for each item', () => {
    const [entry] = decorateScheduleItems(
      [
        {
          id: 'a',
          title: 'Reply',
          date: '2026-09-02',
          time: '14:00',
          projectGroupId: 'g1',
          done: false,
          createdAt: 0,
          updatedAt: 0
        }
      ],
      groups,
      '2026-09-03'
    )
    expect(entry.state).toBe('overdue')
    expect(entry.workName).toBe('Acme')
    expect(formatScheduleLine(entry)).toBe('[!] 2026-09-02 14:00  Reply  (Work: Acme)  id:a')
  })

  it('marks done items and pads all-day ones so titles align', () => {
    const [entry] = decorateScheduleItems(
      [
        {
          id: 'b',
          title: 'Standalone',
          date: '2026-09-04',
          projectGroupId: null,
          done: true,
          createdAt: 0,
          updatedAt: 0
        }
      ],
      groups,
      '2026-09-03'
    )
    expect(formatScheduleLine(entry)).toBe('[x] 2026-09-04        Standalone  id:b')
  })
})
