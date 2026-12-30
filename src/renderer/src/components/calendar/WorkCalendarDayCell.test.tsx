// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectGroup, ScheduleItem } from '../../../../shared/types'

const mocks = vi.hoisted(() => ({
  state: {
    projectGroups: [] as ProjectGroup[],
    updateScheduleItem: vi.fn(),
    deleteScheduleItem: vi.fn()
  }
}))

vi.mock('@/store', () => {
  const useAppStore = Object.assign(
    (selector: (state: typeof mocks.state) => unknown) => selector(mocks.state),
    { getState: () => mocks.state }
  )
  return { useAppStore }
})

import { WorkCalendarDayHeader, WorkCalendarDayItems } from './WorkCalendarDayCell'

function item(id: string, extra: Partial<ScheduleItem> = {}): ScheduleItem {
  return {
    id,
    title: id,
    date: '2026-09-03',
    projectGroupId: null,
    done: false,
    createdAt: 0,
    updatedAt: 0,
    ...extra
  }
}

const month = { year: 2026, month: 9 }

describe('WorkCalendarDay pieces', () => {
  afterEach(() => cleanup())

  it('draws every chip for the day, shows the time, and never paints overdue', () => {
    const { container } = render(
      <WorkCalendarDayItems
        day="2026-09-03"
        today="2026-09-04"
        scheduleItems={[
          item('a', { time: '09:00' }),
          item('b'),
          item('c'),
          item('d'),
          item('e', { date: '2026-09-05' })
        ]}
        groupsById={new Map()}
        onOpenItem={() => {}}
        onReorderItems={() => {}}
      />
    )
    expect(container.querySelectorAll('[data-schedule-item-chip]')).toHaveLength(4)
    expect(container.querySelector('[data-slot="checkbox"]')).toBeNull()
    expect(container.querySelector('.text-destructive')).toBeNull()
    expect(container.textContent).toContain('09:00')
  })

  it('opens the item from the chip and strikes through done items', () => {
    const onOpen = vi.fn()
    const { container } = render(
      <WorkCalendarDayItems
        day="2026-09-03"
        today="2026-09-03"
        scheduleItems={[item('a', { done: true })]}
        groupsById={new Map()}
        onOpenItem={onOpen}
        onReorderItems={() => {}}
      />
    )
    fireEvent.click(container.querySelector('[data-schedule-item-chip]')!)
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }))
    expect(container.querySelector('[data-schedule-item-done]')).not.toBeNull()
  })

  it('asks to create an item for the day from the + button and from the header background', () => {
    const onCreate = vi.fn()
    const { container } = render(
      <WorkCalendarDayHeader
        day="2026-09-03"
        month={month}
        today="2026-09-03"
        onCreateItem={onCreate}
      />
    )
    fireEvent.click(container.querySelector('[data-schedule-item-add]')!)
    fireEvent.click(container.querySelector('[data-work-calendar-day]')!)
    expect(onCreate).toHaveBeenCalledTimes(2)
    expect(onCreate).toHaveBeenCalledWith('2026-09-03')
  })
})
