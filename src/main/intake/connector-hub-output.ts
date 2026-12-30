import { z } from 'zod'
import { INTAKE_ALL_SOURCES_UNSUPPORTED_ERROR_KIND } from '../../shared/intake-hub-types'
import { INTAKE_ROOM_KINDS } from '../../shared/intake-types'
import { interpretConnectorRun, type ConnectorOutcome } from './connector-output'
import type { ConnectorRunResult } from './connector-process'

const ConnectorRoom = z.object({
  ref: z.string().min(1),
  label: z.string().default(''),
  kind: z.enum(INTAKE_ROOM_KINDS),
  source: z.string().min(1)
})

const ConnectorSource = ConnectorRoom.extend({
  hasNew: z.boolean().default(false),
  lastRef: z.string().nullable().optional(),
  // Why: messenger rooms only; the key a Work stores to read the room once it leaves the 40-room list.
  fetchKey: z.string().nullable().optional(),
  newCount: z.number().int().nonnegative().optional(),
  unseen: z.number().int().nonnegative().nullable().optional(),
  total: z.number().int().nonnegative().nullable().optional()
})

const ConnectorSourcesReport = z.object({
  sources: z.array(ConnectorSource),
  // Why: only `sources --all` reports it; false means the connector hit its page limit.
  complete: z.boolean().optional(),
  errors: z
    .array(
      z.object({
        source: z.string().default(''),
        error: z.object({ kind: z.string(), message: z.string() })
      })
    )
    .optional()
})
export type ConnectorSourcesReport = z.infer<typeof ConnectorSourcesReport>

// Why: the excerpt of a conversation candidate is built from these texts, so refs and texts must line up.
const ConnectorBundle = z
  .object({
    sender: z.string().default(''),
    at: z.string().nullable().default(null),
    refs: z.array(z.string().min(1)),
    texts: z.array(z.string())
  })
  .refine((bundle) => bundle.refs.length === bundle.texts.length, {
    message: 'refs and texts differ in length'
  })

const ConnectorMail = z.object({
  ref: z.string().min(1),
  sender: z.string().default(''),
  subject: z.string().default(''),
  at: z.string().nullable().default(null),
  preview: z.string().nullable().default(null)
})

const ConnectorReadReport = z.object({
  room: ConnectorRoom,
  since: z.string().nullable().default(null),
  bundles: z.array(ConnectorBundle).default([]),
  mails: z.array(ConnectorMail).default([])
})
export type ConnectorReadReport = z.infer<typeof ConnectorReadReport>

const ConnectorLoginReport = z.object({
  state: z.literal('authenticated'),
  account: z.string(),
  credentialSaved: z.boolean().default(false)
})
export type ConnectorLoginReport = z.infer<typeof ConnectorLoginReport>

/** 0 all read, 20 the mailbox failed but rooms are listed; 10 and 1 come as failure bodies. */
export function interpretSourcesRun(
  run: ConnectorRunResult
): ConnectorOutcome<ConnectorSourcesReport> {
  return interpretConnectorRun(run, ConnectorSourcesReport, {
    acceptExitCodes: [0, 20],
    requireContract: false
  })
}

/** An older portal-connector refuses `--all` as a usage error; the caller still has the default list. */
export function interpretAllSourcesRun(
  run: ConnectorRunResult
): ConnectorOutcome<ConnectorSourcesReport> {
  const outcome = interpretSourcesRun(run)
  // Why: a connector that answers without `complete` did not page through every room.
  const outdated = outcome.ok ? outcome.value.complete === undefined : outcome.exitClass === 'usage'
  if (!outdated) {
    return outcome
  }
  return {
    ok: false,
    exitCode: outcome.exitCode,
    exitClass: outcome.ok ? 'failed' : outcome.exitClass,
    errorKind: INTAKE_ALL_SOURCES_UNSUPPORTED_ERROR_KIND,
    message: `the connector is too old to list every room (\`sources --all\`: ${
      outcome.ok ? 'it answered without `complete`' : outcome.message
    }); update portal-connector`
  }
}

export function interpretReadRun(run: ConnectorRunResult): ConnectorOutcome<ConnectorReadReport> {
  return interpretConnectorRun(run, ConnectorReadReport, {
    acceptExitCodes: [0],
    requireContract: false
  })
}

/** 20 = logged in but the keychain refused the credential; still a session. */
export function interpretLoginRun(run: ConnectorRunResult): ConnectorOutcome<ConnectorLoginReport> {
  return interpretConnectorRun(run, ConnectorLoginReport, {
    acceptExitCodes: [0, 20],
    requireContract: false
  })
}
