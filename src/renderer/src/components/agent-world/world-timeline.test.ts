import { describe, expect, it } from 'vitest'
import { withStatuses, WorldTimeline } from './world-timeline'

const talk = (text: string) => ({ kind: 'message', from: 'a', to: 'b', text, reply: 'ok' }) as const

describe('WorldTimeline', () => {
  it('records status changes only when a state actually changes', () => {
    const timeline = new WorldTimeline()
    expect(timeline.recordStatuses([{ paneKey: 'a', dotState: 'working' }], 0)).toBe(1)
    expect(timeline.recordStatuses([{ paneKey: 'a', dotState: 'working' }], 1)).toBe(0)
    expect(timeline.recordStatuses([{ paneKey: 'a', dotState: 'blocked' }], 2)).toBe(1)
    expect(timeline.statusesAt(1).get('a')).toBe('working')
    expect(timeline.statusesAt(2).get('a')).toBe('blocked')
  })

  it('returns events in a half-open window and keeps order when the clock steps back', () => {
    const timeline = new WorldTimeline()
    timeline.record(10, talk('one'))
    timeline.record(20, talk('two'))
    timeline.record(15, talk('late'))
    expect(timeline.all().map((e) => e.at)).toEqual([10, 20, 20])
    expect(timeline.between(10, 20).map((e) => (e.event as { text: string }).text)).toEqual([
      'two',
      'late'
    ])
    expect(timeline.between(20, 99)).toEqual([])
  })

  it('drops the oldest events beyond the count and age limits', () => {
    const byCount = new WorldTimeline(3, 1_000_000)
    for (let i = 0; i < 5; i++) {
      byCount.record(i, talk(String(i)))
    }
    expect(byCount.size).toBe(3)
    expect(byCount.start).toBe(2)

    const byAge = new WorldTimeline(100, 50)
    byAge.record(0, talk('old'))
    byAge.record(40, talk('mid'))
    byAge.record(100, talk('new'))
    expect(byAge.all().map((e) => e.at)).toEqual([100])
    expect(byAge.end).toBe(100)
  })

  it('overrides card statuses for replay but leaves unknown agents live', () => {
    const cards = [
      { paneKey: 'a', dotState: 'working' as const },
      { paneKey: 'b', dotState: 'idle' as const }
    ]
    const replayed = withStatuses(cards, new Map([['a', 'blocked' as const]]))
    expect(replayed.map((c) => c.dotState)).toEqual(['blocked', 'idle'])
    expect(replayed[1]).toBe(cards[1])
  })
})
