import { useQuery } from '@tanstack/react-query'
import { getReaperExportPreview, reaperExportUrl } from '../../api/audio'
import { ApiError } from '../../api/client'
import { deskLabel } from '../../lib/deskStrips'
import type { Console, DeskModel } from '../../types'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { MicroLabel } from '../ui/Label'
import { ExportFigures, ExportLines } from './ExportReport'

const DEVICE: Record<string, string> = { x32: "the desk's card", lv1: 'the SoundGrid driver' }

interface ReaperExportDialogProps {
  onClose: () => void
  eventId: number
  desk: Console
  model: DeskModel
  /** Where the desk is among the event's, for the "1 of 3" note. */
  position: number
  deskCount: number
}

/**
 * Export to REAPER (Slice 67): the desk's recorder as a project to record with. It is a
 * dialog although it asks nothing, because the file leaves one step to the person:
 * choosing the audio device. Mounted while open, so it never shows an older table's figures.
 */
export function ReaperExportDialog({ onClose, eventId, desk, model, position, deskCount }: ReaperExportDialogProps) {
  const preview = useQuery({
    queryKey: ['reaper-export', eventId, desk.id],
    queryFn: ({ signal }) => getReaperExportPreview(eventId, desk.id, signal),
    retry: false,
    gcTime: 0,
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title="Export to REAPER"
      className="max-w-md"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 md:flex-row md:justify-end">
          <Button size="sm" variant="ghost" className="h-11 px-3 text-xs md:h-8" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            className="h-11 px-4 text-xs md:h-8"
            disabled={!preview.data}
            onClick={() => {
              window.location.assign(reaperExportUrl(eventId, desk.id))
              onClose()
            }}
          >
            Download project
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-sm">
        <div className="rounded-md bg-zinc-950/40 px-3 py-2">
          <MicroLabel>Desk</MicroLabel>
          <p className="text-zinc-100">{deskLabel(desk, model)}</p>
          <p className="break-words font-mono text-xs text-zinc-400">{preview.data?.filename ?? '….rpp'}</p>
          {deskCount > 1 && (
            <p className="mt-1 text-xs text-zinc-500">
              The desk selected on the sheet, {position} of {deskCount}. To export another, close this and pick it there.
            </p>
          )}
        </div>
        {preview.isLoading && <p className="text-xs text-zinc-400">Checking …</p>}
        {preview.error && (
          <p className="rounded-md border border-red-800 bg-red-950/50 px-3 py-2 text-xs text-red-300">
            {preview.error instanceof ApiError ? preview.error.message : 'The preview failed.'}
          </p>
        )}
        {preview.data && (
          <>
            <ExportFigures figures={preview.data.figures} />
            {preview.data.lines.length > 0 ? (
              <ExportLines lines={preview.data.lines} />
            ) : (
              <p className="text-xs text-zinc-500">Every recorder track goes into the file.</p>
            )}
          </>
        )}
        <p className="border-t border-zinc-800 pt-3 text-zinc-300">
          In REAPER, choose {DEVICE[model.engine] ?? 'your recorder'} as the audio device. The file cannot choose it for you.
        </p>
      </div>
    </Dialog>
  )
}
