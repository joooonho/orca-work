import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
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
import type { IntakeFolderRule } from '../../shared/intake-types'
import type { FolderWorkspace, ProjectGroup } from '../../shared/types'
import { WORK_AUTO_COLORS } from '../../shared/work-color'
import { renderWorkPmGuide } from '../../shared/work-pm-guide'
import { createWork, type WorkCreateOps } from './work-create'

const WEEK = join('26년 10월 이슈', '10월 8일 ~ 10월 14일')

type MemoryOps = WorkCreateOps & {
  groups: ProjectGroup[]
  folders: FolderWorkspace[]
  failFolderLink: boolean
}

function memoryOps(): MemoryOps {
  const memory: MemoryOps = {
    groups: [],
    folders: [],
    failFolderLink: false,
    getProjectGroups: () => memory.groups,
    getFolderWorkspaces: () => memory.folders,
    createProjectGroup: async (input) => {
      const group = createProjectGroup({ ...input, tabOrder: memory.groups.length })
      memory.groups.push(group)
      return group
    },
    updateProjectGroup: async (groupId, updates) => {
      const group = memory.groups.find((entry) => entry.id === groupId)
      return group ? Object.assign(group, updates) : null
    },
    deleteProjectGroup: async (groupId) => {
      const before = memory.groups.length
      memory.groups = memory.groups.filter((group) => group.id !== groupId)
      memory.folders = memory.folders.filter((folder) => folder.projectGroupId !== groupId)
      return { deleted: memory.groups.length < before }
    },
    createFolderWorkspace: async (input) => {
      if (memory.failFolderLink) {
        throw new Error('folder_workspace_path_unavailable:test')
      }
      const folder = {
        id: `folder-${memory.folders.length + 1}`,
        connectionId: null,
        isArchived: false,
        ...input
      } as FolderWorkspace
      memory.folders.push(folder)
      return folder
    }
  }
  return memory
}

let base: string
let ops: MemoryOps

function rule(baseFolder: string | null = base): IntakeFolderRule {
  return { baseFolder, subPathFormat: '{yy}년 {M}월 이슈/{week}/{title}', weekStartDay: 4 }
}

function deps(folderRule = rule()) {
  return { ops, folderRule, today: () => '2026-10-13' }
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'orca-work-create-'))
  ops = memoryOps()
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true })
})

describe('createWork with the folder rule', () => {
  it('names both fixes when no base folder is set, and creates nothing', async () => {
    const error = await createWork(deps(rule(null)), { name: '에이크미 개선' }).catch((e) => e)

    expect(error.message).toContain('work_folder_rule_missing')
    expect(error.message).toContain('--folder <dir>')
    expect(error.message).toContain('orca intake config --base-folder <dir>')
    expect(ops.groups).toEqual([])
    expect(readdirSync(base)).toEqual([])
  })

  it('files the Work under the week of today, writes the PM guide, and links the folder', async () => {
    const result = await createWork(deps(), { name: '에이크미 개선' })

    const folderPath = join(base, WEEK, '에이크미 개선')
    expect(result).toMatchObject({
      folderPath,
      folderFromRule: true,
      folderCreated: true,
      renamed: false,
      pmGuide: 'written'
    })
    expect(result.group).toMatchObject({ name: '에이크미 개선', createdFrom: 'manual' })
    expect(result.group.status).toBeUndefined()
    expect(result.group.color).toBe(WORK_AUTO_COLORS[0])
    expect(readFileSync(join(folderPath, 'CLAUDE.md'), 'utf8')).toBe(
      renderWorkPmGuide({
        workName: '에이크미 개선',
        groupId: result.group.id,
        referenceFolderPaths: []
      })
    )
    expect(ops.folders).toEqual([
      expect.objectContaining({
        projectGroupId: result.group.id,
        name: '에이크미 개선',
        folderPath
      })
    ])
  })

  it('takes the week from --start instead of today', async () => {
    const result = await createWork(deps(), { name: 'Later', startDate: '2026-11-02' })

    expect(result.folderPath).toBe(join(base, '26년 11월 이슈', '10월 29일 ~ 11월 4일', 'Later'))
    expect(result.group.startDate).toBe('2026-11-02')
  })

  it('appends " (n)" when the name is taken', async () => {
    mkdirSync(join(base, WEEK, '에이크미 개선'), { recursive: true })

    const result = await createWork(deps(), { name: '에이크미 개선' })

    expect(result.folderPath).toBe(join(base, WEEK, '에이크미 개선 (2)'))
    expect(result.renamed).toBe(true)
  })
})

