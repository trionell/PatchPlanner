import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { createStagebox, deleteStagebox, updateStagebox, type StageboxPatch } from '../../api/audioPatch'
import { useCopyNames } from '../../hooks/useCopyNames'
import { useReferenceData } from '../../hooks/useReferenceData'
import { canonicalProfile, profileCounts, profileDifferences, synthesizeProfile } from '../../lib/jacks'
import { usedPorts } from '../../lib/patchCapacity'
import { isStrandingRefusal, strandedCables, type StrandedCable } from '../../lib/stranded'
import { itemLabel, parseInOut } from '../../lib/utils'
import type { ConnectorProfile, InputCable, InventoryItem, JackRun, OutputCable, OwnedItem, Stagebox } from '../../types'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { DrawerSection, FieldStack, FormActions, GearCard, GearForm, GearSpecs, GearTop, Spec } from '../ui/GearList'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Pill } from '../ui/SheetTable'
import { ConnectorProfileEditor } from './ConnectorProfileEditor'
import { duplicateStagebox } from './rigCopy'

const CONNECTION_TYPES = ['analog', 'aes', 'dante', 'madi', 'ethersound', 'avb']

interface StageboxSectionProps {
  eventId: number
  stageboxes: Stagebox[]
  audioItems: InventoryItem[]
  /** Owned gear a box may be placed from: a Stagebox profile, or none. */
  ownedItems?: OwnedItem[]
  /** Each graph's cables, so `used` answers "is this box big enough?" per side (D8). */
  inputCables: InputCable[]
  outputCables: OutputCable[]
  readOnly?: boolean
}

/**
 * Stageboxes in the Rig drawer. Half of what `StageboxMultiManager` used to do —
 * that component's whole purpose was to put stageboxes and stage multis in two
 * columns, which is what left six live controls per row about 340 px to share
 * inside the drawer (Slice 24 US3, research.md R13).
 *
 * A box is one summary line until Edit is pressed. `used` is derived from the
 * patch across both graphs, never typed.
 */
/** A box's profile, or the one its counts imply. */
function boxProfile(box: Stagebox): ConnectorProfile {
  return box.profile ?? synthesizeProfile('stagebox', { in: box.input_count, out: box.output_count })
}

/** "4 XLR + 2 TRS st": one side of a box on the card's spec line. */
function sideSpec(runs: JackRun[]): string {
  return runs.map((run) => `${run.count} ${run.connector.toUpperCase().replace('_', ' ')}${run.width === 'stereo' ? ' st' : ''}`).join(' + ') || '—'
}

/** The counts a box stores, from a profile: send N is port N, so a side's count is its ports. */
function boxCounts(profile: ConnectorProfile) {
  const counts = profileCounts(profile)
  return { input_count: counts.input_port_count, output_count: counts.output_port_count }
}

