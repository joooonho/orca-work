import { getFolderWorkspaceIdFromWorkspaceId } from './folder-workspace-selector'
import type { Automation } from './automations-types'
import type { FolderWorkspace } from './types'

/**
 * An automation whose run target is one of a Work's document folders.
 *
 * Why this exists: the link is stored one-way, encoded inside the automation's
 * `workspaceId` as `folder:<uuid>`. Nothing on the Work side records it, so
 * every screen that needs "does this Work have an assistant?" has to decode
 * that string. Doing it in one place keeps the answer consistent between the
 * Work screen, its delete confirmation, and anything added later.
 */
export type WorkAutomationLink = {
  automation: Automation
  folderWorkspace: FolderWorkspace
}

/** The Work a folder-workspace automation runs in, or null when it targets something else. */
export function getAutomationProjectGroupId(
  automation: Pick<Automation, 'workspaceId'>,
  folderWorkspaces: readonly FolderWorkspace[]
): string | null {
  const folderWorkspaceId = getFolderWorkspaceIdFromWorkspaceId(automation.workspaceId)
  if (!folderWorkspaceId) {
    return null
  }
  return (
    folderWorkspaces.find((workspace) => workspace.id === folderWorkspaceId)?.projectGroupId ?? null
  )
}

/**
 * Every automation targeting a document folder of `projectGroupId`, in stable
 * name order so the list does not reshuffle between renders.
 */
export function selectWorkAutomations(
  automations: readonly Automation[],
  folderWorkspaces: readonly FolderWorkspace[],
  projectGroupId: string | null
): WorkAutomationLink[] {
  if (!projectGroupId) {
    return []
  }
  const workspacesById = new Map(
    folderWorkspaces
      .filter((workspace) => workspace.projectGroupId === projectGroupId)
      .map((workspace) => [workspace.id, workspace])
  )
  const links: WorkAutomationLink[] = []
  for (const automation of automations) {
    const folderWorkspaceId = getFolderWorkspaceIdFromWorkspaceId(automation.workspaceId)
    const folderWorkspace = folderWorkspaceId ? workspacesById.get(folderWorkspaceId) : undefined
    if (folderWorkspace) {
      links.push({ automation, folderWorkspace })
    }
  }
  return links.sort((a, b) => a.automation.name.localeCompare(b.automation.name))
}
