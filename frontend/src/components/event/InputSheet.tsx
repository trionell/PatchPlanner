import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { deleteInputCable, deleteInputChannel, updateInputCable, updateInputChannel } from '../../api/audioPatch'
import { ApiError } from '../../api/client'
import { deskModelOf } from '../../hooks/useDeskModels'
import { channelLane, LIST_CHANGED, moveQuestion, type MoveQuestion } from '../../lib/cascade'
import { deskLabel, isOver, orderChannels, poolCapacity, poolOf, poolUsage, stripLabel, stripWidth } from '../../lib/deskStrips'
import type { SelectedDesk } from '../../lib/patchCapacity'
import { useRowDrag } from '../../hooks/useRowDrag'
import { useRowEditor } from '../../hooks/useRowEditor'
import { isCablelessEdge } from '../../lib/inputGraph'
import { inputPatchStatus, type PatchStatus } from '../../lib/patchCapacity'
import { matchesSearch } from '../../lib/patchSearch'
import { chainSourceNode, inputChainSegments, type ChainCellModel, type SegmentNode } from '../../lib/patchSheet'
import type { InputFlowContext } from '../../lib/inputSignalFlow'
import { busTint, cn } from '../../lib/utils'
import type { Console, DeskMix, DeskModel, DeskRoute, InputCable, InputChannel, InputDevice, InputSource, InventoryItem, StageMulti, Stagebox, StripPool, StripRefusal } from '../../types'
import { channelRoutes, mixLabel } from '../../lib/deskRouting'
import { Button } from '../ui/Button'
import { MicroLabel } from '../ui/Label'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { FieldStack } from '../ui/GearList'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { NumCell, PhantomBar, Pill, RowGrip, SheetBody, SheetCell, SheetHead, SheetHeadCell, SheetRow, SheetTable, TapeBar } from '../ui/SheetTable'
import { BusMultiSelect } from './BusMultiSelect'
import { CascadePrompt } from './CascadePrompt'
import { ChainCell, type HopCable } from './ChainCell'
import { ColorSelect } from './ColorSelect'
import { DesklessNote } from './DesklessNote'
import { RefusalNotice, type SheetRefusal } from './RefusalNotice'
import { PatchStatusRail } from './PatchStatusRail'
import { RowDragLayer } from './RowDragLayer'
import { RowEditor } from './RowEditor'

const COLUMNS = ['Ch', 'Name', 'W', 'Chain', '48 V', 'Routes', 'Notes']

interface ChannelDraft {
  channel_number: number
  channel_name: string
  width: InputChannel['width']
  color?: string
  /** The channel's mains, groups, DCAs and mute groups on its desk (Slice 48). */
  mix_ids: number[]
  notes: string
  /**
   * Carried in the draft, not written by the Desk select's own mutation
   * (Slice 24 FR-004). Two reasons: a PATCH here replaces the row's whole
   * state, so leaving it out wrote NULL and detached the channel from its
   * desk; and a picker that saved on change while every other field waited
   * for Save is what made the two fight each other.
   */
  console_id?: number
  strip_pool: StripPool
}

interface InputSheetProps {
  eventId: number
  channels: InputChannel[]
  /** Every desk's channels: a row moved to another desk makes room there (Slice 50). */
  allChannels?: InputChannel[]
  sources: InputSource[]
  devices: InputDevice[]
  stageboxes: Stagebox[]
  stageMultis: StageMulti[]
  cables: InputCable[]
  /** Every desk's mixes and routes; the sheet reads the listed desk's (Slice 48). */
  mixes: DeskMix[]
  routes: DeskRoute[]
  /** Opens Desk Routing on a table — the editor's hand-off for monitor and FX sends. */
  onEditRouting?: () => void
  consoles: Console[]
  cableItems: InventoryItem[]
  itemLabelById: Map<number, string>
  search?: string
  /** Switches the tab to Flow with this node selected. */
  onEditInFlow?: (node: SegmentNode) => void
  onOpenRig?: () => void
  readOnly?: boolean
  /** The desk this list is (Slice 47, B6); absent on the No desk list and on an event with no desk. */
  desk?: SelectedDesk
  models: DeskModel[]
  /** Rows on no desk across the event, for the strip's amber count. */
  desklessCount?: number
  onSelectDeskless?: () => void
  /** Shows another desk's list — the moved-row line's action (B7). */
  onShowDesk?: (deskId: number) => void
  /** + Aux, in the aux heading. Absent for restricted roles. */
  onAddAux?: () => void
  /** What + Channel / + Aux was refused with, inline above the rows. */
  addRefusal?: SheetRefusal
  /** Bumped by every add: the next action clears the moved-row line (B7). */
  actionCount?: number
}

