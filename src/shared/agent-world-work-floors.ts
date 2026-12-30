import type { DashboardCard, DashboardWork } from './dashboard-snapshot'
import { deskSeat, PM_STAFF_POD, SEATS_PER_POD, type DeskSeat } from './agent-world-office-layout'
import {
  addFloor,
  byLabel,
  seatWorktree,
  type LayoutBuilder,
  type WorldFloor,
  type WorldHiddenWork
} from './agent-world-layout-builder'

type WorkFloorCards = {
  projectCards: readonly DashboardCard[]
  sessionCards: readonly DashboardCard[]
  pmDesk: () => DeskSeat
}

/**
 * The PM is the earliest-started session in the Work's primary 문서함 (the
 * folder Work creation attached and wrote the PM guide into). Orca has no
 * explicit PM flag, so later or other-folder sessions count as PM staff.
 */
export function orderWorkSessions(
  work: DashboardWork,
  sessions: readonly DashboardCard[]
): DashboardCard[] {
  const primary = work.documentFolders[0]?.id
  return [...sessions].sort((a, b) => {
    const aPrimary = a.folderWorkspaceId === primary ? 0 : 1
    const bPrimary = b.folderWorkspaceId === primary ? 0 : 1
    return aPrimary - bPrimary || a.startedAt - b.startedAt || byLabel(a.paneKey, b.paneKey)
  })
}

function placeWork(builder: LayoutBuilder, work: DashboardWork, cards: WorkFloorCards): boolean {
  let part = 0
  const nextFloor = (): WorldFloor | null => {
    part += 1
    return addFloor(builder, {
      kind: 'work',
      label: part === 1 ? work.name : `${work.name} (${part})`,
      color: work.color,
      work,
      hasPmOffice: part === 1
    })
  }
  let floor = nextFloor()
  if (!floor) {
    return false
  }
  const home = floor
  builder.nextPod.set(home.index, PM_STAFF_POD + 1)
  home.pods.push({ podIndex: PM_STAFF_POD, worktreeId: '', label: '', kind: 'pm-staff' })

  const sessions = orderWorkSessions(
    work,
    cards.sessionCards.filter((card) => card.workId === work.id)
  )
  sessions.forEach((card, i) => {
    const staffSeat = i - 1
    if (i > 0 && staffSeat >= SEATS_PER_POD) {
      // Why: placed once all pods are known, so growing the staff pod can't steal a project pod.
      ;(builder.overflowStaff ??= []).push({ floor: home.index, card })
      return
    }
    builder.residents.push({
      paneKey: card.paneKey,
      floor: home.index,
      role: i === 0 ? 'pm' : 'pm-staff',
      desk: i === 0 ? cards.pmDesk() : deskSeat(PM_STAFF_POD, staffSeat),
      podIndex: PM_STAFF_POD,
      seatIndex: Math.max(0, staffSeat),
      card
    })
  })

  const projects = [...work.projects].sort((a, b) =>
    byLabel(`${a.repoName}/${a.worktreeName}`, `${b.repoName}/${b.worktreeName}`)
  )
  for (const project of projects) {
    if (!floor) {
      return true
    }
    const members = cards.projectCards.filter(
      (card) => card.worktreeId === project.worktreeId && card.workId === work.id
    )
    floor = seatWorktree(
      builder,
      floor,
      nextFloor,
      project.worktreeId,
      `${project.repoName} · ${project.worktreeName}`,
      members
    )
  }
  return true
}

const ACTIVE_STATES = new Set(['working', 'waiting', 'blocked'])

export function isActiveCard(card: DashboardCard): boolean {
  return ACTIVE_STATES.has(card.dotState)
}

/**
 * Work floors follow the Work-mode LNB: only Works shown there (inLnb), in the
 * order the snapshot lists them (the LNB order). Works past the floor cap are
 * returned so the floor nav can list them under "+N more".
 */
export function placeWorkFloors(
  builder: LayoutBuilder,
  works: readonly DashboardWork[],
  cards: WorkFloorCards
): WorldHiddenWork[] {
  const hidden: WorldHiddenWork[] = []
  for (const work of works) {
    if (work.inLnb === false) {
      continue
    }
    if (!placeWork(builder, work, cards)) {
      const active = [...cards.projectCards, ...cards.sessionCards].some(
        (card) => card.workId === work.id && isActiveCard(card)
      )
      hidden.push({ id: work.id, name: work.name, color: work.color, active })
    }
  }
  return hidden
}
