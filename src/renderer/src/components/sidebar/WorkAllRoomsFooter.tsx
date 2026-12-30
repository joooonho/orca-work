import React from 'react'
import { Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import {
  INTAKE_ALL_SOURCES_UNSUPPORTED_ERROR_KIND,
  type IntakeConnectorCallResult,
  type IntakeSourcesView
} from '../../../../shared/intake-hub-types'
import { describeConnectorFailure } from '../intake/intake-error-copy'

/** [Search all rooms] in flight or failed; a failure leaves the recent rooms listed. */
export type AllRoomsListing =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'failed'; message: string }

export function allRoomsFailureMessage(
  result: Extract<IntakeConnectorCallResult<IntakeSourcesView>, { ok: false }>
): string {
  return result.errorKind === INTAKE_ALL_SOURCES_UNSUPPORTED_ERROR_KIND
    ? translate(
        'auto.components.sidebar.WorkAllRoomsFooter.allRoomsOutdated',
        'The connector is too old to list every room. Update portal-connector to find older rooms.'
      )
    : describeConnectorFailure(result)
}

/** [Search all rooms] under the recent rooms, or how many rooms the list now holds. */
export function WorkAllRoomsFooter({
  scope,
  complete,
  count,
  allRooms,
  onSearch
}: {
  scope: 'recent' | 'all'
  complete: boolean
  count: number
  allRooms: AllRoomsListing
  onSearch: () => void
}): React.JSX.Element {
  if (scope === 'all') {
    return (
      <p className="border-t px-3 py-2 text-xs text-muted-foreground" role="status">
        {complete
          ? translate(
              'auto.components.sidebar.WorkAllRoomsFooter.allRoomsListed',
              'Showing all {{count}} rooms.',
              { count }
            )
          : translate(
              'auto.components.sidebar.WorkAllRoomsFooter.allRoomsPartial',
              'Showing the first {{count}} rooms; the connector stopped at its page limit.',
              { count }
            )}
      </p>
    )
  }
  return (
    <div className="space-y-1 border-t p-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 w-full justify-start text-xs font-normal"
        disabled={allRooms.phase === 'loading'}
        onClick={onSearch}
      >
        {allRooms.phase === 'loading' ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Search className="size-3.5" />
        )}
        {translate(
          'auto.components.sidebar.WorkAllRoomsFooter.searchAllRooms',
          'Search all rooms, not just recent ones'
        )}
      </Button>
      {allRooms.phase === 'failed' ? (
        <p className="px-2 pb-1 text-xs text-muted-foreground" role="alert">
          {allRooms.message}
        </p>
      ) : null}
    </div>
  )
}