const samePlace = (channel: InputChannel, draft: ChannelDraft) =>
  draft.channel_number === channel.channel_number && draft.strip_pool === poolOf(channel) && draft.console_id === channel.console_id

/** Another row's save can renumber this one while it is open. */
const rebaseChannel = (draft: ChannelDraft, base: InputChannel, live: InputChannel): ChannelDraft =>
  samePlace(base, draft) ? { ...draft, channel_number: live.channel_number, strip_pool: poolOf(live), console_id: live.console_id } : draft

/**
 * The input patch sheet — the view an audio tab lands on (Slice 23 US2).
 * One line per channel carrying its whole signal path, one row editor at a
 * time, and a status rail that answers whether the plan holds.
 *
 * Routing is not editable here beyond a hop's cable pick: the row editor holds
 * console-strip fields only and links to Flow, which is the one place cabling
 * is decided.
 */
export function InputSheet({
  eventId,
  channels,
  allChannels = channels,
  sources,
  devices,
  stageboxes,
  stageMultis,
  cables,
  mixes,
  routes,
  onEditRouting,
  consoles,
  cableItems,
  itemLabelById,
  search = '',
  onEditInFlow,
  onOpenRig,
  readOnly = false,
  desk,
  models,
  desklessCount = 0,
  onSelectDeskless,
  onShowDesk,
  onAddAux,
  addRefusal,
  actionCount = 0,
}: InputSheetProps) {
  const queryClient = useQueryClient()
  const [gapsOnly, setGapsOnly] = useState(false)
  /* The channel, never a boolean — the sheet is a list of near-identical numbered
     rows, which is exactly the case a boolean gets wrong. */
  const [pendingChannel, setPendingChannel] = useState<InputChannel | null>(null)
  /* A save the server refused, held beside the reopened editor with its fix. */
  const [rowRefusal, setRowRefusal] = useState<{ id: number; message: string; fix?: StripRefusal['fix']; stale?: boolean } | null>(null)
  /* B7: one line where a row that left this list went; the next action clears it. */
  const [moved, setMoved] = useState<{ text: string; deskId: number; deskName: string } | null>(null)
  const [seenActions, setSeenActions] = useState(actionCount)
  if (seenActions !== actionCount) {
    setSeenActions(actionCount)
    setMoved(null)
  }
  const deskless = !desk
  const modelOf = (target: Pick<Console, 'desk_model' | 'bus_mode'>) => deskModelOf(models, target)

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['audio-patch', eventId] })
    await queryClient.invalidateQueries({ queryKey: ['rental-summary', eventId] })
  }
  /** A refused drop: the numbers it was planned from are old. */
  const refreshRefused = async (error: Error) => {
    if (error instanceof ApiError && error.status === 409) await invalidate()
    throw error
  }
  const updateChannel = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Parameters<typeof updateInputChannel>[2] }) => updateInputChannel(eventId, id, data),
    onSuccess: async (saved) => {
      if (desk && saved.console_id !== desk.console.id) {
        const target = consoles.find((candidate) => candidate.id === saved.console_id)
        if (target) {
          const name = deskLabel(target, modelOf(target))
          setMoved({ text: `${saved.channel_name || 'The channel'} is now on ${name}, as ${stripLabel(modelOf(target), saved)}.`, deskId: target.id, deskName: target.name || 'that desk' })
        }
      }
      await invalidate()
    },
  })
  const removeChannel = useMutation({ mutationFn: (id: number) => deleteInputChannel(eventId, id), onSuccess: invalidate })
  const setCableItem = useMutation({
    mutationFn: ({ id, cableItemId }: { id: number; cableItemId?: number }) => updateInputCable(eventId, id, cableItemId),
    onSuccess: invalidate,
  })
  const removeCable = useMutation({ mutationFn: (id: number) => deleteInputCable(eventId, id), onSuccess: invalidate })

  const ordered = useMemo(() => orderChannels(channels), [channels])
  const context: InputFlowContext = { sources, channels, devices, stageboxes, stageMultis, cables, itemLabelById, consoles }

  /** One chain model per channel, plus what the row needs derived from it. */
  const rows = useMemo(
    () =>
      ordered.map((channel) => {
        const chain = inputChainSegments(channel, context)
        return { channel, chain, phantom: phantomFor(chain, sources) }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ordered, sources, devices, stageboxes, stageMultis, cables, consoles, itemLabelById],
  )

  const laneOn = (target: Console, pool: StripPool) =>
    channelLane(modelOf(target), allChannels.filter((channel) => channel.console_id === target.id), modelOf(target).aux_in > 0 ? pool : 'channel')

  /** What saving this draft has to ask: the rows in the way of a changed number, strip or desk (Slice 50). */
  const questionFor = (channel: InputChannel, draft: ChannelDraft): MoveQuestion | null => {
    const target = consoles.find((candidate) => candidate.id === draft.console_id)
    if (!target || samePlace(channel, draft)) return null
    const w = stripWidth(modelOf(target), { width: draft.width, mixer_behavior: channel.mixer_behavior })
    return moveQuestion(laneOn(target, draft.strip_pool), { id: channel.id, name: draft.channel_name || 'this channel', w }, draft.channel_number)
  }
  const payloadOf = (channel: InputChannel, draft: ChannelDraft) => ({
    channel_number: draft.channel_number,
    channel_name: draft.channel_name,
    width: draft.width,
    color: draft.color,
    // A desk change drops the old desk's routes on the server; the ids would be refused.
    mix_ids: draft.console_id === channel.console_id ? draft.mix_ids : undefined,
    notes: draft.notes,
    console_id: draft.console_id,
    strip_pool: draft.strip_pool,
    mixer_behavior: channel.mixer_behavior,
    moves: questionFor(channel, draft)?.moves,
  })

  const editor = useRowEditor<InputChannel, ChannelDraft>({
    rows: ordered,
    idOf: (channel) => channel.id,
    draftOf: draftOfChannel,
    canSave: (channel, draft) => questionFor(channel, draft) == null,
    rebase: rebaseChannel,
    persist: (channel, draft) => {
      setRowRefusal(null)
      // On the promise and not in `mutate`'s options, which a save that follows replaces.
      updateChannel.mutateAsync({ id: channel.id, data: payloadOf(channel, draft) }).catch(async (error: Error) => {
        // A refused save reopens the row with what was typed, the refusal and its fix
        // beside it — the editor closed optimistically, and the planner's work must not.
        // A 409 means the list is not what the plan was made from: read it, then ask again.
        const body = error instanceof ApiError && error.status === 409 ? (error.body as StripRefusal) : undefined
        if (body) await invalidate()
        editor.reopen(channel, draft, body != null)
        const typed = !samePlace(channel, draft) || draft.width !== channel.width
        setRowRefusal({ id: channel.id, stale: body?.stale || !typed, message: body && !typed ? LIST_CHANGED : error.message, fix: typed ? body?.fix : undefined })
      })
    },
  })
  const fixOf = (fix: StripRefusal['fix'], draft: ChannelDraft): SheetRefusal['fix'] => {
    if (!fix) return undefined
    const target = consoles.find((candidate) => candidate.id === draft.console_id)
    return {
      label: `Use ${fixLabel(fix, draft, target && modelOf(target))}`,
      apply: () => {
        setRowRefusal(null)
        setPlace({ channel_number: fix.number, strip_pool: fix.pool })
      },
    }
  }

  /* A row with no desk cannot be saved without one (decided in review). */
  const saveRow = () => {
    if (editor.draft && editor.draft.console_id == null && editor.openId != null) {
      setRowRefusal({ id: editor.openId, message: 'Pick the desk this channel is on.' })
      return
    }
    editor.save()
  }
  const openChannel = editor.openId == null ? undefined : ordered.find((channel) => channel.id === editor.openId)
  const question = editor.held && openChannel && editor.draft ? questionFor(openChannel, editor.draft) : null
  const acceptMoves = () => {
    setRowRefusal(null)
    editor.proceed()
  }
  /** A change to where the row sits withdraws the question about where it sat. */
  const setPlace = (patch: Partial<ChannelDraft>) => {
    editor.release()
    editor.setDraft({ ...editor.draft!, ...patch })
  }

  const { containerRef, drag, start } = useRowDrag({
    laneOf: (id) => {
      const channel = channels.find((candidate) => candidate.id === id)
      return desk && channel && !updateChannel.isPending ? laneOn(desk.console, poolOf(channel)) : undefined
    },
    onDrop: (id, { to, plan }) => {
      const channel = channels.find((candidate) => candidate.id === id)
      if (!channel) return
      const draft = { ...draftOfChannel(channel), channel_number: to }
      setMoved(null)
      setRowRefusal(null)
      if (plan.over) return editor.reopen(channel, draft, true)
      return updateChannel.mutateAsync({ id, data: payloadOf(channel, draft) }).catch(refreshRefused)
    },
  })
  const dragged = drag && channels.find((channel) => channel.id === drag.id)
  /** Every number is in view and nothing is being edited, so a drop means what it shows. */
  const canDrag = !readOnly && !!desk && editor.openId == null && !gapsOnly && !search.trim()

  const openRow = (channel: InputChannel) => {
    setMoved(null)
    setRowRefusal(null)
    editor.openRow(channel)
  }

  const status: PatchStatus = inputPatchStatus({
    channels,
    desk,
    deskless: desklessCount,
    gaps: rows.filter((row) => row.chain.hasGap).map((row) => row.channel),
    consoles,
    stageboxes,
    stageMultis,
    cables,
    devices,
  })

  const chainText = (chain: ChainCellModel) => chain.lines.flatMap((line) => line.segments.map((segment) => segment.label)).join(' ')
  const visible = rows.filter(
    (row) =>
      (!gapsOnly || row.chain.hasGap) &&
      matchesSearch(search, row.channel.channel_number, row.channel.channel_name, row.channel.notes, chainText(row.chain)),
  )

  const hopCable = (cableId: number): HopCable | undefined => {
    const cable = cables.find((candidate) => candidate.id === cableId)
    if (!cable) return undefined
    return { id: cable.id, cableItemId: cable.cable_item_id, cableless: isCablelessEdge(cable.from_kind, cable.to_kind) }
  }

  return (
    <>
      {addRefusal && (
        <div className="mx-3 mt-3">
          <RefusalNotice refusal={addRefusal} />
        </div>
      )}
      {moved && (
        <p className="mx-3 mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
          {moved.text}
          {onShowDesk && (
            <Button size="xs" variant="outline" onClick={() => { setMoved(null); onShowDesk(moved.deskId) }}>
              Show {moved.deskName}
            </Button>
          )}
        </p>
      )}
      {deskless && (
        <div className="mx-3 mt-3">
          <DesklessNote eventId={eventId} kind="channels" ids={channels.map((channel) => channel.id)} consoles={consoles} readOnly={readOnly} onOpenRig={onOpenRig} onPlaced={invalidate} />
        </div>
      )}
      <div ref={containerRef} className={cn('relative overflow-x-auto', drag && 'cursor-grabbing select-none [&_tbody]:pointer-events-none')}>
        <SheetTable>
          <SheetHead>
            <tr>{COLUMNS.map((column) => <SheetHeadCell key={column}>{column}</SheetHeadCell>)}</tr>
          </SheetHead>
          <SheetBody>
            {sectionsOf(visible, channels, desk).map((section) => (
              <Fragment key={section.pool}>
                {section.heading && (
                  <SheetRow className="hover:bg-transparent">
                    <SheetCell colSpan={COLUMNS.length} className="pt-3">
                      <div className="flex items-center gap-2">
                        <MicroLabel>{section.heading}</MicroLabel>
                        <span className="font-mono text-[10px] tabular-nums text-zinc-500">{section.fill}</span>
                        {section.pool === 'aux' && onAddAux && (
                          <Button size="xs" variant="outline" className="ml-auto" onClick={() => { setMoved(null); onAddAux() }}>
                            + Aux
                          </Button>
                        )}
                      </div>
                      {section.pool === 'aux' && section.rows.length === 0 && <p className="pt-1 text-xs text-zinc-500">No aux inputs used.</p>}
                    </SheetCell>
                  </SheetRow>
                )}
            {section.rows.map(({ channel, chain, phantom }, index) => (
              <Fragment key={channel.id}>
                <SheetRow
                  data-row={channel.id}
                  striped={index % 2 === 1}
                  open={editor.openId === channel.id}
                  lifted={drag?.id === channel.id}
                  className={readOnly ? undefined : 'cursor-pointer'}
                  onClick={readOnly ? undefined : () => openRow(channel)}
                >
                  <NumberCell
                    channel={channel}
                    desk={desk}
                    preview={drag?.target ? (drag.id === channel.id ? drag.target.to : drag.target.plan.moves.get(channel.id)) : undefined}
                    grip={readOnly || !desk ? undefined : <RowGrip hidden={!canDrag} lifted={drag?.id === channel.id} onPointerDown={canDrag ? (event) => start(channel.id, event) : undefined} />}
                  />
                  <SheetCell className="whitespace-nowrap text-zinc-100">
                    <TapeBar color={channel.color} />
                    {channel.channel_name || <span className="text-zinc-500">unnamed</span>}
                  </SheetCell>
                  <NumCell>{channel.width === 'stereo' ? 'S' : 'M'}</NumCell>
                  <SheetCell data-drop-label onClick={(event) => event.stopPropagation()}>
                    <ChainCell
                      model={chain}
                      cableItems={cableItems}
                      hopCable={hopCable}
                      onChangeCableItem={(id, cableItemId) => setCableItem.mutate({ id, cableItemId })}
                      onUnpatch={(id) => removeCable.mutate(id)}
                      onEditInFlow={onEditInFlow}
                      readOnly={readOnly}
                    />
                  </SheetCell>
                  <SheetCell>{phantom && <PhantomBar />}</SheetCell>
                  <SheetCell>
                    <RoutesCell channel={channel} mixes={mixes} routes={routes} />
                  </SheetCell>
                  <SheetCell className="max-w-48 truncate text-zinc-500">{channel.notes}</SheetCell>
                </SheetRow>

                {editor.openId === channel.id && editor.draft && (
                  <SheetRow className="border-b-0 hover:bg-transparent">
                    <SheetCell colSpan={COLUMNS.length} className="bg-amber-500/[0.04] pt-0">
                      <RowEditor
                        saveLabel="Save channel"
                        onSave={saveRow}
                        asking={question != null}
                        notice={
                          <>
                            {rowRefusal?.id === channel.id && (rowRefusal.stale || !question) && <RefusalNotice refusal={{ message: rowRefusal.message, fix: fixOf(rowRefusal.fix, editor.draft) }} />}
                            {question && <CascadePrompt question={question} onAccept={acceptMoves} onBack={editor.release} />}
                            <EditorRouteNotes
                              channel={channel}
                              draftDesk={editor.draft.console_id}
                              mixes={mixes}
                              routes={routes}
                              consoles={consoles}
                              onEditRouting={onEditRouting}
                            />
                          </>
                        }
                        onCancel={editor.close}
                        onDelete={() => setPendingChannel(channel)}
                        handoff={
                          onEditInFlow && chainSourceNode(chain)
                            ? { label: 'Source', text: 'Edit in Flow', onSelect: () => onEditInFlow(chainSourceNode(chain)!) }
                            : undefined
                        }
                        onKeyDown={editor.onKeyDown}
                      >
                        <FieldStack label="Ch" width="count">
                          <Input
                            size="sm"
                            type="number"
                            value={editor.draft.channel_number}
                            onChange={(event) => setPlace({ channel_number: Number(event.target.value) || editor.draft!.channel_number })}
                          />
                        </FieldStack>
                        <FieldStack label="Name" width="grow">
                          <Input
                            size="sm"
                            autoFocus
                            value={editor.draft.channel_name}
                            onChange={(event) => editor.setDraft({ ...editor.draft!, channel_name: event.target.value })}
                          />
                        </FieldStack>
                        <FieldStack label="Width" width="short">
                          <Select
                            size="sm"
                            value={editor.draft.width}
                            onChange={(event) => setPlace({ width: event.target.value as InputChannel['width'] })}
                          >
                            <option value="mono">Mono</option>
                            <option value="stereo">Stereo</option>
                          </Select>
                        </FieldStack>
                        <FieldStack label="Tape" width="short">
                          <ColorSelect eventId={eventId} value={editor.draft.color} onChange={(color) => editor.setDraft({ ...editor.draft!, color })} />
                        </FieldStack>
                        {editor.draft.console_id === channel.console_id && channel.console_id != null && (
                          <ChannelMixFields
                            mixes={mixes.filter((mix) => mix.console_id === channel.console_id)}
                            selected={editor.draft.mix_ids}
                            onChange={(ids) => editor.setDraft({ ...editor.draft!, mix_ids: ids })}
                          />
                        )}
                        {(consoles.length > 1 || editor.draft.console_id == null) && (
                          /* Required, with no "No desk" option: a save cannot take a channel off its desk. */
                          <FieldStack label="Desk" width="default">
                            <Select
                              size="sm"
                              value={editor.draft.console_id ?? ''}
                              onChange={(event) => {
                                const target = consoles.find((candidate) => candidate.id === Number(event.target.value))
                                setPlace({
                                  console_id: target?.id,
                                  strip_pool: target && modelOf(target).aux_in > 0 ? editor.draft!.strip_pool : 'channel',
                                })
                              }}
                            >
                              {editor.draft.console_id == null && <option value="">Pick a desk…</option>}
                              {consoles.map((option) => (
                                <option key={option.id} value={option.id}>
                                  {deskLabel(option, modelOf(option))}
                                </option>
                              ))}
                            </Select>
                          </FieldStack>
                        )}
                        {(() => {
                          const target = consoles.find((candidate) => candidate.id === editor.draft!.console_id)
                          if (!target || modelOf(target).aux_in === 0) return null
                          return (
                            <FieldStack label="Strip" width="short">
                              <Select
                                size="sm"
                                value={editor.draft.strip_pool}
                                onChange={(event) => setPlace({ strip_pool: event.target.value as StripPool })}
                              >
                                <option value="channel">Channel</option>
                                <option value="aux">Aux in</option>
                              </Select>
                            </FieldStack>
                          )
                        })()}
                        <FieldStack label="Notes" width="grow">
                          <Input size="sm" value={editor.draft.notes} onChange={(event) => editor.setDraft({ ...editor.draft!, notes: event.target.value })} />
                        </FieldStack>
                      </RowEditor>
                    </SheetCell>
                  </SheetRow>
                )}
              </Fragment>
            ))}
              </Fragment>
            ))}
          </SheetBody>
        </SheetTable>
        {canDrag && <div className="h-3.5" />}
        <RowDragLayer
          drag={drag}
          name={dragged?.channel_name || 'this channel'}
          label={desk && dragged && drag?.target ? stripLabel(desk.model, { ...dragged, channel_number: drag.target.to }) : ''}
        />
        {visible.length === 0 && (
          <p className="px-3 py-3 text-xs text-zinc-500">
            {channels.length === 0 ? 'No input channels yet.' : gapsOnly ? 'No gaps — every channel has a source.' : `Nothing matches “${search}”.`}
          </p>
        )}
      </div>

      <PatchStatusRail
        onShowDeskless={desklessCount > 0 && !deskless ? onSelectDeskless : undefined}
        status={status}
        noun="channel"
        onShowGaps={status.gaps.length > 0 || gapsOnly ? () => setGapsOnly((only) => !only) : undefined}
        gapsOnly={gapsOnly}
        onOpenRig={onOpenRig}
      />

      {((rowRefusal ? null : updateChannel.error) ?? removeChannel.error ?? setCableItem.error ?? removeCable.error) && (
        <p className="px-3 pb-2 text-xs text-red-400">
          {((rowRefusal ? null : updateChannel.error) ?? removeChannel.error ?? setCableItem.error ?? removeCable.error)?.message}
        </p>
      )}

      {/* Last sibling. The row editor that raises this sits in a `<tr>`, inside the
          table's own stacking; a dialog rendered there would be under the sheet. */}
      <ConfirmDialog
        open={pendingChannel != null}
        title="Delete channel"
        onCancel={() => setPendingChannel(null)}
        onConfirm={() => {
          if (pendingChannel) removeChannel.mutate(pendingChannel.id)
          setPendingChannel(null)
        }}
      >
        {pendingChannel && (
          <>
            Channel{' '}
            <span className="text-zinc-200">
              {pendingChannel.channel_number}
              {pendingChannel.channel_name ? ` ${pendingChannel.channel_name}` : ''}
            </span>{' '}
            is removed from the patch. Any cable landing on it is removed with it.
          </>
        )}
      </ConfirmDialog>

    </>
  )
}