describe('createWork with --folder', () => {
  it('keeps a CLAUDE.md that is already in an existing folder', async () => {
    const folder = join(base, 'notes')
    mkdirSync(folder)
    writeFileSync(join(folder, 'CLAUDE.md'), 'mine')

    const result = await createWork(deps(rule(null)), { name: 'Notes', folderPath: folder })

    expect(result).toMatchObject({
      folderPath: folder,
      folderFromRule: false,
      folderCreated: false,
      pmGuide: 'exists'
    })
    expect(readFileSync(join(folder, 'CLAUDE.md'), 'utf8')).toBe('mine')
  })

  it('writes no guide with pmGuide: false', async () => {
    const folder = join(base, 'bare')
    mkdirSync(folder)

    const result = await createWork(deps(), { name: 'Bare', folderPath: folder, pmGuide: false })

    expect(result.pmGuide).toBe('skipped')
    expect(existsSync(join(folder, 'CLAUDE.md'))).toBe(false)
  })

  it('creates only the last folder when its parent exists (D2)', async () => {
    const folder = join(base, 'new-work')

    const result = await createWork(deps(), { name: 'New', folderPath: folder })

    expect(result.folderCreated).toBe(true)
    expect(existsSync(join(folder, 'CLAUDE.md'))).toBe(true)
  })

  it('refuses a folder whose parent is missing, naming the parent, and creates nothing (D2)', async () => {
    const parent = join(base, 'typo', 'deeper')

    const error = await createWork(deps(), {
      name: 'Deep',
      folderPath: join(parent, 'work')
    }).catch((e) => e)

    expect(error.message).toContain('work_folder_parent_missing')
    expect(error.message).toContain(parent)
    expect(existsSync(join(base, 'typo'))).toBe(false)
    expect(ops.groups).toEqual([])
  })

  it("refuses another Work's document folder and names that Work", async () => {
    const folder = join(base, 'shared')
    mkdirSync(folder)
    const first = await createWork(deps(), { name: 'First', folderPath: folder })

    const error = await createWork(deps(), { name: 'Second', folderPath: `${folder}/` }).catch(
      (e) => e
    )

    expect(error.message).toContain('work_folder_in_use')
    expect(error.message).toContain(`"First" (${first.group.id})`)
    expect(ops.groups.map((group) => group.name)).toEqual(['First'])
  })

  it('refuses a relative path', async () => {
    const error = await createWork(deps(), { name: 'Rel', folderPath: 'notes/rel' }).catch((e) => e)

    expect(error.message).toContain('work_folder_not_absolute')
  })
})

describe('createWork fields', () => {
  it('stores the status only when given, and the schedule, references, and color', async () => {
    const reference = join(base, 'ref')

    const result = await createWork(deps(), {
      name: 'Full',
      status: 'pending',
      startDate: '2026-10-13',
      dueDate: '2026-10-31',
      color: '#ABC',
      referenceFolderPaths: [reference, reference]
    })

    expect(result.group).toMatchObject({
      status: 'pending',
      startDate: '2026-10-13',
      dueDate: '2026-10-31',
      color: '#aabbcc',
      referenceFolderPaths: [reference]
    })
    expect(readFileSync(join(result.folderPath, 'CLAUDE.md'), 'utf8')).toContain(reference)
  })

  it.each([
    [{ startDate: '2026-10-31', dueDate: '2026-10-01' }, 'work_dates_reversed'],
    [{ dueDate: '2026-02-30' }, 'work_date_invalid'],
    [{ color: 'blue' }, 'work_color_invalid'],
    [{ referenceFolderPaths: ['relative/ref'] }, 'work_reference_not_absolute'],
    [{ name: '  ' }, 'work_name_missing']
  ])('rejects %o before creating anything', async (fields, code) => {
    const error = await createWork(deps(), { name: 'Bad', ...fields }).catch((e) => e)

    expect(error.message).toContain(code)
    expect(ops.groups).toEqual([])
    expect(readdirSync(base)).toEqual([])
  })
})

describe('createWork rollback', () => {
  it('removes the Work, its guide, and the folders it made when linking the folder fails', async () => {
    ops.failFolderLink = true

    const error = await createWork(deps(), { name: '에이크미 개선' }).catch((e) => e)

    expect(error.message).toContain('folder_workspace_path_unavailable')
    expect(ops.groups).toEqual([])
    expect(readdirSync(base)).toEqual([])
    expect(existsSync(base)).toBe(true)
  })

  it('keeps a month folder that was there before, removing only the week it made', async () => {
    mkdirSync(join(base, '26년 10월 이슈', 'other'), { recursive: true })
    ops.failFolderLink = true

    await createWork(deps(), { name: '에이크미 개선' }).catch(() => undefined)

    expect(readdirSync(join(base, '26년 10월 이슈'))).toEqual(['other'])
  })

  it('keeps an existing folder and its own CLAUDE.md on failure', async () => {
    const folder = join(base, 'notes')
    mkdirSync(folder)
    writeFileSync(join(folder, 'CLAUDE.md'), 'mine')
    ops.failFolderLink = true

    await createWork(deps(), { name: 'Notes', folderPath: folder }).catch(() => undefined)

    expect(readFileSync(join(folder, 'CLAUDE.md'), 'utf8')).toBe('mine')
    expect(ops.groups).toEqual([])
  })

  it('removes the guide it wrote into an existing folder, keeping the folder', async () => {
    const folder = join(base, 'notes')
    mkdirSync(folder)
    ops.failFolderLink = true

    await createWork(deps(), { name: 'Notes', folderPath: folder }).catch(() => undefined)

    expect(readdirSync(folder)).toEqual([])
  })
})
