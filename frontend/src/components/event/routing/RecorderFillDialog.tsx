import type { RecorderFill } from '../../../lib/recorder'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { ExportLines } from '../ExportReport'

interface RecorderFillDialogProps {
  fill: RecorderFill
  /** Stereo channels with one side recorded: why anything has to move. */
  oneSided: number
  pending: boolean
  onBack: () => void
  onAgree: () => void
}

/** Record every preamp, when R has no room beside L: tracks nobody pressed would move, so it asks (patterns.md §5). */
export function RecorderFillDialog({ fill, oneSided, pending, onBack, onAgree }: RecorderFillDialogProps) {
  return (
    <Dialog
      open
      onClose={onBack}
      title="Record every preamp"
      className="max-w-md"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 md:flex-row md:justify-end">
          <Button size="sm" variant="ghost" className="h-11 px-3 text-xs md:h-8" onClick={onBack}>
            Back
          </Button>
          <Button size="sm" className="h-11 px-4 text-xs md:h-8" disabled={pending} onClick={onAgree}>
            Move {fill.moved.length}, add {fill.added}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-sm text-zinc-300">
        <p>
          {oneSided === 1 ? '1 stereo channel records' : `${oneSided} stereo channels record`} one side, and the track beside it is taken. To record both sides next to each other, other tracks have to move.
        </p>
        <ExportLines
          lines={[
            { word: 'Moved', text: `${fill.moved.length} ${fill.moved.length === 1 ? 'track' : 'tracks'}.`, items: fill.moved.map((move) => `${move.name} ${move.from} → ${move.to}`) },
            { word: 'Changed', text: 'Recordings and projects you already made keep the old track order.' },
          ]}
        />
      </div>
    </Dialog>
  )
}
