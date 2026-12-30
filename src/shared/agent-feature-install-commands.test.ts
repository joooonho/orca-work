import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  COMPUTER_USE_SKILL_NAME,
  EPHEMERAL_VMS_SKILL_NAME,
  LINEAR_TICKETS_SKILL_NAME,
  ORCA_CLI_SKILL_NAME,
  ORCA_LINEAR_SKILL_NAME,
  ORCHESTRATION_SKILL_NAME
} from './agent-feature-install-commands'

describe('agent feature skill names', () => {
  // Why: setup surfaces install these through the bundled installer, which refuses
  // any name the app does not ship; a renamed folder would silently break a button.
  it('names only skills the app bundles from skills/', () => {
    const bundled = readdirSync(resolve('skills'))
    for (const name of [
      ORCA_CLI_SKILL_NAME,
      COMPUTER_USE_SKILL_NAME,
      ORCHESTRATION_SKILL_NAME,
      EPHEMERAL_VMS_SKILL_NAME,
      ORCA_LINEAR_SKILL_NAME,
      LINEAR_TICKETS_SKILL_NAME
    ]) {
      expect(bundled).toContain(name)
    }
  })
})
