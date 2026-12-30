import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProjectGroup } from '../../shared/project-groups'
import { renderWorkPmGuide } from '../../shared/work-pm-guide'
import { acceptIntakeCandidate } from './intake-accept'
import { writeIntakePmGuide } from './intake-pm-guide-file'
import { runIntakeRound } from './intake-registrar'
import { revertIntakeCandidate } from './intake-revert'
import {
  createMemoryIntake,
  fixtureConnector,
  readIntakeFixture,
  type MemoryIntake
} from './intake-test-doubles'

const WORK_ID = 'messenger:direct-2291:88213-88215'
const ITEM_ID = 'messenger:direct-2291:88213-88215#item0'

let base: string
let memory: MemoryIntake

function deps() {
  return { store: memory, ops: memory, now: () => 9_000, today: () => '2026-09-30' }
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

function filesNamed(dir: string, name: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(
    (entry) => entry === name || entry.endsWith(`/${name}`) || entry.endsWith(`\\${name}`)
  )
}

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'orca-intake-guide-'))
  memory = createMemoryIntake({
    folderRule: {
      baseFolder: base,
      subPathFormat: '{yy}년 {M}월 이슈/{week}/{title}',
      weekStartDay: 4
    }
  })
  await runIntakeRound(
    {
      store: memory,
      connector: () =>
        fixtureConnector(memory.events, {
          stdout: readIntakeFixture('pull-partial.json'),
          exitCode: 20
        }),
      createRoundId: () => 'round-1'
    },
    'manual'
  )
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true })
})

describe('the PM guide of a Work an accept creates', () => {
  it('is written next to 원문.md with the same text the Work creation screen writes', async () => {
    const result = await acceptIntakeCandidate(deps(), {
      candidateId: WORK_ID,
      title: '샘플 결제 포털 인증서 교체 작업'
    })

    const folder = result.folderPath!
    const guide = join(folder, 'CLAUDE.md')
    const text = readFileSync(guide, 'utf8')
    // The creation screen writes this same render (create-work.test.ts checks that side).
    expect(text).toBe(
      renderWorkPmGuide({
        workName: '샘플 결제 포털 인증서 교체 작업',
        groupId: result.work!.id,
        referenceFolderPaths: []
      })
    )
    expect(text).toContain('# PM guide — 샘플 결제 포털 인증서 교체 작업')
    expect(text).toContain(`\`${result.work!.id}\``)
    expect(result.writtenFiles).toEqual([join(folder, '원문.md'), guide])
    expect(memory.groups[0].intakeProvenance).toMatchObject({
      writtenFiles: [join(folder, '원문.md'), guide],
      pmGuideSha256: sha256(text)
    })
    expect(memory.folders).toMatchObject([{ projectGroupId: result.work!.id, folderPath: folder }])
  })

  it('goes away with 원문.md and the folder when the accept is reverted untouched', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const folder = accepted.folderPath!

    const result = await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(result.deletedFiles).toEqual([join(folder, '원문.md'), join(folder, 'CLAUDE.md')])
    expect(result).not.toHaveProperty('keptEditedFiles')
    expect(result.keptFolder).toBeUndefined()
    expect(existsSync(folder)).toBe(false)
  })

  it('stays, and the revert says so, once someone edited it after the accept', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const folder = accepted.folderPath!
    const guide = join(folder, 'CLAUDE.md')
    appendFileSync(guide, '\n## 이 일의 메모\n\n- 운영 서버는 금요일에만 바꾼다.\n')
    const edited = readFileSync(guide, 'utf8')

    const result = await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(result.deletedFiles).toEqual([join(folder, '원문.md')])
    expect(result.keptEditedFiles).toEqual([guide])
    expect(result.keptFolder).toBe(folder)
    expect(readFileSync(guide, 'utf8')).toBe(edited)
    expect(memory.groups).toEqual([])
  })

  it('is not written when an original is attached to a Work or filed as an item', async () => {
    const group = createProjectGroup({ name: '포털 인증서', createdFrom: 'manual', tabOrder: 0 })
    memory.groups.push(group)
    const manualFolder = join(base, 'manual', '포털 인증서')
    mkdirSync(manualFolder, { recursive: true })
    memory.folders.push({
      id: 'folder-manual',
      projectGroupId: group.id,
      folderPath: manualFolder,
      connectionId: null
    } as never)

    const item = await acceptIntakeCandidate(deps(), { candidateId: ITEM_ID })
    const attached = await acceptIntakeCandidate(deps(), {
      candidateId: WORK_ID,
      as: 'attach',
      workId: group.id
    })

    expect(item.writtenFiles).toEqual([])
    expect(attached.writtenFiles).toEqual([join(manualFolder, '원문.md')])
    expect(attached.work?.intakeProvenance).not.toHaveProperty('pmGuideSha256')
    expect(filesNamed(base, 'CLAUDE.md')).toEqual([])
  })

  it('leaves an older accept, which recorded no guide, to revert as before', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const folder = accepted.folderPath!
    const original = join(folder, '원문.md')
    const group = memory.groups[0]
    // A Work accepted before this change: only 원문.md recorded, and a guide a person added later.
    const { pmGuideSha256: _digest, ...older } = group.intakeProvenance!
    group.intakeProvenance = { ...older, writtenFiles: [original] }

    const result = await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(result.deletedFiles).toEqual([original])
    expect(result).not.toHaveProperty('keptEditedFiles')
    expect(result.keptFolder).toBe(folder)
    expect(existsSync(join(folder, 'CLAUDE.md'))).toBe(true)
  })
})

describe('writeIntakePmGuide', () => {
  it('never overwrites a CLAUDE.md already in the folder', () => {
    const folder = join(base, 'existing')
    mkdirSync(folder)
    writeFileSync(join(folder, 'CLAUDE.md'), '사람이 쓴 안내문')

    expect(writeIntakePmGuide(folder, { id: 'g1', name: '교체' })).toBeNull()
    expect(readFileSync(join(folder, 'CLAUDE.md'), 'utf8')).toBe('사람이 쓴 안내문')
  })
})
