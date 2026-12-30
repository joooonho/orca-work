import { translate } from '@/i18n/i18n'
import {
  DESKTOP_PET_SECTION_ORDER,
  type DesktopPetItem,
  type DesktopPetSection,
  type DesktopPetSnapshot
} from '../../../../shared/desktop-pet-snapshot'

const SECTION_COLORS: Record<DesktopPetSection, string> = {
  attention: '#ef4444',
  working: '#3b82f6',
  done: '#16a34a'
}

export function petSectionLabel(section: DesktopPetSection): string {
  switch (section) {
    case 'attention':
      return translate('desktopPet.section.attention', 'Needs you')
    case 'working':
      return translate('desktopPet.section.working', 'Working')
    case 'done':
      return translate('desktopPet.section.done', 'Recently done')
  }
}

function countsLabel(sessions: number, subagents: number): string {
  const parts = [
    translate('desktopPet.count.sessions', '{{count}} sessions', {
      count: sessions
    })
  ]
  if (subagents > 0) {
    parts.push(
      translate('desktopPet.count.subagents', '{{count}} subagents', {
        count: subagents
      })
    )
  }
  return parts.join(' · ')
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  css: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.style.cssText = css
  if (text !== undefined) {
    node.textContent = text
  }
  return node
}

/** Compact panel: three sections, each grouped Work → project → session. */
export function renderPetPanel(
  host: HTMLElement,
  snapshot: DesktopPetSnapshot | null,
  handlers: { onReveal: (item: DesktopPetItem) => void; onClose: () => void }
): void {
  const card = el(
    'div',
    'box-sizing:border-box;height:100%;display:flex;flex-direction:column;background:#0f172af2;color:#e5e7eb;border:1px solid #334155;border-radius:10px;box-shadow:0 8px 24px #0008;overflow:hidden;'
  )
  const header = el(
    'div',
    'display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-bottom:1px solid #1e293b;font-weight:600;'
  )
  header.append(el('span', '', translate('desktopPet.panel.title', 'Agents')))
  const close = el(
    'button',
    'background:none;border:none;color:#94a3b8;cursor:pointer;font-size:14px;',
    '×'
  )
  close.title = translate('desktopPet.panel.close', 'Close')
  close.addEventListener('click', handlers.onClose)
  header.append(close)
  card.append(header)

  const body = el('div', 'flex:1;overflow-y:auto;padding:6px 8px 10px;')
  let any = false
  for (const section of DESKTOP_PET_SECTION_ORDER) {
    const works = snapshot?.sections[section] ?? []
    const total = works.reduce(
      (sum, work) => sum + work.projects.reduce((n, project) => n + project.items.length, 0),
      0
    )
    const title = el(
      'div',
      `margin:8px 0 4px;font-weight:600;color:${SECTION_COLORS[section]};font-size:11px;`,
      `${petSectionLabel(section)} ${total}`
    )
    body.append(title)
    if (works.length === 0) {
      body.append(el('div', 'color:#64748b;font-size:11px;padding-left:4px;', '—'))
      continue
    }
    any = true
    for (const work of works) {
      const workRow = el(
        'div',
        'display:flex;justify-content:space-between;gap:6px;font-size:11px;color:#cbd5e1;margin-top:4px;'
      )
      workRow.append(
        el(
          'span',
          'font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
          work.name ?? translate('desktopPet.panel.noWork', 'Other')
        ),
        el(
          'span',
          'color:#64748b;flex-shrink:0;',
          countsLabel(work.sessionCount, work.subagentCount)
        )
      )
      body.append(workRow)
      for (const project of work.projects) {
        const projectRow = el(
          'div',
          'display:flex;justify-content:space-between;gap:6px;font-size:10px;color:#94a3b8;padding-left:8px;margin-top:2px;'
        )
        projectRow.append(
          el('span', 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', project.name),
          el(
            'span',
            'color:#64748b;flex-shrink:0;',
            countsLabel(project.sessionCount, project.subagentCount)
          )
        )
        body.append(projectRow)
        for (const item of project.items) {
          const row = el(
            'button',
            `display:flex;align-items:center;gap:6px;width:calc(100% - 12px);margin:2px 0 0 12px;padding:4px 6px;border:none;border-left:3px solid ${SECTION_COLORS[section]};border-radius:4px;background:#1e293b;color:#e5e7eb;text-align:left;cursor:pointer;font-size:11px;`
          )
          row.append(
            el(
              'span',
              'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
              item.title
            )
          )
          if (item.subagents > 0) {
            row.append(el('span', 'color:#94a3b8;font-size:10px;', `+${item.subagents}`))
          }
          row.title = translate('desktopPet.panel.open', 'Open this terminal in Orca')
          row.addEventListener('click', () => handlers.onReveal(item))
          body.append(row)
        }
      }
    }
  }
  if (!any) {
    body.append(
      el(
        'div',
        'color:#94a3b8;text-align:center;margin-top:16px;',
        translate('desktopPet.panel.empty', 'Nothing running. Zzz…')
      )
    )
  }
  card.append(body)
  host.replaceChildren(card)
}
