import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { deleteEvent } from '../../api/events'
import { ConfirmDialog } from '../ui/ConfirmDialog'

interface DeleteEventDialogProps {
  open: boolean
  onCancel: () => void
  eventId: number
  eventName: string
  /** Everyone on the event but the owner; undefined until the list has loaded. */
  otherPeople?: number
  /** The owner's catalog, which outlives the event. Absent when it is not theirs. */
  catalogName?: string
}

/**
 * The owner's delete (Slice 62). It says who else loses the event, because they
 * are not here to be asked, and that the catalog stays, because the event reads
 * as holding it.
 */
export function DeleteEventDialog({ open, onCancel, eventId, eventName, otherPeople, catalogName }: DeleteEventDialogProps) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const remove = useMutation({
    mutationFn: () => deleteEvent(eventId),
    onSuccess: async () => {
      // Leave first: invalidating while the Overview is mounted would ask the
      // server for an event that is gone.
      navigate('/events')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['events'] }),
        queryClient.invalidateQueries({ queryKey: ['inventories'] }),
        queryClient.invalidateQueries({ queryKey: ['inventory-events'] }),
      ])
    },
  })

  return (
    <ConfirmDialog
      busy={remove.isPending}
      confirmLabel="Delete event"
      onCancel={() => {
        remove.reset()
        onCancel()
      }}
      onConfirm={() => remove.mutate()}
      open={open}
      title="Delete event"
    >
      <strong className="font-medium text-zinc-200">{eventName}</strong> is deleted with everything in it: patch,
      lighting rig, stage plots and rental order.{othersLine(otherPeople)} This can't be undone.
      {catalogName && (
        <>
          {' '}
          Your catalog, <strong className="font-medium text-zinc-200">{catalogName}</strong>, stays.
        </>
      )}
      {remove.error && (
        <span className="mt-2 block text-red-400">
          {remove.error instanceof Error ? remove.error.message : 'Could not delete the event.'}
        </span>
      )}
    </ConfirmDialog>
  )
}

/** Unknown is not nobody: until the list loads, the sentence still warns. */
function othersLine(others: number | undefined): string {
  if (others === undefined) return ' Anyone else on it loses it too.'
  if (others <= 0) return ''
  return others === 1 ? ' The 1 other person on it loses it too.' : ` The ${others} other people on it lose it too.`
}
