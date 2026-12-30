import { describe, expect, it } from 'vitest'
import { newRoomPosts } from './world-room-posts'

describe('newRoomPosts', () => {
  it('reports each send once, marking drafts differently from sends', () => {
    const seen = new Set<string>(['old'])
    const sends = [
      { id: 'old', workId: 'w', roomLabel: '#a', state: 'sent', at: 1 },
      { id: 'n1', workId: 'w', roomLabel: '#dev', state: 'pending-review', at: 2 },
      { id: 'n2', workId: 'w', roomLabel: ' ', state: 'sending', at: 3 }
    ]
    expect(newRoomPosts(sends, seen)).toEqual([
      { workId: 'w', text: '📝 #dev' },
      { workId: 'w', text: '📨 messenger' }
    ])
    expect(newRoomPosts(sends, seen)).toEqual([])
  })
})
