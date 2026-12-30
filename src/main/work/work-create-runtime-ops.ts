import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { WorkCreateOps } from './work-create'

/** Writes go through the runtime so the renderer hears `repos:changed` and lists the Work at once. */
export function createWorkCreateOps(runtime: OrcaRuntimeService): WorkCreateOps {
  return {
    getProjectGroups: () => runtime.listProjectGroups(),
    getFolderWorkspaces: () => runtime.listFolderWorkspaces(),
    createProjectGroup: (input) => runtime.createProjectGroup(input),
    updateProjectGroup: (groupId, updates) => runtime.updateProjectGroup(groupId, updates),
    deleteProjectGroup: (groupId) => runtime.deleteProjectGroup(groupId),
    createFolderWorkspace: (input) => runtime.createFolderWorkspace(input)
  }
}