export function StageboxSection({ eventId, stageboxes, audioItems, ownedItems = [], inputCables, outputCables, readOnly = false }: StageboxSectionProps) {
  const { options } = useReferenceData(eventId)
  const connectors = [...options('preamp_connectors'), ...options('speaker_cable_types')]
    .filter((option, index, all) => all.findIndex((other) => other.value === option.value) === index)
    .map((option) => ({ value: option.value, label: option.label }))
  const [jackDraft, setJackDraft] = useState<ConnectorProfile | null>(null)
  const [stranding, setStranding] = useState<{ box: Stagebox; data: StageboxPatch; cables: StrandedCable[] } | null>(null)
  const [resetting, setResetting] = useState<{ box: Stagebox; profile: ConnectorProfile } | null>(null)
  const cables = [...inputCables, ...outputCables]
  const queryClient = useQueryClient()
  const [editingId, setEditingId] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  /* The box, never a boolean — the count in the sentence is this box's, and it is
     recomputed from `cables` at render so an open confirm cannot state a stale one. */
  const [pendingBox, setPendingBox] = useState<Stagebox | null>(null)
  const [draft, setDraft] = useState({ name: '', inventory_item_id: '', owned_item_id: '', input_count: '', output_count: '', connection_type: 'analog' })
  /** The new box's jacks as edited in the add form; unset means the picked item's, or the counts its description gives. */
  const [newJacks, setNewJacks] = useState<ConnectorProfile | undefined>(undefined)

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ['audio-patch', eventId] })
    await queryClient.invalidateQueries({ queryKey: ['rental-summary', eventId] })
  }
  const create = useMutation({
    mutationFn: (data: Omit<Stagebox, 'id'>) => createStagebox(eventId, data),
    onSuccess: async () => {
      setAdding(false)
      setDraft({ name: '', inventory_item_id: '', owned_item_id: '', input_count: '', output_count: '', connection_type: 'analog' })
      setNewJacks(undefined)
      await invalidate()
    },
  })
  // Its own mutation: `create` closes and clears the add form, which a copy must not touch.
  const copy = useMutation({ mutationFn: (data: Omit<Stagebox, 'id'>) => createStagebox(eventId, data), onSuccess: invalidate })
  const copyName = useCopyNames(stageboxes.map((box) => box.name))
  const duplicate = (box: Stagebox) => {
    const { name, ahead } = copyName(box.name)
    copy.mutate(duplicateStagebox(box, name, stageboxes.length + ahead))
  }
  const update = useMutation({
    mutationFn: ({ id, data, confirm }: { id: number; data: StageboxPatch; confirm?: boolean }) => updateStagebox(eventId, id, data, confirm),
    onSuccess: invalidate,
  })

  /**
   * A change that may move jacks: a profile edit, a Reset, a new item. A
   * refusal listing stranded cables opens the confirm instead of an error.
   */
  const saveJacks = (box: Stagebox, data: StageboxPatch, confirm = false) =>
    update
      .mutateAsync({ id: box.id, data, confirm })
      .then(() => setJackDraft(null))
      .catch((error: unknown) => {
        const cables = strandedCables(error)
        if (cables) setStranding({ box, data, cables })
      })
  const remove = useMutation({
    mutationFn: (id: number) => deleteStagebox(eventId, id),
    onSuccess: async () => {
      setEditingId(null)
      await invalidate()
    },
  })

  // A Stagebox profile says so. An item without one is offered when it looks
  // like a stagebox — an "N/M" in the description, or the word.
  const boxItems = audioItems.filter((item) =>
    item.profile
      ? item.profile.kind === 'stagebox'
      : parseInOut(item.description ?? '') !== null || (item.description ?? '').toLowerCase().includes('stagebox'),
  )
  const boxOwned = ownedItems.filter((item) => (item.profile ? item.profile.kind === 'stagebox' : item.category_type === 'audio'))
  const sourceOf = (box: Stagebox) =>
    box.inventory_item_id ? audioItems.find((item) => item.id === box.inventory_item_id) : box.owned_item_id ? ownedItems.find((item) => item.id === box.owned_item_id) : undefined
  const pickedProfile = draft.inventory_item_id
    ? boxItems.find((item) => String(item.id) === draft.inventory_item_id)?.profile
    : draft.owned_item_id
      ? boxOwned.find((item) => String(item.id) === draft.owned_item_id)?.profile
      : undefined
  // The add form shows the whole editor at once, so a box is placed with its
  // jacks rather than given them on a second visit.
  const addProfile = newJacks ?? pickedProfile ?? synthesizeProfile('stagebox', { in: Number(draft.input_count) || 0, out: Number(draft.output_count) || 0 })

  const nextPosition = (index: number) => ({
    position_x: 420 + (index % 3) * 220,
    position_y: 60 + Math.floor(index / 3) * 160,
    input_position_x: 420 + (index % 3) * 220,
    input_position_y: 60 + Math.floor(index / 3) * 160,
  })

  return (
    <>
    <DrawerSection
      label="Stageboxes"
      count={stageboxes.length}
      action={
        !readOnly && (
          <Button size="xs" variant="outline" onClick={() => setAdding((open) => !open)}>
            <Plus className="mr-1 h-3.5 w-3.5" />Stagebox
          </Button>
        )
      }
    >
      {stageboxes.length === 0 && <p className="text-xs text-zinc-500">No stagebox declared.</p>}

      {stageboxes.map((box) => {
        const editing = editingId === box.id && !readOnly
        // Each side against its own count: the input graph draws Inputs jacks, the output graph Outputs.
        const usedIn = usedPorts('stagebox', box.id, inputCables)
        const usedOut = usedPorts('stagebox', box.id, outputCables)
        const over = (box.input_count > 0 && usedIn > box.input_count) || (box.output_count > 0 && usedOut > box.output_count)
        const itemLabelFor = box.inventory_item_id
          ? audioItems.find((item) => item.id === box.inventory_item_id)
          : undefined
        const ownedFor = box.owned_item_id ? ownedItems.find((item) => item.id === box.owned_item_id) : undefined
        const profile = boxProfile(box)
        const source = sourceOf(box)
        const differences = source?.profile && box.profile ? profileDifferences(box.profile, source.profile) : []
        return (
          <GearCard key={box.id}>
            <GearTop
              name={box.name || 'Stagebox'}
              item={
                <>
                  {itemLabelFor ? `${itemLabel(itemLabelFor)} · rental` : ownedFor ? `${ownedFor.name} · owned` : box.model || 'Custom'}
                  {differences.length > 0 && <Pill className="ml-1.5 bg-zinc-700 text-zinc-200">differs from catalog</Pill>}
                </>
              }
              actions={
                !readOnly && (
                  <>
                    <Button size="xs" variant="ghost" onClick={() => duplicate(box)}>
                      Duplicate
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        setJackDraft(null)
                        setEditingId(editing ? null : box.id)
                      }}
                    >
                      {editing ? 'Done' : 'Edit'}
                    </Button>
                  </>
                )
              }
            />
            <GearSpecs>
              <Spec label="in" value={sideSpec(profile.inputs)} />
              <Spec label="out" value={sideSpec(profile.outputs)} />
              <Spec label="link" value={box.connection_type} />
              <Spec label="used" value={`${usedIn} in · ${usedOut} out`} tone={over ? 'warning' : undefined} />
            </GearSpecs>

            {editing && (
              <GearForm>
                <FieldStack label="Name" width="grow">
                  <Input
                    size="sm"
                    defaultValue={box.name}
                    placeholder="e.g. SB Stage L"
                    onBlur={(event) => {
                      const name = event.target.value.trim()
                      if (name && name !== box.name) update.mutate({ id: box.id, data: { name } })
                    }}
                  />
                </FieldStack>
                <FieldStack label="Catalog item" width="grow">
                  <Select
                    size="sm"
                    value={box.inventory_item_id ?? ''}
                    onChange={(event) => {
                      const item = boxItems.find((candidate) => String(candidate.id) === event.target.value)
                      const parsed = item && !item.profile ? parseInOut(item.description ?? '') : null
                      // Picking an item with jacks copies them; one without
                      // fills the counts its description declares. Either can
                      // be edited after, since a box's usable count depends on
                      // the licence it ships with.
                      void saveJacks(box, {
                        inventory_item_id: event.target.value ? Number(event.target.value) : null,
                        owned_item_id: event.target.value ? null : undefined,
                        model: item?.name ?? box.model,
                        ...(item?.profile
                          ? { profile: structuredClone(item.profile), ...boxCounts(item.profile) }
                          : { input_count: parsed ? parsed.inputs : box.input_count, output_count: parsed ? parsed.outputs : box.output_count }),
                      })
                    }}
                  >
                    <option value="">Custom / none</option>
                    {boxItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {itemLabel(item)}
                      </option>
                    ))}
                  </Select>
                </FieldStack>
                <FieldStack label="Owned" width="default">
                  <Select
                    size="sm"
                    value={box.owned_item_id ?? ''}
                    onChange={(event) => {
                      const owned = boxOwned.find((candidate) => String(candidate.id) === event.target.value)
                      void saveJacks(box, {
                        owned_item_id: owned ? owned.id : null,
                        inventory_item_id: owned ? null : undefined,
                        ...(owned?.profile ? { profile: structuredClone(owned.profile), ...boxCounts(owned.profile) } : {}),
                      })
                    }}
                  >
                    <option value="">—</option>
                    {boxOwned.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </FieldStack>
                <FieldStack label="Link" width="short">
                  <Select size="sm" value={box.connection_type} onChange={(event) => update.mutate({ id: box.id, data: { connection_type: event.target.value } })}>
                    {CONNECTION_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </Select>
                </FieldStack>
                {source?.profile && (
                  <div className="flex w-full flex-col gap-1 rounded-[5px] border border-zinc-800 bg-zinc-950/60 p-1.5 text-xs text-zinc-400">
                    {differences.length > 0 ? (
                      <>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Differs from {source.name}</span>
                        <ul className="list-disc pl-4">
                          {differences.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                        <span>
                          <Button size="xs" variant="outline" onClick={() => setResetting({ box, profile: source.profile! })}>
                            Reset to catalog
                          </Button>
                        </span>
                      </>
                    ) : (
                      <span>Matches {source.name}. Copied when placed; a later change to the catalog shows here.</span>
                    )}
                  </div>
                )}
                <div className="w-full">
                  <ConnectorProfileEditor value={jackDraft ?? profile} onChange={(next) => next && setJackDraft(next)} connectors={connectors} kinds={['stagebox']} removable={false} />
                </div>
                {jackDraft && canonicalProfile(jackDraft) !== canonicalProfile(profile) && (
                  <FormActions>
                    <Button size="sm" className="h-8 px-4 text-xs" onClick={() => void saveJacks(box, { profile: jackDraft, ...boxCounts(jackDraft) })}>
                      Save jacks
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8 px-3 text-xs" onClick={() => setJackDraft(null)}>
                      Discard
                    </Button>
                  </FormActions>
                )}
                <FormActions>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 px-3 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300"
                    onClick={() => setPendingBox(box)}
                  >
                    Delete
                  </Button>
                </FormActions>
              </GearForm>
            )}
          </GearCard>
        )
      })}

      {adding && !readOnly && (
        <GearForm>
          <FieldStack label="Name" width="grow">
            <Input size="sm" value={draft.name} placeholder="e.g. SB Stage L" onChange={(event) => setDraft((d) => ({ ...d, name: event.target.value }))} />
          </FieldStack>
          <FieldStack label="Catalog item" width="grow">
            <Select
              size="sm"
              value={draft.inventory_item_id}
              onChange={(event) => {
                const item = boxItems.find((candidate) => String(candidate.id) === event.target.value)
                const parsed = item && !item.profile ? parseInOut(item.description ?? '') : null
                setNewJacks(undefined)
                setDraft((d) => ({
                  ...d,
                  inventory_item_id: event.target.value,
                  owned_item_id: event.target.value ? '' : d.owned_item_id,
                  name: d.name || item?.name || '',
                  input_count: parsed ? String(parsed.inputs) : d.input_count,
                  output_count: parsed ? String(parsed.outputs) : d.output_count,
                }))
              }}
            >
              <option value="">Custom / none</option>
              {boxItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {itemLabel(item)}
                </option>
              ))}
            </Select>
          </FieldStack>
          {boxOwned.length > 0 && (
            <FieldStack label="Owned" width="default">
              <Select
                size="sm"
                value={draft.owned_item_id}
                onChange={(event) => {
                  const owned = boxOwned.find((candidate) => String(candidate.id) === event.target.value)
                  setNewJacks(undefined)
                  setDraft((d) => ({ ...d, owned_item_id: event.target.value, inventory_item_id: event.target.value ? '' : d.inventory_item_id, name: d.name || owned?.name || '' }))
                }}
              >
                <option value="">—</option>
                {boxOwned.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </Select>
            </FieldStack>
          )}
          <div className="w-full">
            {/* The item knows its jacks: placing copies them, and any change here is this box's own. */}
            <ConnectorProfileEditor value={addProfile} onChange={(next) => next && setNewJacks(next)} connectors={connectors} kinds={['stagebox']} removable={false} />
          </div>
          <FieldStack label="Link" width="short">
            <Select size="sm" value={draft.connection_type} onChange={(event) => setDraft((d) => ({ ...d, connection_type: event.target.value }))}>
              {CONNECTION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </Select>
          </FieldStack>
          <FormActions>
            <Button
              size="sm"
              className="h-8 px-4 text-xs"
              disabled={!draft.name.trim()}
              onClick={() =>
                create.mutate({
                  event_id: eventId,
                  name: draft.name.trim(),
                  // A copy of the item's jacks, when it has them.
                  profile: structuredClone(addProfile),
                  ...boxCounts(addProfile),
                  connection_type: draft.connection_type,
                  inventory_item_id: draft.inventory_item_id ? Number(draft.inventory_item_id) : undefined,
                  owned_item_id: draft.owned_item_id ? Number(draft.owned_item_id) : undefined,
                  ...nextPosition(stageboxes.length),
                })
              }
            >
              Add stagebox
            </Button>
            <Button size="sm" variant="ghost" className="h-8 px-3 text-xs" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </FormActions>
        </GearForm>
      )}

      {(() => {
        // A stranding refusal is answered by its confirm, not printed.
        const failure = create.error ?? copy.error ?? (update.error && !isStrandingRefusal(update.error) ? update.error : null) ?? remove.error
        return failure && <p className="text-xs text-red-400">{failure.message}</p>
      })()}
    </DrawerSection>

    {/* Sibling, after the section: this renders inside a Drawer, and both are z-50. */}
    <ConfirmDialog
      open={pendingBox != null}
      title="Delete stagebox"
      onCancel={() => setPendingBox(null)}
      onConfirm={() => {
        if (pendingBox) remove.mutate(pendingBox.id)
        setPendingBox(null)
      }}
    >
      {pendingBox &&
        (() => {
          const used = usedPorts('stagebox', pendingBox.id, cables)
          return (
            <>
              <span className="text-zinc-200">{pendingBox.name || 'This stagebox'}</span> is removed from the event, and every
              cable patched to it goes with it — {used} {used === 1 ? 'jack' : 'jacks'} in use.
            </>
          )
        })()}
    </ConfirmDialog>

    <ConfirmDialog
      open={resetting != null}
      title="Reset to catalog"
      onCancel={() => setResetting(null)}
      onConfirm={() => {
        if (resetting) void saveJacks(resetting.box, { profile: structuredClone(resetting.profile), ...boxCounts(resetting.profile) })
        setResetting(null)
      }}
    >
      {resetting && (
        <>
          <span className="text-zinc-200">{resetting.box.name || 'This stagebox'}</span> takes its item's jacks again, and its own changes are
          lost. If any cable sits on a jack that goes away, you are asked before it is removed.
        </>
      )}
    </ConfirmDialog>

    <ConfirmDialog
      open={stranding != null}
      title="Remove cables"
      onCancel={() => setStranding(null)}
      onConfirm={() => {
        if (stranding) void saveJacks(stranding.box, stranding.data, true)
        setStranding(null)
      }}
    >
      {stranding && (
        <>
          {stranding.cables.length === 1 ? 'One cable is' : `${stranding.cables.length} cables are`} patched to jacks of{' '}
          <span className="text-zinc-200">{stranding.box.name || 'this stagebox'}</span> that this change takes away, and{' '}
          {stranding.cables.length === 1 ? 'it is' : 'they are'} removed with it.
        </>
      )}
    </ConfirmDialog>
    </>
  )
}
