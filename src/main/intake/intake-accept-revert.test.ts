import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProjectGroup } from '../../shared/project-groups'
import { acceptIntakeCandidate } from './intake-accept'
import { runIntakeRound } from './intake-registrar'
import { IntakeRevertNeedsConfirmationError, revertIntakeCandidate } from './intake-revert'
import {
  createMemoryIntake,
  fixtureConnector,
  readIntakeFixture,
  type MemoryIntake
} from './intake-test-doubles'

const WORK_ID = 'messenger:direct-2291:88213-88215'
const ITEM_ID = 'messenger:direct-2291:88213-88215#item0'
const MAIL_ID = 'mail:mailbox-Inbox:31894#item0'
const WEEK_DIR = ['26년 9월 이슈', '9월 24일 ~ 9월 30일']

let base: string
let memory: MemoryIntake

async function seed(): Promise<void> {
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
}

function deps() {
  return { store: memory, ops: memory, now: () => 9_000, today: () => '2026-09-30' }
}

function manualWorkWithFolder(name: string): { id: string; folderPath: string } {
  const group = createProjectGroup({ name, createdFrom: 'manual', tabOrder: 0 })
  memory.groups.push(group)
  const folderPath = join(base, 'manual', name)
  mkdirSync(folderPath, { recursive: true })
  memory.folders.push({
    id: `folder-${name}`,
    projectGroupId: group.id,
    folderPath,
    connectionId: null
  } as never)
  return { id: group.id, folderPath }
}

beforeEach(async () => {
  base = mkdtempSync(join(tmpdir(), 'orca-intake-vault-'))
  memory = createMemoryIntake({
    folderRule: {
      baseFolder: base,
      subPathFormat: '{yy}년 {M}월 이슈/{week}/{title}',
      weekStartDay: 4
    }
  })
  await seed()
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true })
})

