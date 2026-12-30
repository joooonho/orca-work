// Why one module: the CLI must never give up on a round sooner than the app lets the connector run.

// Why: up to 7 sequential LLM judgements of up to 60 s each; a kill would also lose a partial (exit 20) report.
export const INTAKE_CONNECTOR_PULL_TIMEOUT_MS = 10 * 60 * 1000
export const INTAKE_CONNECTOR_ACK_TIMEOUT_MS = 60 * 1000
export const INTAKE_RUN_NOW_WAIT_DEFAULT_MS = 11 * 60 * 1000
// Why: the session probe answers one RPC, and the runtime socket drops a connection idle for 30 s.
export const INTAKE_CONNECTOR_STATUS_TIMEOUT_MS = 25 * 1000
// Why: the probe limit plus the connector's 2 s force-kill delay.
export const INTAKE_STATUS_RPC_TIMEOUT_MS = INTAKE_CONNECTOR_STATUS_TIMEOUT_MS + 5 * 1000
// Why: sources, read and login answer a person in the hub; a minute covers a relogin and one slow GET.
export const INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS = 60 * 1000
// Why: `sources --all` pages through up to 20 portal GETs of 100 rooms; 146 rooms took ~2 s in one GET (43).
export const INTAKE_CONNECTOR_ALL_SOURCES_TIMEOUT_MS = 90 * 1000
// Why: a command may hold the connector past its limit by the 2 s force kill and the 1.5 s exit grace.
export const INTAKE_CONNECTOR_SETTLE_MARGIN_MS = 5 * 1000
// Why (R4-3): a round waits for queued hub commands, but never longer than one could legitimately run.
export const INTAKE_ROUND_CONNECTOR_WAIT_MS =
  INTAKE_CONNECTOR_INTERACTIVE_TIMEOUT_MS + INTAKE_CONNECTOR_SETTLE_MARGIN_MS
// Why: the probe's own run must answer inside the 30 s socket idle limit even if the connector hangs.
export const INTAKE_STATUS_PROBE_CAP_MS = INTAKE_CONNECTOR_STATUS_TIMEOUT_MS + 4 * 1000
