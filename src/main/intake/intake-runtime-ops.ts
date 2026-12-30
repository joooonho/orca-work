import type { Store } from '../persistence'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { IntakeWorkspaceOps } from './intake-workspace-ops'

/** Writes go through the runtime so the renderer hears `repos:changed`; reads come straight from the store. */
export function createIntakeWorkspaceOps(
  runtime: OrcaRuntimeService,
  store: Store
): IntakeWorkspaceOps {
  return {
    getProjectGroups: () => store.getProjectGroups(),
    getFolderWorkspaces: () => store.getFolderWorkspaces(),
    getScheduleItems: () => store.getScheduleItems(),
    getAllWorktreeMeta: () => store.getAllWorktreeMeta(),
    createProjectGroup: (input) => runtime.createProjectGroup(input),
    setWorkDueDate: (groupId, dueDate) => runtime.updateProjectGroup(groupId, { dueDate }),
    setWorkLinkedSources: (groupId, linkedSources) =>
      runtime.updateProjectGroup(groupId, { linkedSources }),
    countOpenTerminals: (workspaceKey) => runtime.countOpenTerminalsInWorkspace(workspaceKey),
    deleteProjectGroup: (groupId) => runtime.deleteProjectGroup(groupId),
    createFolderWorkspace: (input) => runtime.createFolderWorkspace(input),
    createScheduleItem: (input) => runtime.createScheduleItem(input),
    deleteScheduleItem: (itemId) => runtime.deleteScheduleItem(itemId),
    setProjectGroupIntakeProvenance: (groupId, provenance) =>
      runtime.setProjectGroupIntakeProvenance(groupId, provenance),
    setScheduleItemIntakeProvenance: (itemId, provenance) =>
      runtime.setScheduleItemIntakeProvenance(itemId, provenance)
  }
}
