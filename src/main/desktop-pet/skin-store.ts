import { app } from 'electron'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, mkdir, readdir, readFile, rm, stat, writeFile, copyFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  DESKTOP_PET_BUILTIN_SKIN_ID,
  DESKTOP_PET_MAX_FILE_BYTES,
  createDefaultSkinManifest,
  imageMimeType,
  isAllowedImageFile,
  isAllowedSoundFile,
  isSafeSkinFileName,
  isSafeSkinId,
  parseSkinManifest,
  skinIdFromName,
  skinReferencedFiles,
  type DesktopPetSkinManifest,
  type DesktopPetState,
  type ResolvedDesktopPetSkin
} from '../../shared/desktop-pet-skin'
import {
  DB12_SKIN_ID,
  db12SkinManifest,
  db12SpriteSheetSvg,
  resolvedDb12Skin
} from '../../shared/desktop-pet-db12-skin'
import type { DesktopPetSkinSummary } from '../../shared/desktop-pet-ipc'

const execFileAsync = promisify(execFile)

export type { DesktopPetSkinSummary } from '../../shared/desktop-pet-ipc'

export function skinsRoot(): string {
  return join(app.getPath('userData'), 'pets')
}

function skinDir(id: string): string {
  if (!isSafeSkinId(id)) {
    throw new Error('invalid skin id')
  }
  return join(skinsRoot(), id)
}

async function readManifest(dir: string): Promise<DesktopPetSkinManifest | null> {
  try {
    const parsed = parseSkinManifest(await readFile(join(dir, 'skin.json'), 'utf8'))
    return parsed.ok ? parsed.manifest : null
  } catch {
    return null
  }
}

export async function listSkins(): Promise<DesktopPetSkinSummary[]> {
  const out: DesktopPetSkinSummary[] = [
    { id: DESKTOP_PET_BUILTIN_SKIN_ID, name: 'Orca Block', bundled: true },
    { id: DB12_SKIN_ID, name: 'DB12 (fan skin)', bundled: true }
  ]
  let entries: string[] = []
  try {
    entries = await readdir(skinsRoot())
  } catch {
    return out
  }
  for (const entry of entries.sort()) {
    if (!isSafeSkinId(entry) || entry === DB12_SKIN_ID) {
      continue
    }
    const manifest = await readManifest(join(skinsRoot(), entry))
    if (manifest && manifest.id === entry) {
      out.push({ id: entry, name: manifest.name, bundled: false })
    }
  }
  return out
}

/** Validate a candidate asset on disk: allowed type + size cap. */
export async function assertAssetFile(path: string, kind: 'image' | 'sound'): Promise<void> {
  const name = basename(path)
  const allowed = kind === 'image' ? isAllowedImageFile(name) : isAllowedSoundFile(name)
  if (!allowed) {
    throw new Error(`unsupported ${kind} type: ${extname(name) || name}`)
  }
  const info = await stat(path)
  if (!info.isFile()) {
    throw new Error('not a file')
  }
  if (info.size > DESKTOP_PET_MAX_FILE_BYTES) {
    throw new Error('file is larger than 5MB')
  }
}

export async function loadResolvedSkin(id: string): Promise<ResolvedDesktopPetSkin> {
  if (id === DESKTOP_PET_BUILTIN_SKIN_ID || !isSafeSkinId(id)) {
    return { manifest: createDefaultSkinManifest(), assets: {} }
  }
  if (id === DB12_SKIN_ID) {
    return resolvedDb12Skin()
  }
  const dir = skinDir(id)
  const manifest = await readManifest(dir)
  if (!manifest) {
    return { manifest: createDefaultSkinManifest(), assets: {} }
  }
  const assets: Record<string, string> = {}
  for (const file of skinReferencedFiles(manifest)) {
    const path = join(dir, file)
    try {
      await assertAssetFile(path, isAllowedImageFile(file) ? 'image' : 'sound')
      const data = await readFile(path)
      assets[file] = `data:${imageMimeType(file)};base64,${data.toString('base64')}`
    } catch {
      // Missing / invalid asset: that state falls back to the default drawing.
    }
  }
  return { manifest, assets }
}

