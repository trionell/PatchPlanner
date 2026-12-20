import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { routingPosts } from '../../lib/mobileOutputList'
import { createInputCable, createInputCableGroup, createInputChannel, deleteInputCable, updateInputChannel } from '../../api/audioPatch'
import { ApiError } from '../../api/client'
import { deskModelOf } from '../../hooks/useDeskModels'
import { channelLane, LIST_CHANGED, moveQuestion } from '../../lib/cascade'
import { deskLabel, poolOf, stripLabel, stripWidth } from '../../lib/deskStrips'
import { auxJackCount, localJackCount } from '../../lib/inputGraph'
import { computeRoutingSave, resolveChannelRouting, sharedListeners, type ChannelRouting, type JackPanel, type JackPanelKind } from '../../lib/mobileChannelList'
import { toOptionalNumber } from '../../lib/utils'
import type { Console, DeskModel, InputCable, InputChannel, InputSource, Stagebox, StripPool, StripRefusal } from '../../types'
import { CascadePrompt } from '../event/CascadePrompt'
import { ColorSelect } from '../event/ColorSelect'
import { Button } from '../ui/Button'
import { FieldStack } from '../ui/GearList'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Sheet } from '../ui/Sheet'
import { NumberInput } from './NumberInput'
import { useScrollIntoView } from '../../hooks/useScrollIntoView'
import { MatrixQuestion } from '../event/matrix/MatrixQuestion'

/**
 * On-site edit form for one audio input channel — name, color, notes, and
 * a simplified "which jack / which source" routing view over the input-cable
 * graph (research.md R3): a stagebox input, or a desk's own local jack or rear
 * aux socket (D9). Also handles adding a new
 * channel when `channel` is omitted. A device- or stage-multi-in-the-
 * chain routing stays a desktop-only edit, per the same research note.
 */
