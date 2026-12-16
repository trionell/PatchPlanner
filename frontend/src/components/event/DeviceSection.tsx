import { useState } from 'react'
import { Plus } from 'lucide-react'
import { useReferenceData } from '../../hooks/useReferenceData'
import { canonicalProfile, profileCounts, profileDifferences, recognizePreset, ROUTING_PRESETS, synthesizeProfile } from '../../lib/jacks'
import { isStrandingRefusal, strandedCables, strandedJacks, type StrandedCable } from '../../lib/stranded'
import { itemLabel, toOptionalNumber } from '../../lib/utils'
import type { ConnectorProfile, InventoryItem, JackRun, OwnedItem } from '../../types'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import { DrawerSection, FieldStack, FormActions, GearCard, GearForm, GearSpecs, GearTop, Spec } from '../ui/GearList'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'
import { Pill } from '../ui/SheetTable'
import { ConnectorProfileEditor, type ConnectorOption } from './ConnectorProfileEditor'

/** The fields every device list edits, whichever table the row came from. */
export interface DeviceRow {
  id: number
  name: string
  inventory_item_id?: number
  owned_item_id?: number
  input_port_count: number
  input_connector_type?: string
  output_port_count: number
  output_connector_type?: string
  link_port_count?: number
  link_connector_type?: string
  profile?: ConnectorProfile
  position_x: number
  position_y: number
}

/** A device's profile, or the one its counts imply. */
function rowProfile(device: DeviceRow): ConnectorProfile {
  return (
    device.profile ??
    synthesizeProfile('device', {
      in: device.input_port_count,
      inConn: device.input_connector_type,
      out: device.output_port_count,
      outConn: device.output_connector_type,
      link: device.link_port_count ?? 0,
      linkConn: device.link_connector_type,
    })
  )
}

/** "16 XLR", "7 XLR + 1 TRS st": one side of a profile on the card's spec line. */
function sideSpec(runs: JackRun[]): string {
  return runs.map((run) => `${run.count} ${run.connector.toUpperCase().replace('_', ' ')}${run.width === 'stereo' ? ' st' : ''}`).join(' + ')
}

/** Whether an item may be placed in a device list: a device profile, or none (it then asks for counts). */
function placesAsDevice(item: { profile?: ConnectorProfile }): boolean {
  return !item.profile || item.profile.kind === 'device'
}


export type DeviceDraftData = Omit<DeviceRow, 'id'> & { link_port_count: number }

interface DeviceSectionProps<T extends DeviceRow> {
  eventId: number
  /** Section heading, e.g. "Processing & destinations". */
  label: string
  /** Noun on the add button, e.g. "Device". */
  addNoun: string
  /** Which graph this list belongs to, shown on every card — the mockup's tag. */
  tag: 'on inputs' | 'on outputs'
  devices: T[]
  audioItems: InventoryItem[]
  ownedItems: OwnedItem[]
  /** Reference vocabulary for the in/out connector pickers. */
  connectorVocabulary: string
  /** Destination gear can daisy-chain, so it declares link-out ports too. */
  linkVocabulary?: string
  /** Output-side sources legitimately have no inputs; a DI box must have one. */
  minInputs: 0 | 1
  /** Whether an output side is asked for at all — a pure destination has none. */
  withOutputs: boolean
  onCreate: (data: DeviceDraftData) => void
  /**
   * Resolves once saved. An edit that would strand cables rejects with a 409
   * listing them; `confirm` removes them (device-jacks).
   */
  onUpdate: (id: number, data: DeviceDraftData, confirm?: boolean) => Promise<unknown>
  /**
   * Called once the user has confirmed. The confirm itself lives here, not in the
   * three callers: they had one identical `window.confirm` each, and this is the
   * component that owns the list the row belongs to (ROADMAP D6).
   */
  onDelete: (device: T) => void
  error?: Error | null
  readOnly?: boolean
}

/**
 * One device list, shared by all three device sections (Slice 24 US3).
 *
 * The three used to be near-identical 230-line copies of each other, differing in
 * a table name, a minimum input count, and whether link ports exist — which is
 * exactly how they drifted into three different arrangements of the same idea.
 * The differences that are real are props; everything else is here once.
 *
 * Each caller keeps its own mutations and its own doc comment, because *which*
 * table a device belongs to is a domain distinction (research.md R3) and worth
 * keeping visible.
 */
