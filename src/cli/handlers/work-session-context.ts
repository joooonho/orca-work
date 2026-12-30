import type { FolderWorkspace, ProjectGroup } from '../../shared/types'
import type { CommandHandler } from '../dispatch'
import type { RuntimeClient } from '../runtime-client'
import { getWorkDueState, todayIsoDate } from '../../shared/work-schedule'
import { formatWorkLinkedSources } from '../../shared/work-linked-sources'
import { ORCA_AGENT_DELEGATION_PROMPT } from '../../shared/orca-agent-delegation-prompt'
import { formatWorkSchedule } from './work'
import { resolveWorkGroupId } from './work-group-resolution'

export type WorkSessionContext = {
  group: Pick<
    ProjectGroup,
    'id' | 'name' | 'referenceFolderPaths' | 'startDate' | 'dueDate' | 'linkedSources'
  >
  documentFolders: Pick<FolderWorkspace, 'id' | 'name' | 'folderPath' | 'connectionId'>[]
}

export async function loadWorkSessionContext(
  flags: Map<string, string | boolean>,
  cwd: string,
  client: RuntimeClient
): Promise<WorkSessionContext | null> {
  const groupId = await resolveWorkGroupId(flags, cwd, client)
  const [groups, folders] = await Promise.all([
    client.call<{ groups: ProjectGroup[] }>('projectGroup.list'),
    client.call<{ folderWorkspaces: FolderWorkspace[] }>('folderWorkspace.list')
  ])
  const group = groups.result.groups.find((entry) => entry.id === groupId)
  if (!group) {
    return null
  }
  return {
    group: {
      id: group.id,
      name: group.name,
      referenceFolderPaths: group.referenceFolderPaths,
      startDate: group.startDate,
      dueDate: group.dueDate,
      linkedSources: group.linkedSources ?? []
    },
    documentFolders: folders.result.folderWorkspaces
      .filter((folder) => folder.projectGroupId === group.id && !folder.isArchived)
      .map(({ id, name, folderPath, connectionId }) => ({ id, name, folderPath, connectionId }))
  }
}

export function formatWorkSessionContext(context: WorkSessionContext): string {
  const lines = [
    `[orca] This session belongs to Work "${context.group.name}" (${context.group.id}).`,
    // Why: a PM started by typing `claude` gets no Orca launch flag, so the SessionStart context carries the delegation.
    ORCA_AGENT_DELEGATION_PROMPT
  ]
  const schedule = formatWorkSchedule({
    group: context.group,
    dueState: getWorkDueState(context.group.dueDate, todayIsoDate())
  })
  if (schedule) {
    lines.push(`Schedule: ${schedule}`)
  }
  if (context.documentFolders.length > 0) {
    lines.push('Document folders (task docs live here; write results back here):')
    for (const folder of context.documentFolders) {
      lines.push(
        `  - ${folder.folderPath}${folder.connectionId ? ` [ssh:${folder.connectionId}]` : ''}`
      )
    }
  }
  const references = context.group.referenceFolderPaths ?? []
  if (references.length > 0) {
    lines.push('Reference folders (read-only, consult on demand):')
    for (const path of references) {
      lines.push(`  - ${path}`)
    }
  }
  lines.push(...formatWorkLinkedSources(context.group.linkedSources))
  lines.push('Run `orca work show` for member worktrees and open milestones.')
  return lines.join('\n')
}

/**
 * `work context` exists to sit on a Claude SessionStart hook: it prints the
 * Work this session belongs to (same resolution as `work show`), and every
 * miss — no Work context, stale ids, no reachable runtime — is silent success,
 * because a hook that fires on every session must never spam unrelated ones.
 */
export const WORK_SESSION_CONTEXT_HANDLERS: Record<string, CommandHandler> = {
  'work context': async ({ flags, client, cwd, json }) => {
    let context: WorkSessionContext | null
    try {
      context = await loadWorkSessionContext(flags, cwd, client)
    } catch {
      return
    }
    if (!context) {
      return
    }
    // Why: no RPC envelope to echo — the command aggregates several calls, and a hook consumer only needs the payload.
    console.log(json ? JSON.stringify(context, null, 2) : formatWorkSessionContext(context))
  }
}