const draftOfChannel = (channel: InputChannel): ChannelDraft => ({
  channel_number: channel.channel_number,
  channel_name: channel.channel_name ?? '',
  width: channel.width,
  color: channel.color,
  mix_ids: channel.mix_ids ?? [],
  notes: channel.notes ?? '',
  console_id: channel.console_id,
  strip_pool: poolOf(channel),
})

/** The number cell: the model's label, grey on No desk, red with "over" past the pool (B2). */
function NumberCell({ channel, desk, preview, grip }: { channel: InputChannel; desk?: SelectedDesk; preview?: number; grip?: ReactNode }) {
  if (desk && preview != null) {
    return (
      <NumCell className="whitespace-nowrap text-amber-300">
        {grip}→ {stripLabel(desk.model, { ...channel, channel_number: preview })}
      </NumCell>
    )
  }
  if (!desk) return <NumCell className="text-zinc-500">{channel.channel_number}</NumCell>
  const label = stripLabel(desk.model, channel)
  if (isOver(desk.model, desk.console, channel)) {
    return (
      <NumCell className="whitespace-nowrap text-red-400">
        {grip}
        {label} <span className="font-mono text-[10px]">over</span>
      </NumCell>
    )
  }
  return (
    <NumCell className="whitespace-nowrap">
      {grip}
      {label}
    </NumCell>
  )
}

