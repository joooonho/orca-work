import { z } from 'zod'
import { todayIsoDate } from '../../../../shared/work-schedule'
import { WORK_STATUS_IDS } from '../../../../shared/work-status'
import { createWork } from '../../../work/work-create'
import { createWorkCreateOps } from '../../../work/work-create-runtime-ops'
import { defineMethod, type RpcMethod } from '../core'
import { OptionalBoolean, OptionalString, requiredString } from '../schemas'

const WorkCreateArgs = z.object({
  name: requiredString('Missing Work name'),
  folderPath: OptionalString,
  referenceFolderPaths: z.array(z.string()).optional(),
  startDate: OptionalString,
  dueDate: OptionalString,
  color: OptionalString,
  status: z.enum(WORK_STATUS_IDS).optional(),
  pmGuide: OptionalBoolean
})

export const WORK_CREATE_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'work.create',
    params: WorkCreateArgs,
    // Why no worktrees here: a big repo's worktree outlives the socket's 30 s idle limit (24 §3-2).
    handler: async (params, { runtime }) => {
      const intake = runtime.getIntakeService()
      if (!intake) {
        // Why: the folder rule is an intake setting, and like intake this writes the folder from
        // the desktop main process; a headless serve has neither.
        throw new Error(
          'work_create_unavailable: creating a Work runs only in the desktop app, not on a remote runtime'
        )
      }
      return createWork(
        {
          ops: createWorkCreateOps(runtime),
          folderRule: intake.getSettings().folderRule,
          today: () => todayIsoDate()
        },
        params
      )
    }
  })
]
