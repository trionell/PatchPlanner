import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useMutation, useMutationState } from '@tanstack/react-query'
import { Plus, Unplug } from 'lucide-react'
import {
  createInputCable,
  createInputCableGroup,
  landInputCableLeg,
  type CableLeg,
  createInputSource,
  deleteInputCable,
  moveInputSource,
  updateConsole,
  updateInputCable,
  updateInputDevice,
  updateStagebox,
  type StageboxPatch,
  updateStageMulti,
} from '../../api/audioPatch'
import {
  cableAtPort,
  channelPorts,
  auxJackCount,
  consoleAuxPorts,
  consoleLocalPorts,
  localJackCount,
  derivedPortColor,
  derivedSourceColor,
  feedsSeveral,
  devicePorts,
  isCablelessEdge,
  isPortConnected,
  resolvePortRef,
  sourcePorts,
  type PortRef,
} from '../../lib/inputGraph'
import { inputDeviceProfile, isOneJackSource } from '../../lib/inputGraph'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useSourceDrag } from '../../hooks/useSourceDrag'
import { usePlaneView } from '../../hooks/usePlaneView'
import { usePortHiding } from '../../hooks/usePortHiding'
import { deviceGroups, drawnPorts, hiddenSummary, isPortHidden, portGroup } from '../../lib/hiddenPorts'
import { usePinchZoom } from '../../hooks/usePinchZoom'
import { fitScale } from '../../lib/canvasFit'
import { firstMatch, focusOffset } from '../../lib/canvasFocus'
import { originShift, planeExtent, planeOrigin } from '../../lib/canvasPlane'
import { stageboxPorts, stageboxProfile, stageMultiPorts } from '../../lib/outputGraph'
import { orderChannels, poolCapacity, poolOf, poolUsage } from '../../lib/deskStrips'
import { deskModelOf, useDeskModels } from '../../hooks/useDeskModels'
import { applyMove, type SourceMove } from '../../lib/sourceOrder'
import { matchesSearch } from '../../lib/patchSearch'
import { itemLabel } from '../../lib/utils'
import type { Console, DeskModel, HiddenPort, InputCable, InputChannel, InputDevice, InputSource, InventoryItem, StageMulti, Stagebox } from '../../types'
import { FlowInspector, type InputFlowSelection } from './InputFlowInspector'
import { NodeShell as SharedNodeShell } from './graph/NodeShell'
import { PortDot as SharedPortDot } from './graph/PortDot'
import { unwiredDevices } from '../../lib/jacks'
import { DeviceJacks } from './graph/DeviceJacks'
import type { PendingTest } from './graph/PortRow'
import { drawCables, type CableEnds } from './graph/cableGeometry'
import { useCableGesture } from './graph/useCableGesture'
import { joinRefusal } from '../../lib/cableRules'
import { CableTags } from './graph/CableMarks'
import { cableStroke, halfLandedY, jackPortsOf, pickableItems, type CableStyle } from './graph/cableEnds'
import { PortRow as SharedPortRow, SplitPortRow, StereoSlotRows, type PortWiring } from './graph/PortRow'
import {
  MICRO_LABEL,
  NODE_BORDER,
  NODE_RUN,
  NODE_RUN_FILL,
  NODE_CHROME,
  PHANTOM_BAR,
  PHANTOM_BAR_OFF,
  SOURCE_DROP_LINE,
  SOURCE_GRIP,
  SOURCE_ROW,
  SOURCE_ROW_HEIGHT,
  TAPE_NEUTRAL,
} from './graph/tokens'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { RowGrip } from '../ui/SheetTable'
import { Select } from '../ui/Select'

const portKey = (kind: PortRef['kind'], id: number, port: number, direction: 'in' | 'out') => `${kind}|${id}|${port}|${direction}`

function parsePortKey(key: string): { kind: PortRef['kind']; id: number; port: number; direction: 'in' | 'out' } | null {
  const [kind, id, port, direction] = key.split('|')
  if (!kind || !id || !port || !direction) return null
  return { kind: kind as PortRef['kind'], id: Number(id), port: Number(port), direction: direction as 'in' | 'out' }
}

const NODE_WIDTH = 200

/*
  The two nodes with nowhere to store a position (Slice 37 A1).

  Every node that has columns of its own is placed at the coordinates it holds. These two
  do not have them: the Sources rail is one node standing for every source, and
  `channel:0` is the node that exists only so channels belonging to no desk stay
  patchable. Giving them storage is a migration and a Go change, which this slice's
  approved scope excludes — so they open at a constant and move for the session only.

  A constant is not the defect this slice fixes. What was wrong was a coordinate derived
  from the *browser window*; these are derived from nothing and are the same everywhere.
*/
const SOURCES_RAIL_X = 24
const CHANNEL_RAIL_X = 1400

interface NodeLayout {
  kind: PortRef['kind']
  id: number
  x: number
  y: number
}

/**
 * The interactive Sankey-style input canvas — mirrors the Output graph's
 * canvas (AudioOutputsTab.tsx's OutputGraphCanvas), reversed in
 * direction: Sources (left rail) and Channels (right rail) each render as
 * one compact node listing every Source/Channel row (FR-015 — the graph's
 * vertical footprint never grows per-source), Stageboxes/Stage-Multis/
 * Devices free-float in the Processing zone (2D drag). The cable-item
 * picker is skipped entirely for a cableless edge (research.md R5),
 * committing immediately with no item; a Source's port stays selectable
 * after already carrying a cable (fan-out, FR-006), every other port
 * shows its existing cable's info on a plain click instead.
 */
