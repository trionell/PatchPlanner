import { Download } from 'lucide-react'
import { endLabel, endOptions, hasRecorderFile, isUsed, mainUnrecorded, missingNote, oneSided, ownsMode, pickEnd, pickMode, type RecorderDesk, type TrackDraft } from '../../../lib/recorder'
import { Button } from '../../ui/Button'
import { MicroLabel } from '../../ui/Label'
import { Select } from '../../ui/Select'

interface RecorderTableProps extends RecorderDesk {
  /** Whether the desk has a recorder at all: it is declared in Rig. */
  declared: boolean
  /** The saved table. */
  saved: TrackDraft[]
  /** The table being edited, or null. */
  editing: TrackDraft[] | null
  readOnly: boolean
  /** The hand's form: two-line rows and stacked fields; the actions are the panel's (patterns.md §7b). */
  phone?: boolean
  pending?: boolean
  error?: string
  onEdit: (drafts: TrackDraft[] | null) => void
  onSave: () => void
  onFill: () => void
  onMain: () => void
  onExport: () => void
}

/**
 * The Recorder table (Slice 48 §09): one row per track, what it records — a side of a
 * preamp, named by the channel it feeds, or of a mix — and the channel side it plays back
 * into, as soundcheck or as the channel's source (Slice 67). The card's 32 on X32 · M32, 64
 * on LV1, typed on Generic.
 */