export function MobileChannelEditSheet({
  eventId,
  channel,
  sources,
  stageboxes,
  cables,
  onClose,
  onSaved,
  readOnly = false,
  consoles,
  models,
  deskId,
  channels = [],
  onMoved,
}: {
  /** Called when a save moves the channel to another desk, with B7's line. */
  onMoved?: (line: { text: string; deskId: number; deskName: string }) => void
  eventId: number
  /** Every desk's channels: who is in the way of a changed number (Slice 50). */
  channels?: InputChannel[]
  consoles: Console[]
  models: DeskModel[]
  /** The desk a new channel is added to — the selected one (Slice 47). */
  deskId?: number
  /** Omitted → creating a new channel. */
  channel?: InputChannel
  sources: InputSource[]
  stageboxes: Stagebox[]
  cables: InputCable[]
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
  const currentRouting = channel ? resolveChannelRouting(channel.id, cables) : {}

  const [name, setName] = useState(channel?.channel_name ?? '')
  const [color, setColor] = useState(channel?.color)
  const [notes, setNotes] = useState(channel?.notes ?? '')
  const [panel, setPanel] = useState<JackPanel | undefined>(currentRouting.panel)
  const [port, setPort] = useState<number | undefined>(currentRouting.port)
  const [sourceId, setSourceId] = useState<number | undefined>(currentRouting.sourceId)
  const [error, setError] = useState<string | null>(null)
  /* Required (Slice 47): a channel is always on a desk, and a save cannot take it off. */
  const [consoleId, setConsoleId] = useState<number | undefined>(channel ? channel.console_id : deskId)
  const [pool, setPool] = useState<StripPool>(channel?.strip_pool ?? 'channel')
  /* Null until typed: an untouched number follows the list, which another save can change. */
  const [typedNumber, setNumber] = useState<number | null>(null)
  const number = typedNumber ?? channel?.channel_number ?? 0
  const [fix, setFix] = useState<StripRefusal['fix']>()
  const desk = consoles.find((candidate) => candidate.id === consoleId)
  const hasAux = desk ? deskModelOf(models, desk).aux_in > 0 : false
  const [saving, setSaving] = useState(false)
  const [asking, setAsking] = useState(false)
  /* The last refusal was about the list having changed, which the question does not say. */
  const [stale, setStale] = useState(false)
  const savedPool: StripPool = hasAux ? pool : 'channel'

  /* What a taken number asks. A new channel has no number to ask about: the server picks one. */
  const question = (() => {
    if (!channel || !desk) return null
    if (number === channel.channel_number && savedPool === poolOf(channel) && consoleId === channel.console_id) return null
    const model = deskModelOf(models, desk)
    const lane = channelLane(model, channels.filter((candidate) => candidate.console_id === desk.id), savedPool)
    return moveQuestion(lane, { id: channel.id, name: name || 'this channel', w: stripWidth(model, channel) }, number)
  })()

  // The chosen panel's jacks, labelled as the Jack field lists them.
  const jackCount = (() => {
    if (!panel) return 0
    if (panel.kind === 'stagebox') return stageboxes.find((sb) => sb.id === panel.id)?.input_count ?? 0
    const deskFor = consoles.find((candidate) => candidate.id === panel.id)
    if (!deskFor) return 0
    return panel.kind === 'console_local' ? localJackCount(deskFor, cables) : auxJackCount(deskFor, cables)
  })()
  const jackPrefix = panel?.kind === 'console_local' ? 'Local' : panel?.kind === 'console_aux' ? 'Aux' : 'In'
  const panelValue = panel ? `${panel.kind}:${panel.id}` : ''
  /* A jack that already feeds another channel says which, since a source picked here reaches it too. Under the field, since a short select would cut it. */
  const feeding = (jack: number) => {
    if (!panel) return ''
    const numbers = cables
      .filter((c) => c.to_kind === 'channel' && c.to_id !== channel?.id && c.from_kind === panel.kind && c.from_id === panel.id && c.from_port === jack)
      .map((c) => channels.find((candidate) => candidate.id === c.to_id)?.channel_number)
      .filter((n): n is number => n != null)
    return numbers.length > 0 ? `${jackPrefix} ${jack + 1} also feeds ch ${numbers.join(', ')}.` : ''
  }

  /* Other channels on the same jack hear whatever is plugged into it (matrix-view). */
  const sharing = (() => {
    if (!channel && !panel) return []
    const sourceName = (id: number | undefined) => sources.find((s) => s.id === id)?.name || 'its source'
    const plug = panel ? cables.find((c) => c.to_kind === panel.kind && c.to_id === panel.id && c.to_port === port) : undefined
    return sharedListeners(channel?.id ?? -1, cables, { panel, port, sourceId }).map((id) => {
      const other = channels.find((candidate) => candidate.id === id)
      const label = other ? `ch ${other.channel_number}${other.channel_name ? ` ${other.channel_name}` : ''}` : 'another channel'
      // A DI between source and jack is followed back to the source, which is what the channel hears.
      const heard = plug?.from_kind === 'source' ? plug : cables.find((c) => c.from_kind === 'source' && c.to_kind === plug?.from_kind && c.to_id === plug?.from_id)
      return `${label} gets ${sourceName(sourceId)} instead of ${heard ? sourceName(heard.from_id) : 'what it has now'}`
    })
  })()
  const asks = question != null || sharing.length > 0

  const noticeRef = useScrollIntoView(asking && asks)

  async function handleSave(accepted = false) {
    setError(null)
    setFix(undefined)
    if (consoleId == null) {
      setError('Pick the desk this channel is on.')
      return
    }
    if (asks && !accepted) {
      setAsking(true)
      return
    }
    setAsking(false)
    setSaving(true)
    try {
      let channelId = channel?.id
      let saved: InputChannel | undefined
      if (channel) {
        saved = await updateInputChannel(eventId, channel.id, {
          channel_number: number,
          moves: question?.moves,
          strip_pool: savedPool,
          channel_name: name,
          color,
          // A desk change drops the old desk's routes on the server; otherwise they stay.
          mix_ids: consoleId === channel.console_id ? channel.mix_ids : undefined,
          width: channel.width,
          mixer_behavior: channel.mixer_behavior,
          notes,
          // A PATCH replaces the row's whole state: the desk always travels.
          console_id: consoleId,
        })
      } else {
        // 0 asks the server for the desk's next strip, the same rule + Channel uses.
        const created = await createInputChannel(eventId, {
          channel_number: 0,
          console_id: consoleId,
          strip_pool: savedPool,
          channel_name: name,
          color,
          width: 'mono',
          mixer_behavior: 'stereo_channel',
          notes,
        })
        channelId = created.id
      }

      if (channelId != null) {
        const desired: ChannelRouting = { panel, port, sourceId }
        const ops = computeRoutingSave(channelId, cables, desired)
        for (const id of ops.cablesToDelete) await deleteInputCable(eventId, id)
        for (const post of routingPosts(ops.cablesToCreate, channel?.width === 'stereo')) {
          if (post.group) await createInputCableGroup(eventId, { shape: 'y', legs: [post.cable] })
          else await createInputCable(eventId, post.cable)
        }
      }

      if (channel && saved && desk && consoleId !== channel.console_id) {
        const model = deskModelOf(models, desk)
        onMoved?.({ text: `${name || 'The channel'} is now on ${deskLabel(desk, model)}, as ${stripLabel(model, saved)}.`, deskId: desk.id, deskName: desk.name || 'that desk' })
      }
      await queryClient.invalidateQueries({ queryKey: ['audio-patch', eventId] })
      await queryClient.invalidateQueries({ queryKey: ['rental-summary', eventId] })
      await onSaved()
      onClose()
    } catch (err) {
      // Sheet stays open, form values (React state) are untouched — the
      // user's edit is never silently discarded on a failed save (FR-017).
      setError(err instanceof Error ? err.message : 'Failed to save channel.')
      if (err instanceof ApiError) {
        const refusal = err.body as StripRefusal | undefined
        const moved = channel && (typedNumber != null || savedPool !== poolOf(channel) || consoleId !== channel.console_id)
        setFix(refusal?.fix)
        setStale(refusal?.stale || !moved)
        // The list is not what the plan was made from: read it again, then ask again.
        if (err.status === 409 && channel) {
          await queryClient.invalidateQueries({ queryKey: ['audio-patch', eventId] })
          if (!moved) setError(LIST_CHANGED)
          setAsking(true)
        }
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={channel ? `Channel ${channel.channel_number}` : 'Add channel'}
      footer={
        readOnly ? undefined : (
          <Button className="w-full" onClick={() => void handleSave()} disabled={saving || !name.trim()}>
            {saving ? 'Saving…' : 'Save channel'}
          </Button>
        )
      }
    >
      {error && !(asking && asks && !stale) && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-800 bg-red-950/50 px-3 py-2 text-sm text-red-300">
          {error}
          {fix && (
            <Button
              variant="outline"
              className="h-11"
              onClick={() => {
                setNumber(fix.number)
                setPool(fix.pool)
                setError(null)
                setFix(undefined)
              }}
            >
              Use {fix.pool === 'aux' ? 'Aux ' : ''}
              {fix.number}
              {(channel?.width === 'stereo' && desk && deskModelOf(models, desk).engine === 'x32') ? `–${fix.number + 1}` : ''}
            </Button>
          )}
        </div>
      )}
      {asking && asks && (
        <div ref={noticeRef} className="flex flex-col gap-2">
          {/* One question even when both apply (patterns.md §5): the shared jack's lines ride above the cascade's answer. */}
          {question ? (
            <>
              {sharing.length > 0 && <SharedNote lines={sharing} />}
              <CascadePrompt question={question} roomy pending={saving} onAccept={() => void handleSave(true)} onBack={() => setAsking(false)} />
            </>
          ) : (
            <MatrixQuestion
              question={{ verb: 'Save channel', effects: { what: 'channel', removed: [], moved: [], changed: sharing, items: [], gone: [] } }}
              itemLabel={() => ''}
              roomy
              pending={saving}
              onAccept={() => void handleSave(true)}
              onBack={() => setAsking(false)}
            />
          )}
        </div>
      )}
      {/* Inert rather than absent: the values are the point of opening it. */}
      <fieldset className="flex min-w-0 flex-col gap-3.5" disabled={readOnly}>
      <div className="flex gap-2.5">
        {channel && (
          <FieldStack label={savedPool === 'aux' ? 'Aux' : 'Ch'} width="count">
            <NumberInput value={number} onChange={(next) => { setAsking(false); setNumber(next) }} />
          </FieldStack>
        )}
        <FieldStack label="Channel" width="grow">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kick In" autoFocus />
        </FieldStack>
      </div>
      <div className="flex gap-2.5">
        <FieldStack label="Desk" width="grow">
          <Select value={consoleId ?? ''} onChange={(e) => { setAsking(false); setConsoleId(toOptionalNumber(e.target.value)) }}>
            {consoleId == null && <option value="">Pick a desk…</option>}
            {consoles.map((option) => (
              <option key={option.id} value={option.id}>
                {deskLabel(option, deskModelOf(models, option))}
              </option>
            ))}
          </Select>
        </FieldStack>
        {hasAux && (
          <FieldStack label="Strip" width="short">
            <Select value={pool} onChange={(e) => { setAsking(false); setPool(e.target.value as StripPool) }}>
              <option value="channel">Channel</option>
              <option value="aux">Aux in</option>
            </Select>
          </FieldStack>
        )}
      </div>
      <FieldStack label="Tape" width="full">
        <ColorSelect eventId={eventId} value={color} onChange={setColor} />
      </FieldStack>
      {/* Two side by side only where they are one idea: a panel and the jack
          on it are one route (tokens.md §7). Everything else stacks. Stageboxes
          first, then each desk's own sockets grouped under it (D9). */}
      <div className="flex gap-2.5">
        <FieldStack label="Into" width="grow">
          <Select
            value={panelValue}
            onChange={(e) => {
              const [kind, id] = e.target.value.split(':')
              setAsking(false)
              setPanel(kind ? { kind: kind as JackPanelKind, id: Number(id) } : undefined)
              setPort(undefined)
            }}
          >
            <option value="">— none —</option>
            {stageboxes.map((sb) => (
              <option key={sb.id} value={`stagebox:${sb.id}`}>{sb.name}</option>
            ))}
            {consoles.map((option) => {
              const name = option.name || 'Console'
              // A panel the model lacks is still listed while this channel is on it
              // (kept after a switch), so the field shows what is patched.
              const kept = (kind: JackPanelKind) => currentRouting.panel?.kind === kind && currentRouting.panel.id === option.id
              const local = option.local_input_count > 0 || kept('console_local')
              const aux = option.aux_socket_count > 0 || kept('console_aux')
              if (!local && !aux) return null
              return (
                <optgroup key={option.id} label={name}>
                  {local && <option value={`console_local:${option.id}`}>{name} local in</option>}
                  {aux && <option value={`console_aux:${option.id}`}>{name} aux in</option>}
                </optgroup>
              )
            })}
          </Select>
        </FieldStack>
        <FieldStack label="Jack" width="short">
          <Select value={port ?? ''} onChange={(e) => { setAsking(false); setPort(toOptionalNumber(e.target.value)) }} disabled={jackCount === 0}>
            <option value="">—</option>
            {Array.from({ length: jackCount }, (_, i) => (
              <option key={i} value={i}>{jackPrefix} {i + 1}</option>
            ))}
          </Select>
        </FieldStack>
      </div>
      {port != null && feeding(port) && <p className="-mt-2 text-xs text-zinc-400">{feeding(port)}</p>}
      <FieldStack label="Source" width="full">
        <Select value={sourceId ?? ''} onChange={(e) => { setAsking(false); setSourceId(toOptionalNumber(e.target.value)) }}>
          <option value="">— none —</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </Select>
      </FieldStack>
      <FieldStack label="Notes" width="full">
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </FieldStack>
      </fieldset>
    </Sheet>
  )
}

/** The shared jack's lines when the number also moves, so the cascade's one answer covers both. */
function SharedNote({ lines }: { lines: string[] }) {
  return (
    <div className="rounded-md border border-amber-500/40 bg-amber-500/[0.06] px-2.5 py-2 text-sm text-zinc-300">
      <strong className="font-semibold text-amber-100">This also changes</strong>
      {lines.map((line) => (
        <p key={line}>
          <span className="font-medium text-amber-300">Changed</span> {line}
        </p>
      ))}
    </div>
  )
}
