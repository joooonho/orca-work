import { z } from 'zod'
import { sanitizeRepoIcon } from '../../../../shared/repo-icon'

/** Shared by the runtime RPC and the desktop IPC: null clears, an invalid icon becomes undefined (ignored). */
export const WorkIconArg = z
  .unknown()
  .transform((value) => sanitizeRepoIcon(value))
  .optional()
