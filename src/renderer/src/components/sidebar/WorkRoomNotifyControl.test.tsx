// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkLinkedSource } from '../../../../shared/work-linked-sources'
import { WorkRoomNotifyControl } from './WorkRoomNotifyControl'

const ROOM: WorkLinkedSource = {
  connectorId: 'portal-connector',
  source: 'messenger',
  kind: 'group',
  ref: 'group-1',
  label: 'Ops',
  fetchKey: 'k1',
  allowDirectSend: false,
  linkedAt: 1
}

afterEach(cleanup)

describe('WorkRoomNotifyControl', () => {
  it('defaults to mentions and saves cleaned keywords into the draft on blur', () => {
    const onChange = vi.fn()
    render(<WorkRoomNotifyControl room={ROOM} onChange={onChange} />)
    expect(screen.getByTestId('work-room-notify').textContent).toContain('mentions')
    const input = screen.getByTestId('work-room-notify-keywords')
    fireEvent.change(input, { target: { value: ' 배포, release, 배포 ' } })
    fireEvent.blur(input)
    expect(onChange).toHaveBeenCalledWith({ ...ROOM, notifyKeywords: ['배포', 'release'] })
  })

  it('shows keywords the room got from outside the input (room-config while the pane is open)', () => {
    const { rerender } = render(<WorkRoomNotifyControl room={ROOM} onChange={vi.fn()} />)
    rerender(
      <WorkRoomNotifyControl
        room={{ ...ROOM, notifyKeywords: ['장애', '배포'] }}
        onChange={vi.fn()}
      />
    )
    expect((screen.getByTestId('work-room-notify-keywords') as HTMLInputElement).value).toBe(
      '장애, 배포'
    )
  })

  it('hides the keywords when the room reports everything or nothing', () => {
    render(<WorkRoomNotifyControl room={{ ...ROOM, notify: 'all' }} onChange={vi.fn()} />)
    expect(screen.queryByTestId('work-room-notify-keywords')).toBeNull()
  })
})
