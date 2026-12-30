import { useEffect } from 'react'
import { useAppStore } from '@/store'
import { buildWorkRoomSendNotification } from '@/components/intake/work-room-send-notification'
import { showBlockedNotificationFallbackToast } from '@/lib/blocked-notification-fallback'
import { playDesktopNotificationSound } from '@/lib/desktop-notification-sound'

/**
 * Desktop notifications for messenger sends (23 S3), through the same dispatch
 * as agent notifications so the user's notification settings apply; a click
 * opens the drafts or the Work's send history.
 */
export function useWorkRoomSendNotifications(): void {
  useEffect(() => {
    const api = window.api?.workRoomSends
    if (!api) {
      return
    }
    const offChanged = api.onChanged((event) => {
      const state = useAppStore.getState()
      const workName = state.projectGroups.find((group) => group.id === event.groupId)?.name ?? ''
      const notice = buildWorkRoomSendNotification(event, workName)
      if (!notice) {
        return
      }
      const settings = state.settings?.notifications
      void window.api.notifications
        .dispatch({ source: 'work-room-send', workRoomSend: notice })
        .then((result) => {
          if (result.delivered) {
            void playDesktopNotificationSound(settings?.customSoundId, settings?.customSoundVolume)
          } else if (result.reason === 'blocked-by-system') {
            showBlockedNotificationFallbackToast()
          }
        })
        .catch((error) => console.warn('Failed to dispatch a send notification:', error))
    })
    const offOpen = api.onOpenRequested((target) => {
      const state = useAppStore.getState()
      if (target.view === 'drafts') {
        state.openIntakePage('drafts')
      } else {
        state.openWorkSendHistory(target.groupId)
      }
    })
    return () => {
      offChanged()
      offOpen()
    }
  }, [])
}
