import {
  INTAKE_CONNECTOR_ALL_SOURCES_TIMEOUT_MS,
  INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS,
  INTAKE_CONNECTOR_SETTLE_MARGIN_MS,
  INTAKE_ROUND_CONNECTOR_WAIT_MS
} from './intake-timeouts'

// Why one module: the CLI must never give up on a room call sooner than the app lets the connector run.

/** A fresh cache gets this many days, whether a link prefetches it or a search or read catches it up (10-14). */
export const WORK_ROOM_CATCH_UP_DAYS = 14
/** Catching up stops waiting here, so the search and the reply still fit the socket's 30 s idle limit. */
export const WORK_ROOM_CATCH_UP_BUDGET_MS = 18 * 1000
// Why: a catch-up past the budget keeps running for the next search; a 120-member room takes ~7 s a page.
export const WORK_ROOM_CATCH_UP_TIMEOUT_MS = 2 * 60 * 1000
/** room-search and room-read only read the local cache. */
export const WORK_ROOM_QUERY_TIMEOUT_MS = 6 * 1000
// Why: six months of the largest measured room took 30 s; a 120-member room could take minutes.
export const WORK_ROOM_LOAD_TIMEOUT_MS = 10 * 60 * 1000
export const WORK_ROOM_FORGET_TIMEOUT_MS = 30 * 1000
/** R1 §7: the hub may be rewriting the cookie file in place when room-sync reads it. */
export const WORK_ROOM_AUTH_RETRY_DELAY_MS = 500
// Why: portal-connector gives up a download at 20 s; with its session check and our kill grace the reply still fits the socket's 30 s idle limit.
export const WORK_ROOM_ATTACH_TIMEOUT_MS = 25 * 1000
/** The CLI's limit for search and read: the budget, one cache query, and the connector's kill grace. */
export const WORK_ROOM_RPC_TIMEOUT_MS = 30 * 1000
export const WORK_ROOM_LOAD_POLL_INTERVAL_MS = 2000
export const WORK_ROOM_LOAD_WAIT_DEFAULT_MS = WORK_ROOM_LOAD_TIMEOUT_MS + 30 * 1000
export const WORK_ROOM_LOAD_MAX_DAYS = 3650
// Why: room-link lists rooms the way the hub does: it may queue behind hub commands, then run its own
// `sources`, and for a room that list lacks, queue again for `sources --all` (43).
export const WORK_ROOM_LINK_WAIT_MS =
  INTAKE_ROUND_CONNECTOR_WAIT_MS +
  INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS +
  INTAKE_CONNECTOR_SETTLE_MARGIN_MS +
  INTAKE_ROUND_CONNECTOR_WAIT_MS +
  INTAKE_CONNECTOR_ALL_SOURCES_TIMEOUT_MS +
  INTAKE_CONNECTOR_SETTLE_MARGIN_MS +
  5 * 1000
/** Contract §6: a 120-member room took 7 s for one history page, so a send gets 30 s. */
export const WORK_ROOM_SEND_TIMEOUT_MS = 30 * 1000
// Why: room-send waits for the dry-run inside its RPC call, which must answer within the socket's 30 s idle limit.
export const WORK_ROOM_SEND_DRY_RUN_TIMEOUT_MS = 10 * 1000
/** How long `room-send` polls; one send queued behind another to the same room still fits. */
export const WORK_ROOM_SEND_WAIT_MS = 45 * 1000
export const WORK_ROOM_SEND_POLL_INTERVAL_MS = 1000
