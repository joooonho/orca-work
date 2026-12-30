import { resolveCallerIdentity } from './caller-identity'
import type { RuntimeClient } from './runtime-client'

/**
 * The calling terminal for room-link, room-grant and room-send (36): its pane
 * key, which survives handle remints and hibernation wakes. Absent outside an
 * Orca terminal, where nobody is granted anything by default. Under a Claude
 * Code daemon the inherited ORCA_PANE_KEY is replaced by the session's own pane.
 */
export async function callerPaneKeyParam(client: RuntimeClient): Promise<{
  callerPaneKey?: string
}> {
  const identity = await resolveCallerIdentity(client, {
    remedy:
      'Room grants follow the calling pane, so run the command from a regular (foreground) session in that Orca terminal.'
  })
  return identity.paneKey ? { callerPaneKey: identity.paneKey } : {}
}
