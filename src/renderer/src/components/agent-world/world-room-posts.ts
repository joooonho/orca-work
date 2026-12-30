import type { DashboardWorkRoomSend } from '../../../../shared/dashboard-snapshot'

export type WorldRoomPost = { workId: string; text: string }

/**
 * Messenger sends not seen before. Only the first state of a record counts, so
 * a draft that is later approved doesn't make the PM post twice.
 */
export function newRoomPosts(
  sends: readonly DashboardWorkRoomSend[],
  seen: Set<string>
): WorldRoomPost[] {
  const posts: WorldRoomPost[] = []
  for (const send of sends) {
    if (seen.has(send.id)) {
      continue
    }
    seen.add(send.id)
    const label = send.roomLabel.trim() || 'messenger'
    posts.push({
      workId: send.workId,
      text: send.state === 'pending-review' ? `📝 ${label}` : `📨 ${label}`
    })
  }
  return posts
}