async function writeManifest(dir: string, manifest: DesktopPetSkinManifest): Promise<void> {
  await writeFile(join(dir, 'skin.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
}

async function takenIds(): Promise<Set<string>> {
  return new Set((await listSkins()).map((skin) => skin.id))
}

/** New editable skin, seeded from a bundled skin (the DB12 seed copies its SVGs). */
export async function createSkin(name: string, baseId: string): Promise<string> {
  const id = skinIdFromName(name, await takenIds())
  const dir = skinDir(id)
  await mkdir(dir, { recursive: true })
  let manifest: DesktopPetSkinManifest
  if (baseId === DB12_SKIN_ID) {
    manifest = { ...db12SkinManifest(), id, name }
    for (const state of Object.keys(manifest.states) as DesktopPetState[]) {
      await writeFile(join(dir, `${state}.svg`), db12SpriteSheetSvg(state), 'utf8')
    }
  } else if (isSafeSkinId(baseId) && baseId !== DESKTOP_PET_BUILTIN_SKIN_ID) {
    const base = await readManifest(skinDir(baseId))
    manifest = { ...(base ?? createDefaultSkinManifest()), id, name }
    for (const file of base ? skinReferencedFiles(base) : []) {
      await copyFile(join(skinDir(baseId), file), join(dir, file)).catch(() => {})
    }
  } else {
    manifest = createDefaultSkinManifest(id, name)
  }
  await writeManifest(dir, manifest)
  return id
}

export async function saveSkinManifest(id: string, raw: unknown): Promise<void> {
  if (id === DESKTOP_PET_BUILTIN_SKIN_ID || id === DB12_SKIN_ID) {
    throw new Error('bundled skins are read-only')
  }
  const parsed = parseSkinManifest({ ...(raw as object), id })
  if (!parsed.ok) {
    throw new Error(parsed.error)
  }
  await writeManifest(skinDir(id), parsed.manifest)
}

/**
 * Copy a user-picked file into the skin folder and point the state (or the
 * default image when state is null) at it.
 */
export async function setSkinAsset(
  id: string,
  target: DesktopPetState | 'default',
  kind: 'image' | 'sound',
  sourcePath: string
): Promise<void> {
  await assertAssetFile(sourcePath, kind)
  const dir = skinDir(id)
  const manifest = await readManifest(dir)
  if (!manifest) {
    throw new Error('skin not found')
  }
  const ext = extname(sourcePath).toLowerCase()
  const fileName = `${target}-${kind}-${Date.now().toString(36)}${ext}`
  await copyFile(sourcePath, join(dir, fileName))
  if (target === 'default') {
    manifest.defaultImage = fileName
  } else if (kind === 'image') {
    manifest.states[target].image = fileName
  } else {
    manifest.states[target].sound = fileName
  }
  await writeManifest(dir, manifest)
}

export async function deleteSkin(id: string): Promise<void> {
  if (id === DESKTOP_PET_BUILTIN_SKIN_ID || id === DB12_SKIN_ID) {
    return
  }
  await rm(skinDir(id), { recursive: true, force: true })
}

async function zipFolder(dir: string, outFile: string): Promise<void> {
  if (process.platform === 'darwin') {
    await execFileAsync('ditto', ['-c', '-k', '--sequesterRsrc', dir, outFile])
  } else if (process.platform === 'win32') {
    await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-Command',
      'Compress-Archive -Path $args[0] -DestinationPath $args[1] -Force',
      join(dir, '*'),
      outFile
    ])
  } else {
    await execFileAsync('zip', ['-r', '-j', outFile, dir])
  }
}

async function unzipTo(zipFile: string, dest: string): Promise<void> {
  if (process.platform === 'darwin') {
    await execFileAsync('ditto', ['-x', '-k', zipFile, dest])
  } else if (process.platform === 'win32') {
    await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-Command',
      'Expand-Archive -Path $args[0] -DestinationPath $args[1] -Force',
      zipFile,
      dest
    ])
  } else {
    await execFileAsync('unzip', ['-o', '-q', zipFile, '-d', dest])
  }
}

/** Export a skin as a folder copy or a .zip (decided by the target path). */
export async function exportSkin(id: string, target: string): Promise<void> {
  let source = skinDir(id)
  let tmp: string | null = null
  if (id === DB12_SKIN_ID) {
    tmp = await mkdtemp(join(tmpdir(), 'orca-pet-'))
    source = join(tmp, id)
    await mkdir(source)
    const manifest = db12SkinManifest()
    for (const state of Object.keys(manifest.states) as DesktopPetState[]) {
      await writeFile(join(source, `${state}.svg`), db12SpriteSheetSvg(state), 'utf8')
    }
    await writeManifest(source, manifest)
  }
  try {
    if (target.toLowerCase().endsWith('.zip')) {
      await zipFolder(source, target)
    } else {
      const manifest = await readManifest(source)
      if (!manifest) {
        throw new Error('skin not found')
      }
      await mkdir(target, { recursive: true })
      await writeManifest(target, manifest)
      for (const file of skinReferencedFiles(manifest)) {
        await copyFile(join(source, file), join(target, file)).catch(() => {})
      }
    }
  } finally {
    if (tmp) {
      await rm(tmp, { recursive: true, force: true })
    }
  }
}

async function findManifestDir(root: string, depth = 0): Promise<string | null> {
  const entries = await readdir(root, { withFileTypes: true })
  if (entries.some((entry) => entry.isFile() && entry.name === 'skin.json')) {
    return root
  }
  if (depth >= 2) {
    return null
  }
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.name.startsWith('__MACOSX')) {
      const found = await findManifestDir(join(root, entry.name), depth + 1)
      if (found) {
        return found
      }
    }
  }
  return null
}

/** Import a skin folder or .zip. Only referenced, validated files are copied. */
export async function importSkin(source: string): Promise<string> {
  let tmp: string | null = null
  try {
    let root = source
    if (source.toLowerCase().endsWith('.zip')) {
      tmp = await mkdtemp(join(tmpdir(), 'orca-pet-import-'))
      await unzipTo(source, tmp)
      root = tmp
    }
    const dir = await findManifestDir(root)
    if (!dir) {
      throw new Error('skin.json not found')
    }
    const parsed = parseSkinManifest(await readFile(join(dir, 'skin.json'), 'utf8'))
    if (!parsed.ok) {
      throw new Error(parsed.error)
    }
    const taken = await takenIds()
    const id = taken.has(parsed.manifest.id)
      ? skinIdFromName(parsed.manifest.id, taken)
      : parsed.manifest.id
    const manifest = { ...parsed.manifest, id }
    const destDir = skinDir(id)
    await mkdir(destDir, { recursive: true })
    for (const file of skinReferencedFiles(manifest)) {
      if (!isSafeSkinFileName(file)) {
        continue
      }
      const path = join(dir, file)
      await assertAssetFile(path, isAllowedImageFile(file) ? 'image' : 'sound')
      await copyFile(path, join(destDir, file))
    }
    await writeManifest(destDir, manifest)
    return id
  } finally {
    if (tmp) {
      await rm(tmp, { recursive: true, force: true })
    }
  }
}
