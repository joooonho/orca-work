import { describe, expect, it } from 'vitest'
import {
  EMPTY_DESKTOP_PET_SNAPSHOT,
  type DesktopPetSnapshot
} from '../../../../shared/desktop-pet-snapshot'
import { petBadgeCounts, selectPetMoodState, shouldCelebrate, stepWalk } from './pet-behavior'

function snap(counts: Partial<DesktopPetSnapshot['counts']>): DesktopPetSnapshot {
  return {
    ...EMPTY_DESKTOP_PET_SNAPSHOT,
    counts: { ...EMPTY_DESKTOP_PET_SNAPSHOT.counts, ...counts }
  }
}

describe('pet behavior', () => {
  const base = { now: 1_000_000, celebrateUntil: 0, lastActiveAt: 0 }
  it('prioritises needs-me > celebrate > working > idle > sleeping', () => {
    expect(
      selectPetMoodState({
        ...base,
        snapshot: snap({ attention: 1, working: 3 }),
        celebrateUntil: base.now + 1
      })
    ).toBe('attention')
    expect(
      selectPetMoodState({
        ...base,
        snapshot: snap({ working: 3 }),
        celebrateUntil: base.now + 1
      })
    ).toBe('celebrate')
    expect(selectPetMoodState({ ...base, snapshot: snap({ working: 1 }) })).toBe('working')
    expect(selectPetMoodState({ ...base, snapshot: snap({ unseenDone: 1 }) })).toBe('idle')
    expect(
      selectPetMoodState({
        ...base,
        snapshot: snap({}),
        lastActiveAt: base.now - 1000
      })
    ).toBe('idle')
    expect(selectPetMoodState({ ...base, snapshot: snap({}) })).toBe('sleeping')
    expect(selectPetMoodState({ ...base, snapshot: null })).toBe('sleeping')
  })

  it('celebrates only when unseen done grows', () => {
    expect(shouldCelebrate(null, snap({ unseenDone: 1 }))).toBe(false)
    expect(shouldCelebrate(snap({ unseenDone: 1 }), snap({ unseenDone: 2 }))).toBe(true)
    expect(shouldCelebrate(snap({ unseenDone: 2 }), snap({ unseenDone: 1 }))).toBe(false)
  })

  it('formats badge counts', () => {
    expect(petBadgeCounts(snap({ attention: 2, unseenDone: 120 }))).toEqual({
      attention: '2',
      done: '99+'
    })
    expect(petBadgeCounts(null)).toEqual({ attention: null, done: null })
  })

  it('walks and turns at edges', () => {
    expect(stepWalk(50, 1, 100, 100, 0, 100)).toEqual({ x: 60, direction: 1 })
    expect(stepWalk(95, 1, 100, 100, 0, 100)).toEqual({
      x: 100,
      direction: -1
    })
    expect(stepWalk(5, -1, 100, 100, 0, 100)).toEqual({ x: 0, direction: 1 })
  })
})
