import type {
  FolderWorkspacePathStatus,
  FolderWorkspacePathStatusRequest
} from '../../shared/folder-workspace-path-status'
import { authorizeExternalPath } from './filesystem-auth'

/**
 * A Work form verifies a pasted/picked folder through the `path` scope before
 * anything is saved. That check is the only signal that the user chose this
 * folder, so a confirmed local directory earns the same session-scoped read
 * grant as picker/drop files — enough for the form's preview tree to read it
 * before a FolderWorkspace or reference folder exists to make it a root.
 */
export function authorizeVerifiedLocalFolderPath(
  request: FolderWorkspacePathStatusRequest,
  status: FolderWorkspacePathStatus
): void {
  if (request.scope !== 'path' || request.connectionId || !status.exists) {
    return
  }
  authorizeExternalPath(status.path)
}
