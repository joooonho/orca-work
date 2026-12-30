import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadCurrentTemplate, planGuideRefresh, readGuideInput } from './refresh-work-pm-guides.mjs'

const SCRIPT = path.join(import.meta.dirname, 'refresh-work-pm-guides.mjs')
const INPUT = {
  workName: '전자결재 [PROJ-1] `x`',
  groupId: 'group-1',
  referenceFolderPaths: ['/docs/a b', 'C:\\docs']
}
const shipped = (input) => `# PM guide — ${input.workName}\n- Work id: \`${input.groupId}\` old\n`

describe('planGuideRefresh', () => {
  it('reads back the values a guide was rendered with', async () => {
    const render = await loadCurrentTemplate()
    expect(readGuideInput(render(INPUT))).toEqual(INPUT)
    expect(readGuideInput(render({ ...INPUT, referenceFolderPaths: [] }))).toEqual({
      ...INPUT,
      referenceFolderPaths: []
    })
  })

  it('refreshes an untouched old guide and leaves edited, foreign and current ones', async () => {
    const render = await loadCurrentTemplate()
    const templates = [{ version: 'abc', render: shipped }]
    const input = { ...INPUT, referenceFolderPaths: [] }
    expect(planGuideRefresh(shipped(input), render, templates)).toEqual({
      action: 'refresh',
      from: 'abc',
      next: render(input)
    })
    expect(planGuideRefresh(`${shipped(input)}my note\n`, render, templates).action).toBe('skip')
    expect(planGuideRefresh('# My project\n', render, templates).action).toBe('skip')
    expect(planGuideRefresh(render(input), render, templates).action).toBe('current')
  })
})

describe('refresh-work-pm-guides command', () => {
  let dir
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'pm-guides-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('changes nothing without --write', () => {
    const folder = path.join(dir, 'work')
    mkdirSync(folder)
    const guide = path.join(folder, 'CLAUDE.md')
    writeFileSync(guide, '# PM guide — W\n- Work id: `g`\nedited\n')
    const works = path.join(dir, 'works.json')
    writeFileSync(
      works,
      JSON.stringify({
        result: {
          works: [
            { documentFolder: { folderPath: folder, connectionId: null, isArchived: false } },
            { documentFolder: { folderPath: '/remote', connectionId: 'ssh', isArchived: false } }
          ]
        }
      })
    )
    const output = execFileSync(process.execPath, [SCRIPT, '--works', works], { encoding: 'utf8' })
    expect(output).toContain('skip (edited by hand')
    expect(output).not.toContain('/remote')
    expect(readFileSync(guide, 'utf8')).toContain('edited')
  })
})
