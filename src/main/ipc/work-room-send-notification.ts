import { app, BrowserWindow } from 'electron'
import type { WorkRoomSendOpenTarget } from '../../shared/work-room-send-types'

/** A clicked send notification brings the window forward on its drafts or the Work's send history. */
export function focusWindowAndOpenWorkRoomSends(open: WorkRoomSendOpenTarget): void {
  const win = BrowserWindow.getAllWindows().find((candidate) => !candidate.isDestroyed())
  if (!win) {
    return
  }
  if (process.platform === 'darwin') {
    app.focus({ steal: true })
  }
  if (win.isMinimized()) {
    win.restore()
  }
  win.focus()
  win.webContents.send('workRoomSends:openRequested', open)
}
