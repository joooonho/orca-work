import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { OptionalBoolean, OptionalString, requiredString } from '../schemas'

const PermissionParams = z
  .object({
    dispatch: requiredString('Missing --dispatch'),
    allow: OptionalBoolean,
    deny: OptionalBoolean,
    reason: OptionalString,
    request: OptionalString,
    from: OptionalString,
    // Why: the remint-stable pane key proves the caller is the coordinator, not the worker it answers for.
    senderPaneKey: OptionalString
  })
  .superRefine((params, ctx) => {
    if (params.allow === true && params.deny === true) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Choose one of --allow or --deny.' })
    } else if (params.allow !== true && params.deny !== true) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Missing --allow or --deny.' })
    }
  })

/** `orca orchestration permission` (59 PR-5): the coordinator answers its worker's held prompt. */
export const ORCHESTRATION_PERMISSION_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'orchestration.permission',
    params: PermissionParams,
    handler: async (params, { runtime }) => {
      const result = await runtime.answerWorkerPermission({
        dispatchId: params.dispatch,
        requestId: params.request ?? null,
        caller: { handle: params.from ?? null, paneKey: params.senderPaneKey ?? null },
        decision: params.allow === true ? 'allow' : 'deny',
        reason: params.reason ?? null
      })
      return { permission: result }
    }
  })
]