interface SheetSection<Row> {
  pool: StripPool
  heading?: ReactNode
  fill?: string
  rows: Row[]
}

/** "5–6" for a stereo pair on X32 · M32, "Aux 3" on aux: the strip the fix puts the row on. */
function fixLabel(fix: { number: number; pool: StripPool }, draft: { width: InputChannel['width'] }, model?: DeskModel) {
  const pair = draft.width === 'stereo' && model?.engine === 'x32'
  const number = pair ? `${fix.number}–${fix.number + 1}` : `${fix.number}`
  return fix.pool === 'aux' ? `Aux ${number}` : number
}

/** X32 · M32 lists Channels then Aux in, each with its own count; every other desk is one run. */
function sectionsOf<Row extends { channel: InputChannel }>(rows: Row[], channels: InputChannel[], desk?: SelectedDesk): SheetSection<Row>[] {
  // The counts are the desk's, not the search's: a filter narrows the rows, never the fill.
  if (!desk || desk.model.aux_in === 0) return [{ pool: 'channel', rows }]
  const fill = (pool: StripPool) => `${poolUsage(desk.model, channels.filter((c) => poolOf(c) === pool), pool)}/${poolCapacity(desk.model, desk.console, pool)}`
  return [
    { pool: 'channel', heading: 'Channels', fill: fill('channel'), rows: rows.filter((row) => poolOf(row.channel) === 'channel') },
    { pool: 'aux', heading: 'Aux in', fill: fill('aux'), rows: rows.filter((row) => poolOf(row.channel) === 'aux') },
  ]
}

