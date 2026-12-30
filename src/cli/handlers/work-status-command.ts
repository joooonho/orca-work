import type { ProjectGroup } from '../../shared/types'
import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { getOptionalStringFlag } from '../flags'
import { resolveWorkGroupId } from './work-group-resolution'
import { getWorkStatus, isWorkStatus, WORK_STATUS_IDS } from '../../shared/work-status'

/**
 * Reads, and on `--set` writes, a Work's status. Only ever on the user's
 * instruction: an agent must not decide on its own that a Work is finished.
 */
export const workStatusCommand: CommandHandler = async ({ flags, client, cwd, json }) => {
  const groupId = await resolveWorkGroupId(flags, cwd, client)
  const requested = getOptionalStringFlag(flags, 'set')
  if (requested !== undefined && !isWorkStatus(requested)) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Unknown status "${requested}". Use one of: ${WORK_STATUS_IDS.join(', ')}.`
    )
  }
  const response = requested
    ? await client.call<{ group: ProjectGroup | null }>('projectGroup.update', {
        groupId,
        updates: { status: requested }
      })
    : await client.call<{ groups: ProjectGroup[] }>('projectGroup.list')
  const group =
    'group' in response.result
      ? response.result.group
      : (response.result.groups.find((entry) => entry.id === groupId) ?? null)
  if (!group) {
    throw new RuntimeClientError('not_found', `No Work with id ${groupId}`)
  }
  printResult(
    { ...response, result: { group, status: getWorkStatus(group) } },
    json,
    (value) => `Work: ${value.group.name} (${value.group.id})\nStatus: ${value.status}`
  )
}
