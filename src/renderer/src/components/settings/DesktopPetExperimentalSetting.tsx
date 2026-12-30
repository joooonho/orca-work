import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { GlobalSettings } from '../../../../shared/types'
import {
  DESKTOP_PET_BUILTIN_SKIN_ID,
  DESKTOP_PET_EFFECTS,
  DESKTOP_PET_MOVEMENTS,
  DESKTOP_PET_STATES,
  createDefaultSkinManifest,
  type DesktopPetSkinManifest,
  type DesktopPetState,
  type ResolvedDesktopPetSkin
} from '../../../../shared/desktop-pet-skin'
import type { DesktopPetSkinSummary } from '../../../../shared/desktop-pet-ipc'
import { translate } from '@/i18n/i18n'
import { Label } from '../ui/label'
import { Button } from '../ui/button'
import { SearchableSetting } from './SearchableSetting'
import { SettingsSwitch } from './SettingsFormControls'
import { getExperimentalSearchEntry } from './experimental-search'
import { DesktopPetPreview } from './DesktopPetPreview'
import { effectLabel, movementLabel, petStateLabel } from './desktop-pet-labels'

type Props = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}

const SELECT_CLASS = 'h-7 rounded-md border border-input bg-background px-1.5 text-xs'
const INPUT_CLASS = 'h-7 w-16 rounded-md border border-input bg-background px-1.5 text-xs'

