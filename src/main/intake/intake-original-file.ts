import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { IntakeCandidate } from '../../shared/intake-types'

export const INTAKE_ORIGINAL_FILE_NAME = '원문.md'
const FILE_HEADER = '# 원문\n'

const SOURCE_LABELS: Record<string, string> = { messenger: '메신저', mail: '메일' }

// Why: a line break in a one-line field could forge a heading or a marker line.
function oneLine(value: string): string {
  return value.replace(/[\r\n\u2028\u2029]+/g, ' ')
}

function beginMarker(candidateId: string): string {
  return `<!-- intake:begin ${oneLine(candidateId)} -->`
}

function endMarker(candidateId: string): string {
  return `<!-- intake:end ${oneLine(candidateId)} -->`
}

function splitLines(text: string): string[] {
  return text.split('\n').map((line) => line.replace(/\r$/, ''))
}

/** One candidate's original; the markers let [떼기] remove exactly this section later. */
export function renderIntakeOriginalSection(
  candidate: Pick<IntakeCandidate, 'id' | 'roundId' | 'title' | 'due' | 'origin'>
): string {
  const { origin, due } = candidate
  const source = oneLine(SOURCE_LABELS[origin.source] ?? origin.source)
  const who = [origin.sender, origin.roomLabel].filter(Boolean).map(oneLine).join(' · ')
  const lines = [
    beginMarker(candidate.id),
    `## ${oneLine(candidate.title) || '(제목 없음)'}`,
    '',
    `- 출처: ${source}${who ? ` · ${who}` : ''} (${oneLine(origin.roomKind)})`,
    ...(origin.at ? [`- 시각: ${oneLine(origin.at)}`] : []),
    ...(due
      ? [
          `- 날짜 근거: "${oneLine(due.phrase)}" → ${oneLine(due.date)}${due.time ? ` ${oneLine(due.time)}` : ''}`
        ]
      : []),
    `- 후보: \`${oneLine(candidate.id)}\` · 회차 \`${oneLine(candidate.roundId)}\``,
    '',
    // Why: quoting every line means no excerpt line can ever equal a marker line.
    ...(origin.excerpt
      ? origin.excerpt.split('\n').map((line) => `> ${line}`)
      : ['> (원문 발췌 없음)']),
    endMarker(candidate.id)
  ]
  return `${lines.join('\n')}\n`
}

/** Appends the section; `created` tells the caller whether this file is now intake's to delete. */
export function appendIntakeOriginal(
  filePath: string,
  candidate: Parameters<typeof renderIntakeOriginalSection>[0]
): { created: boolean } {
  const section = renderIntakeOriginalSection(candidate)
  if (!existsSync(filePath)) {
    writeFileSync(filePath, `${FILE_HEADER}\n${section}`, { encoding: 'utf8', flag: 'wx' })
    return { created: true }
  }
  const current = readFileSync(filePath, 'utf8')
  // Why whole lines: an excerpt quoting a marker must not count as that original being present.
  if (splitLines(current).includes(beginMarker(candidate.id))) {
    return { created: false }
  }
  writeFileSync(filePath, `${current.replace(/\n*$/, '\n')}\n${section}`, 'utf8')
  return { created: false }
}

/** Removes one candidate's section; `emptyOfOriginals` is true when only the header is left. */
export function removeIntakeOriginal(
  filePath: string,
  candidateId: string
): { removed: boolean; emptyOfOriginals: boolean } {
  if (!existsSync(filePath)) {
    return { removed: false, emptyOfOriginals: true }
  }
  const lines = splitLines(readFileSync(filePath, 'utf8'))
  const start = lines.indexOf(beginMarker(candidateId))
  const end = lines.indexOf(endMarker(candidateId), start)
  if (start === -1 || end === -1) {
    return { removed: false, emptyOfOriginals: false }
  }
  let from = start
  while (from > 0 && lines[from - 1].trim() === '') {
    from -= 1
  }
  const next = [...lines.slice(0, from), ...lines.slice(end + 1)]
  const text = `${next.join('\n').replace(/\n*$/, '')}\n`
  writeFileSync(filePath, text, 'utf8')
  return { removed: true, emptyOfOriginals: text.trim() === FILE_HEADER.trim() }
}