export function DeviceSection<T extends DeviceRow>({
  eventId,
  label,
  addNoun,
  tag,
  devices,
  audioItems,
  ownedItems,
  connectorVocabulary,
  linkVocabulary,
  minInputs,
  withOutputs,
  onCreate,
  onUpdate,
  onDelete,
  error,
  readOnly = false,
}: DeviceSectionProps<T>) {
  const { options } = useReferenceData(eventId)
  const [editingId, setEditingId] = useState<number | null>(null)
  /** The open card's unsaved jacks: a profile is saved whole, never per keystroke. */
  const [jackDraft, setJackDraft] = useState<ConnectorProfile | null>(null)
  /** An edit the server refused because it strands cables, waiting for a yes. */
  const [stranding, setStranding] = useState<{ device: T; profile: ConnectorProfile; cables: StrandedCable[] } | null>(null)
  const [resetting, setResetting] = useState<{ device: T; profile: ConnectorProfile } | null>(null)
  const [adding, setAdding] = useState(false)
  /* The device, never a boolean: these rows are near-identical gear and the open
     confirm must keep naming the one it was raised for. */
  const [pendingDevice, setPendingDevice] = useState<T | null>(null)
  const [draft, setDraft] = useState({
    name: '',
    source: 'inventory' as 'inventory' | 'owned',
    itemId: undefined as number | undefined,
    inputs: String(minInputs),
    inputConnector: '',
    outputs: withOutputs ? '1' : '0',
    outputConnector: '',
    links: '0',
    linkConnector: '',
  })

  const resetDraft = () =>
    setDraft({
      name: '',
      source: 'inventory',
      itemId: undefined,
      inputs: String(minInputs),
      inputConnector: '',
      outputs: withOutputs ? '1' : '0',
      outputConnector: '',
      links: '0',
      linkConnector: '',
    })

  const placeableItems = audioItems.filter(placesAsDevice)
  const placeableOwned = ownedItems.filter(placesAsDevice)
  const pickedProfile = draft.itemId ? (draft.source === 'inventory' ? audioItems : ownedItems).find((item) => item.id === draft.itemId)?.profile : undefined

  const canAdd = Boolean(
    draft.name.trim() &&
      draft.itemId &&
      (pickedProfile ||
        ((Number(draft.inputs) === 0 || draft.inputConnector) &&
          (!withOutputs || (Number(draft.outputs) > 0 && draft.outputConnector)) &&
          Number(draft.inputs) >= minInputs)),
  )

  /** The profile of the item a device was placed from: what "differs" compares against. */
  const itemProfile = (device: T): ConnectorProfile | undefined =>
    device.inventory_item_id
      ? audioItems.find((item) => item.id === device.inventory_item_id)?.profile
      : device.owned_item_id
        ? ownedItems.find((item) => item.id === device.owned_item_id)?.profile
        : undefined
  const itemShortName = (device: T): string =>
    (device.inventory_item_id
      ? audioItems.find((item) => item.id === device.inventory_item_id)?.name
      : ownedItems.find((item) => item.id === device.owned_item_id)?.name) ?? 'the catalog'

  const itemName = (device: T) => {
    if (device.inventory_item_id) {
      const item = audioItems.find((candidate) => candidate.id === device.inventory_item_id)
      return item ? `${itemLabel(item)} · rental` : `#${device.inventory_item_id}`
    }
    if (device.owned_item_id) {
      const owned = ownedItems.find((candidate) => candidate.id === device.owned_item_id)
      return owned ? `${owned.name} · owned` : `#${device.owned_item_id}`
    }
    return 'No item picked'
  }

  /** A whole-row update, since the API replaces the row's full state. */
  const saveField = (device: T, patch: Partial<DeviceRow>, confirm = false) => {
    const merged = { ...device, ...patch }
    return onUpdate(device.id, {
      name: merged.name,
      inventory_item_id: merged.inventory_item_id,
      owned_item_id: merged.owned_item_id,
      input_port_count: merged.input_port_count,
      input_connector_type: merged.input_connector_type,
      output_port_count: merged.output_port_count,
      output_connector_type: merged.output_connector_type,
      link_port_count: merged.link_port_count,
      link_connector_type: merged.link_connector_type,
      profile: merged.profile,
      position_x: merged.position_x,
      position_y: merged.position_y,
    }, confirm)
  }

  /** A field edit: its failure shows as the section's error, so the promise has nothing more to say. */
  const saveQuiet = (device: T, patch: Partial<DeviceRow>) => {
    saveField(device, patch).catch(() => {})
  }

  /** Saves a profile; a refusal that lists stranded cables opens the confirm instead of an error. */
  const saveProfile = (device: T, profile: ConnectorProfile, confirm = false) =>
    saveField(device, { profile, ...profileCounts(profile) }, confirm)
      .then(() => setJackDraft(null))
      .catch((error: unknown) => {
        const cables = strandedCables(error)
        if (cables) setStranding({ device, profile, cables })
      })

  const connectorOptions = (current?: string) => options(connectorVocabulary, current)
  const linkOptions = (current?: string) => (linkVocabulary ? options(linkVocabulary, current) : [])
  const profileConnectors: ConnectorOption[] = [...options(connectorVocabulary), ...(linkVocabulary ? options(linkVocabulary) : [])]
    .filter((option, index, all) => all.findIndex((other) => other.value === option.value) === index)
    .map((option) => ({ value: option.value, label: option.label }))
  // A 409 is answered by the stranding confirm, not printed as a failure.
  const shownError = error && !isStrandingRefusal(error) ? error : null

  return (
    <>
    <DrawerSection
      label={label}
      count={devices.length}
      action={
        !readOnly && (
          <Button size="xs" variant="outline" onClick={() => setAdding((open) => !open)}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            {addNoun}
          </Button>
        )
      }
    >
      {devices.length === 0 && <p className="text-xs text-zinc-500">Nothing declared here.</p>}

      {devices.map((device) => {
        const editing = editingId === device.id && !readOnly
        const profile = rowProfile(device)
        const source = itemProfile(device)
        // Derived every time it is drawn, never stored: a copy says when it
        // stopped matching its item. No item profile, no comparison.
        const differences = source && device.profile ? profileDifferences(device.profile, source) : []
        const routing = recognizePreset(profile)
        return (
          <GearCard key={device.id}>
            <GearTop
              name={device.name}
              item={
                <>
                  {itemName(device)}
                  {differences.length > 0 && <Pill className="ml-1.5 bg-zinc-700 text-zinc-200">differs from catalog</Pill>}
                </>
              }
              actions={
                !readOnly && (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      setJackDraft(null)
                      setEditingId(editing ? null : device.id)
                    }}
                  >
                    {editing ? 'Done' : 'Edit'}
                  </Button>
                )
              }
            />
            <GearSpecs>
              {profile.inputs.length > 0 && <Spec label="in" value={sideSpec(profile.inputs)} />}
              {profile.outputs.length > 0 && <Spec label="out" value={sideSpec(profile.outputs)} />}
              {profile.links.length > 0 && <Spec label="link" value={sideSpec(profile.links)} />}
              {profile.inputs.length > 0 && profile.outputs.length + profile.links.length > 0 && (
                <Spec label="routing" value={routing === 'custom' ? 'Custom' : (ROUTING_PRESETS.find((p) => p.id === routing)?.label ?? '')} />
              )}
              <Spec label="on" value={tag.replace('on ', '')} />
            </GearSpecs>

            {editing && (
              <GearForm>
                <FieldStack label="Name" width="grow">
                  <Input
                    size="sm"
                    defaultValue={device.name}
                    onBlur={(event) => {
                      const name = event.target.value.trim()
                      if (name && name !== device.name) saveQuiet(device, { name })
                    }}
                  />
                </FieldStack>
                <FieldStack label="Catalog item" width="grow">
                  <Select
                    size="sm"
                    value={device.inventory_item_id ?? ''}
                    onChange={(event) =>
                      saveQuiet(device, {
                        inventory_item_id: toOptionalNumber(event.target.value),
                        owned_item_id: event.target.value ? undefined : device.owned_item_id,
                      })
                    }
                  >
                    <option value="">—</option>
                    {audioItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {itemLabel(item)}
                      </option>
                    ))}
                  </Select>
                </FieldStack>
                <FieldStack label="Owned" width="default">
                  <Select
                    size="sm"
                    value={device.owned_item_id ?? ''}
                    onChange={(event) =>
                      saveQuiet(device, {
                        owned_item_id: toOptionalNumber(event.target.value),
                        inventory_item_id: event.target.value ? undefined : device.inventory_item_id,
                      })
                    }
                  >
                    <option value="">—</option>
                    {ownedItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                  </Select>
                </FieldStack>
                {source && (
                  <div className="flex w-full flex-col gap-1 rounded-[5px] border border-zinc-800 bg-zinc-950/60 p-1.5 text-xs text-zinc-400">
                    {differences.length > 0 ? (
                      <>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">Differs from {itemShortName(device)}</span>
                        <ul className="list-disc pl-4">
                          {differences.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                        <span>
                          <Button size="xs" variant="outline" onClick={() => setResetting({ device, profile: source })}>
                            Reset to catalog
                          </Button>
                        </span>
                      </>
                    ) : (
                      <span>Matches {itemShortName(device)}. Copied when placed; a later change to the catalog shows here.</span>
                    )}
                  </div>
                )}
                <div className="w-full">
                  <ConnectorProfileEditor
                    value={jackDraft ?? profile}
                    onChange={(next) => next && setJackDraft(next)}
                    connectors={profileConnectors}
                    kinds={['device']}
                    removable={false}
                  />
                </div>
                {jackDraft && canonicalProfile(jackDraft) !== canonicalProfile(profile) && (
                  <FormActions>
                    <Button size="sm" className="h-8 px-4 text-xs" onClick={() => saveProfile(device, jackDraft)}>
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
                    onClick={() => setPendingDevice(device)}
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
            <Input size="sm" value={draft.name} placeholder={`New ${addNoun.toLowerCase()}`} onChange={(event) => setDraft((d) => ({ ...d, name: event.target.value }))} />
          </FieldStack>
          <FieldStack label="Source" width="short">
            <Select size="sm" value={draft.source} onChange={(event) => setDraft((d) => ({ ...d, source: event.target.value as 'inventory' | 'owned', itemId: undefined }))}>
              <option value="inventory">Rental</option>
              <option value="owned">Owned</option>
            </Select>
          </FieldStack>
          <FieldStack label="Item" width="grow">
            <Select size="sm" value={draft.itemId ?? ''} onChange={(event) => setDraft((d) => ({ ...d, itemId: toOptionalNumber(event.target.value) }))}>
              <option value="">—</option>
              {(draft.source === 'inventory' ? placeableItems : placeableOwned).map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </FieldStack>
          {pickedProfile ? (
            // The item knows its jacks: placing copies them, so nobody types them twice.
            <p className="w-full text-xs text-zinc-400">Placed with the item's jacks; edit them on the card afterwards.</p>
          ) : (
            <>
          <FieldStack label="Inputs" width="count">
            <Input size="sm" type="number" min={minInputs} value={draft.inputs} onChange={(event) => setDraft((d) => ({ ...d, inputs: event.target.value }))} />
          </FieldStack>
          <FieldStack label="In conn" width="short">
            <Select size="sm" value={draft.inputConnector} onChange={(event) => setDraft((d) => ({ ...d, inputConnector: event.target.value }))}>
              <option value="">—</option>
              {connectorOptions(draft.inputConnector).map((value) => (
                <option key={value.value} value={value.value}>
                  {value.label}
                </option>
              ))}
            </Select>
          </FieldStack>
          {withOutputs && (
            <>
              <FieldStack label="Outputs" width="count">
                <Input size="sm" type="number" min={0} value={draft.outputs} onChange={(event) => setDraft((d) => ({ ...d, outputs: event.target.value }))} />
              </FieldStack>
              <FieldStack label="Out conn" width="short">
                <Select size="sm" value={draft.outputConnector} onChange={(event) => setDraft((d) => ({ ...d, outputConnector: event.target.value }))}>
                  <option value="">—</option>
                  {connectorOptions(draft.outputConnector).map((value) => (
                    <option key={value.value} value={value.value}>
                      {value.label}
                    </option>
                  ))}
                </Select>
              </FieldStack>
            </>
          )}
          {linkVocabulary && (
            <>
              <FieldStack label="Links" width="count">
                <Input size="sm" type="number" min={0} value={draft.links} onChange={(event) => setDraft((d) => ({ ...d, links: event.target.value }))} />
              </FieldStack>
              <FieldStack label="Link conn" width="short">
                <Select size="sm" value={draft.linkConnector} onChange={(event) => setDraft((d) => ({ ...d, linkConnector: event.target.value }))}>
                  <option value="">—</option>
                  {linkOptions(draft.linkConnector).map((value) => (
                    <option key={value.value} value={value.value}>
                      {value.label}
                    </option>
                  ))}
                </Select>
              </FieldStack>
            </>
          )}
            </>
          )}
          <FormActions>
            <Button
              size="sm"
              className="h-8 px-4 text-xs"
              disabled={!canAdd}
              onClick={() => {
                // New nodes land staggered, never stacked on the canvas origin —
                // the planner drags them into place afterwards.
                const placed = {
                  name: draft.name.trim(),
                  inventory_item_id: draft.source === 'inventory' ? draft.itemId : undefined,
                  owned_item_id: draft.source === 'owned' ? draft.itemId : undefined,
                  position_x: 420 + (devices.length % 3) * 220,
                  position_y: 60 + Math.floor(devices.length / 3) * 160,
                }
                if (pickedProfile) {
                  // A copy: editing the catalog later never reaches this device.
                  const counts = profileCounts(pickedProfile)
                  onCreate({ ...placed, ...counts, input_connector_type: counts.input_connector_type || undefined, output_connector_type: counts.output_connector_type || undefined, link_connector_type: counts.link_connector_type || undefined, profile: structuredClone(pickedProfile) })
                } else {
                  onCreate({
                    ...placed,
                    input_port_count: Number(draft.inputs) || 0,
                    input_connector_type: Number(draft.inputs) > 0 ? draft.inputConnector : undefined,
                    output_port_count: withOutputs ? Number(draft.outputs) || 0 : 0,
                    output_connector_type: withOutputs && Number(draft.outputs) > 0 ? draft.outputConnector : undefined,
                    link_port_count: linkVocabulary ? Number(draft.links) || 0 : 0,
                    link_connector_type: linkVocabulary && Number(draft.links) > 0 ? draft.linkConnector : undefined,
                  })
                }
                setAdding(false)
                resetDraft()
              }}
            >
              Add {addNoun.toLowerCase()}
            </Button>
            <Button size="sm" variant="ghost" className="h-8 px-3 text-xs" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </FormActions>
        </GearForm>
      )}

      {shownError && <p className="text-xs text-red-400">{shownError.message}</p>}
    </DrawerSection>

    {/* Sibling, after the section — this renders inside a Drawer, and Drawer and
        Dialog are both z-50, so a confirm nested in the section would sit under it. */}
    <ConfirmDialog
      open={pendingDevice != null}
      title={`Delete ${addNoun.toLowerCase()}`}
      onCancel={() => setPendingDevice(null)}
      onConfirm={() => {
        if (pendingDevice) onDelete(pendingDevice)
        setPendingDevice(null)
      }}
    >
      {pendingDevice && (
        <>
          <span className="text-zinc-200">{pendingDevice.name}</span> is removed from this event. Any cable connected to it is
          removed with it.
        </>
      )}
    </ConfirmDialog>

    <ConfirmDialog
      open={resetting != null}
      title="Reset to catalog"
      onCancel={() => setResetting(null)}
      onConfirm={() => {
        if (resetting) void saveProfile(resetting.device, structuredClone(resetting.profile))
        setResetting(null)
      }}
    >
      {resetting && (
        <>
          <span className="text-zinc-200">{resetting.device.name}</span> takes {itemShortName(resetting.device)}'s jacks and routing again,
          and this device's own changes are lost. If any cable sits on a jack that goes away, you are asked before it is removed.
        </>
      )}
    </ConfirmDialog>

    <ConfirmDialog
      open={stranding != null}
      title="Remove cables"
      onCancel={() => setStranding(null)}
      onConfirm={() => {
        if (stranding) void saveProfile(stranding.device, stranding.profile, true)
        setStranding(null)
      }}
    >
      {stranding && (
        <>
          {stranding.cables.length === 1 ? 'One cable lands' : `${stranding.cables.length} cables land`} on jacks of{' '}
          <span className="text-zinc-200">{stranding.device.name}</span> that this change takes away:{' '}
          {strandedJacks({ kind: 'device', id: stranding.device.id }, rowProfile(stranding.device), stranding.cables).join(', ')}.{' '}
          {stranding.cables.length === 1 ? 'It is' : 'They are'} removed with the change.
        </>
      )}
    </ConfirmDialog>
    </>
  )
}
