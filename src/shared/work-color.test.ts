import { describe, expect, it } from 'vitest'
import { REPO_COLORS } from './constants'
import { pickNextWorkColor, WORK_AUTO_COLORS, workColorForeground } from './work-color'

describe('pickNextWorkColor', () => {
  it('skips neutral and hands out the least-used palette color in order', () => {
    expect(WORK_AUTO_COLORS).not.toContain(REPO_COLORS[0])
    expect(pickNextWorkColor([])).toBe(WORK_AUTO_COLORS[0])
    expect(pickNextWorkColor([{ color: WORK_AUTO_COLORS[0] }])).toBe(WORK_AUTO_COLORS[1])
    const all = WORK_AUTO_COLORS.map((color) => ({ color }))
    expect(pickNextWorkColor(all)).toBe(WORK_AUTO_COLORS[0])
    expect(pickNextWorkColor([...all, { color: WORK_AUTO_COLORS[0] }, { color: null }])).toBe(
      WORK_AUTO_COLORS[1]
    )
  })
})

describe('workColorForeground', () => {
  it('uses dark text on yellow and light text on red/purple', () => {
    expect(workColorForeground('#eab308')).toBe('#111111')
    expect(workColorForeground('#ef4444')).toBe('#ffffff')
    expect(workColorForeground('#8b5cf6')).toBe('#ffffff')
    expect(workColorForeground('not-a-color')).toBe('#ffffff')
  })
})