/** Whether any Source feeding this channel has phantom power switched on. */
function phantomFor(chain: ChainCellModel, sources: InputSource[]): boolean {
  const ids = chain.lines.flatMap((line) =>
    line.segments.filter((segment) => segment.node?.kind === 'source').map((segment) => segment.node!.id),
  )
  return sources.some((source) => ids.includes(source.id) && source.phantom_power)
}

/** The Routes cell: mains and groups, DCAs in brackets, then a count of the rest (Slice 48 §08). */
function RoutesCell({ channel, mixes, routes }: { channel: InputChannel; mixes: DeskMix[]; routes: DeskRoute[] }) {
  if (channel.console_id == null) return <span className="text-zinc-600">—</span>
  const { chips, rest } = channelRoutes(channel, mixes, routes)
  return (
    <div className="flex flex-wrap items-center gap-1">
      {chips.map((mix) => (
        <Pill key={mix.id} style={busTint(mix.color)}>
          {mix.kind === 'dca' ? `(${mixLabel(mix)})` : mixLabel(mix)}
        </Pill>
      ))}
      {rest && <span className="font-mono text-[10px] text-zinc-500">{rest}</span>}
    </div>
  )
}

/** The kinds a channel's row edits on its own desk: Routes to, DCAs, Mute groups. */
function ChannelMixFields({ mixes, selected, onChange }: { mixes: DeskMix[]; selected: number[]; onChange: (ids: number[]) => void }) {
  const field = (label: string, kinds: DeskMix['kind'][]) => {
    const options = mixes.filter((mix) => kinds.includes(mix.kind)).map((mix) => ({ id: mix.id, name: mixLabel(mix), color: mix.color }))
    const ids = new Set(options.map((option) => option.id))
    if (options.length === 0) return null
    return (
      <FieldStack label={label} width="default">
        <BusMultiSelect
          selected={selected.filter((id) => ids.has(id))}
          options={options}
          onChange={(next) => onChange([...selected.filter((id) => !ids.has(id)), ...next])}
        />
      </FieldStack>
    )
  }
  return (
    <>
      {field('Routes to', ['main', 'subgroup'])}
      {field('DCAs', ['dca'])}
      {field('Mute groups', ['mute'])}
    </>
  )
}