describe('acceptIntakeCandidate', () => {
  it('creates a pending intake Work with its folder and 원문.md by the folder rule', async () => {
    const ops = memory.createFolderWorkspace
    memory.createFolderWorkspace = async (input) => {
      // 22 §5-3 trap 4: the folder must already exist when the document folder is created.
      expect(existsSync(input.folderPath)).toBe(true)
      return ops(input)
    }

    const result = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })

    const folderPath = join(base, ...WEEK_DIR, '샘플 결제 포털 SSL 인증서 교체')
    const original = join(folderPath, '원문.md')
    expect(result.folderPath).toBe(folderPath)
    expect(readFileSync(original, 'utf8')).toContain('> 다음 주 수요일까지 교체 부탁드려요')
    expect(result.work).toMatchObject({
      createdFrom: 'intake',
      status: 'pending',
      dueDate: '2026-10-07'
    })
    expect(result.work?.intakeProvenance).toMatchObject({
      kind: 'created-by-intake',
      candidateId: WORK_ID,
      writtenFiles: [original, join(folderPath, 'CLAUDE.md')],
      origins: [{ candidateId: WORK_ID, roundId: 'round-1', attachedAt: 9_000 }]
    })
    expect(memory.folders).toMatchObject([{ projectGroupId: result.work?.id, folderPath }])
    expect(result.candidate).toMatchObject({
      state: 'registered',
      result: { kind: 'work', id: result.work?.id }
    })
  })

  it('takes an edited due date for a new Work, or none when the person cleared it', async () => {
    const edited = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID, date: '2026-10-09' })
    expect(edited.work?.dueDate).toBe('2026-10-09')
    await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    const cleared = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID, date: null })
    expect(cleared.work).not.toHaveProperty('dueDate')
    await expect(
      acceptIntakeCandidate(deps(), { candidateId: ITEM_ID, date: null })
    ).rejects.toThrow('intake_item_needs_date')
  })

  it('adds " (2)" when the folder name is taken', async () => {
    mkdirSync(join(base, ...WEEK_DIR, '샘플 결제 포털 SSL 인증서 교체'), { recursive: true })
    const result = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    expect(result.folderPath).toBe(join(base, ...WEEK_DIR, '샘플 결제 포털 SSL 인증서 교체 (2)'))
  })

  it('rolls back the Work, file, and folder when the document folder cannot be created', async () => {
    memory.createFolderWorkspace = async () => {
      throw new Error('folder_workspace_path_unusable')
    }
    await expect(acceptIntakeCandidate(deps(), { candidateId: WORK_ID })).rejects.toThrow(
      'unusable'
    )
    expect(memory.groups).toEqual([])
    expect(existsSync(join(base, ...WEEK_DIR, '샘플 결제 포털 SSL 인증서 교체'))).toBe(false)
    // The month and week folders this accept made go too; the base folder stays.
    expect(existsSync(join(base, WEEK_DIR[0]))).toBe(false)
    expect(existsSync(base)).toBe(true)
    expect(memory.state().candidates[0].state).toBe('pending')
  })

  it('rolls back the file and every folder it made when creating the Work fails', async () => {
    memory.createProjectGroup = async () => {
      throw new Error('store_unavailable')
    }

    await expect(acceptIntakeCandidate(deps(), { candidateId: WORK_ID })).rejects.toThrow(
      'store_unavailable'
    )

    expect(existsSync(join(base, WEEK_DIR[0]))).toBe(false)
    expect(existsSync(base)).toBe(true)
  })

  it('leaves a person file alone when a folder cannot be made where it sits', async () => {
    const created: unknown[] = []
    const ops = memory.createProjectGroup
    memory.createProjectGroup = async (input) => {
      created.push(input)
      return ops(input)
    }
    // A file where the month folder should go makes every mkdir below it fail.
    writeFileSync(join(base, WEEK_DIR[0]), 'not a folder')

    await expect(acceptIntakeCandidate(deps(), { candidateId: WORK_ID })).rejects.toThrow()

    expect(created).toEqual([])
    expect(readFileSync(join(base, WEEK_DIR[0]), 'utf8')).toBe('not a folder')
  })

  it('records the month and week folders it made, but not the base or ones a person made', async () => {
    const first = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    expect(first.work?.intakeProvenance?.createdFolders).toEqual([
      join(base, WEEK_DIR[0]),
      join(base, ...WEEK_DIR)
    ])

    rmSync(base, { recursive: true, force: true })
    memory.groups = []
    memory.folders = []
    memory.updateIntakeCandidate(WORK_ID, { state: 'pending', result: undefined })
    // The base folder is missing too: intake creates it but never records it.
    const second = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    expect(second.work?.intakeProvenance?.createdFolders).toEqual([
      join(base, WEEK_DIR[0]),
      join(base, ...WEEK_DIR)
    ])
    expect(existsSync(base)).toBe(true)
  })

  it('files an item under the Work registered from the same batch', async () => {
    const work = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const item = await acceptIntakeCandidate(deps(), { candidateId: ITEM_ID })

    expect(item.item).toMatchObject({
      title: '샘플 결제 포털 인증서 만료',
      date: '2026-10-02',
      time: '09:00',
      projectGroupId: work.work?.id,
      intakeProvenance: { candidateId: ITEM_ID }
    })
  })

  it('needs a date for an undated item and refuses rows that cannot be accepted', async () => {
    await expect(acceptIntakeCandidate(deps(), { candidateId: MAIL_ID })).rejects.toThrow(
      'intake_item_needs_date'
    )
    const dated = await acceptIntakeCandidate(deps(), { candidateId: MAIL_ID, date: '2026-10-05' })
    expect(dated.item).toMatchObject({ date: '2026-10-05', projectGroupId: null })

    await expect(
      acceptIntakeCandidate(deps(), { candidateId: 'messenger:group-12:90001#excluded' })
    ).rejects.toThrow('intake_candidate_not_acceptable')
    await expect(acceptIntakeCandidate(deps(), { candidateId: MAIL_ID })).rejects.toThrow(
      'not_acceptable'
    )
  })

  it('attaches an original to a Work a person made and fills an empty due date', async () => {
    const target = manualWorkWithFolder('포털 인증서')
    const result = await acceptIntakeCandidate(deps(), {
      candidateId: WORK_ID,
      as: 'attach',
      workId: target.id
    })

    const original = join(target.folderPath, '원문.md')
    expect(readFileSync(original, 'utf8')).toContain(`<!-- intake:begin ${WORK_ID} -->`)
    expect(result.work).toMatchObject({ dueDate: '2026-10-07', createdFrom: 'manual' })
    expect(result.work?.intakeProvenance).toMatchObject({
      kind: 'attached-by-intake',
      writtenFiles: [original],
      origins: [{ candidateId: WORK_ID, filledDueDate: '2026-10-07' }]
    })
    expect(result.candidate).toMatchObject({
      state: 'attached',
      result: { kind: 'attached', id: target.id }
    })
  })
})