export function RecorderTable({ declared, saved, editing, readOnly, phone, pending, error, onEdit, onSave, onFill, onMain, onExport, ...context }: RecorderTableProps) {
  const { model, channels, tracks } = context
  if (!declared) {
    return <p className="px-3 py-3 text-xs text-zinc-500">This desk has no recorder. Declare it on the desk's card in Rig.</p>
  }
  const current = editing ?? saved
  const missing = oneSided(channels, current, tracks)
  const used = current.slice(0, tracks).filter(isUsed).length
  const exportable = hasRecorderFile(saved, tracks)
  // Editing shows every track there is; reading, the ones in use, with any past the count.
  const rows = current.map((draft, index) => ({ draft, index })).filter(({ draft, index }) => (editing ? index < tracks : isUsed(draft)))

  const field = (index: number, name: 'record' | 'play') => (
    <Select
      size={phone ? 'md' : 'sm'}
      aria-label={`Track ${index + 1} ${name === 'record' ? 'records' : 'plays into'}`}
      value={current[index][name]}
      onChange={(event) => onEdit(pickEnd(current, index, name, event.target.value))}
    >
      <option value="">{phone ? (name === 'record' ? 'Records nothing' : 'Plays into nothing') : '—'}</option>
      {endOptions(context, current, index, name).map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  )
  // The mode belongs to the channel, so its first track has the select and the other repeats it.
  const mode = (index: number) =>
    ownsMode(current, index) ? (
      <Select size={phone ? 'md' : 'sm'} aria-label={`Track ${index + 1} plays as`} value={current[index].mode} onChange={(event) => onEdit(pickMode(current, index, event.target.value as TrackDraft['mode']))}>
        <option value="soundcheck">Soundcheck</option>
        <option value="source">Source</option>
      </Select>
    ) : (
      <span className="text-xs text-zinc-500">{current[index].play ? current[index].mode : ''}</span>
    )
  const number = (index: number) => (
    <>
      {index + 1}
      {index >= tracks && <span className="ml-1 font-mono text-[10px] text-red-400">over</span>}
    </>
  )
  const note = (draft: TrackDraft) => {
    const text = missingNote(missing, draft)
    return text && <span className="flex-none whitespace-pre text-amber-300"> · {text}</span>
  }
  const title = (
    <>
      <MicroLabel>{model.engine === 'x32' ? 'Card' : model.engine === 'lv1' ? 'SoundGrid recorder' : 'Recorder'}</MicroLabel>
      <span className="font-mono text-[10px] tabular-nums text-zinc-500">
        {used}/{tracks} tracks
      </span>
    </>
  )
  const refusal = error && <p className="rounded-md border border-red-800 bg-red-950/50 px-3 py-2 text-xs text-red-300" role="alert">{error}</p>
  const empty = !editing && rows.length === 0 && (
    <p className="px-3 py-2 text-xs text-zinc-500">No tracks routed yet.{readOnly ? '' : ' Route one, and you can export a REAPER project.'}</p>
  )

  if (phone) {
    return (
      <div>
        {editing && (
          <div className="sticky top-0 z-10 flex justify-end gap-2 border-b border-zinc-800 bg-zinc-950 px-3 py-2">
            <Button variant="ghost" className="h-11" onClick={() => onEdit(null)}>
              Cancel
            </Button>
            <Button className="h-11" disabled={pending} onClick={onSave}>
              Save tracks
            </Button>
          </div>
        )}
        {refusal && <div className="px-3 py-2">{refusal}</div>}
        <div className="flex items-center gap-2 border-b border-zinc-800/60 px-3 py-2">{title}</div>
        {rows.map(({ draft, index }) =>
          editing ? (
            <div key={index} className="flex gap-3 border-b border-zinc-800/60 px-3 py-2">
              <span className="w-6 flex-none pt-2.5 font-mono text-xs tabular-nums text-zinc-400">{index + 1}</span>
              <div className="min-w-0 flex-1 space-y-2">
                {field(index, 'record')}
                {field(index, 'play')}
                {draft.play && mode(index)}
              </div>
            </div>
          ) : (
            <div key={index} className="flex min-h-[44px] items-center gap-3 border-b border-zinc-800/60 px-3 py-1.5">
              <span className="min-w-6 flex-none font-mono text-xs tabular-nums text-zinc-400">{number(index)}</span>
              <div className="min-w-0 flex-1">
                {/* A long name gives way; the side that is missing never does. */}
                <div className="flex text-sm font-medium leading-tight text-zinc-100">
                  <span className="truncate">{draft.record ? endLabel(context, 'record', draft.record) : 'Records nothing'}</span>
                  {note(draft)}
                </div>
                <div className="truncate text-xs leading-tight text-zinc-400">{draft.play ? `Into ${endLabel(context, 'play', draft.play)} · ${draft.mode}` : 'Plays into nothing'}</div>
              </div>
            </div>
          ),
        )}
        {empty}
      </div>
    )
  }

  return (
    <div className="space-y-2 px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        {title}
        <span className="ml-auto flex flex-wrap gap-2">
          {editing ? (
            <>
              <Button size="xs" disabled={pending} onClick={onSave}>
                Save tracks
              </Button>
              <Button size="xs" variant="ghost" onClick={() => onEdit(null)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              {exportable && (
                <Button size="xs" variant="outline" onClick={onExport}>
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  Export to REAPER
                </Button>
              )}
              {!readOnly && (
                <>
                  <Button size="xs" variant="outline" disabled={pending} onClick={onFill}>
                    Record every preamp
                  </Button>
                  {mainUnrecorded(context.mixes, saved, tracks) && (
                    <Button size="xs" variant="outline" disabled={pending} onClick={onMain}>
                      Record Main LR
                    </Button>
                  )}
                  <Button size="xs" variant="outline" disabled={pending} onClick={() => onEdit(saved)}>
                    Edit tracks
                  </Button>
                </>
              )}
            </>
          )}
        </span>
      </div>
      {refusal}
      <div className="overflow-x-auto">
        <table className="min-w-full text-xs">
          <thead>
            <tr className="border-b border-zinc-800 text-left">
              <th className="px-2 py-1 font-normal"><MicroLabel>Track</MicroLabel></th>
              <th className="px-2 py-1 font-normal"><MicroLabel>Records</MicroLabel></th>
              <th className="px-2 py-1 font-normal"><MicroLabel>Plays into</MicroLabel></th>
              <th className="px-2 py-1 font-normal"><MicroLabel>As</MicroLabel></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ draft, index }) => (
              <tr key={index} className="border-b border-zinc-800/40">
                <td className="px-2 py-1 font-mono tabular-nums text-zinc-400">{number(index)}</td>
                <td className="px-2 py-1">
                  {editing ? (
                    field(index, 'record')
                  ) : (
                    <span className="text-zinc-200">
                      {endLabel(context, 'record', draft.record)}
                      {note(draft)}
                    </span>
                  )}
                </td>
                <td className="px-2 py-1">{editing ? field(index, 'play') : <span className="text-zinc-300">{endLabel(context, 'play', draft.play)}</span>}</td>
                <td className="px-2 py-1">{editing ? mode(index) : <span className="text-zinc-500">{draft.play ? draft.mode : ''}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {empty}
      </div>
    </div>
  )
}