export function InputGraphCanvas({
  eventId,
  sources: savedSources,
  channels,
  devices,
  stageboxes,
  stageMultis,
  cables,
  hiddenPorts,
  cableItems,
  consoles,
  micItems,
  standItems,
  itemLabelById,
  search = '',
  selection,
  onSelectionChange,
  zoom: zoomProp,
  onFitChange,
  onZoomChange,
  onChanged,
  readOnly = false,
  ready = false,
}: {
  eventId: number
  sources: InputSource[]
  channels: InputChannel[]
  devices: InputDevice[]
  stageboxes: Stagebox[]
  stageMultis: StageMulti[]
  cables: InputCable[]
  /** The stored hidden jacks of both graphs; this one draws its own. */
  hiddenPorts: HiddenPort[]
  cableItems: InventoryItem[]
  /** The event's desks — one node each in the Channels lane (Slice 23). */
  consoles: Console[]
  /** Catalog picks the inspector offers for a source (Slice 23 retires the Sources card). */
  micItems: InventoryItem[]
  standItems: InventoryItem[]
  itemLabelById: Map<number, string>
  /**
   * The shell's search term. A graph never *hides* on search — removing a
   * node would remove edges that exist, so a partly-filtered patch would
   * read as an unpatched one (research.md R14). Non-matching nodes and rows
   * dim instead.
   */
  search?: string
  /**
   * Which node the inspector is open on. Owned by the tab, not by this canvas
   * (Slice 25 FR-002): the canvas is unmounted while the sheet is showing, so a
   * selection it owned could not survive the view toggle — and the sheet's
   * "Edit in Flow" could not set one it cannot see.
   */
  selection: InputFlowSelection | null
  onSelectionChange: (selection: InputFlowSelection | null) => void
  /**
   * The zoom level, owned by the tab because its control lives in the panel's
   * toolbar (Slice 25 FR-020). Read here for geometry, never set.
   *
   * `null` means *fit, not yet measured* — the phone opens at the scale where the whole
   * graph fits its window, and only this component can know what that is. The desktop
   * never passes it (Slice 36 R3).
   */
  zoom: number | null
  /** The fit scale, reported after each measurement so the bar's readout can name it. */
  onFitChange?: (fit: number) => void
  /**
   * Set by the pinch gesture only. The bar's control is still the tab's, and still the
   * only other thing that changes the zoom — this is the one input the canvas owns,
   * because two fingers on the canvas is not something the bar can see.
   */
  onZoomChange?: (zoom: number) => void
  onChanged: () => Promise<void>
  readOnly?: boolean
  /** Whether the graph's own data has arrived — see `usePlaneView`. */
  ready?: boolean
}) {
  const isMobile = useIsMobile()
  /*
    The one desk job, withheld by the gesture doing nothing (patterns.md §7g).

    It is **not** a permission and it does not vary with role: `readOnly` is a separate
    expression and still applies at both widths. What a phone withholds is direct
    manipulation of a spatial artifact — dragging a cable from one port to another, and
    dragging a box to a new position — and withholding it is also what leaves the
    platform's own pan gesture unobstructed, because those are the gestures that would
    otherwise compete for the same finger.

    The cable picker and the cable info dialog go with it rather than gaining a phone
    form: both are reached only from a port, and a port is drawn rather than tapped.
  */
  const spatial = !isMobile
  const wrapperRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  /** Holds only the nodes, so the plane's extent cannot be measured from its own answer. */
  const nodesRef = useRef<HTMLDivElement>(null)
  const portEls = useRef(new Map<string, HTMLElement>())
  const [drawn, setDrawn] = useState<ReturnType<typeof drawCables<CableStyle>>>({ lines: [], tags: [], rings: [] })
  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(new Map())
  const [dragGhost, setDragGhost] = useState<{ from: PortRef; x: number; y: number } | null>(null)
  const [pickerPair, setPickerPair] = useState<{ from: PortRef; to: PortRef; suggestedItemId?: number } | null>(null)
  /** A stereo or Y cable waiting for its catalog item. */
  const [pickerGroup, setPickerGroup] = useState<{ shape: 'stereo' | 'y'; legs: CableLeg<InputCable>[]; labels: [string, string] } | null>(null)
  const [infoCable, setInfoCable] = useState<InputCable | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The wrapper's real, measured box — the window, not the plane.
  const [viewport, setViewport] = useState({ width: 1180, height: 640 })
  /*
    The plane's own size, in logical px, **measured** rather than computed (Slice 37).

    Deriving it would mean re-deriving every node's height from its port count, in a
    second place, and being wrong the first time a node grows a row. Absolutely
    positioned children contribute to a positioned ancestor's scroll area, so the content
    element reports its own extent exactly. It converges in one extra render because
    nothing inside the plane depends on the plane's size.
  */
  const [content, setContent] = useState({ width: 0, height: 0 })
  /*
    The plane: the content plus the same margin the origin already puts on the other two
    sides (FR-006). Without it a node against the right edge is against the edge of the
    scrollable area too, with nowhere to drop the one beside it.
  */
  const plane = useMemo(() => planeExtent(content), [content])

  /*
    The scale at which the whole graph fits its window (patterns.md §7f).

    Since Slice 37 this is measured on **both** axes of both boxes — the window, and the
    plane's real extent rather than a nominal 820 × 640 rectangle. So *fit* frames the
    graph that exists. It is a control and not the opening state: for a real graph it
    lands near 20 % on a phone, where a 200 px node draws 42 px wide and no label in it
    is legible (research.md R6).
  */
  const fit = useMemo(() => fitScale(viewport.width, viewport.height, plane.width, plane.height), [viewport, plane])
  const zoom = zoomProp ?? fit

  useLayoutEffect(() => {
    const el = wrapperRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      // A zero measurement is the element being hidden, not a viewport of nothing.
      if (!box || !box.width || !box.height) return
      setViewport((current) =>
        Math.floor(box.width) === current.width && Math.floor(box.height) === current.height
          ? current
          : { width: Math.floor(box.width), height: Math.floor(box.height) },
      )
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Reported rather than returned, because the control that shows it lives in the bar
  // and the bar belongs to the shell (Slice 25 FR-020, unchanged by this). Reported at
  // both widths since Slice 37: the plane can be wider than a desk's window too.
  useEffect(() => {
    onFitChange?.(fit)
  }, [fit, onFitChange])

  const moveSourceMutation = useMutation({
    mutationKey: ['move-input-source', eventId],
    // One at a time: a move names its neighbour, so the order they arrive in matters.
    scope: { id: `move-input-source-${eventId}` },
    mutationFn: (move: SourceMove) => moveInputSource(eventId, move),
    onSuccess: onChanged,
    onError: (reason) => {
      setError(reason.message)
      void onChanged()
    },
  })
  // Moves show at once. They are laid over the saved order rather than stored, so a refused
  // one puts the old order back by itself.
  const pendingMoves = useMutationState({
    filters: { mutationKey: ['move-input-source', eventId], status: 'pending' },
    select: (mutation) => mutation.state.variables as SourceMove,
  })
  const sources = useMemo(() => pendingMoves.reduce(applyMove<InputSource>, savedSources), [savedSources, pendingMoves])
  const portContext = { sources, channels, devices, stageboxes, stageMultis, consoles, cables }
  const colorContext = { channels, devices, stageboxes, stageMultis, cables }
  // A device with nothing wired is the canvas's gap; partial use is normal (D8).
  const unwired = new Set(unwiredDevices(devices, cables).map((device) => device.id))

  const { hidden, changeHidden } = usePortHiding(eventId, hiddenPorts, { onChanged, onError: setError })
  const createCableMutation = useMutation({
    mutationFn: (data: Omit<InputCable, 'id' | 'event_id'>) => createInputCable(eventId, data),
    onSuccess: onChanged,
  })
  const failed = (e: unknown) => setError(e instanceof Error ? e.message : 'Failed to connect')
  const groupMutation = useMutation({
    mutationFn: (data: { shape: 'stereo' | 'y'; legs: CableLeg<InputCable>[]; cable_item_id?: number }) => createInputCableGroup(eventId, data),
    onSuccess: onChanged,
  })
  const landMutation = useMutation({
    mutationFn: ({ firstLegId, leg }: { firstLegId: number; leg: CableLeg<InputCable> }) => landInputCableLeg(eventId, firstLegId, leg),
    onSuccess: onChanged,
  })
  const gesture = useCableGesture<PortRef>({
    routing: (a, b) => {
      const [from, to] = a.direction === 'out' ? [a, b] : [b, a]
      return isCablelessEdge(from.kind as PortRef['kind'], to.kind as PortRef['kind'])
    },
    refusal: (a, b) => joinRefusal('input', a, b),
    isPair: (port) => port.kind === 'channel' && channels.find((channel) => channel.id === port.id)?.width === 'stereo',
    boxName: (port) =>
      port.kind === 'device' || port.kind === 'device_link'
        ? devices.find((device) => device.id === port.id)?.name
        : port.kind === 'stagebox'
          ? stageboxes.find((box) => box.id === port.id)?.name
          : port.kind === 'stage_multi'
            ? stageMultis.find((multi) => multi.id === port.id)?.name
            : undefined,
    onSingle: (from, to) => attemptConnect(from, to),
    onGroup: (shape, legs, labels) => {
      const typed = legs as CableLeg<InputCable>[]
      setError(null)
      // Into a channel from a stagebox or a desk jack is routing: no cable to pick, drawn dashed.
      if (isCablelessEdge(typed[0].from_kind as PortRef['kind'], typed[0].to_kind as PortRef['kind'])) groupMutation.mutate({ shape, legs: typed }, { onError: failed })
      else setPickerGroup({ shape, legs: typed, labels })
    },
    onLand: (firstLegId, leg) => landMutation.mutate({ firstLegId, leg: leg as CableLeg<InputCable> }, { onError: failed }),
    onRefuse: setError,
  })
  const pendingPort: PendingTest = gesture.isPending
  // A jack hidden with a cable half made from it, here or by another planner, drops the cable.
  const held = gesture.pendingFrom
  if (held && isPortHidden('input', { ...held, port: held.ports[0] }, hidden)) gesture.cancel()
  const updateCableMutation = useMutation({
    mutationFn: ({ id, cableItemId }: { id: number; cableItemId: number | undefined }) => updateInputCable(eventId, id, cableItemId),
    onSuccess: onChanged,
  })
  const deleteCableMutation = useMutation({
    mutationFn: (id: number) => deleteInputCable(eventId, id),
    onSuccess: onChanged,
  })
  const moveDeviceMutation = useMutation({
    mutationFn: ({ id, device }: { id: number; device: Omit<InputDevice, 'id' | 'event_id'> }) => updateInputDevice(eventId, id, device),
    onSuccess: onChanged,
  })
  const moveStageboxMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: StageboxPatch }) => updateStagebox(eventId, id, data),
    onSuccess: onChanged,
  })
  const moveStageMultiMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Omit<StageMulti, 'id'> }) => updateStageMulti(eventId, id, data),
    onSuccess: onChanged,
  })
  // A new source starts blank and selected, so the inspector is where it gets
  // its mic, connector and width — the Sources card's whole job, relocated.
  const addSourceMutation = useMutation({
    mutationFn: () =>
      createInputSource(eventId, {
        name: `Source ${sources.length + 1}`,
        kind: 'mic',
        phantom_power: false,
        connector_type: 'xlr',
        width: 'mono',
        position_x: 24,
        position_y: 24 + sources.length * 24,
      }),
    onSuccess: async (created) => {
      onSelectionChange({ kind: 'source', id: created.id })
      await onChanged()
    },
  })
  function moveSource(move: SourceMove) {
    setError(null)
    moveSourceMutation.mutate(move)
  }
  // The desk's channel rail. Both axes since Slice 37 — it used to be pinned to the
  // canvas's right edge, so an x would have been overwritten on the next render.
  const moveConsoleMutation = useMutation({
    mutationFn: ({ id, x, y }: { id: number; x: number; y: number }) =>
      updateConsole(eventId, id, { input_position_x: x, input_position_y: y }),
    onSuccess: onChanged,
  })
  // Its jack panel is free in both axes, and stores its own pair — dragging it
  // here must not move the panel on the Outputs canvas (Slice 24 FR-013).
  const moveConsoleJacksMutation = useMutation({
    mutationFn: ({ id, x, y }: { id: number; x: number; y: number }) =>
      updateConsole(eventId, id, { local_input_position_x: x, local_input_position_y: y }),
    onSuccess: onChanged,
  })
  // The aux socket node stores its own pair too (D9).
  const moveConsoleAuxMutation = useMutation({
    mutationFn: ({ id, x, y }: { id: number; x: number; y: number }) =>
      updateConsole(eventId, id, { aux_input_position_x: x, aux_input_position_y: y }),
    onSuccess: onChanged,
  })
  const registerPort = (key: string) => (el: HTMLElement | null) => {
    if (el) portEls.current.set(key, el)
    else portEls.current.delete(key)
  }

  /** What the rail shows beside a source's name: the mic it carries, or its connector. */
  const micLabel = (source: InputSource) => {
    if (source.mic_item_id) {
      const label = micItems.find((item) => item.id === source.mic_item_id)?.name ?? itemLabelById.get(source.mic_item_id)
      if (label) return label.split(' — ')[0]
    }
    return source.connector_type
  }

  const { models } = useDeskModels()
  const orphanChannels = useMemo(() => channels.filter((channel) => channel.console_id == null), [channels])

  const layout = useMemo<NodeLayout[]>(() => {
    const nodes: NodeLayout[] = []
    // The Sources rail: a constant, because it has no row to store a position on (A1).
    nodes.push({ kind: 'source', id: 0, x: SOURCES_RAIL_X, y: 24 })

    let nextY = 24
    for (const desk of consoles) {
      // The desk's channel rail, keyed by the kind of port it carries. Console
      // ids start at 1, so this never collides with the `channel:0` node below.
      //
      // Its x is the coordinate it holds, not the canvas's right edge. That pin is what
      // forced the whole coordinate space to be measured from the browser window, and
      // deleting it is what makes every other node in this function mean one place
      // (Slice 37 FR-004).
      const override = positions.get(`channel:${desk.id}`)
      const y = override?.y ?? desk.input_position_y ?? nextY
      nodes.push({ kind: 'channel', id: desk.id, x: override?.x ?? desk.input_position_x, y })
      // Below the desk actually placed, not below a counter that ignores where
      // it sits — the arithmetic that let the orphan node open on top of a desk
      // whose stored y had already moved past it (Slice 24 FR-007).
      nextY = Math.max(nextY + 220, y + 220)

      // The desk's own jack panel is a second node since Slice 24, in the
      // processing lane rather than beside the strips: signal passes *through*
      // it on the way to a channel, and drawing it as a two-sided pass-through
      // is what lets a local jack reach a channel at all (FR-008 to FR-010).
      // No jacks declared, no node (FR-014).
      if (localJackCount(desk, cables) > 0) {
        const jackOverride = positions.get(`console_local:${desk.id}`)
        nodes.push({
          kind: 'console_local',
          id: desk.id,
          x: jackOverride?.x ?? desk.local_input_position_x,
          y: jackOverride?.y ?? desk.local_input_position_y,
        })
      }
      // Its rear aux in sockets are a third node (D9), placed by the server just
      // below the local panel until first moved. No sockets, no node.
      if (auxJackCount(desk, cables) > 0) {
        const auxOverride = positions.get(`console_aux:${desk.id}`)
        nodes.push({
          kind: 'console_aux',
          id: desk.id,
          x: auxOverride?.x ?? desk.aux_input_position_x,
          y: auxOverride?.y ?? desk.aux_input_position_y,
        })
      }
    }
    // Channels belonging to no desk keep a node of their own rather than
    // disappearing — the state an event is in after its only desk is
    // deleted, and it must stay patchable.
    if (orphanChannels.length > 0 || consoles.length === 0) {
      const override = positions.get('channel:0')
      nodes.push({ kind: 'channel', id: 0, x: override?.x ?? CHANNEL_RAIL_X, y: override?.y ?? nextY })
    }

    for (const sb of stageboxes) {
      const override = positions.get(`stagebox:${sb.id}`)
      nodes.push({ kind: 'stagebox', id: sb.id, x: override?.x ?? sb.input_position_x, y: override?.y ?? sb.input_position_y })
    }
    for (const sm of stageMultis) {
      const override = positions.get(`stage_multi:${sm.id}`)
      nodes.push({ kind: 'stage_multi', id: sm.id, x: override?.x ?? sm.input_position_x, y: override?.y ?? sm.input_position_y })
    }
    for (const device of devices) {
      const override = positions.get(`device:${device.id}`)
      nodes.push({ kind: 'device', id: device.id, x: override?.x ?? device.position_x, y: override?.y ?? device.position_y })
    }
    return nodes
  }, [consoles, orphanChannels, stageboxes, stageMultis, devices, positions, cables])

  /*
    Where the plane starts (Slice 37 R4).

    A node may sit left of or above every other one — the approved answer to "should a
    node be draggable into negative space" was yes, because a floor at zero is an
    arbitrary limit. But panning is the platform's own scrolling and a scroll container
    has no negative side, so the origin the plane counts from is derived from the content
    instead of fixed at 0,0. A node is drawn at `x - origin.x`.
  */
  const origin = useMemo(() => planeOrigin(layout), [layout])

  /* Opening where it was last left on this device, and remembering where that is. */
  const { onScroll: rememberView } = usePlaneView({
    eventId,
    tab: 'inputs',
    wrapperRef,
    zoom,
    zoomProp,
    origin,
    content,
    ready,
    onZoom: onZoomChange,
  })

  /*
    The plane's extent, read back off the DOM after each layout.

    `scrollWidth`/`scrollHeight` on the positioned content element account for its
    absolutely positioned descendants, so this is the exact box the nodes occupy — port
    counts, rail lengths and all — without a second implementation of how tall a node is.
  */
  useLayoutEffect(() => {
    const el = nodesRef.current
    if (!el) return
    const width = el.scrollWidth
    const height = el.scrollHeight
    setContent((current) => (current.width === width && current.height === height ? current : { width, height }))
  }, [layout, sources, channels, consoles, stageboxes, stageMultis, devices, hidden, cables])


  /*
    Keeping the view still while the plane grows under it (R4).

    The origin is derived from the content, so dragging one node past the left edge moves
    **every other node's** DOM offset by the same delta. Without this the whole graph
    lurches sideways under the finger that is holding the node — once per frame, for as
    long as the drag keeps extending the plane.

    Read from the ref rather than a dependency so the effect sees the previous origin, and
    `+=` rather than `=` so it composes with momentum still running from the last flick.

    `lastOrigin` is seeded with the first origin and updated on every run including the
    early return, so this can never compose with `usePlaneView`'s absolute restore in one
    commit: by the time a restore happens the ref already agrees with the current origin.
  */
  const lastOrigin = useRef(origin)
  useLayoutEffect(() => {
    const el = wrapperRef.current
    const before = lastOrigin.current
    lastOrigin.current = origin
    if (!el || (before.x === origin.x && before.y === origin.y)) return
    const shift = originShift(before, origin, zoom)
    el.scrollLeft += shift.x
    el.scrollTop += shift.y
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin])

  useLayoutEffect(() => {
    const container = canvasRef.current
    if (!container) {
      setDrawn({ lines: [], tags: [], rings: [] })
      return
    }
    const containerRect = container.getBoundingClientRect()
    const centre = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect()
      return { x: (rect.left + rect.width / 2 - containerRect.left) / zoom, y: (rect.top + rect.height / 2 - containerRect.top) / zoom }
    }
    const ends: CableEnds<CableStyle>[] = []
    for (const cable of cables) {
      const fromEl = portEls.current.get(portKey(cable.from_kind, cable.from_id, cable.from_port, 'out'))
      const toEl = portEls.current.get(portKey(cable.to_kind, cable.to_id, cable.to_port, 'in'))
      if (!fromEl || !toEl) continue
      ends.push({
        id: cable.id,
        pairId: cable.pair_id,
        shape: cable.shape,
        // On this graph a Y's stereo end is the source jack, or the stereo channel it lands in.
        stereoEnd: cable.to_kind === 'channel' ? 'b' : 'a',
        a: centre(fromEl),
        b: centre(toEl),
        style: {
          hasItem: cable.cable_item_id != null,
          network: isCablelessEdge(cable.from_kind, cable.to_kind),
          color: derivedPortColor({ kind: cable.to_kind, id: cable.to_id, port: cable.to_port, direction: 'in', label: '' }, colorContext),
        },
      })
    }
    setDrawn(drawCables(ends))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cables, layout, zoom, content, sources, hidden])

  /*
    Whether a node matches the search term — **one** predicate, used both to dim and to
    aim the window (Slice 36 R6). Deriving the focused node from a second predicate is
    how the dimmed set and the window's target come to disagree.
  */
  const matchesNode = useCallback(
    (node: NodeLayout): boolean => {
      if (!search.trim()) return true
      switch (node.kind) {
        case 'source':
          return sources.some((source) => matchesSearch(search, source.name, micLabel(source)))
        case 'stagebox': {
          const sb = stageboxes.find((candidate) => candidate.id === node.id)
          return !!sb && matchesSearch(search, sb.name, sb.model)
        }
        case 'stage_multi': {
          const sm = stageMultis.find((candidate) => candidate.id === node.id)
          return !!sm && matchesSearch(search, sm.name)
        }
        case 'device': {
          const device = devices.find((candidate) => candidate.id === node.id)
          return !!device && matchesSearch(search, device.name)
        }
        case 'console_local': {
          const deskFor = consoles.find((candidate) => candidate.id === node.id)
          return !!deskFor && matchesSearch(search, deskFor.name, 'local')
        }
        case 'console_aux': {
          const deskFor = consoles.find((candidate) => candidate.id === node.id)
          return !!deskFor && matchesSearch(search, deskFor.name, 'aux')
        }
        default: {
          // A desk's own channel rail, or the box holding channels with no desk. It
          // matches when any channel on it does — the rows are inside the node, so the
          // node is what the window can be aimed at.
          const owned = node.id === 0 ? orphanChannels : channels.filter((channel) => channel.console_id === node.id)
          return owned.some((channel) => matchesSearch(search, channel.channel_number, channel.channel_name, channel.notes))
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [search, sources, stageboxes, stageMultis, devices, consoles, channels, orphanChannels],
  )

  const lastFocused = useRef('')
  /*
    The window follows the search (Slice 36 FR-030), at **every** width.

    On a 1180 px desk, dimming the rest is a highlight. In a 341 px window over an 820 px
    graph it has to be a direction, or the match is dimmed-in somewhere you cannot see —
    and a 60-channel graph scrolls on a desk too, which is why this is not guarded on
    reach. A node already comfortably in view does not move the window.
  */
  useEffect(() => {
    const el = wrapperRef.current
    if (!el || !search.trim()) {
      lastFocused.current = ''
      return
    }
    const target = firstMatch(layout, matchesNode)
    if (!target) return
    /*
      Only when the *answer* changes. `layout` gets a new identity on every node
      position update, so without this a term left in the search box would re-aim the
      window on every frame of a desktop drag — the search would fight the hand.
    */
    const key = `${target.kind}:${target.id}`
    if (key === lastFocused.current) return
    lastFocused.current = key
    const { left, top } = focusOffset({ x: target.x - origin.x, y: target.y - origin.y }, {
      zoom,
      viewportW: el.clientWidth,
      viewportH: el.clientHeight,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      nodeW: NODE_WIDTH,
      contentW: plane.width * zoom,
      contentH: plane.height * zoom,
    })
    el.scrollTo({ left, top, behavior: 'smooth' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, layout, zoom])

  /*
    And a selection made on a phone is scrolled clear of the inspector, which rises from
    the bottom edge and would otherwise cover the box you just tapped (FR-019). Half the
    window is the sheet's own natural height for these fields; the arithmetic clamps, so
    an over-estimate costs nothing.
  */
  useEffect(() => {
    const el = wrapperRef.current
    if (!isMobile || !el || !selection) return
    const target = layout.find((node) => node.kind === selection.kind && (node.kind === 'source' || node.id === selection.id))
    if (!target) return
    const { left, top } = focusOffset({ x: target.x - origin.x, y: target.y - origin.y }, {
      zoom,
      viewportW: el.clientWidth,
      viewportH: el.clientHeight,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      nodeW: NODE_WIDTH,
      clearBottom: el.clientHeight / 2,
      contentW: plane.width * zoom,
      contentH: plane.height * zoom,
    })
    el.scrollTo({ left, top, behavior: 'smooth' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, isMobile])

  /*
    Pinch, about the midpoint of the contacts (patterns.md §7f). The tab owns the zoom,
    so this reports where the window has to land and the caller sets the scale.
  */
  /*
    Pinch, about the midpoint of the contacts (patterns.md §7f).

    The correction is **stashed and applied after the new scale has been laid out**, not
    written beside the state update. Setting `scrollLeft` while the content box is still
    at the old scale hands the browser an offset it clamps to the old maximum — and
    starting from *fit* the old maximum is ~0, so every frame of a pinch-in would be
    clamped away and the graph would slide out from under the fingers. That is precisely
    the failure `usePinchZoom` exists to prevent, one layer up from where it was fixed.
  */
  const pendingAnchor = useRef<{ target: number; logicalX: number; logicalY: number; pointX: number; pointY: number } | null>(null)
  const onPinch = useCallback(
    (next: number, anchor: { logicalX: number; logicalY: number; pointX: number; pointY: number }) => {
      pendingAnchor.current = { ...anchor, target: next }
      onZoomChange?.(next)
    },
    [onZoomChange],
  )
  useLayoutEffect(() => {
    const el = wrapperRef.current
    const pending = pendingAnchor.current
    if (!el || !pending) return
    /*
      **The scale this anchor was computed for**, and it is checked rather than assumed.

      A pinch emits on every pointer move with no equality test, so the moment it reaches
      either end of `[fit, 1]` — which is the normal way a pinch finishes, over a range
      this short — `setZoom` is a no-op, React bails, and this effect never runs. The
      anchor would then sit in the ref until the *next* zoom change from any source, and
      a tap on the bar's `+` would re-scroll the window to a midpoint from a gesture that
      finished minutes ago.

      Cleared either way: a stale anchor is dropped rather than applied late.
    */
    pendingAnchor.current = null
    if (pending.target !== zoom) return
    el.scrollLeft = pending.logicalX * zoom - pending.pointX
    el.scrollTop = pending.logicalY * zoom - pending.pointY
  }, [zoom])
  usePinchZoom(wrapperRef, { enabled: isMobile, zoom, min: fit, max: 1, onZoom: onPinch })

  function persistPosition(kind: PortRef['kind'], id: number, x: number, y: number) {
    const onError = (e: unknown) => setError(e instanceof Error ? e.message : 'Failed to save position')
    if (kind === 'channel') {
      if (id === 0) {
        // The node holding channels with no desk. It moves for the session — the
        // canvas's own `positions` map already holds it — but there is no row to
        // store it on, so nothing is persisted (Slice 24 FR-006, research.md R4).
        return
      }
      moveConsoleMutation.mutate({ id, x, y }, { onError })
      return
    }
    if (kind === 'console_local') {
      moveConsoleJacksMutation.mutate({ id, x, y }, { onError })
      return
    }
    if (kind === 'console_aux') {
      moveConsoleAuxMutation.mutate({ id, x, y }, { onError })
      return
    }
    if (kind === 'stagebox') {
      // The position alone: a whole box copied from this render could write back
      // a count the Rig drawer has just changed (D8).
      moveStageboxMutation.mutate({ id, data: { input_position_x: x, input_position_y: y } }, { onError })
      return
    }
    if (kind === 'stage_multi') {
      const sm = stageMultis.find((s) => s.id === id)
      if (!sm) return
      moveStageMultiMutation.mutate({ id, data: { ...sm, input_position_x: x, input_position_y: y } }, { onError })
      return
    }
    const device = devices.find((d) => d.id === id)
    if (!device) return
    moveDeviceMutation.mutate({ id, device: { ...device, position_x: x, position_y: y } }, { onError })
  }

  /*
    Tap versus pan (Slice 36 R5).

    Slice 35 found this exact defect on the stage plot: a thumb on a riser opened the
    riser instead of panning, so the plot could only be moved from empty floor. Here the
    pan is the platform's, so the threshold is all that is needed — but the browser
    cancels pointer events once it takes over a scroll, so the scroll offset is checked
    as well as the movement. Either signal means the press was a pan.
  */
  const press = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const moved = useRef(false)

  function beginPress(event: ReactPointerEvent) {
    const el = wrapperRef.current
    press.current = { x: event.clientX, y: event.clientY, left: el?.scrollLeft ?? 0, top: el?.scrollTop ?? 0 }
    moved.current = false
  }
  function trackPress(event: ReactPointerEvent) {
    const start = press.current
    if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 3) moved.current = true
  }
  /* `pointercancel` is the browser saying *I have taken this gesture as a scroll*, and it
     is the only signal that is certain: once it fires, `pointermove` stops, so a flick
     whose scroll has not yet started would otherwise read as a clean tap. */
  function cancelPress() {
    moved.current = true
  }
  function pressWasPan(): boolean {
    if (moved.current) return true
    const el = wrapperRef.current
    const start = press.current
    return !!el && !!start && (Math.abs(el.scrollLeft - start.left) > 3 || Math.abs(el.scrollTop - start.top) > 3)
  }
  /** A selection handler that yields to the pan. Every `onSelect` on this canvas goes through it. */
  const onTap = (select: () => void) => () => {
    if (pressWasPan()) return
    select()
  }

  function startNodeDrag(kind: PortRef['kind'], id: number, event: ReactPointerEvent) {
    // Two statements, never one expression: the first is a **gesture** withheld by reach
    // and the second is a **permission** withheld by role, and `audit.md`'s own rule is
    // that the two never share an expression (P9, §7g).
    if (!spatial) return
    if (readOnly) return
    const node = layout.find((n) => n.kind === kind && n.id === id)
    if (!node) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const startX = event.clientX
    const startY = event.clientY
    // `start`, not `origin`: the plane has an origin of its own now, and two different
    // meanings for that word in one function is how the wrong one gets used.
    const start = { x: node.x, y: node.y }
    let latest = start
    const key = `${kind}:${id}`

    function onMove(moveEvent: PointerEvent) {
      // Node positions live in the canvas's unscaled logical coordinate
      // space, but pointer movement is measured in real screen pixels —
      // dividing by the current zoom converts back to the matching
      // logical delta (mirrors the Output graph's own canvas).
      //
      // Unclamped in both axes since Slice 37. There is no lane to stay inside and no
      // floor at zero: a node dragged past the edge extends the plane instead (FR-005).
      const dx = (moveEvent.clientX - startX) / zoom
      const dy = (moveEvent.clientY - startY) / zoom
      latest = { x: start.x + dx, y: start.y + dy }
      setPositions((current) => new Map(current).set(key, latest))
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      persistPosition(kind, id, latest.x, latest.y)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function findPortAtPoint(x: number, y: number): PortRef | undefined {
    const el = document.elementFromPoint(x, y)?.closest('[data-port-key]')
    const key = el?.getAttribute('data-port-key')
    if (!key) return undefined
    const parsed = parsePortKey(key)
    if (!parsed) return undefined
    return resolvePortRef(parsed.kind, parsed.id, parsed.port, parsed.direction, portContext)
  }

  // A stereo Source's second port, connected while its first port already
  // carries a real cable's item — the two runs are typically one
  // physical splitter cable, so the picker offers that same item as a
  // one-click suggestion (research.md R6); picking a different item, or
  // none, stays available.
  function suggestedSplitterItem(from: PortRef): number | undefined {
    if (from.kind !== 'source') return undefined
    const source = sources.find((s) => s.id === from.id)
    if (!source || source.width !== 'stereo') return undefined
    const otherPort = from.port === 0 ? 1 : 0
    return cableAtPort('source', from.id, otherPort, 'out', cables)?.cable_item_id ?? undefined
  }

  function attemptConnect(from: PortRef, to: PortRef) {
    setError(null)
    if (isCablelessEdge(from.kind, to.kind)) {
      createCableMutation.mutate(
        { from_kind: from.kind as InputCable['from_kind'], from_id: from.id, from_port: from.port, to_kind: to.kind as InputCable['to_kind'], to_id: to.id, to_port: to.port },
        { onError: (e) => setError(e instanceof Error ? e.message : 'Failed to connect') },
      )
      return
    }
    setPickerPair({ from, to, suggestedItemId: suggestedSplitterItem(from) })
  }

  const swallowClick = useRef(false)

  function handlePortClick(port: PortRef) {
    // A port is drawn, never a target (patterns.md §7f). Nothing selects, nothing
    // connects, and the cable info dialog behind this is unreachable with it.
    if (!spatial) return
    setError(null)
    // A Source's port is a physical origin, not a physical jack that can
    // carry only one run — clicking it always starts (or completes) a
    // connection, even if it already carries a cable (fan-out). Every
    // other kind shows the existing cable's info on a plain click instead, but
    // for the desk's side of a jack, which may feed several channels: those
    // routes are read and taken out at the channel.
    // A Y with R not landed is taken up again from its stereo jack — a one-jack
    // source's too, though a source otherwise fans out.
    const half = readOnly ? undefined : halfLandedY(port, cables, gesture.isPair(port))
    if (half) {
      const other =
        half.from_kind === port.kind && half.from_id === port.id
          ? resolvePortRef(half.to_kind, half.to_id, half.to_port, 'in', portContext)
          : resolvePortRef(half.from_kind, half.from_id, half.from_port, 'out', portContext)
      gesture.resume(half.id, port, other)
      return
    }
    // A stereo jack is both of its ports: either carrying a cable makes it taken.
    const taken = port.kind === 'source' || (feedsSeveral(port) && !readOnly) ? undefined : jackPortsOf(port).map((p) => cableAtPort(port.kind, port.id, p, port.direction, cables)).find(Boolean)
    if (taken) {
      if (gesture.open) {
        setError(`${port.jack?.label ?? port.label} already has a cable. A jack takes one.`)
        return
      }
      setInfoCable(taken)
      return
    }
    if (readOnly) return
    gesture.click(port)
  }

  /** A dot's click: mouse, pen and keyboard all arrive here, once. */
  function handlePortPress(port: PortRef) {
    if (!swallowClick.current) handlePortClick(port)
  }

  function handlePortPointerDown(port: PortRef, event: ReactPointerEvent) {
    // Not stopped, and not handled: the press belongs to the pan.
    if (!spatial) return
    event.stopPropagation()
    if (!feedsSeveral(port) && jackPortsOf(port).some((p) => isPortConnected(port.kind, port.id, p, port.direction, cables))) {
      handlePortClick(port)
      return
    }
    if (readOnly) return
    const startX = event.clientX
    const startY = event.clientY
    let dragged = false

    // The ghost waits for a real drag. It hides the pending banner, and a banner
    // collapsing mid-press moves the canvas from under the pointer, so the click
    // never reaches the dot (D10).
    function onMove(moveEvent: PointerEvent) {
      if (!dragged && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) > 4) dragged = true
      if (dragged) setDragGhost({ from: port, x: moveEvent.clientX, y: moveEvent.clientY })
    }
    function onUp(upEvent: PointerEvent) {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDragGhost(null)
      // A press that stayed put is a click, and the dot's own click event handles it.
      // Handling it here too ran it twice: the second found the jack pending and
      // cancelled it (D10).
      if (!dragged) return
      // The click that can follow a drag released on its own dot is not a click.
      swallowClick.current = true
      setTimeout(() => (swallowClick.current = false))
      const target = findPortAtPoint(upEvent.clientX, upEvent.clientY)
      if (!target || target.direction === port.direction) return
      if (target.kind === port.kind && target.id === port.id && target.port === port.port) return
      if (!feedsSeveral(target) && jackPortsOf(target).some((p) => isPortConnected(target.kind, target.id, p, target.direction, cables))) {
        setError(`${target.jack?.label ?? target.label} is already connected — disconnect it first.`)
        return
      }
      gesture.drop(port, target)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const [ghostPath, setGhostPath] = useState<string | null>(null)
  useLayoutEffect(() => {
    if (!dragGhost || !canvasRef.current) {
      setGhostPath(null)
      return
    }
    const fromEl = portEls.current.get(portKey(dragGhost.from.kind, dragGhost.from.id, dragGhost.from.port, dragGhost.from.direction))
    if (!fromEl) {
      setGhostPath(null)
      return
    }
    const containerRect = canvasRef.current.getBoundingClientRect()
    const fromRect = fromEl.getBoundingClientRect()
    const x1 = (fromRect.left + fromRect.width / 2 - containerRect.left) / zoom
    const y1 = (fromRect.top + fromRect.height / 2 - containerRect.top) / zoom
    const x2 = (dragGhost.x - containerRect.left) / zoom
    const y2 = (dragGhost.y - containerRect.top) / zoom
    const dx = Math.max(60, Math.abs(x2 - x1) / 2)
    setGhostPath(`M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`)
  }, [dragGhost, zoom])

  return (
    <div className={isMobile ? 'flex min-h-0 flex-1 flex-col' : 'flex grow flex-col'}>
      {error && <div className="border-b border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[11px] text-red-300">{error}</div>}
      {gesture.status && !dragGhost && (
        <div className="border-b border-amber-500/30 bg-amber-500/[0.05] px-3 py-1.5 text-[11px] text-amber-300">{gesture.status}</div>
      )}
      {/* On a desk the row takes what the window has left. `contain: size` is what makes that
          possible: neither the plane nor a long inspector adds to the row's height, so they
          scroll in their own boxes and the page gets no scrollbar. */}
      <div className={isMobile ? 'flex min-h-0 flex-1 flex-col' : 'flex min-h-[320px] grow gap-3 [contain:size]'}>
      {/*
        The viewport. On a phone it is `overflow: auto` and nothing else — the pan is the
        platform's own scrolling, with momentum, both axes and unbounded, which is better
        than anything we would write and is available only because §7g withholds the
        gestures that would compete for the same finger (Slice 36 R4). `touch-action`
        leaves one finger to the browser and the two-finger case to `usePinchZoom`.
      */}
      <div
        ref={wrapperRef}
        className={isMobile ? 'min-h-0 flex-1 overflow-auto' : 'min-w-0 flex-1 overflow-auto'}
        onPointerDown={isMobile ? beginPress : undefined}
        onPointerCancel={isMobile ? cancelPress : undefined}
        onPointerMove={isMobile ? trackPress : undefined}
        onScroll={rememberView}
        style={isMobile ? { touchAction: 'pan-x pan-y' } : undefined}
      >
        {/*
          The scrolled box, sized to the plane at the current scale, and inside it the
          plane itself at its logical size.

          Both are sized, and the inner one **must** be. A block element with `width: auto`
          lays out at its parent's width — already `plane.width * zoom` — and then paints
          through `scale(zoom)` at `plane.width * zoom²`, so above 100 % the transformed box
          overflows the sized one and the wrapper gains up to half a plane of empty scroll.
          Stating the logical size makes the painted size exactly the parent's.

          This element is **not** what the extent is measured from — that is `nodesRef`
          below, for the reason given at its own site.

          No lane bands. They were three regions computed from the canvas width, and there
          is no canvas width any more — but the reason they are gone rather than pinned to
          constants is that a band saying *Rig* is a claim about where nodes are, and
          nothing constrains that now (Slice 37 FR-013, research.md R7).
        */}
        <div style={{ width: plane.width * zoom, height: plane.height * zoom }}>
          <div ref={canvasRef} className="relative" style={{ width: plane.width, height: plane.height, transform: `scale(${zoom})`, transformOrigin: '0 0' }}>
            <svg className="pointer-events-none absolute left-0 top-0" width={plane.width} height={plane.height}>
              {/* Two independent encodings (Slice 23): hue says which channel this
                  run reaches, dash pattern says what kind of link it is — so a
                  network hop can wear its channel's colour and still read as a
                  network hop, which a fixed cyan could not. */}
              {drawn.lines.map((line) => (
                <path key={line.key} d={line.d} fill="none" {...cableStroke(line.style, zoom)} />
              ))}
              <CableTags tags={drawn.tags} rings={drawn.rings} zoom={zoom} />
              {ghostPath && <path d={ghostPath} fill="none" stroke="#f59e0b" strokeWidth={2 / zoom} strokeDasharray={`${5 / zoom} ${4 / zoom}`} opacity={0.85} />}
            </svg>
            {/*
              The measured element, and it holds **only the nodes** (Slice 37, review).

              Two things would otherwise feed the measurement its own previous answer. The
              `<svg>` above is sized to the plane, and a positioned child contributes its
              own edge to `scrollWidth` — so the extent could grow and never shrink, and a
              node dragged back from the far right would leave the space behind. And a
              *block* element inherits its parent's width, so its `scrollWidth` has a floor
              of the outer box's `plane.width * zoom`, which above 100 % inflates on every
              remeasure. Absolutely positioned with no width, this element shrink-to-fits
              over nothing — abs-positioned children do not contribute — so its scroll area
              is exactly the nodes, and nothing derived from the previous answer.
            */}
            <div ref={nodesRef} className="absolute left-0 top-0">
            {layout.map((node) => {
              if (node.kind === 'source') {
                return (
                  <SourcesNode
                    key="sources"
                    x={node.x - origin.x}
                    y={node.y - origin.y}
                    sources={sources}
                    cables={cables}
                    pendingPort={pendingPort}
                    onPortClick={handlePortPress}
                    onPortPointerDown={handlePortPointerDown}
                    registerPort={registerPort}
                    colorContext={colorContext}
                    search={search}
                    micLabel={micLabel}
                    selectedId={selection?.kind === 'source' ? selection.id : undefined}
                    onSelect={(source) => onTap(() => onSelectionChange({ kind: 'source', id: source.id }))()}
                    // Reach and role, kept apart as in `startNodeDrag`.
                    onMove={!spatial ? undefined : readOnly ? undefined : moveSource}
                    onAdd={readOnly ? undefined : () => addSourceMutation.mutate()}
                  />
                )
              }
              if (node.kind === 'console_local') {
                const desk = consoles.find((c) => c.id === node.id)
                if (!desk) return null
                return (
                  <LocalJackNode
                    key={`jacks-${desk.id}`}
                    x={node.x - origin.x}
                    y={node.y - origin.y}
                    desk={desk}
                    cables={cables}
                    hidden={hidden}
                    pendingPort={pendingPort}
                    onPortClick={handlePortPress}
                    onPortPointerDown={handlePortPointerDown}
                    registerPort={registerPort}
                    colorContext={colorContext}
                    /* Gated on `spatial` alone; the role is handled inside
                       `startNodeDrag`. The outputs canvas gates on both, in a
                       `dragHandle` helper, because it already passed `undefined` for a
                       read-only role at the call site — so the two express one rule in
                       two shapes. Each preserves its own desktop markup, which is why
                       neither was made to match the other. */
                    onDragStart={spatial ? (e) => startNodeDrag('console_local', desk.id, e) : undefined}
                    selected={selection?.kind === 'console_local' && selection.id === desk.id}
                    onSelect={onTap(() => onSelectionChange({ kind: 'console_local', id: desk.id }))}
                    dimmed={!matchesNode(node)}
                  />
                )
              }
              if (node.kind === 'console_aux') {
                const desk = consoles.find((c) => c.id === node.id)
                if (!desk) return null
                return (
                  <AuxJackNode
                    key={`aux-${desk.id}`}
                    x={node.x - origin.x}
                    y={node.y - origin.y}
                    desk={desk}
                    cables={cables}
                    hidden={hidden}
                    pendingPort={pendingPort}
                    onPortClick={handlePortPress}
                    onPortPointerDown={handlePortPointerDown}
                    registerPort={registerPort}
                    colorContext={colorContext}
                    onDragStart={spatial ? (e) => startNodeDrag('console_aux', desk.id, e) : undefined}
                    selected={selection?.kind === 'console_aux' && selection.id === desk.id}
                    onSelect={onTap(() => onSelectionChange({ kind: 'console_aux', id: desk.id }))}
                    dimmed={!matchesNode(node)}
                  />
                )
              }
              if (node.kind === 'channel') {
                // id 0 is the node for channels belonging to no desk; anything
                // else is a desk's own channel rail (see the layout above).
                const desk = node.id === 0 ? undefined : consoles.find((c) => c.id === node.id)
                if (node.id !== 0 && !desk) return null
                return desk ? (
                  <ConsoleNode
                    key={`desk-${desk.id}`}
                    x={node.x - origin.x}
                    y={node.y - origin.y}
                    desk={desk}
                    model={deskModelOf(models, desk)}
                    channels={channels.filter((channel) => channel.console_id === desk.id)}
                    cables={cables}
                    pendingPort={pendingPort}
                    onPortClick={handlePortPress}
                    onPortPointerDown={handlePortPointerDown}
                    registerPort={registerPort}
                    colorContext={colorContext}
                    onDragStart={spatial ? (e) => startNodeDrag('channel', desk.id, e) : undefined}
                    selected={selection?.kind === 'channel' && selection.id === desk.id}
                    onSelect={onTap(() => onSelectionChange({ kind: 'channel', id: desk.id }))}
                    search={search}
                  />
                ) : (
                  <ChannelsNode
                    key="channels"
                    x={node.x - origin.x}
                    y={node.y - origin.y}
                    channels={orphanChannels}
                    cables={cables}
                    pendingPort={pendingPort}
                    onPortClick={handlePortPress}
                    onPortPointerDown={handlePortPointerDown}
                    registerPort={registerPort}
                    colorContext={colorContext}
                    onDragStart={spatial ? (e) => startNodeDrag('channel', 0, e) : undefined}
                    search={search}
                  />
                )
              }
              if (node.kind === 'stagebox') {
                const sb = stageboxes.find((s) => s.id === node.id)
                if (!sb) return null
                return (
                  <StageboxNode
                    key={`sb-${sb.id}`}
                    x={node.x - origin.x}
                    y={node.y - origin.y}
                    stagebox={sb}
                    cables={cables}
                    hidden={hidden}
                    pendingPort={pendingPort}
                    onPortClick={handlePortPress}
                    onPortPointerDown={handlePortPointerDown}
                    registerPort={registerPort}
                    onDragStart={spatial ? (e) => startNodeDrag('stagebox', sb.id, e) : undefined}
                    selected={selection?.kind === 'stagebox' && selection.id === sb.id}
                    onSelect={onTap(() => onSelectionChange({ kind: 'stagebox', id: sb.id }))}
                    colorContext={colorContext}
                    dimmed={!matchesNode(node)}
                  />
                )
              }
              if (node.kind === 'stage_multi') {
                const sm = stageMultis.find((s) => s.id === node.id)
                if (!sm) return null
                return (
                  <StageMultiNode
                    key={`sm-${sm.id}`}
                    x={node.x - origin.x}
                    y={node.y - origin.y}
                    stageMulti={sm}
                    cables={cables}
                    hidden={hidden}
                    pendingPort={pendingPort}
                    onPortClick={handlePortPress}
                    onPortPointerDown={handlePortPointerDown}
                    registerPort={registerPort}
                    onDragStart={spatial ? (e) => startNodeDrag('stage_multi', sm.id, e) : undefined}
                    selected={selection?.kind === 'stage_multi' && selection.id === sm.id}
                    onSelect={onTap(() => onSelectionChange({ kind: 'stage_multi', id: sm.id }))}
                    colorContext={colorContext}
                    dimmed={!matchesNode(node)}
                  />
                )
              }
              const device = devices.find((d) => d.id === node.id)
              if (!device) return null
              return (
                <DeviceNode
                  key={`dev-${device.id}`}
                  x={node.x - origin.x}
                  y={node.y - origin.y}
                  gap={unwired.has(device.id)}
                  device={device}
                  cables={cables}
                  hidden={hidden}
                  pendingPort={pendingPort}
                  onPortClick={handlePortPress}
                  onPortPointerDown={handlePortPointerDown}
                  registerPort={registerPort}
                  onDragStart={spatial ? (e) => startNodeDrag('device', device.id, e) : undefined}
                  selected={selection?.kind === 'device' && selection.id === device.id}
                  onSelect={onTap(() => onSelectionChange({ kind: 'device', id: device.id }))}
                  colorContext={colorContext}
                  dimmed={!matchesNode(node)}
                />
              )
            })}
            </div>
          </div>
        </div>
      </div>
      {selection && (
        <FlowInspector
          eventId={eventId}
          selection={selection}
          sources={sources}
          channels={channels}
          devices={devices}
          stageboxes={stageboxes}
          stageMultis={stageMultis}
          consoles={consoles}
          cables={cables}
          hidden={hidden}
          onHiddenChange={changeHidden}
          micItems={micItems}
          standItems={standItems}
          itemLabelById={itemLabelById}
          onClose={() => onSelectionChange(null)}
          onChanged={onChanged}
          onMoveSource={moveSource}
          readOnly={readOnly}
        />
      )}
      </div>

      {devices.length === 0 && stageboxes.length === 0 && stageMultis.length === 0 && (
        <p className="border-t border-zinc-800 px-3 py-1.5 text-[11px] text-zinc-500">
          No processing gear yet — click or drag from a source's port directly to a channel to start cabling. Boxes are declared in the Rig drawer.
        </p>
      )}

      {pickerGroup && (
        <CableItemPicker
          from={{ label: pickerGroup.labels[0] }}
          to={{ label: pickerGroup.labels[1] }}
          cableItems={pickableItems(cableItems, pickerGroup.shape)}
          onCancel={() => setPickerGroup(null)}
          onConfirm={(cableItemId) => {
            groupMutation.mutate({ shape: pickerGroup.shape, legs: pickerGroup.legs, cable_item_id: cableItemId }, { onError: failed })
            setPickerGroup(null)
          }}
        />
      )}
      {pickerPair && (
        <CableItemPicker
          from={pickerPair.from}
          to={pickerPair.to}
          suggestedItemId={pickerPair.suggestedItemId}
          cableItems={cableItems}
          onCancel={() => setPickerPair(null)}
          onConfirm={(cableItemId) => {
            createCableMutation.mutate(
              {
                from_kind: pickerPair.from.kind as InputCable['from_kind'],
                from_id: pickerPair.from.id,
                from_port: pickerPair.from.port,
                to_kind: pickerPair.to.kind as InputCable['to_kind'],
                to_id: pickerPair.to.id,
                to_port: pickerPair.to.port,
                cable_item_id: cableItemId,
              },
              { onError: (e) => setError(e instanceof Error ? e.message : 'Failed to connect') },
            )
            setPickerPair(null)
          }}
        />
      )}

      {infoCable && (
        <CableInfoDialog
          cable={infoCable}
          cableItems={cableItems}
          onClose={() => setInfoCable(null)}
          onChangeItem={(cableItemId) => {
            updateCableMutation.mutate({ id: infoCable.id, cableItemId })
            setInfoCable(null)
          }}
          onDelete={() => {
            deleteCableMutation.mutate(infoCable.id)
            setInfoCable(null)
          }}
          readOnly={readOnly}
        />
      )}
    </div>
  )
}

/**
 * Adapters over the shared graph primitives (Slice 25 FR-036). The two canvases
 * used to each hold their own copy of these, which is why their boxes drifted apart;
 * the drawing now lives in `graph/` and these only bind it to this graph's own
 * `PortRef` union, port keys and colour rule.
 */
function PortDot({ port, connected, selected, color, onClick, onPointerDown, registerRef, stereo }: {
  port: PortRef
  connected: boolean
  selected: boolean
  color?: string
  onClick: () => void
  onPointerDown: (e: ReactPointerEvent) => void
  registerRef: (el: HTMLElement | null) => void
  stereo?: boolean
}) {
  return (
    <SharedPortDot
      port={port}
      dataKey={portKey(port.kind, port.id, port.port, port.direction)}
      connected={connected}
      selected={selected}
      color={color}
      onClick={onClick}
      onPointerDown={onPointerDown}
      registerRef={registerRef}
      stereo={stereo}
    />
  )
}

function NodeShell({ x, y, title, badge, dimmed, selected, footer, footerAlarm, hidden, onDragStart, onDelete, onSelect, children }: {
  x: number
  y: number
  title: string
  badge?: string
  dimmed?: boolean
  selected?: boolean
  footer?: ReactNode
  footerAlarm?: boolean
  hidden?: { count: number; all: boolean }
  onDragStart?: (e: ReactPointerEvent) => void
  onDelete?: () => void
  onSelect?: () => void
  children: ReactNode
}) {
  return (
    <SharedNodeShell
      x={x}
      y={y}
      width={NODE_WIDTH}
      title={title}
      badge={badge}
      footer={footer}
      footerAlarm={footerAlarm}
      hidden={hidden}
      dimmed={dimmed}
      selected={selected}
      desk={badge === 'DESK'}
      onDragStart={onDragStart}
      onDelete={onDelete}
      onSelect={onSelect}
    >
      {children}
    </SharedNodeShell>
  )
}

interface ColorContext {
  channels: InputChannel[]
  devices: InputDevice[]
  stageboxes: Stagebox[]
  stageMultis: StageMulti[]
  cables: InputCable[]
}

function PortRow({ label, port, cables, pendingPort, onPortClick, onPortPointerDown, registerPort, align, colorContext, dimmed, gap }: {
  label: string
  port: PortRef
  cables: InputCable[]
  pendingPort: PendingTest
  onPortClick: (port: PortRef) => void
  onPortPointerDown: (port: PortRef, e: ReactPointerEvent) => void
  registerPort: (key: string) => (el: HTMLElement | null) => void
  align: 'left' | 'right'
  colorContext: ColorContext
  dimmed?: boolean
  gap?: boolean
}) {
  return (
    <SharedPortRow
      port={port}
      label={label}
      align={align}
      dimmed={dimmed}
      gap={gap}
      wiring={wiringFor(cables, pendingPort, colorContext, onPortClick, onPortPointerDown, registerPort)}
    />
  )
}

/** Binds this graph's cables, gesture state and colour rule to the shared rows. */
function wiringFor(
  cables: InputCable[],
  pendingPort: PendingTest,
  colorContext: ColorContext,
  onPortClick: (port: PortRef) => void,
  onPortPointerDown: (port: PortRef, e: ReactPointerEvent) => void,
  registerPort: (key: string) => (el: HTMLElement | null) => void,
): PortWiring {
  return {
    isConnected: (port) => isPortConnected(port.kind as PortRef['kind'], port.id, port.port, port.direction, cables),
    isPending: pendingPort,
    colorOf: (port) => derivedPortColor(port as PortRef, colorContext),
    keyOf: (port) => portKey(port.kind as PortRef['kind'], port.id, port.port, port.direction),
    onPortClick: (port) => onPortClick(port as PortRef),
    onPortPointerDown: (port, event) => onPortPointerDown(port as PortRef, event),
    registerPort,
  }
}

/**
 * The source rail (Slice 23 FR-027/FR-028), rebuilt to the mockup's row anatomy
 * (Slice 25 FR-032 to FR-035).
 *
 * One consolidated node of fixed-height rows rather than a card per source: at 54px
 * a card each, a 32-source festival patch is ~1,700px of lane and the graph stops
 * being readable exactly where it matters most. The saved space goes on information
 * the row previously lacked — the derived colour tape, the picked model, and phantom
 * power.
 *
 * Since Slice 37 the rail does **not** scroll inside itself — see the note at its own
 * body. It is a node on a plane, as tall as its contents.
 *
 * With `onMove` each row has a grip, and a line marks where a held one lands. The order is
 * the event's own; the inspector's Order field does the same without a drag.
 */
export function SourcesNode({ x, y, sources, cables, pendingPort, onPortClick, onPortPointerDown, registerPort, colorContext, search = '', micLabel, selectedId, onSelect, onMove, onAdd }: {
  x: number
  y: number
  sources: InputSource[]
  cables: InputCable[]
  pendingPort: PendingTest
  onPortClick: (port: PortRef) => void
  onPortPointerDown: (port: PortRef, e: ReactPointerEvent) => void
  registerPort: (key: string) => (el: HTMLElement | null) => void
  colorContext: ColorContext
  search?: string
  /** The picked mic's own name, or the connector for a line source. */
  micLabel: (source: InputSource) => string
  selectedId?: number
  onSelect?: (source: InputSource) => void
  /** Given: the rows can be dragged to another place. */
  onMove?: (move: SourceMove) => void
  /** Adds a source, from the rail's own footer where the mockup puts it. */
  onAdd?: () => void
}) {
  const wiring = wiringFor(cables, pendingPort, colorContext, onPortClick, onPortPointerDown, registerPort)
  const { containerRef, drag, start } = useSourceDrag(onMove)
  return (
    <div
      className={`absolute ${NODE_CHROME} ${NODE_BORDER} overflow-hidden`}
      style={{ left: x, top: y, width: NODE_WIDTH }}
    >
      <div className="flex h-5 items-center gap-1.5 border-b border-zinc-800 bg-zinc-950/60 px-1.5">
        <span className={`${MICRO_LABEL} text-zinc-400`}>Sources</span>
        <span className="ml-auto font-mono text-[10px] tabular-nums text-zinc-600">{sources.length}</span>
      </div>

      {/*
        No height cap and no scroll of its own since Slice 37. On a fixed-height canvas the
        cap earned its place; on a plane it is a second viewport nested inside the first —
        the finger that meant to pan scrolls the rail instead, and every cable landing on it
        has to be re-attached for a movement the plane could have expressed by panning. The
        rail is as tall as its contents and the plane scrolls (research.md R8).
      */}
      <div ref={containerRef} className="relative">
        {sources.map((source) => (
          <SourceRow
            key={source.id}
            source={source}
            wiring={wiring}
            colorContext={colorContext}
            dimmed={!matchesSearch(search, source.name, micLabel(source))}
            selected={selectedId === source.id}
            modelLabel={micLabel(source)}
            onSelect={onSelect ? () => onSelect(source) : undefined}
            held={drag?.id === source.id}
            onGrip={onMove ? (event) => start(source.id, event) : undefined}
          />
        ))}
        {drag?.line != null && <div className={SOURCE_DROP_LINE} style={{ top: drag.line }} />}
        {sources.length === 0 && <p className="px-1.5 py-1 text-[11px] text-zinc-600">No sources yet</p>}
      </div>

      {onAdd && (
        <div className="flex h-6 items-center border-t border-zinc-800 bg-zinc-950/60 px-1.5">
          <Button size="sm" variant="ghost" className="h-[18px] px-1.5 text-[10px]" onClick={onAdd}>
            <Plus className="mr-1 h-3 w-3" />Source
          </Button>
        </div>
      )}
    </div>
  )
}

/**
 * One source, one row: a full-height colour tape, the name, the model in quiet mono,
 * the 48 V bar, the port flush right. A stereo source is two port slots tall with
 * `L` above `R`, each side taking its own cable — which is what the data model has
 * always said, since `sourcePorts` returns two independently cablable ports.
 *
 * The tape runs the whole height of the row rather than sitting centred in it, which
 * is the single most visible difference from the mockup and a one-property fix
 * (`self-stretch`). It reads as the tape wrapped round the cable end, which is what
 * it stands for.
 *
 * Phantom power is a **red bar**, never a dot: every circle in this rail is a port
 * you can patch, so the indicator differs from one in both hue and shape.
 */
function SourceRow({ source, wiring, colorContext, dimmed, selected, modelLabel, onSelect, held, onGrip }: {
  source: InputSource
  wiring: PortWiring
  colorContext: ColorContext
  dimmed?: boolean
  selected?: boolean
  modelLabel: string
  onSelect?: () => void
  /** This row is being dragged. */
  held?: boolean
  onGrip?: (event: ReactPointerEvent) => void
}) {
  const all = sourcePorts(source)
  // One row per connector: a one-jack stereo source is one ringed dot carrying both ports.
  const oneJack = isOneJackSource(source)
  const ports = oneJack ? all.slice(0, 1) : all
  const tape = derivedSourceColor(source, colorContext)
  const stereo = ports.length > 1
  /*
    No `scrollIntoView` here since Slice 37.

    It was written for a rail with `max-h-[420px] overflow-y-auto` — "a selection arriving
    from the sheet may point at a row below the fold" — and FR-014 removed that cap. With
    no scroll container of its own, the nearest scrollable ancestor is the plane's viewport,
    so selecting a source would pan the whole graph *instantly*, and on a phone it would do
    it in the same commit as, and just before, the sheet-clearance `scrollTo({behavior:
    'smooth'})` that is supposed to own that scroll. The rail is now as tall as its
    contents, so there is no fold for a row to be below.
  */

  return (
    <div
      // The height is set here rather than in the token, one slot per port, so a
      // stereo source is genuinely twice as tall and its two dots cannot overlap.
      style={{ height: ports.length * SOURCE_ROW_HEIGHT }}
      data-source={source.id}
      className={`group/row ${SOURCE_ROW} transition-opacity ${dimmed ? 'opacity-30' : ''} ${selected || held ? 'bg-amber-500/10' : ''} last:border-b-0`}
    >
      <span aria-hidden className="w-[3px] shrink-0 self-stretch" style={{ backgroundColor: tape ?? TAPE_NEUTRAL }} />
      {onGrip && <RowGrip lifted={held} className={SOURCE_GRIP} onPointerDown={onGrip} />}
      <button type="button" onClick={onSelect} className={`flex min-w-0 flex-1 items-center gap-1.5 text-left ${onGrip ? '' : 'pl-1'}`} title={source.name}>
        <span className={`min-w-0 flex-1 truncate ${selected ? 'font-semibold text-zinc-50' : tape ? 'text-zinc-300' : 'text-zinc-400'}`}>
          {source.name}
        </span>
        <span className="max-w-[4.5rem] shrink-0 truncate font-mono text-[10px] text-zinc-500">{modelLabel}</span>
      </button>
      <span
        aria-label={source.phantom_power ? '48 V on' : '48 V off'}
        title={source.phantom_power ? '48 V phantom power on' : '48 V off'}
        className={source.phantom_power ? PHANTOM_BAR : PHANTOM_BAR_OFF}
      />
      <div className="flex shrink-0 flex-col justify-center">
        {ports.map((port) => (
          <div key={port.port} className="flex items-center justify-end gap-1" style={{ height: SOURCE_ROW_HEIGHT }}>
            {stereo && <span className="font-mono text-[9px] text-zinc-600">{port.port === 0 ? 'L' : 'R'}</span>}
            <PortDot
              port={oneJack ? { ...port, label: source.name } : port}
              connected={all.some((p) => wiring.isConnected(p))}
              selected={all.some((p) => wiring.isPending(p))}
              color={wiring.colorOf(port) ?? (oneJack ? wiring.colorOf(all[1]) : undefined)}
              onClick={() => wiring.onPortClick(port)}
              onPointerDown={(event) => wiring.onPortPointerDown(port, event)}
              registerRef={(el) => (oneJack ? all : [port]).forEach((p) => wiring.registerPort(portKey(p.kind, p.id, p.port, 'out'))(el))}
              stereo={oneJack}
            />
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Channels belonging to no desk — the state an event is in after its only desk
 * is deleted, or while it has several and a channel has not been assigned to one.
 *
 * Draggable like every other node (Slice 24 FR-006), but its position is
 * session-only: there is no row to store it on, and inventing a table for the
 * placement of a box that should usually be empty is speculative. What matters is
 * that it can always be moved off whatever it landed on.
 */
function ChannelsNode({ x, y, channels, cables, pendingPort, onPortClick, onPortPointerDown, registerPort, colorContext, onDragStart, search = '' , selected, onSelect }: {
  x: number
  y: number
  channels: InputChannel[]
  cables: InputCable[]
  pendingPort: PendingTest
  onPortClick: (port: PortRef) => void
  onPortPointerDown: (port: PortRef, e: ReactPointerEvent) => void
  registerPort: (key: string) => (el: HTMLElement | null) => void
  colorContext: ColorContext
  onDragStart?: (e: ReactPointerEvent) => void
  search?: string
  selected?: boolean
  onSelect?: () => void
}) {
  const ports = channels.flatMap((channel) => channelPorts(channel))
  const dimmedIds = new Set(
    channels.filter((channel) => !matchesSearch(search, channel.channel_number, channel.channel_name, channel.notes)).map((channel) => channel.id),
  )
  return (
    <NodeShell x={x} y={y} title="No desk" badge={channels.length > 0 ? String(channels.length) : undefined} onDragStart={onDragStart} selected={selected} onSelect={onSelect}>
      {ports.map((port) => (
        <PortRow key={portKey(port.kind, port.id, port.port, 'in')} label={port.label} port={port} cables={cables} pendingPort={pendingPort} onPortClick={onPortClick} onPortPointerDown={onPortPointerDown} registerPort={registerPort} align="left" colorContext={colorContext} dimmed={dimmedIds.has(port.id)} />
      ))}
      {ports.length === 0 && <p className="px-1.5 text-[11px] text-zinc-600">No channels without a desk</p>}
    </NodeShell>
  )
}

/**
 * The desk on the input graph (Slice 23): its channel strips. Where the Channels
 * rail used to be an anonymous list, it now belongs to a named desk with a stated
 * capacity — which is what makes "15 / 96 in" sayable at all.
 *
 * Its local jacks used to be drawn here too, as a second block of input-side
 * ports after a divider. That made them a dead end — a cable could land on one
 * and never leave it — so since Slice 24 they are their own node
 * (`LocalJackNode`).
 */
export function ConsoleNode({ x, y, desk, model, channels, cables, pendingPort, onPortClick, onPortPointerDown, registerPort, colorContext, onDragStart, search = '' , selected, onSelect }: {
  x: number
  y: number
  desk: Console
  /** For the aux run's fill; Generic while the model list loads. */
  model: DeskModel
  channels: InputChannel[]
  cables: InputCable[]
  pendingPort: PendingTest
  onPortClick: (port: PortRef) => void
  onPortPointerDown: (port: PortRef, e: ReactPointerEvent) => void
  registerPort: (key: string) => (el: HTMLElement | null) => void
  colorContext: ColorContext
  onDragStart?: (e: ReactPointerEvent) => void
  search?: string
  selected?: boolean
  onSelect?: () => void
}) {
  // Aux strips are a run of their own below the channels, as the desk and the
  // Sheet keep them (user, 2026-10-21; components.md §2, a node's runs).
  const ordered = orderChannels(channels)
  const main = ordered.filter((channel) => poolOf(channel) !== 'aux')
  const aux = ordered.filter((channel) => poolOf(channel) === 'aux')
  const dimmedIds = new Set(
    channels.filter((channel) => !matchesSearch(search, channel.channel_number, channel.channel_name, channel.notes)).map((channel) => channel.id),
  )
  // The footer counts the main run only: aux strips are their own pool, never the inputs.
  const over = desk.input_count > 0 && main.length > desk.input_count
  const rows = (run: InputChannel[]) =>
    run.flatMap((channel) => channelPorts(channel)).map((port) => (
      <PortRow key={portKey(port.kind, port.id, port.port, 'in')} label={port.label} port={port} cables={cables} pendingPort={pendingPort} onPortClick={onPortClick} onPortPointerDown={onPortPointerDown} registerPort={registerPort} align="left" colorContext={colorContext} dimmed={dimmedIds.has(port.id)} />
    ))

  return (
    <NodeShell
      x={x}
      y={y}
      title={desk.name || 'Console'}
      badge="DESK"
      onDragStart={onDragStart}
      selected={selected}
      onSelect={onSelect}
      footerAlarm={over}
      footer={
        <>
          {main.length}
          {desk.input_count > 0 ? ` / ${desk.input_count}` : ''} in
          {desk.local_input_count > 0 ? ` · local ${desk.local_input_count}` : ''}
        </>
      }
    >
      {rows(main)}
      {aux.length > 0 && (
        <div className={`${NODE_RUN} ${aux.every((channel) => dimmedIds.has(channel.id)) ? 'opacity-30' : ''}`}>
          <span className={MICRO_LABEL}>Aux in</span>
          <span className={NODE_RUN_FILL}>
            {poolUsage(model, channels, 'aux')}/{poolCapacity(model, desk, 'aux')}
          </span>
        </div>
      )}
      {rows(aux)}
      {channels.length === 0 && <p className="px-1.5 text-[11px] text-zinc-600">No channels on this desk yet</p>}
    </NodeShell>
  )
}

/**
 * A desk's own input jacks, as their own node (Slice 24 FR-008/FR-009).
 *
 * Deliberately the same two-column shape as `StageboxNode` below: a cable lands
 * on a jack on the left, and the desk's own routing carries that same jack on to
 * a channel from the right. Drawn identically because it *is* the same thing to
 * the graph — which is what lets a planner pick either without learning a second
 * idiom (FR-009).
 *
 * It lives in the processing lane rather than beside the desk's strips because
 * the two ports of one pass-through must be on opposite edges of the node for
 * their cable to be drawable at all: inside one box the run would have to loop
 * right, back across the box, and in from the left (research.md R6).
 */
function LocalJackNode({ x, y, desk, cables, hidden, pendingPort, onPortClick, onPortPointerDown, registerPort, colorContext, onDragStart, dimmed , selected, onSelect }: {
  x: number
  y: number
  desk: Console
  cables: InputCable[]
  hidden: HiddenPort[]
  pendingPort: PendingTest
  onPortClick: (port: PortRef) => void
  onPortPointerDown: (port: PortRef, e: ReactPointerEvent) => void
  registerPort: (key: string) => (el: HTMLElement | null) => void
  colorContext: ColorContext
  onDragStart?: (e: ReactPointerEvent) => void
  dimmed?: boolean
  selected?: boolean
  onSelect?: () => void
}) {
  const { inputs, outputs } = consoleLocalPorts(desk, localJackCount(desk, cables))
  const group = portGroup({ graph: 'input', kind: 'console_local', id: desk.id }, 'both', localJackCount(desk, cables), cables, hidden)
  const wiring = wiringFor(cables, pendingPort, colorContext, onPortClick, onPortPointerDown, registerPort)
  return (
    <NodeShell x={x} y={y} title={desk.name || 'Console'} badge="LOCAL" onDragStart={onDragStart} dimmed={dimmed} selected={selected} onSelect={onSelect} hidden={hiddenSummary([group])}>
      {drawnPorts(group).map(({ port, gap }) => (
        <SplitPortRow
          key={port}
          inPort={inputs[port]}
          outPort={outputs[port]}
          label={String(port + 1)}
          // Past the model's count: kept from before a switch, and said so (B2).
          over={port >= desk.local_input_count}
          gap={gap}
          wiring={wiring}
        />
      ))}
    </NodeShell>
  )
}

/**
 * A desk's rear aux in sockets (D9) — LocalJackNode's shape, its own node so
 * neither count takes in the other. Badged LOCAL AUX: they are the desk's own
 * sockets, not a box on stage (user, 2026-10-21).
 */
export function AuxJackNode({ x, y, desk, cables, hidden, pendingPort, onPortClick, onPortPointerDown, registerPort, onDragStart, colorContext, dimmed, selected, onSelect }: {
  x: number
  y: number
  desk: Console
  cables: InputCable[]
  hidden: HiddenPort[]
  pendingPort: PendingTest
  onPortClick: (port: PortRef) => void
  onPortPointerDown: (port: PortRef, e: ReactPointerEvent) => void
  registerPort: (key: string) => (el: HTMLElement | null) => void
  colorContext: ColorContext
  onDragStart?: (e: ReactPointerEvent) => void
  dimmed?: boolean
  selected?: boolean
  onSelect?: () => void
}) {
  const { inputs, outputs } = consoleAuxPorts(desk, auxJackCount(desk, cables))
  const group = portGroup({ graph: 'input', kind: 'console_aux', id: desk.id }, 'both', auxJackCount(desk, cables), cables, hidden)
  const wiring = wiringFor(cables, pendingPort, colorContext, onPortClick, onPortPointerDown, registerPort)
  return (
    <NodeShell x={x} y={y} title={desk.name || 'Console'} badge="LOCAL AUX" onDragStart={onDragStart} dimmed={dimmed} selected={selected} onSelect={onSelect} hidden={hiddenSummary([group])}>
      {drawnPorts(group).map(({ port, gap }) => (
        <SplitPortRow
          key={port}
          inPort={inputs[port]}
          outPort={outputs[port]}
          label={String(port + 1)}
          // Past the model's sockets: kept from before a switch, and said so.
          over={port >= desk.aux_socket_count}
          gap={gap}
          wiring={wiring}
        />
      ))}
    </NodeShell>
  )
}

function StageboxNode({ x, y, stagebox, cables, hidden, pendingPort, onPortClick, onPortPointerDown, registerPort, onDragStart, colorContext, dimmed , selected, onSelect }: {
  x: number
  y: number
  stagebox: Stagebox
  cables: InputCable[]
  hidden: HiddenPort[]
  pendingPort: PendingTest
  onPortClick: (port: PortRef) => void
  onPortPointerDown: (port: PortRef, e: ReactPointerEvent) => void
  registerPort: (key: string) => (el: HTMLElement | null) => void
  onDragStart?: (e: ReactPointerEvent) => void
  colorContext: ColorContext
  dimmed?: boolean
  selected?: boolean
  onSelect?: () => void
}) {
  const { inputs, outputs } = stageboxPorts(stagebox, stagebox.input_count, 'in')
  const group = portGroup({ graph: 'input', kind: 'stagebox', id: stagebox.id }, 'both', stagebox.input_count, cables, hidden, stageboxProfile(stagebox), 'in')
  const wiring = wiringFor(cables, pendingPort, colorContext, onPortClick, onPortPointerDown, registerPort)
  return (
    <NodeShell x={x} y={y} title={stagebox.name} badge="SB" onDragStart={onDragStart} dimmed={dimmed} selected={selected} onSelect={onSelect} hidden={hiddenSummary([group])}>
      {drawnPorts(group).map(({ port, gap }) => {
        // A stereo jack is drawn once, from its L port: one ringed jack fed by
        // two desk slots, since the desk side is routing, one channel per port.
        const jack = inputs[port].jack
        if (jack?.width === 'stereo' && jack.role === 'R') return null
        if (jack?.width === 'stereo') {
          return (
            <StereoSlotRows
              key={port}
              slots={[outputs[port], outputs[port + 1]]}
              jack={inputs[port]}
              jackMate={inputs[port + 1]}
              label={jack.label}
              deskSide="out"
              gap={gap}
              wiring={wiring}
            />
          )
        }
        return <SplitPortRow key={port} inPort={inputs[port]} outPort={outputs[port]} label={String(port + 1)} gap={gap} wiring={wiring} />
      })}
    </NodeShell>
  )
}

function StageMultiNode({ x, y, stageMulti, cables, hidden, pendingPort, onPortClick, onPortPointerDown, registerPort, onDragStart, colorContext, dimmed , selected, onSelect }: {
  x: number
  y: number
  stageMulti: StageMulti
  cables: InputCable[]
  hidden: HiddenPort[]
  pendingPort: PendingTest
  onPortClick: (port: PortRef) => void
  onPortPointerDown: (port: PortRef, e: ReactPointerEvent) => void
  registerPort: (key: string) => (el: HTMLElement | null) => void
  onDragStart?: (e: ReactPointerEvent) => void
  colorContext: ColorContext
  dimmed?: boolean
  selected?: boolean
  onSelect?: () => void
}) {
  const { inputs, outputs } = stageMultiPorts(stageMulti, 'input', cables)
  const group = portGroup({ graph: 'input', kind: 'stage_multi', id: stageMulti.id }, 'both', stageMulti.channels, cables, hidden)
  const wiring = wiringFor(cables, pendingPort, colorContext, onPortClick, onPortPointerDown, registerPort)
  return (
    <NodeShell x={x} y={y} title={stageMulti.name} badge="Multi" onDragStart={onDragStart} dimmed={dimmed} selected={selected} onSelect={onSelect} hidden={hiddenSummary([group])}>
      {drawnPorts(group).map(({ port, gap }) => (
        // A line carrying L+R is a stereo jack on its one port: its dot wears the ring (stage-multi-stereo-lines).
        <SplitPortRow
          key={port}
          inPort={inputs[port]}
          outPort={outputs[port]}
          inMate={inputs[port].jack?.shared ? inputs[port] : undefined}
          outMate={outputs[port].jack?.shared ? outputs[port] : undefined}
          label={String(port + 1)}
          gap={gap}
          wiring={wiring}
        />
      ))}
    </NodeShell>
  )
}

function DeviceNode({ x, y, device, cables, hidden, pendingPort, onPortClick, onPortPointerDown, registerPort, onDragStart, colorContext, dimmed , selected, onSelect, gap = false }: {
  x: number
  y: number
  device: InputDevice
  /** Nothing on this device is wired (device-jacks D8). */
  gap?: boolean
  cables: InputCable[]
  hidden: HiddenPort[]
  pendingPort: PendingTest
  onPortClick: (port: PortRef) => void
  onPortPointerDown: (port: PortRef, e: ReactPointerEvent) => void
  registerPort: (key: string) => (el: HTMLElement | null) => void
  onDragStart?: (e: ReactPointerEvent) => void
  colorContext: ColorContext
  dimmed?: boolean
  selected?: boolean
  onSelect?: () => void
}) {
  const { inputs, outputs, links } = devicePorts(device)
  const groups = deviceGroups('input', device, cables, hidden)
  const wiring = wiringFor(cables, pendingPort, colorContext, onPortClick, onPortPointerDown, registerPort)
  return (
    <NodeShell x={x} y={y} title={device.name} onDragStart={onDragStart} dimmed={dimmed} selected={selected} onSelect={onSelect} hidden={hiddenSummary(groups)} footer={gap ? 'Nothing wired' : undefined} footerAlarm={gap}>
      <DeviceJacks profile={inputDeviceProfile(device)} inputs={inputs} outputs={outputs} links={links} groups={groups} wiring={wiring} />
    </NodeShell>
  )
}

function CableItemPicker({ from, to, cableItems, suggestedItemId, onCancel, onConfirm }: {
  from: { label: string }
  to: { label: string }
  cableItems: InventoryItem[]
  suggestedItemId?: number
  onCancel: () => void
  onConfirm: (cableItemId: number | undefined) => void
}) {
  const [selected, setSelected] = useState<number | undefined>(undefined)
  const suggestedItem = suggestedItemId != null ? cableItems.find((item) => item.id === suggestedItemId) : undefined
  return (
    <Dialog open onClose={onCancel} title="Pick a cable">
      <div className="space-y-4">
        <p className="text-sm text-zinc-400">Connecting <span className="text-zinc-200">{from.label}</span> to <span className="text-zinc-200">{to.label}</span>.</p>
        {suggestedItem && selected !== suggestedItemId && (
          <button
            type="button"
            onClick={() => setSelected(suggestedItemId)}
            className="w-full rounded border border-dashed border-amber-500/50 bg-amber-500/10 px-3 py-2 text-left text-sm text-amber-300 hover:bg-amber-500/20"
          >
            Same cable as the other side — {itemLabel(suggestedItem)}
          </button>
        )}
        <Select value={selected ?? ''} onChange={(e) => setSelected(e.target.value ? Number(e.target.value) : undefined)}>
          <option value="">No cable picked yet</option>
          {cableItems.map((item) => <option key={item.id} value={item.id}>{itemLabel(item)}</option>)}
        </Select>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button onClick={() => onConfirm(selected)}>Connect</Button>
        </div>
      </div>
    </Dialog>
  )
}

function CableInfoDialog({ cable, cableItems, onClose, onChangeItem, onDelete, readOnly = false }: {
  cable: InputCable
  cableItems: InventoryItem[]
  onClose: () => void
  onChangeItem: (cableItemId: number | undefined) => void
  onDelete: () => void
  readOnly?: boolean
}) {
  const [selected, setSelected] = useState<number | undefined>(cable.cable_item_id)
  const isBuiltIn = isCablelessEdge(cable.from_kind, cable.to_kind)
  return (
    <Dialog open onClose={onClose} title="Cable">
      <div className="space-y-4">
        {isBuiltIn ? (
          <p className="text-sm text-zinc-400">
            This run is pure console/network routing — it has no separate cable to pick (the physical link itself is tracked separately, if it's rented at all).
          </p>
        ) : (
          <>
            <p className="text-sm text-zinc-400">Catalog item for this run.</p>
            <Select value={selected ?? ''} disabled={readOnly} onChange={(e) => setSelected(e.target.value ? Number(e.target.value) : undefined)}>
              <option value="">No cable picked</option>
              {cableItems.map((item) => <option key={item.id} value={item.id}>{itemLabel(item)}</option>)}
            </Select>
          </>
        )}
        <div className="flex justify-between gap-2">
          {!readOnly && <Button variant="destructive" onClick={onDelete}><Unplug className="mr-2 h-4 w-4" />Disconnect</Button>}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>Close</Button>
            {!isBuiltIn && !readOnly && <Button onClick={() => onChangeItem(selected)}>Save</Button>}
          </div>
        </div>
      </div>
    </Dialog>
  )
}