describe('evidence that already became a Work', () => {
  it('points the duplicate at that Work, so an attach defaults to it', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const body = JSON.parse(readIntakeFixture('pull-partial.json'))
    const [work] = body.candidates
    const resent = {
      ...work,
      id: 'messenger:direct-2291:88215-88219',
      origin: { ...work.origin, refs: ['88215', '88219'] },
      relatedIds: []
    }
    await runIntakeRound(
      {
        store: memory,
        connector: () =>
          fixtureConnector(memory.events, {
            stdout: JSON.stringify({ ...body, candidates: [resent], excluded: [] }),
            exitCode: 0
          }),
        createRoundId: () => 'round-2'
      },
      'manual'
    )

    expect(memory.state().candidates.find((row) => row.id === resent.id)).toMatchObject({
      reviewReasons: expect.arrayContaining(['duplicate']),
      duplicateOf: {
        kind: 'work',
        id: accepted.work!.id,
        title: '샘플 결제 포털 SSL 인증서 교체',
        basis: 'evidence'
      }
    })
    const attached = await acceptIntakeCandidate(deps(), { candidateId: resent.id, as: 'attach' })
    expect(attached.candidate.result).toEqual({ kind: 'attached', id: accepted.work!.id })
  })
})

describe('revertIntakeCandidate', () => {
  it('deletes the Work and only the files intake wrote, keeping a folder a person used', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const memo = join(accepted.folderPath!, '메모.md')
    writeFileSync(memo, '사람이 쓴 메모')

    const result = await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(result.deletedFiles).toEqual([
      join(accepted.folderPath!, '원문.md'),
      join(accepted.folderPath!, 'CLAUDE.md')
    ])
    expect(result.keptFolder).toBe(accepted.folderPath)
    expect(existsSync(memo)).toBe(true)
    expect(memory.groups).toEqual([])
    expect(result.candidate).toMatchObject({ state: 'reverted' })
    expect(result.candidate).not.toHaveProperty('result')
    expect(memory.state().dismissedRefs).toEqual([])
  })

  it('removes the folder when nothing else is in it', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const result = await revertIntakeCandidate(deps(), { candidateId: WORK_ID })
    expect(result.keptFolder).toBeUndefined()
    expect(existsSync(accepted.folderPath!)).toBe(false)
  })

  it('removes the empty month and week folders the accept made, never the base folder', async () => {
    await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })

    await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(existsSync(join(base, WEEK_DIR[0]))).toBe(false)
    expect(existsSync(base)).toBe(true)
  })

  it('keeps an empty week folder a person made before the accept', async () => {
    mkdirSync(join(base, ...WEEK_DIR), { recursive: true })
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    expect(accepted.work?.intakeProvenance).not.toHaveProperty('createdFolders')

    await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(existsSync(accepted.folderPath!)).toBe(false)
    expect(existsSync(join(base, ...WEEK_DIR))).toBe(true)
  })

  it('removes only the week folder when a person made the month folder', async () => {
    mkdirSync(join(base, WEEK_DIR[0]))
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    expect(accepted.work?.intakeProvenance?.createdFolders).toEqual([join(base, ...WEEK_DIR)])

    await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(existsSync(join(base, ...WEEK_DIR))).toBe(false)
    expect(existsSync(join(base, WEEK_DIR[0]))).toBe(true)
  })

  it('keeps the month and week folders while the Work folder or a sibling still holds something', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    writeFileSync(join(accepted.folderPath!, '메모.md'), '사람이 쓴 메모')
    writeFileSync(join(base, ...WEEK_DIR, '주간 정리.md'), '사람이 쓴 정리')

    await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(existsSync(join(accepted.folderPath!, '메모.md'))).toBe(true)
    expect(existsSync(join(base, ...WEEK_DIR, '주간 정리.md'))).toBe(true)
  })

  it('never removes a recorded folder that is not above the Work folder or is outside the base', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const outside = mkdtempSync(join(tmpdir(), 'orca-intake-outside-'))
    const stray = join(base, 'stray')
    mkdirSync(stray)
    const group = memory.groups[0]
    group.intakeProvenance = {
      ...group.intakeProvenance!,
      createdFolders: [outside, base, stray, ...group.intakeProvenance!.createdFolders!]
    }

    await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(existsSync(outside)).toBe(true)
    expect(existsSync(base)).toBe(true)
    expect(existsSync(stray)).toBe(true)
    expect(existsSync(join(base, WEEK_DIR[0]))).toBe(false)
    expect(existsSync(accepted.folderPath!)).toBe(false)
    rmSync(outside, { recursive: true, force: true })
  })

  it('asks first when a person changed the status or attached projects', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    accepted.work!.status = 'in-progress'
    await expect(revertIntakeCandidate(deps(), { candidateId: WORK_ID })).rejects.toBeInstanceOf(
      IntakeRevertNeedsConfirmationError
    )
    accepted.work!.status = 'pending'
    memory.worktreeMeta['repo::/wt'] = { projectGroupId: accepted.work!.id } as never
    await expect(revertIntakeCandidate(deps(), { candidateId: WORK_ID })).rejects.toThrow(
      'projects were attached'
    )

    const forced = await revertIntakeCandidate(deps(), { candidateId: WORK_ID, force: true })
    expect(forced.candidate.state).toBe('reverted')
  })

  it('asks first when a terminal is open in the Work\u2019s document folder (N10)', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const folder = memory.folders.find((entry) => entry.projectGroupId === accepted.work!.id)!
    memory.openTerminals[`folder:${folder.id}`] = 2
    accepted.work!.status = 'on-hold'

    const refused = await revertIntakeCandidate(deps(), { candidateId: WORK_ID }).catch(
      (error: unknown) => error
    )

    expect(refused).toBeInstanceOf(IntakeRevertNeedsConfirmationError)
    expect((refused as IntakeRevertNeedsConfirmationError).reasons).toEqual([
      'work-not-pending',
      'terminals-open'
    ])
    expect((refused as Error).message).toContain('2 terminal(s) are open')
    expect(memory.groups).toHaveLength(1)
    expect(existsSync(accepted.folderPath!)).toBe(true)

    await revertIntakeCandidate(deps(), { candidateId: WORK_ID, force: true })
    expect(memory.groups).toEqual([])
  })

  it('sends originals attached to a reverted Work back for review', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    await acceptIntakeCandidate(deps(), {
      candidateId: MAIL_ID,
      as: 'attach',
      workId: accepted.work!.id
    })

    const result = await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(result.returnedToReview).toEqual([MAIL_ID])
    expect(memory.state().candidates.find((row) => row.id === MAIL_ID)?.state).toBe('pending')
  })

  it('detaches one original: its section, the due date it filled, and an empty record', async () => {
    const target = manualWorkWithFolder('포털 인증서')
    await acceptIntakeCandidate(deps(), { candidateId: WORK_ID, as: 'attach', workId: target.id })

    const result = await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    const group = memory.groups.find((entry) => entry.id === target.id)
    expect(result.deletedFiles).toEqual([join(target.folderPath, '원문.md')])
    expect(group).not.toHaveProperty('dueDate')
    expect(group).not.toHaveProperty('intakeProvenance')
    expect(result.candidate).toMatchObject({ state: 'pending' })
  })

  it('detaches from an intake Work but keeps its own original and record', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    await acceptIntakeCandidate(deps(), {
      candidateId: MAIL_ID,
      as: 'attach',
      workId: accepted.work!.id
    })

    await revertIntakeCandidate(deps(), { candidateId: MAIL_ID })

    const original = readFileSync(join(accepted.folderPath!, '원문.md'), 'utf8')
    expect(original).toContain(`<!-- intake:begin ${WORK_ID} -->`)
    expect(original).not.toContain(MAIL_ID)
    expect(memory.groups[0].intakeProvenance?.origins.map((origin) => origin.candidateId)).toEqual([
      WORK_ID
    ])
  })

  it('reverts an item and refuses a candidate that was never registered', async () => {
    const item = await acceptIntakeCandidate(deps(), { candidateId: ITEM_ID })
    await revertIntakeCandidate(deps(), { candidateId: ITEM_ID })
    expect(memory.items.find((entry) => entry.id === item.item?.id)).toBeUndefined()

    await expect(revertIntakeCandidate(deps(), { candidateId: MAIL_ID })).rejects.toThrow(
      'intake_candidate_not_revertible'
    )
  })
})

