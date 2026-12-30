import { isProcessProbeLinkFailure, type ClaudeSessionLink } from '../../shared/claude-session-link'
import { isPathInsideOrEqual } from '../../shared/cross-platform-path'
import { parsePaneKey } from '../../shared/stable-pane-id'

/**
 * Which pane a local hook event belongs to. A Claude Code daemon session
 * inherits the ORCA_PANE_KEY of the terminal that started the daemon, so its
 * hooks name that pane while the session belongs to another. The session link
 * (the interactive claude that handed the session over) names the real pane;
 * without it, a daemon session's `cwd` is the fallback evidence.
 */
export type HookPaneAttribution =
  | { kind: 'keep' }
  | { kind: 'reattribute'; paneKey: string; worktreeId: string; via: 'session-link' | 'cwd' }
  /** Neither the link nor the cwd names exactly one pane: attach the event to no pane. */
  | { kind: 'drop'; reason: string }

export type HookPaneAttributionResolver = (args: {
  /** Hook source (claude, codex, …); only Claude Code has a daemon. Absent means claude. */
  source?: string
  paneKey: string
  worktreeId: string | null
  cwd: string | null
  sessionId?: string | null
}) => Promise<HookPaneAttribution>

export type HookAttributionWorkspace = { worktreeId: string; path: string }

/** Runtime surface the resolver reads; swappable in tests. */
export type HookPaneAttributionDeps = {
  /** Local workspaces only (git worktrees and document folders) with their paths. */
  listLocalWorkspaces: () => Promise<HookAttributionWorkspace[]>
  /** Pane keys of awake terminals running an agent in that workspace. */
  listAgentPaneKeys: (worktreeId: string) => Promise<string[]>
  /** Follows a Claude session to the claude that handed it to the daemon; absent means no link evidence. */
  resolveSessionLink?: (sessionId: string) => Promise<ClaudeSessionLink>
  /** Whether a terminal of this Orca instance owns the pane; absent means every pane is accepted. */
  isKnownPaneKey?: (paneKey: string) => Promise<boolean>
  /** Changes when the Claude session files change; a cached link from another generation is stale. */
  sessionLinkGeneration?: { current: () => number | null }
}

// Why: only the cwd fallback reads workspaces, so a time-based cache is enough; folder-workspace
// IPC edits change the store without a runtime event, so event invalidation would miss them.
const WORKSPACE_CACHE_MS = 5_000
/** Link cache lifetime while the sessions folder is not watched. */
const SESSION_LINK_CACHE_MS = 5_000
// Why: a watched folder reports every link change, but fs.watch can drop events; re-check at least this often.
const SESSION_LINK_WATCHED_MAX_MS = 10 * 60_000
const NO_LINK_EVIDENCE: ClaudeSessionLink = {
  ok: false,
  reason: 'no-session-file',
  daemonHosted: null
}