export function DesktopPetExperimentalSetting({
  settings,
  updateSettings
}: Props): React.JSX.Element {
  const enabled = settings.experimentalDesktopPet === true
  const activeId = settings.desktopPetSkinId ?? DESKTOP_PET_BUILTIN_SKIN_ID
  const [skins, setSkins] = useState<DesktopPetSkinSummary[]>([])
  const [skin, setSkin] = useState<ResolvedDesktopPetSkin>({
    manifest: createDefaultSkinManifest(),
    assets: {}
  })
  const [previewState, setPreviewState] = useState<DesktopPetState>('walking')
  // ?. shields tests and dev-HMR preload skew.
  const api = window.api?.desktopPet

  const refresh = useCallback(async () => {
    if (!api) {
      return
    }
    setSkins(await api.listSkins())
    const resolved = await api.getSkin(activeId)
    if (resolved) {
      setSkin(resolved)
    }
  }, [api, activeId])

  useEffect(() => {
    if (enabled) {
      void refresh()
    }
  }, [enabled, refresh])

  const active = skins.find((s) => s.id === activeId)
  const editable = active ? !active.bundled : false

  const saveManifest = async (manifest: DesktopPetSkinManifest): Promise<void> => {
    setSkin((prev) => ({ ...prev, manifest }))
    try {
      await api.saveSkinManifest(activeId, manifest)
    } catch (error) {
      toast.error(String(error))
    }
  }

  const updateState = (
    state: DesktopPetState,
    patch: Partial<DesktopPetSkinManifest['states'][DesktopPetState]>
  ) =>
    void saveManifest({
      ...skin.manifest,
      states: {
        ...skin.manifest.states,
        [state]: { ...skin.manifest.states[state], ...patch }
      }
    })

  const pickAsset = async (target: DesktopPetState | 'default', kind: 'image' | 'sound') => {
    const result = await api.pickSkinAsset(activeId, target, kind)
    if (result.error) {
      toast.error(result.error)
    }
    await refresh()
  }

  const makeCopy = async (): Promise<void> => {
    const name = `${skin.manifest.name} ${translate('desktopPet.skin.copySuffix', 'copy')}`
    const id = await api.createSkin(name, activeId)
    if (id) {
      updateSettings({ desktopPetSkinId: id })
    }
  }

  return (
    <SearchableSetting
      title={translate('desktopPet.settings.title', 'Desktop pet')}
      description={translate(
        'desktopPet.settings.description',
        'A character that wanders your whole desktop and shows what your agents are doing.'
      )}
      keywords={getExperimentalSearchEntry().desktopPet.keywords}
      className="space-y-3 py-2"
      id="experimental-desktop-pet"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 shrink space-y-0.5">
          <Label>{translate('desktopPet.settings.title', 'Desktop pet')}</Label>
          <p className="text-xs text-muted-foreground">
            {translate(
              'desktopPet.settings.copy',
              'Floats above every app on every desktop. It types while agents work, waves when one needs you and celebrates when one finishes. Click it for the list; right-click to hide or send it home.'
            )}
          </p>
        </div>
        <SettingsSwitch
          checked={enabled}
          ariaLabel={translate('desktopPet.settings.toggle', 'Toggle desktop pet')}
          onChange={() => updateSettings({ experimentalDesktopPet: !enabled })}
        />
      </div>

      {enabled && api ? (
        <div className="space-y-3 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Label className="text-xs">{translate('desktopPet.skin.label', 'Skin')}</Label>
            <select
              className={SELECT_CLASS}
              value={activeId}
              onChange={(e) => updateSettings({ desktopPetSkinId: e.target.value })}
            >
              {skins.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <Button size="sm" variant="outline" onClick={() => void makeCopy()}>
              {translate('desktopPet.skin.customize', 'Customize (copy)')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const result = await api.importSkin()
                if (result.error) {
                  toast.error(result.error)
                }
                if (result.id) {
                  updateSettings({ desktopPetSkinId: result.id })
                }
                await refresh()
              }}
            >
              {translate('desktopPet.skin.import', 'Import…')}
            </Button>
            {activeId !== DESKTOP_PET_BUILTIN_SKIN_ID ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const r = await api.exportSkin(activeId, true)
                    if (r.error) {
                      toast.error(r.error)
                    }
                  }}
                >
                  {translate('desktopPet.skin.exportZip', 'Export .zip')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const r = await api.exportSkin(activeId, false)
                    if (r.error) {
                      toast.error(r.error)
                    }
                  }}
                >
                  {translate('desktopPet.skin.exportFolder', 'Export folder')}
                </Button>
              </>
            ) : null}
            {editable ? (
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await api.deleteSkin(activeId)
                  await refresh()
                }}
              >
                {translate('desktopPet.skin.delete', 'Delete')}
              </Button>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <Label className="text-xs">{translate('desktopPet.preview.label', 'Preview')}</Label>
              <select
                className={SELECT_CLASS}
                value={previewState}
                onChange={(e) => setPreviewState(e.target.value as DesktopPetState)}
              >
                {DESKTOP_PET_STATES.map((state) => (
                  <option key={state} value={state}>
                    {petStateLabel(state)}
                  </option>
                ))}
              </select>
            </div>
            <DesktopPetPreview skin={skin} state={previewState} />
          </div>

          {!editable ? (
            <p className="text-xs text-muted-foreground">
              {translate(
                'desktopPet.skin.readOnly',
                'Bundled skins are read-only. Use “Customize (copy)” to change images, motion or sounds.'
              )}
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex items-center gap-1">
                  {translate('desktopPet.skin.speed', 'Speed')}
                  <input
                    type="number"
                    min={5}
                    max={400}
                    className={INPUT_CLASS}
                    value={skin.manifest.speed}
                    onChange={(e) =>
                      void saveManifest({
                        ...skin.manifest,
                        speed: Number(e.target.value)
                      })
                    }
                  />
                </label>
                <label className="flex items-center gap-1">
                  {translate('desktopPet.skin.scale', 'Scale')}
                  <input
                    type="number"
                    min={0.25}
                    max={4}
                    step={0.25}
                    className={INPUT_CLASS}
                    value={skin.manifest.scale}
                    onChange={(e) =>
                      void saveManifest({
                        ...skin.manifest,
                        scale: Number(e.target.value)
                      })
                    }
                  />
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={skin.manifest.flipOnDirection}
                    onChange={(e) =>
                      void saveManifest({
                        ...skin.manifest,
                        flipOnDirection: e.target.checked
                      })
                    }
                  />
                  {translate('desktopPet.skin.flip', 'Face travel direction')}
                </label>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void pickAsset('default', 'image')}
                >
                  {translate('desktopPet.skin.oneImage', 'One image for all states…')}
                </Button>
              </div>
              <table className="w-full text-xs">
                <tbody>
                  {DESKTOP_PET_STATES.map((state) => {
                    const config = skin.manifest.states[state]
                    return (
                      <tr key={state} className="border-t border-border">
                        <td className="py-1 pr-2 font-medium">{petStateLabel(state)}</td>
                        <td className="py-1 pr-2">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void pickAsset(state, 'image')}
                          >
                            {config.image ?? translate('desktopPet.skin.pickImage', 'Image…')}
                          </Button>
                        </td>
                        <td className="py-1 pr-2 whitespace-nowrap">
                          <input
                            type="number"
                            min={1}
                            max={64}
                            title={translate('desktopPet.skin.frames', 'Sprite-sheet frames')}
                            className={INPUT_CLASS}
                            value={config.frames}
                            onChange={(e) =>
                              updateState(state, {
                                frames: Number(e.target.value)
                              })
                            }
                          />
                          <input
                            type="number"
                            min={1}
                            max={30}
                            title={translate('desktopPet.skin.fps', 'Frames per second')}
                            className={`${INPUT_CLASS} ml-1`}
                            value={config.fps}
                            onChange={(e) =>
                              updateState(state, {
                                fps: Number(e.target.value)
                              })
                            }
                          />
                        </td>
                        <td className="py-1 pr-2">
                          <select
                            className={SELECT_CLASS}
                            value={config.movement}
                            onChange={(e) =>
                              updateState(state, {
                                movement: e.target.value as (typeof DESKTOP_PET_MOVEMENTS)[number]
                              })
                            }
                          >
                            {DESKTOP_PET_MOVEMENTS.map((m) => (
                              <option key={m} value={m}>
                                {movementLabel(m)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1 pr-2">
                          <select
                            className={SELECT_CLASS}
                            value={config.effect}
                            onChange={(e) =>
                              updateState(state, {
                                effect: e.target.value as (typeof DESKTOP_PET_EFFECTS)[number]
                              })
                            }
                          >
                            {DESKTOP_PET_EFFECTS.map((effect) => (
                              <option key={effect} value={effect}>
                                {effectLabel(effect)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-1">
                          {config.sound ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => updateState(state, { sound: null })}
                            >
                              {translate('desktopPet.skin.removeSound', 'Remove sound')}
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void pickAsset(state, 'sound')}
                            >
                              {translate('desktopPet.skin.addSound', 'Sound…')}
                            </Button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <p className="text-xs text-muted-foreground">
                {translate(
                  'desktopPet.skin.fileHint',
                  'PNG, GIF, WebP, APNG or SVG up to 5MB. For a sprite sheet, put frames side by side and set the frame count.'
                )}
              </p>
            </div>
          )}
        </div>
      ) : null}
    </SearchableSetting>
  )
}
