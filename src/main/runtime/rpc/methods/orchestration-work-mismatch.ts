import type { FolderWorkspace } from '../../../../shared/types'

/** The runtime surface needed to place a terminal in a Work; swappable in tests. */
export type TerminalWorkLookup = {
  showTerminal: (handle: string) => Promise<{ worktreeId: string }>
  showManagedWorktree: (selector: string) => Promise<{ projectGroupId?: string | null }>
  listFolderWorkspaces: () => FolderWorkspace[]
}

type TerminalPlacement = { worktreeId: string; workId: string | null }

async function placeTerminal(
  runtime: TerminalWorkLookup,
  handle: string
): Promise<TerminalPlacement | null> {
  let worktreeId: string
  try {
    worktreeId = (await runtime.showTerminal(handle)).worktreeId
  } catch {
    return null
  }
  if (worktreeId.startsWith('folder:')) {
    const folderId = worktreeId.slice('folder:'.length)
    const folder = runtime.listFolderWorkspaces().find((entry) => entry.id === folderId)
    return { worktreeId, workId: folder?.projectGroupId ?? null }
  }
  try {
    const worktree = await runtime.showManagedWorktree(`id:${worktreeId}`)
    return { worktreeId, workId: worktree.projectGroupId ?? null }
  } catch {
    return { worktreeId, workId: null }
  }
}

/**
 * Warnings (never rejections) for a dispatch whose coordinator or task creator
 * sits in a Work that the receiving worktree does not belong to — the symptom
 * of a sender identity inherited from another Work's terminal. Cross-Work
 * dispatch stays allowed: a security Work PM legitimately hands work to others.
 */
export async function collectDispatchWorkWarnings(
  runtime: TerminalWorkLookup,
  args: { to: string; from?: string | null; creator?: string | null }
): Promise<string[]> {
  const senders = [
    { role: 'Dispatching terminal', handle: args.from ?? null },
    { role: 'Task creator', handle: args.creator ?? null }
  ].filter((sender): sender is { role: string; handle: string } => Boolean(sender.handle))
  if (senders.length === 0) {
    return []
  }
  const receiver = await placeTerminal(runtime, args.to)
  if (!receiver) {
    return []
  }
  const warnings: string[] = []
  const checked = new Set<string>()
  for (const sender of senders) {
    if (checked.has(sender.handle)) {
      continue
    }
    checked.add(sender.handle)
    const placement = await placeTerminal(runtime, sender.handle)
    if (!placement?.workId || placement.workId === receiver.workId) {
      continue
    }
    const receiverWork = receiver.workId
      ? `belongs to Work ${receiver.workId}`
      : 'belongs to no Work'
    warnings.push(
      `${sender.role} ${sender.handle} belongs to Work ${placement.workId}, but receiving terminal ` +
        `${args.to} runs in ${receiver.worktreeId}, which ${receiverWork}. If this was not a ` +
        'deliberate cross-Work dispatch, the sender identity may be inherited from another ' +
        'terminal; check `orca terminal whoami`.'
    )
  }
  return warnings
}
