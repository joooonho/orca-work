// Rewrites the PM guide (CLAUDE.md) of existing Works with the current template.
// Orca writes that file only when a Work is created or edited, so open Works keep the old one.
//
//   node config/scripts/refresh-work-pm-guides.mjs <folder | CLAUDE.md>...      preview
//   orca work list --json > works.json
//   node config/scripts/refresh-work-pm-guides.mjs --works works.json           preview
//   ... --write                                                                 write
//
// A file is replaced only when it equals a template Orca shipped before, rendered with that
// Work's own values. Anything else was edited by someone; it is listed and left alone.
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..')
const TEMPLATE_PATH = 'src/shared/work-pm-guide.ts'
const GUIDE_FILENAME = 'CLAUDE.md'

async function loadRender(source) {
  const code = stripTypeScriptTypes(source)
  const module = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
  return module.renderWorkPmGuide
}

function git(args) {
  return execFileSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

/** Every committed version of the template, newest first, followed across renames. */
export async function loadShippedTemplates() {
  const log = git(['log', '--follow', '--format=commit %H', '--name-only', '--', TEMPLATE_PATH])
  const templates = []
  let commit = null
  for (const line of log.split('\n').filter(Boolean)) {
    if (line.startsWith('commit ')) {
      commit = line.slice('commit '.length)
      continue
    }
    try {
      const render = await loadRender(git(['show', `${commit}:${line}`]))
      if (render) {
        templates.push({ version: commit.slice(0, 11), render })
      }
    } catch (error) {
      console.error(`warning: template at ${commit.slice(0, 11)} not loaded: ${error.message}`)
    }
  }
  return templates
}

export async function loadCurrentTemplate() {
  return loadRender(readFileSync(path.join(REPO_ROOT, TEMPLATE_PATH), 'utf8'))
}

/** The values the guide was rendered with, read back from its own text. */
export function readGuideInput(content) {
  const workName = /^# PM guide — (.*)$/m.exec(content)?.[1]
  const groupId = /^- Work id: `([^`]+)`/m.exec(content)?.[1]
  if (workName === undefined || !groupId) {
    return null
  }
  const references = content.split('\n## Reference folders (read-only)\n')[1] ?? ''
  return {
    workName,
    groupId,
    referenceFolderPaths: [...references.matchAll(/^- `(.+)`$/gm)].map((match) => match[1])
  }
}

/** What to do with one guide file's content. */
export function planGuideRefresh(content, currentRender, shippedTemplates) {
  const input = readGuideInput(content)
  if (!input) {
    return { action: 'skip', reason: 'not an Orca PM guide' }
  }
  const next = currentRender(input)
  if (content === next) {
    return { action: 'current' }
  }
  const shipped = shippedTemplates.find(({ render }) => render(input) === content)
  return shipped
    ? { action: 'refresh', from: shipped.version, next }
    : { action: 'skip', reason: 'edited by hand (matches no shipped template)' }
}

function guidePathsFromWorks(worksFile) {
  const parsed = JSON.parse(readFileSync(worksFile, 'utf8'))
  const works = (parsed.result ?? parsed).works
  // Why: a remote Work's folder path names a file on another machine.
  return works.flatMap((work) =>
    work.documentFolder && !work.documentFolder.connectionId && !work.documentFolder.isArchived
      ? [path.join(work.documentFolder.folderPath, GUIDE_FILENAME)]
      : []
  )
}

function toGuidePath(target) {
  return statSync(target, { throwIfNoEntry: false })?.isDirectory()
    ? path.join(target, GUIDE_FILENAME)
    : target
}

async function main(argv) {
  const write = argv.includes('--write')
  const worksIndex = argv.indexOf('--works')
  const worksFile = worksIndex === -1 ? null : argv[worksIndex + 1]
  const targets = argv.filter(
    (arg, index) => !arg.startsWith('--') && (worksIndex === -1 || index !== worksIndex + 1)
  )
  const unknown = argv.find((arg) => arg.startsWith('--') && !['--write', '--works'].includes(arg))
  if (unknown || (worksIndex !== -1 && !worksFile) || (!worksFile && targets.length === 0)) {
    console.error(
      'Usage: refresh-work-pm-guides.mjs [--write] (--works <orca work list --json output> | <folder or CLAUDE.md>...)'
    )
    return 2
  }
  const guidePaths = [
    ...new Set([...targets.map(toGuidePath), ...(worksFile ? guidePathsFromWorks(worksFile) : [])])
  ]
  const currentRender = await loadCurrentTemplate()
  const shippedTemplates = await loadShippedTemplates()
  const counts = { refresh: 0, current: 0, skip: 0 }
  for (const guidePath of guidePaths) {
    let plan
    try {
      plan = planGuideRefresh(readFileSync(guidePath, 'utf8'), currentRender, shippedTemplates)
      if (write && plan.action === 'refresh') {
        writeFileSync(guidePath, plan.next, 'utf8')
      }
    } catch (error) {
      plan = { action: 'skip', reason: error.code === 'ENOENT' ? 'no guide file' : error.message }
    }
    counts[plan.action] += 1
    const detail = plan.from ? ` (template ${plan.from})` : plan.reason ? ` (${plan.reason})` : ''
    const label = plan.action === 'refresh' ? (write ? 'refreshed' : 'would refresh') : plan.action
    console.log(`${label}${detail}: ${guidePath}`)
  }
  console.log(
    `\n${write ? 'Refreshed' : 'Would refresh'} ${counts.refresh}, already current ${counts.current}, skipped ${counts.skip}.`
  )
  if (!write && counts.refresh > 0) {
    console.log('Preview only; add --write to change the files.')
  }
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2))
}
