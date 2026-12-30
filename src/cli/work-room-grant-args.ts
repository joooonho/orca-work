import { WORK_ROOM_GRANT_LEVELS, type WorkRoomGrantLevel } from '../shared/work-room-grants'
import { RuntimeClientError } from './runtime-client'

export type WorkRoomGrantMode = 'grant' | 'list' | 'revoke'

function invalid(message: string): RuntimeClientError {
  return new RuntimeClientError('invalid_argument', message)
}

/** Exactly one of --level, --list, --revoke; checked by presence so a stray flag is refused, not ignored. */
export function grantModeOf(flags: Map<string, string | boolean>): WorkRoomGrantMode {
  const modes = (['level', 'list', 'revoke'] as const).filter((name) => flags.has(name))
  if (modes.length !== 1) {
    throw invalid('Pass exactly one of --level read|send, --list, or --revoke')
  }
  const mode = modes[0] === 'level' ? 'grant' : modes[0]
  const grantOnly = (['until', 'purpose'] as const).filter((name) => flags.has(name))
  if (mode !== 'grant' && grantOnly.length > 0) {
    throw invalid(`--${grantOnly[0]} goes with --level`)
  }
  if (mode === 'list' && flags.has('terminal')) {
    throw invalid('--terminal goes with --level or --revoke')
  }
  return mode
}

export function grantLevelOf(value: string | boolean | undefined): WorkRoomGrantLevel {
  const level = WORK_ROOM_GRANT_LEVELS.find((entry) => entry === value)
  if (!level) {
    throw invalid(`--level takes ${WORK_ROOM_GRANT_LEVELS.join(' or ')}`)
  }
  return level
}

const RELATIVE = /^\+?(\d+)\s*(m|min|h|d)$/i
const CLOCK = /^(\d{1,2}):(\d{2})$/
const UNIT_MS: Record<string, number> = { m: 60_000, min: 60_000, h: 3_600_000, d: 86_400_000 }

/**
 * `--until`: `30m`/`2h`/`1d` from now, `HH:MM` (the next time the clock shows it, local),
 * or an ISO date-time such as `2026-11-16T18:00` (local unless it carries an offset).
 */
export function parseGrantUntil(value: string | boolean | undefined, now = Date.now()): number {
  const text = typeof value === 'string' ? value.trim() : ''
  const relative = RELATIVE.exec(text)
  if (relative) {
    return now + Number(relative[1]) * UNIT_MS[relative[2].toLowerCase()]
  }
  const clock = CLOCK.exec(text)
  if (clock && Number(clock[1]) < 24 && Number(clock[2]) < 60) {
    const at = new Date(now)
    at.setHours(Number(clock[1]), Number(clock[2]), 0, 0)
    return at.getTime() > now ? at.getTime() : at.getTime() + UNIT_MS.d
  }
  const parsed = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text) ? Date.parse(text) : Number.NaN
  if (Number.isFinite(parsed)) {
    if (parsed <= now) {
      throw invalid('--until must be a time in the future')
    }
    return parsed
  }
  throw invalid('--until takes 30m, 2h, 1d, HH:MM, or a date-time such as 2026-11-16T18:00')
}
