import { createHash } from 'node:crypto'
import { chmod, mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

/** Under the app's userData; one folder per Work, then one per room. */
export const WORK_ROOM_ATTACHMENTS_DIR_NAME = 'work-room-attachments'

/** E2's attachment side: the Work's folders for these rooms, or every folder of a deleted Work. */
export type WorkRoomAttachmentRelease = { groupId: string; fetchKeys: readonly string[] | 'all' }

function hashed(value: string): string {
  return `_${createHash('sha256').update(value).digest('hex').slice(0, 16)}`
}

/** A Work id is a UUID; anything else is hashed so it can never name a path outside the root. */
function groupSegment(groupId: string): string {
  return /^[A-Za-z0-9-]{1,64}$/.test(groupId) ? groupId : hashed(groupId)
}

/**
 * `room:10001` → `room-10001`. Any other fetchKey is hashed; the two forms
 * never collide, since only a hash starts with `_`.
 */
export function workRoomAttachmentSegment(fetchKey: string): string {
  const match = /^([a-z]{1,16}):(\d{1,20})$/.exec(fetchKey)
  return match ? `${match[1]}-${match[2]}` : hashed(fetchKey)
}

/**
 * Where room-attach saves a room's files. Orca picks the folder and hands it to
 * the connector as `--out`, so a file can only ever land inside this tree.
 */
export class WorkRoomAttachmentFolders {
  constructor(
    /** Null when the app has no userData folder to offer (tests, a remote runtime). */
    readonly root: string | null,
    private readonly log: (message: string) => void
  ) {}

  folderOf(groupId: string, fetchKey: string): string | null {
    return this.root
      ? join(this.root, groupSegment(groupId), workRoomAttachmentSegment(fetchKey))
      : null
  }

  /** Owner-only, since a colleague's file may hold anything the room held. */
  async prepare(groupId: string, fetchKey: string): Promise<string | null> {
    const folder = this.folderOf(groupId, fetchKey)
    if (!this.root || !folder) {
      return null
    }
    await mkdir(folder, { recursive: true, mode: 0o700 })
    // Why: `mode` only applies to folders mkdir creates; an older one keeps whatever it had.
    for (const path of [this.root, join(this.root, groupSegment(groupId)), folder]) {
      await chmod(path, 0o700)
    }
    return folder
  }

  /** Never rejects: a failed cleanup must not undo the Work update that released the rooms. */
  async release(release: WorkRoomAttachmentRelease): Promise<void> {
    if (!this.root) {
      return
    }
    const folders =
      release.fetchKeys === 'all'
        ? [join(this.root, groupSegment(release.groupId))]
        : release.fetchKeys.map((key) => this.folderOf(release.groupId, key)!)
    await Promise.all(
      folders.map(async (folder) => {
        try {
          await rm(folder, { recursive: true, force: true })
        } catch (error) {
          this.log(`could not remove attachments in ${folder}: ${String(error)}`)
        }
      })
    )
  }
}