export function createHookPaneAttributionResolver(
  deps: HookPaneAttributionDeps,
  now: () => number = Date.now
): HookPaneAttributionResolver {
  let cached: { at: number; workspaces: HookAttributionWorkspace[] } | null = null
  const workspaces = async (): Promise<HookAttributionWorkspace[]> => {
    // Why: every tool call posts a hook; re-reading worktrees for each would be wasteful.
    if (!cached || now() - cached.at > WORKSPACE_CACHE_MS) {
      cached = { at: now(), workspaces: await deps.listLocalWorkspaces() }
    }
    return cached.workspaces
  }
  type CachedLink = {
    at: number
    generation: number | null
    link: Promise<ClaudeSessionLink>
    /** Set once the link settles as a `ps`-dependent failure or an error: no file change will report its recovery. */
    shortLived: boolean
  }
  const links = new Map<string, CachedLink>()
  const isFresh = (entry: CachedLink, generation: number | null): boolean =>
    entry.generation === generation &&
    now() - entry.at <=
      (generation === null || entry.shortLived
        ? SESSION_LINK_CACHE_MS
        : SESSION_LINK_WATCHED_MAX_MS)
  const sessionLink = (sessionId: string | null | undefined): Promise<ClaudeSessionLink> => {
    const resolve = deps.resolveSessionLink
    if (!resolve || !sessionId) {
      return Promise.resolve(NO_LINK_EVIDENCE)
    }
    const generation = deps.sessionLinkGeneration?.current() ?? null
    const hit = links.get(sessionId)
    if (hit && isFresh(hit, generation)) {
      return hit.link
    }
    for (const [key, entry] of links) {
      if (!isFresh(entry, generation)) {
        links.delete(key)
      }
    }
    // Why: resolving reads every session file and may spawn `ps`; hooks arrive per tool call.
    const entry: CachedLink = {
      at: now(),
      generation,
      link: Promise.resolve(NO_LINK_EVIDENCE),
      shortLived: false
    }
    entry.link = resolve(sessionId).then(
      (link) => {
        entry.shortLived = isProcessProbeLinkFailure(link)
        return link
      },
      () => {
        entry.shortLived = true
        return NO_LINK_EVIDENCE
      }
    )
    links.set(sessionId, entry)
    return entry.link
  }

  const estimateFromCwd = async (
    worktreeId: string | null,
    cwd: string | null
  ): Promise<HookPaneAttribution> => {
    if (!worktreeId) {
      return { kind: 'keep' }
    }
    const known = await workspaces()
    if (!known.some((workspace) => workspace.worktreeId === worktreeId)) {
      // Why: a remote or unknown pane workspace cannot be compared with a local cwd.
      return { kind: 'keep' }
    }
    if (!cwd) {
      return { kind: 'drop', reason: 'daemon session without cwd' }
    }
    const enclosing = known.filter(
      (workspace) => workspace.path && isPathInsideOrEqual(workspace.path, cwd)
    )
    if (enclosing.length === 0) {
      return { kind: 'drop', reason: 'cwd outside every Orca workspace' }
    }
    // Why: the vault-root assistant folder encloses every Work folder; only the deepest one owns the cwd.
    const longest = Math.max(...enclosing.map((workspace) => workspace.path.length))
    const deepest = [
      ...new Set(
        enclosing
          .filter((workspace) => workspace.path.length === longest)
          .map((workspace) => workspace.worktreeId)
      )
    ]
    if (deepest.length !== 1) {
      return { kind: 'drop', reason: 'cwd owned by several workspaces' }
    }
    if (deepest[0] === worktreeId) {
      return { kind: 'keep' }
    }
    const paneKeys = await deps.listAgentPaneKeys(deepest[0])
    if (paneKeys.length !== 1 || !parsePaneKey(paneKeys[0])) {
      return { kind: 'drop', reason: `${paneKeys.length} agent panes in ${deepest[0]}` }
    }
    return { kind: 'reattribute', paneKey: paneKeys[0], worktreeId: deepest[0], via: 'cwd' }
  }

  return async ({ source, paneKey, worktreeId, cwd, sessionId }) => {
    if (source !== undefined && source !== 'claude') {
      return { kind: 'keep' }
    }
    const link = await sessionLink(sessionId)
    if (link.ok) {
      const target = link.identity
      if (target.paneKey === paneKey) {
        return { kind: 'keep' }
      }
      if (
        !target.worktreeId ||
        !parsePaneKey(target.paneKey) ||
        (deps.isKnownPaneKey && !(await deps.isKnownPaneKey(target.paneKey)))
      ) {
        // Why: the real pane is known but not placeable here (e.g. another Orca instance's tab).
        return { kind: 'drop', reason: 'linked pane is not a terminal of this Orca' }
      }
      return {
        kind: 'reattribute',
        paneKey: target.paneKey,
        worktreeId: target.worktreeId,
        via: 'session-link'
      }
    }
    // Why: an interactive session's own env is right even after it `cd`s into another Work's folder.
    if (link.daemonHosted === false) {
      return { kind: 'keep' }
    }
    return await estimateFromCwd(worktreeId, cwd)
  }
}

// Why: the readers moved to hook-body-fields so the CLI-compiled hook response can use them without this module.
export {
  readHookBodyCwd,
  readHookBodyPrompt,
  readHookBodySessionId,
  readHookBodyToolUseId,
  readHookBodyTranscriptPath
} from './hook-body-fields'

export function reattributeHookBody(
  body: Record<string, unknown>,
  target: { paneKey: string; worktreeId: string }
): Record<string, unknown> {
  // Why: the launch token proves the original pane's launch, not the target's; drop it with the pane.
  const { launchToken: _launchToken, ...rest } = body
  return {
    ...rest,
    paneKey: target.paneKey,
    tabId: parsePaneKey(target.paneKey)?.tabId,
    worktreeId: target.worktreeId
  }
}