describe('revert folder bounds', () => {
  const week = (): string => join(base, ...WEEK_DIR)
  const month = (): string => join(base, WEEK_DIR[0])

  async function acceptTwoInOneWeek() {
    const first = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    // The mail has no time, so today's week holds it: the same week folder as the first Work.
    const second = await acceptIntakeCandidate(deps(), { candidateId: MAIL_ID, as: 'work' })
    return { first, second }
  }

  it('shares the week and month folders, so reverting both Works in either order removes them', async () => {
    for (const order of [
      [WORK_ID, MAIL_ID],
      [MAIL_ID, WORK_ID]
    ]) {
      const { second } = await acceptTwoInOneWeek()
      expect(second.work?.intakeProvenance?.createdFolders).toEqual([month(), week()])

      await revertIntakeCandidate(deps(), { candidateId: order[0] })
      expect(existsSync(week())).toBe(true)
      await revertIntakeCandidate(deps(), { candidateId: order[1] })

      expect(existsSync(month())).toBe(false)
      expect(existsSync(base)).toBe(true)
      for (const id of [WORK_ID, MAIL_ID]) {
        memory.updateIntakeCandidate(id, { state: 'pending' })
      }
    }
  })

  it('shares only what intake made, so a month folder a person made survives both reverts', async () => {
    mkdirSync(month())
    const { second } = await acceptTwoInOneWeek()
    expect(second.work?.intakeProvenance?.createdFolders).toEqual([week()])

    await revertIntakeCandidate(deps(), { candidateId: WORK_ID })
    await revertIntakeCandidate(deps(), { candidateId: MAIL_ID })

    expect(existsSync(week())).toBe(false)
    expect(existsSync(month())).toBe(true)
  })

  it('cleans up within the base recorded at accept, whatever the setting says later', async () => {
    for (const setting of [null, tmpdir()]) {
      memory.updateIntakeSettings({ baseFolder: base })
      const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
      expect(accepted.work?.intakeProvenance?.baseFolder).toBe(base)
      const group = memory.groups[0]
      group.intakeProvenance = {
        ...group.intakeProvenance!,
        createdFolders: [base, ...group.intakeProvenance!.createdFolders!]
      }
      memory.updateIntakeSettings({ baseFolder: setting })

      await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

      expect(existsSync(month())).toBe(false)
      expect(existsSync(base)).toBe(true)
    }
  })

  it('removes no folder above the Work folder when the record has no base', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const group = memory.groups[0]
    const { baseFolder: _dropped, ...legacy } = group.intakeProvenance!
    group.intakeProvenance = legacy

    await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(existsSync(accepted.folderPath!)).toBe(false)
    expect(existsSync(week())).toBe(true)
  })

  it('deletes a listed file only when it is the 원문.md directly in the Work folder', async () => {
    const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
    const original = join(accepted.folderPath!, '원문.md')
    const memo = join(accepted.folderPath!, '메모.md')
    const nested = join(accepted.folderPath!, 'sub', '원문.md')
    const outside = join(base, '원문.md')
    mkdirSync(join(accepted.folderPath!, 'sub'))
    for (const file of [memo, nested, outside]) {
      writeFileSync(file, '사람이 쓴 파일')
    }
    const group = memory.groups[0]
    group.intakeProvenance = {
      ...group.intakeProvenance!,
      writtenFiles: [outside, memo, nested, original]
    }

    const result = await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

    expect(result.deletedFiles).toEqual([original])
    for (const file of [memo, nested, outside]) {
      expect(readFileSync(file, 'utf8')).toBe('사람이 쓴 파일')
    }
  })

  it.skipIf(process.platform === 'win32')(
    'keeps a 원문.md that links outside the Work folder',
    async () => {
      const accepted = await acceptIntakeCandidate(deps(), { candidateId: WORK_ID })
      const original = join(accepted.folderPath!, '원문.md')
      const target = join(base, 'elsewhere.md')
      writeFileSync(target, '다른 곳의 파일')
      rmSync(original)
      symlinkSync(target, original)

      const result = await revertIntakeCandidate(deps(), { candidateId: WORK_ID })

      expect(result.deletedFiles).toEqual([join(accepted.folderPath!, 'CLAUDE.md')])
      expect(existsSync(original)).toBe(true)
      expect(readFileSync(target, 'utf8')).toBe('다른 곳의 파일')
    }
  )
})
