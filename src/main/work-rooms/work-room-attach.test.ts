import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDefaultIntakeSettings } from '../../shared/intake-settings'
import type { ProjectGroup } from '../../shared/types'
import { runConnectorProcess, type ConnectorRunner } from '../intake/connector-process'
import { workRoomAttachmentSegment } from './work-room-attachments'
import { WorkRoomService } from './work-room-service'
import {
  AUTH_REQUIRED,
  createFakeRoomConnector,
  linkedRoom,
  workWithRooms
} from './work-room-test-doubles'

const FAKE_CONNECTOR = fileURLToPath(
  new URL('../intake/__fixtures__/fake-portal-connector.mjs', import.meta.url)
)
const GROUP = linkedRoom('group-10001', 'room:10001', { label: '알봇 식단' })
const OTHER_WORKS_ROOM = linkedRoom('group-999', 'room:999')
const POSIX = process.platform !== 'win32'

let root: string

beforeEach(() => {
  root = join(mkdtempSync(join(tmpdir(), 'orca-room-attach-')), 'work-room-attachments')
})

afterEach(() => {
  rmSync(join(root, '..'), { recursive: true, force: true })
})

function setup(runner: ConnectorRunner, groups?: ProjectGroup[]) {
  const settings = { ...createDefaultIntakeSettings(), connectorPath: FAKE_CONNECTOR }
  return new WorkRoomService({
    store: {
      getIntakeSettings: () => settings,
      getProjectGroups: () =>
        groups ?? [workWithRooms('w1', [GROUP]), workWithRooms('w2', [OTHER_WORKS_ROOM])]
    },
    runConnector: runner,
    log: () => {},
    attachmentsRoot: root
  })
}

/** The real process runner against fake-portal-connector, so the file really lands in `--out`. */
function fakeProcess(scenario: Record<string, unknown>): ConnectorRunner {
  return (request) =>
    runConnectorProcess({
      ...request,
      executablePath: process.execPath,
      args: [request.executablePath, ...request.args],
      env: { ...process.env, FAKE_PORTAL_CONNECTOR_SCENARIO: JSON.stringify(scenario) }
    })
}

const MEAL = { name: 'Daily_Meal_20261023.png', content: 'png bytes', image: true }

