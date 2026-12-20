import { useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { applyRouteBatch } from '../../../api/audioPatch'
import { useHandForm } from '../../../hooks/useHandForm'
import { useMatrix, type MatrixSaver } from '../../../hooks/useMatrix'
import { ROUTING_TABLES, mixLabel, type RoutingTable } from '../../../lib/deskRouting'
import { buildRoutingMatrix, routeBatch, routeRows } from '../../../lib/routingMatrix'
import type { AudioPatchResponse, Console, DeskMix, DeskModel, DeskRoute, InputChannel } from '../../../types'
import { Button } from '../../ui/Button'
import { FieldStack, FormActions, GearForm } from '../../ui/GearList'
import { Input } from '../../ui/Input'
import type { PanelAction } from '../../ui/MobilePanel'
import { Select } from '../../ui/Select'
import { ColorSelect } from '../ColorSelect'
import { MatrixGrid } from '../matrix/MatrixGrid'
import { MatrixHand } from '../matrix/MatrixHand'

export interface MixFields {
  name: string
  width: DeskMix['width']
  color?: string
  slot: number
}

export interface MixSave {
  mix: DeskMix
  fields: MixFields
  /** Every source of the mix, when they change with it; the phone's tick sheet sends them. */
  sources?: { kind: 'channel' | 'mix'; id: number }[]
}

/** Routes saved as cable rows (desk-routing-matrix D1): this desk's routes into mixes. */
function useRouteSaver(eventId: number, deskId: number): MatrixSaver {
  const queryClient = useQueryClient()
  return useMemo(
    () => ({
      apply: async (batch) => routeRows(await applyRouteBatch(eventId, deskId, routeBatch(deskId, batch))),
      stored: (saved) =>
        queryClient.setQueryData<AudioPatchResponse>(['audio-patch', eventId], (old) => {
          if (!old) return old
          const kept = old.routes.filter((route) => route.console_id !== deskId || route.dst_kind !== 'mix')
          const routes: DeskRoute[] = saved.map((row) => ({ id: row.id, console_id: deskId, src_kind: row.from_kind as DeskRoute['src_kind'], src_id: row.from_id, src_port: row.from_port, dst_kind: 'mix', dst_id: row.to_id, dst_port: row.to_port }))
          return { ...old, routes: [...kept, ...routes] }
        }),
      // A channel's mixes are read from the routes, so the whole patch is fetched again.
      refresh: () => void queryClient.invalidateQueries({ queryKey: ['audio-patch', eventId] }),
    }),
    [deskId, eventId, queryClient],
  )
}

interface RoutingMatrixProps {
  eventId: number
  desk: Console
  model: DeskModel
  channels: InputChannel[]
  mixes: DeskMix[]
  routes: DeskRoute[]
  table: RoutingTable
  onTable: (table: RoutingTable) => void
  search: string
  readOnly: boolean
  pending?: boolean
  error?: string
  onSaveMix: (save: MixSave) => void
  onDelete: (mix: DeskMix) => void
  /** In a hand: the menu's name and rows, and the way back to the list. */
  title: string
  actions: PanelAction[]
  onBack: () => void
}

/**
 * Desk Routing's tables as the audio Matrix (desk-routing-matrix): the same grid at the
 * desk and the same hand on a phone, with a mix's fields opened from its column head.
 */
export function RoutingMatrix(props: RoutingMatrixProps) {
  const { eventId, desk, model, channels, mixes, routes, table, onTable, search, readOnly, title, actions, onBack } = props
  const { hand, sideways } = useHandForm()
  const matrix = useMemo(() => buildRoutingMatrix({ model, channels, mixes, routes }), [model, channels, mixes, routes])
  const rows = useMemo(() => routeRows(routes), [routes])
  const saver = useRouteSaver(eventId, desk.id)
  const m = useMatrix({
    eventId,
    model: matrix,
    cables: rows,
    readOnly,
    hand,
    saver,
    tableId: matrix.tables.some((candidate) => candidate.id === table) ? table : undefined,
    onTable: (id) => onTable(ROUTING_TABLES.find((candidate) => candidate === id) ?? table),
  })
  const [openId, setOpenId] = useState<number | null>(null)
  const open = openId === null ? undefined : mixes.find((mix) => mix.id === openId)
  const noPick = () => {}

  if (hand) {
    return <MatrixHand m={m} eventId={eventId} title={title} actions={actions} sideways={sideways} itemLabel={() => ''} onPickFor={noPick} onBack={onBack} />
  }
  return (
    <div className="flex min-h-0 grow flex-col">
      {open && !readOnly && (
        <MixForm
          key={open.id}
          eventId={eventId}
          model={model}
          mix={open}
          pending={props.pending}
          onSave={(fields) => {
            props.onSaveMix({ mix: open, fields })
            setOpenId(null)
          }}
          onCancel={() => setOpenId(null)}
          onDelete={() => {
            props.onDelete(open)
            setOpenId(null)
          }}
        />
      )}
      {props.error && <p className="mx-3 mt-2 rounded-md border border-red-800 bg-red-950/50 px-3 py-2 text-xs text-red-300">{props.error}</p>}
      <MatrixGrid
        m={m}
        search={search}
        itemLabel={() => ''}
        onPickFor={noPick}
        onColumn={readOnly ? undefined : (line) => setOpenId(line.ref === openId ? null : line.ref)}
        openColumn={open ? `mix:${open.id}<0` : undefined}
      />
    </div>
  )
}

function MixForm({ eventId, model, mix, pending, onSave, onCancel, onDelete }: { eventId: number; model: DeskModel; mix: DeskMix; pending?: boolean; onSave: (fields: MixFields) => void; onCancel: () => void; onDelete: () => void }) {
  const [draft, setDraft] = useState<MixFields>({ name: mix.name, width: mix.width, color: mix.color, slot: mix.slot })
  return (
    <div className="border-b border-zinc-800 px-3 py-3">
      <GearForm>
        <FieldStack label={mix.kind === 'main' ? 'Main' : 'Slot'} width="count">
          {mix.kind === 'main' ? (
            <span className="flex h-8 items-center font-mono text-xs text-zinc-300">{mix.slot}</span>
          ) : (
            <Input size="sm" type="number" min={1} value={draft.slot} onChange={(event) => setDraft({ ...draft, slot: Number(event.target.value) || draft.slot })} />
          )}
        </FieldStack>
        <FieldStack label="Name" width="grow">
          <Input size="sm" autoFocus value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </FieldStack>
        {mix.kind !== 'main' && mix.kind !== 'dca' && mix.kind !== 'mute' && !(model.engine === 'lv1' && mix.kind === 'subgroup') && (
          <FieldStack label="Width" width="short">
            <Select size="sm" value={draft.width} onChange={(event) => setDraft({ ...draft, width: event.target.value as DeskMix['width'] })}>
              <option value="mono">Mono</option>
              <option value="stereo">Stereo</option>
            </Select>
          </FieldStack>
        )}
        <FieldStack label="Tape" width="short">
          <ColorSelect eventId={eventId} value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
        </FieldStack>
        <FormActions>
          <Button size="sm" className="h-8 px-4 text-xs" disabled={pending} onClick={() => onSave(draft)}>
            Save {mixLabel(mix)}
          </Button>
          <Button size="sm" variant="ghost" className="h-8 px-3 text-xs" onClick={onCancel}>
            Cancel
          </Button>
          {mix.kind !== 'main' && (
            <Button size="sm" variant="ghost" className="h-8 px-3 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300" onClick={onDelete}>
              Delete
            </Button>
          )}
        </FormActions>
      </GearForm>
    </div>
  )
}
