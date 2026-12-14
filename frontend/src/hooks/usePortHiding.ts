import { useMemo } from 'react'
import { useMutation, useMutationState } from '@tanstack/react-query'
import { setHiddenPorts } from '../api/audioPatch'
import { applyPortChange } from '../lib/hiddenPorts'
import type { HiddenPort, PortChange } from '../types'

/**
 * The jacks hidden on the flow graphs, and how to change them.
 *
 * A change shows at once. It is laid over the stored set rather than kept, so a refused
 * one puts the panel back by itself.
 */
export function usePortHiding(
  eventId: number,
  stored: HiddenPort[],
  { onChanged, onError }: { onChanged: () => Promise<void>; onError: (message: string | null) => void },
): { hidden: HiddenPort[]; changeHidden: (change: PortChange) => void } {
  const mutation = useMutation({
    mutationKey: ['hidden-ports', eventId],
    // One at a time: hiding a jack and showing it again must arrive in that order.
    scope: { id: `hidden-ports-${eventId}` },
    mutationFn: (change: PortChange) => setHiddenPorts(eventId, change),
    onSuccess: onChanged,
    onError: (reason) => {
      onError(reason.message)
      void onChanged()
    },
  })
  const pending = useMutationState({
    filters: { mutationKey: ['hidden-ports', eventId], status: 'pending' },
    select: (entry) => entry.state.variables as PortChange,
  })
  const hidden = useMemo(() => pending.reduce(applyPortChange, stored), [stored, pending])
  return {
    hidden,
    changeHidden: (change) => {
      onError(null)
      mutation.mutate(change)
    },
  }
}
