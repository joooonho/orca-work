import type { RepoIcon } from '../../shared/repo-icon'

/** An image icon drops its `src`: an uploaded PNG is a data URL of up to 400KB that no PM should read. */
export type WorkShowIcon =
  | Exclude<RepoIcon, { type: 'image' }>
  | Omit<Extract<RepoIcon, { type: 'image' }>, 'src'>

export function toWorkShowIcon(icon: RepoIcon | null | undefined): WorkShowIcon | null {
  if (!icon) {
    return null
  }
  if (icon.type !== 'image') {
    return icon
  }
  const { src: _src, ...rest } = icon
  return rest
}
