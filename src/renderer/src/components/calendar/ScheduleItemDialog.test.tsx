// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  state: {
    projectGroups: [],
    createScheduleItem: vi.fn(),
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

import { i18n } from '@/i18n/i18n'
import { ScheduleItemDialog } from './ScheduleItemDialog'

describe('ScheduleItemDialog', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en')
    mocks.state.createScheduleItem.mockReset().mockResolvedValue({ id: 'new' })
  })
  afterEach(() => cleanup())

  it('creates once with the clicked date, trimmed title and note, and closes', async () => {
    const onClose = vi.fn()
    render(<ScheduleItemDialog state={{ mode: 'create', date: '2026-09-03' }} onClose={onClose} />)

    const save = screen.getByRole('button', { name: 'Save' })
    expect((save as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: '  Reply to vendor ' } })
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '14:00' } })
    fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'via email ' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Use #ef4444 as the Work color' }))
    fireEvent.keyDown(screen.getByLabelText('Title'), { key: 'Enter' })

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(mocks.state.createScheduleItem).toHaveBeenCalledTimes(1)
    expect(mocks.state.createScheduleItem).toHaveBeenCalledWith({
      title: 'Reply to vendor',
      date: '2026-09-03',
      time: '14:00',
      projectGroupId: null,
      note: 'via email',
      color: '#ef4444'
    })
  })

  it('edits with an explicit Save and offers delete', async () => {
    mocks.state.updateScheduleItem.mockResolvedValue(true)
    const onClose = vi.fn()
    render(
      <ScheduleItemDialog
        state={{
          mode: 'edit',
          item: {
            id: 'a',
            title: 'Old',
            date: '2026-09-03',
            projectGroupId: null,
            done: false,
            createdAt: 0,
            updatedAt: 0
          }
        }}
        onClose={onClose}
      />
    )
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New' } })
    expect(mocks.state.updateScheduleItem).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mocks.state.updateScheduleItem).toHaveBeenCalledWith(
      'a',
      expect.objectContaining({ title: 'New', time: '', note: '' })
    )
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeNull()
  })
})