/**
 * What the editor says about routes it does not edit: monitor and FX sends, with a
 * hand-off to Desk Routing, and — before a desk change — what the move leaves behind.
 */
function EditorRouteNotes({
  channel,
  draftDesk,
  mixes,
  routes,
  consoles,
  onEditRouting,
}: {
  channel: InputChannel
  draftDesk?: number
  mixes: DeskMix[]
  routes: DeskRoute[]
  consoles: Console[]
  onEditRouting?: () => void
}) {
  const feeds = routes.filter((route) => route.src_kind === 'channel' && route.src_id === channel.id)
  const byId = new Map(mixes.map((mix) => [mix.id, mix]))
  const sends = feeds.filter((route) => route.dst_kind === 'mix' && ['monitor', 'fx', 'matrix'].includes(byId.get(route.dst_id)?.kind ?? ''))
  const leaving = channel.console_id != null && draftDesk !== channel.console_id
  if (!leaving && sends.length === 0) return null
  const from = consoles.find((desk) => desk.id === channel.console_id)
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
      {leaving ? (
        <span className="text-amber-300">
          {channel.channel_name || 'This channel'} leaves {feeds.length} {feeds.length === 1 ? 'route' : 'routes'} on {from?.name || 'its desk'}.
        </span>
      ) : (
        <>
          <span>
            In {sends.length} monitor, FX or matrix {sends.length === 1 ? 'mix' : 'mixes'} — those are edited as columns.
          </span>
          {onEditRouting && (
            <Button size="xs" variant="outline" onClick={onEditRouting}>
              Edit in Desk Routing →
            </Button>
          )}
        </>
      )}
    </div>
  )
}