describe('WorkRoomService.attach', () => {
  it('refuses a room the Work does not link without starting the connector', async () => {
    const connector = createFakeRoomConnector()
    const service = setup(connector.runner)

    const refused = await service.attach({ groupId: 'w1', room: 'group-999', id: '1' })

    expect(refused).toMatchObject({ ok: false, reason: 'room-not-linked' })
    expect(connector.calls).toEqual([])
    expect(existsSync(root)).toBe(false)
  })

  it("saves the file into the Work's owner-only folder for that room and reports the connector result", async () => {
    const service = setup(fakeProcess({ 'room-attach': { attach: MEAL } }))

    const saved = await service.attach({ groupId: 'w1', room: 'group-10001', id: '100001' })

    const folder = join(root, 'w1', workRoomAttachmentSegment('room:10001'))
    expect(saved).toEqual({
      ok: true,
      room: { ref: 'group-10001', label: '알봇 식단', kind: 'group' },
      id: '100001',
      path: join(folder, '100001-Daily_Meal_20261023.png'),
      name: 'Daily_Meal_20261023.png',
      size: 9,
      image: true,
      reused: false
    })
    expect(folder.endsWith(join('w1', 'room-10001'))).toBe(true)
    if (POSIX) {
      for (const path of [root, join(root, 'w1'), folder]) {
        expect(statSync(path).mode & 0o777).toBe(0o700)
      }
    }
    const again = await service.attach({ groupId: 'w1', room: 'group-10001', id: '100001' })
    expect(again).toMatchObject({ ok: true, reused: true })
  })

  it('hands the connector only the fetchKey, the id, and the folder Orca picked', async () => {
    const connector = createFakeRoomConnector()
    connector.script('room-attach', {
      stdout: {
        path: join(root, 'w1', 'room-10001', '7-a.txt'),
        name: 'a.txt',
        size: 1,
        image: false,
        reused: false
      }
    })
    const service = setup(connector.runner)

    await service.attach({ groupId: 'w1', room: 'group-10001', id: '7' })

    expect(connector.calls).toEqual([
      [
        'room-attach',
        '--key',
        'room:10001',
        '--id',
        '7',
        '--out',
        join(root, 'w1', 'room-10001'),
        '--json'
      ]
    ])
  })

  it('turns not-found, too-large, and auth-required into sentences, and anything else into failed', async () => {
    const cases: [unknown, number, Record<string, unknown>][] = [
      [{ error: { kind: 'not-found', message: '첨부가 없는 메시지' } }, 1, { reason: 'not-found' }],
      [{ error: { kind: 'too-large', message: '50 MiB 초과' } }, 1, { reason: 'too-large' }],
      [AUTH_REQUIRED.stdout, 10, { reason: 'auth-required' }],
      [{ error: { kind: 'disk-full', message: '디스크가 가득 찼습니다' } }, 1, { reason: 'failed' }]
    ]
    for (const [stdout, exitCode, expected] of cases) {
      const connector = createFakeRoomConnector()
      connector.script('room-attach', { stdout, exitCode })
      const outcome = await setup(connector.runner).attach({
        groupId: 'w1',
        room: 'group-10001',
        id: '5'
      })
      expect(outcome).toMatchObject({ ok: false, ...expected })
    }
    const connector = createFakeRoomConnector()
    connector.script('room-attach', {
      stdout: { error: { kind: 'too-large', message: '50 MiB 초과' } },
      exitCode: 1
    })
    const tooLarge = await setup(connector.runner).attach({
      groupId: 'w1',
      room: 'group-10001',
      id: '5'
    })
    expect(tooLarge.ok === false && tooLarge.message).toContain('over the 50 MiB limit')
  })

  it('refuses a reported path outside the folder it handed over', async () => {
    const connector = createFakeRoomConnector()
    const outside = join(root, '..', 'elsewhere.png')
    writeFileSync(outside, 'x')
    connector.script('room-attach', {
      stdout: { path: outside, name: 'elsewhere.png', size: 1, image: true, reused: false }
    })

    const outcome = await setup(connector.runner).attach({
      groupId: 'w1',
      room: 'group-10001',
      id: '5'
    })

    expect(outcome).toMatchObject({ ok: false, errorKind: 'invalid-output' })
  })

  it('answers not-available when the app gave it no folder', async () => {
    const connector = createFakeRoomConnector()
    const settings = { ...createDefaultIntakeSettings(), connectorPath: FAKE_CONNECTOR }
    const service = new WorkRoomService({
      store: {
        getIntakeSettings: () => settings,
        getProjectGroups: () => [workWithRooms('w1', [GROUP])]
      },
      runConnector: connector.runner,
      log: () => {}
    })

    expect(await service.attach({ groupId: 'w1', room: 'group-10001', id: '5' })).toMatchObject({
      ok: false,
      reason: 'not-available'
    })
    expect(connector.calls).toEqual([])
  })
})

describe('WorkRoomAttachmentFolders', () => {
  it("removes a released room's folder of that Work only, and a deleted Work's whole folder", async () => {
    const service = setup(fakeProcess({ 'room-attach': { attach: MEAL } }), [
      workWithRooms('w1', [GROUP, OTHER_WORKS_ROOM]),
      workWithRooms('w2', [GROUP])
    ])
    await service.attach({ groupId: 'w1', room: 'group-10001', id: '1' })
    await service.attach({ groupId: 'w1', room: 'group-999', id: '2' })
    await service.attach({ groupId: 'w2', room: 'group-10001', id: '1' })

    await service.attachments.release({ groupId: 'w1', fetchKeys: ['room:10001'] })

    expect(existsSync(join(root, 'w1', 'room-10001'))).toBe(false)
    expect(existsSync(join(root, 'w1', 'room-999'))).toBe(true)
    expect(existsSync(join(root, 'w2', 'room-10001'))).toBe(true)

    await service.attachments.release({ groupId: 'w2', fetchKeys: 'all' })

    expect(existsSync(join(root, 'w2'))).toBe(false)
    expect(existsSync(join(root, 'w1', 'room-999'))).toBe(true)
  })

  it('never names a path outside the root, whatever the Work id or fetchKey', () => {
    const service = setup(createFakeRoomConnector().runner)
    for (const [groupId, fetchKey] of [
      ['../../etc', 'room:1'],
      ['w1', '../../x'],
      ['w1', 'room:1/../../y']
    ]) {
      const folder = service.attachments.folderOf(groupId, fetchKey)!
      expect(folder.startsWith(root)).toBe(true)
      expect(folder.slice(root.length)).not.toContain('..')
    }
  })
})
