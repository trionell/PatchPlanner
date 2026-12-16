import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { createAudioOutput, createOutputCable, createOutputCableGroup, deleteOutputCable, setFedBy, updateAudioOutput } from '../../api/audioPatch'
import { fedByKey, fedByOptions, fedBySource } from '../../lib/fedBy'
import { computeOutputRoutingSave, resolveOutputRouting, routingPosts, type OutputRouting } from '../../lib/mobileOutputList'
import { deskModelOf } from '../../hooks/useDeskModels'
import { ApiError } from '../../api/client'
import { useScrollIntoView } from '../../hooks/useScrollIntoView'
import { LIST_CHANGED, moveQuestion, outputLane } from '../../lib/cascade'
import { deskLabel } from '../../lib/deskStrips'
import { toOptionalNumber } from '../../lib/utils'
import type { AudioPatchOutput, Console, DeskMix, DeskModel, DeskRoute, InputChannel, OutputCable, Stagebox, StripRefusal } from '../../types'
import { CascadePrompt } from '../event/CascadePrompt'
import { ColorSelect } from '../event/ColorSelect'
import { Button } from '../ui/Button'
import { FieldStack } from '../ui/GearList'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Sheet } from '../ui/Sheet'
import { NumberInput } from './NumberInput'

/** Output-side mirror of MobileChannelEditSheet — same fields, routing is a single mixer→stagebox hop (research.md R3/mobileOutputList.ts). */
export function MobileOutputEditSheet({
  eventId,
  output,
  outputs,
  stageboxes,
  cables,
  onClose,
  onSaved,
  readOnly = false,
  consoles,
  models,
  deskId,
  onMoved,
  mixes = [],
  routes = [],
  channels = [],
}: {
  /** Fed by's options and value (Slice 48). */
  mixes?: DeskMix[]
  routes?: DeskRoute[]
  channels?: InputChannel[]
  /** Called when a save moves the output to another desk, with B7's line. */
  onMoved?: (line: { text: string; deskId: number; deskName: string }) => void
  eventId: number
  consoles: Console[]
  models: DeskModel[]
  /** The desk a new output is added to — the selected one (Slice 47). */
  deskId?: number
  /** Omitted → creating a new output. */
  output?: AudioPatchOutput
  outputs: AudioPatchOutput[]
  stageboxes: Stagebox[]
  cables: OutputCable[]
  onClose: () => void
  onSaved: () => Promise<void>
  /**
   * A viewer taps a row to *read* it (Wave 6c, audit.md M4). A phone row is a
   * truncation, so a role that cannot edit still has to be able to open one — it
   * gets this sheet with its fields inert and no confirm, never a dead row.
   */
  readOnly?: boolean
}) {
  const queryClient = useQueryClient()
  const currentRouting = output ? resolveOutputRouting(output.id, cables) : {}

  const [name, setName] = useState(output?.output_name ?? '')
  const [color, setColor] = useState(output?.color)
  const [notes, setNotes] = useState(output?.notes ?? '')
  const [stageboxId, setStageboxId] = useState<number | undefined>(currentRouting.stageboxId)
  const [port, setPort] = useState<number | undefined>(currentRouting.port)
  const [error, setError] = useState<string | null>(null)
  const [consoleId, setConsoleId] = useState<number | undefined>(output ? output.console_id : deskId)
  const initialFedBy = output ? fedByKey(routes, output.id) : ''
  const [fedBy, setFedByKey] = useState(initialFedBy)
  const fedByDesk = consoles.find((candidate) => candidate.id === consoleId)
  const [saving, setSaving] = useState(false)
  /* Null until typed: an untouched number follows the list, which another save can change. */
  const [typedNumber, setNumber] = useState<number | null>(null)
  const number = typedNumber ?? output?.output_number ?? 0
  const [asking, setAsking] = useState(false)
  /* The last refusal was about the list having changed, which the question does not say. */
  const [stale, setStale] = useState(false)

  /* What a taken number asks (Slice 50). A new output gets the next number, which is free. */
  const question =
    !output || consoleId == null || (number === output.output_number && consoleId === output.console_id)
      ? null
      : moveQuestion(outputLane(outputs.filter((candidate) => candidate.console_id === consoleId)), { id: output.id, name: name || 'this output', w: 1 }, number)
  const noticeRef = useScrollIntoView(asking && question != null)

  const selectedStagebox = stageboxes.find((sb) => sb.id === stageboxId)

  async function handleSave(accepted = false) {
    setError(null)
    if (consoleId == null) {
      setError('Pick the desk this output is on.')
      return
    }
    if (question && !accepted) {
      setAsking(true)
      return
    }
    setAsking(false)
    setSaving(true)
    try {
      let outputId = output?.id
      if (output) {
        await updateAudioOutput(eventId, output.id, {
          event_id: eventId,
          output_number: number,
          moves: question?.moves,
          output_name: name,
          output_type: output.output_type,
          color,
          width: output.width,
          notes,
          // See MobileChannelEditSheet: carry the desk rather than clearing it.
          console_id: consoleId,
        })
      } else {
        const nextNumber = Math.max(0, ...outputs.filter((o) => o.console_id === consoleId).map((o) => o.output_number)) + 1
        const created = await createAudioOutput(eventId, {
          event_id: eventId,
          output_number: nextNumber,
          output_name: name,
          output_type: 'foh',
          color,
          width: 'mono',
          notes,
          console_id: consoleId,
        })
        outputId = created.id
      }

      if (outputId != null) {
        const desired: OutputRouting = { stageboxId, port }
        const ops = computeOutputRoutingSave(outputId, cables, desired)
        for (const id of ops.cablesToDelete) await deleteOutputCable(eventId, id)
        for (const post of routingPosts(ops.cablesToCreate, output?.width === 'stereo')) {
          if (post.group) await createOutputCableGroup(eventId, { shape: 'y', legs: [post.cable] })
          else await createOutputCable(eventId, post.cable)
        }
      }

      if (output && consoleId === output.console_id && fedBy !== initialFedBy) {
        await setFedBy(eventId, output.id, fedBySource(fedBy))
      }
      const target = consoles.find((candidate) => candidate.id === consoleId)
      if (output && target && consoleId !== output.console_id) {
        onMoved?.({ text: `${name || 'The output'} is now on ${deskLabel(target, deskModelOf(models, target))}, as ${number}.`, deskId: target.id, deskName: target.name || 'that desk' })
      }
      await queryClient.invalidateQueries({ queryKey: ['audio-patch', eventId] })
      await queryClient.invalidateQueries({ queryKey: ['rental-summary', eventId] })
      await onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save output.')
      // The list is not what the plan was made from: read it again, then ask again.
      if (err instanceof ApiError && err.status === 409 && output) {
        const moved = typedNumber != null || consoleId !== output.console_id
        await queryClient.invalidateQueries({ queryKey: ['audio-patch', eventId] })
        setStale((err.body as StripRefusal | undefined)?.stale || !moved)
        if (!moved) setError(LIST_CHANGED)
        setAsking(true)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={output ? `Output ${output.output_number}` : 'Add output'}
      footer={
        readOnly ? undefined : (
          <Button className="w-full" onClick={() => void handleSave()} disabled={saving || !name.trim()}>
            {saving ? 'Saving…' : 'Save output'}
          </Button>
        )
      }
    >
      {error && !(asking && question && !stale) && <div className="rounded-md border border-red-800 bg-red-950/50 px-3 py-2 text-sm text-red-300">{error}</div>}
      {asking && question && (
        <div ref={noticeRef}>
          <CascadePrompt question={question} roomy pending={saving} onAccept={() => void handleSave(true)} onBack={() => setAsking(false)} />
        </div>
      )}
      {/* Inert rather than absent: the values are the point of opening it. */}
      <fieldset className="flex min-w-0 flex-col gap-3.5" disabled={readOnly}>
      <div className="flex gap-2.5">
        {output && (
          <FieldStack label="Out" width="count">
            <NumberInput value={number} onChange={(next) => { setAsking(false); setNumber(next) }} />
          </FieldStack>
        )}
        <FieldStack label="Output" width="grow">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Monitor 2" autoFocus />
        </FieldStack>
      </div>
      <FieldStack label="Desk" width="full">
        <Select value={consoleId ?? ''} onChange={(e) => { setAsking(false); setConsoleId(toOptionalNumber(e.target.value)) }}>
          {consoleId == null && <option value="">Pick a desk…</option>}
          {consoles.map((option) => (
            <option key={option.id} value={option.id}>
              {deskLabel(option, deskModelOf(models, option))}
            </option>
          ))}
        </Select>
      </FieldStack>
      {output && fedByDesk && consoleId === output.console_id && (
        <FieldStack label="Fed by" width="full">
          <Select value={fedBy} onChange={(e) => setFedByKey(e.target.value)}>
            <option value="">—</option>
            {fedByOptions({ console: fedByDesk, model: deskModelOf(models, fedByDesk) }, mixes, channels, output.width).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </Select>
        </FieldStack>
      )}
      <FieldStack label="Tape" width="full">
        <ColorSelect eventId={eventId} value={color} onChange={setColor} />
      </FieldStack>
      {/* One idea, two controls: the box and the socket on it. */}
      <div className="flex gap-2.5">
        <FieldStack label="Stagebox" width="grow">
          <Select
            value={stageboxId ?? ''}
            onChange={(e) => {
              setStageboxId(toOptionalNumber(e.target.value))
              setPort(undefined)
            }}
          >
            <option value="">— none —</option>
            {stageboxes.map((sb) => (
              <option key={sb.id} value={sb.id}>{sb.name}</option>
            ))}
          </Select>
        </FieldStack>
        <FieldStack label="Out" width="short">
          <Select value={port ?? ''} onChange={(e) => setPort(toOptionalNumber(e.target.value))} disabled={!selectedStagebox}>
            <option value="">—</option>
            {selectedStagebox &&
              Array.from({ length: selectedStagebox.output_count }, (_, i) => (
                <option key={i} value={i}>Out {i + 1}</option>
              ))}
          </Select>
        </FieldStack>
      </div>
      <FieldStack label="Notes" width="full">
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FieldStack>
      </fieldset>
    </Sheet>
  )
}
