import type { ConnectorProfile, Console, HiddenPort, InputDevice, OutputDevice, PortChange, PortSide, StageMulti, Stagebox } from '../types'
import { auxJackCount, inputDeviceProfile, localJackCount as localInputCount } from './inputGraph'
import { jacksOf, type JackSide } from './jacks'
import { localJackCount as localOutputCount, stageboxProfile } from './outputGraph'

/** What both graphs' cables have in common, which is all that says whether a jack is patched. */
interface CableEnds {
  from_kind: string
  from_id: number
  from_port: number
  to_kind: string
  to_id: number
  to_port: number
}

/** Which box on which graph, named as the cables and the stored marks name it. */
export interface PortBox {
  graph: HiddenPort['graph']
  kind: HiddenPort['kind']
  id: number
}

/** The jacks of a box that hide as one list: all of a pass-through's, or one side of a device's. */
export interface PortGroup {
  side: PortSide
  count: number
  patched: Set<number>
  /** Not drawn: marked, within the count, and no cable on either side — for a stereo jack, on neither port. */
  hidden: Set<number>
  /**
   * The ports of each jack, in jack order: one key each (device-jacks). A
   * stereo jack's two ports hide and show together. A box without stereo
   * jacks has one port per jack.
   */
  jacks: number[][]
}

/** One key per jack: its ports, and whether it is hidden or patched as a whole. */
export function jackKeys(group: PortGroup): { ports: number[]; hidden: boolean; patched: boolean }[] {
  return group.jacks.map((ports) => ({
    ports,
    hidden: ports.every((port) => group.hidden.has(port)),
    patched: ports.some((port) => group.patched.has(port)),
  }))
}

function jackPorts(profile: ConnectorProfile | undefined, side: JackSide, count: number): number[][] {
  const jacks = profile ? jacksOf(profile, side).map((jack) => jack.ports).filter((ports) => ports.every((port) => port < count)) : []
  const covered = new Set(jacks.flat())
  // Ports past the profile (a cable kept on a jack a model switch took away)
  // stay one key each.
  for (let port = 0; port < count; port++) if (!covered.has(port)) jacks.push([port])
  return jacks.sort((a, b) => a[0] - b[0])
}

export function portGroup({ graph, kind, id }: PortBox, side: PortSide, count: number, cables: CableEnds[], marks: HiddenPort[], profile?: ConnectorProfile, profileSide?: JackSide): PortGroup {
  const patched = new Set<number>()
  const fromKind = side === 'link' ? 'device_link' : kind
  for (const cable of cables) {
    if (side !== 'in' && cable.from_kind === fromKind && cable.from_id === id) patched.add(cable.from_port)
    if ((side === 'in' || side === 'both') && cable.to_kind === kind && cable.to_id === id) patched.add(cable.to_port)
  }
  const marked = new Set(
    marks
      .filter((mark) => mark.graph === graph && mark.kind === kind && mark.ref_id === id && mark.side === side)
      .map((mark) => mark.port)
      .filter((port) => port < count && !patched.has(port)),
  )
  const jacks = jackPorts(profile, profileSide ?? (side === 'both' ? 'out' : side), count)
  // A jack is drawn as one row, so it hides only when every port of it would.
  const hidden = new Set(jacks.filter((ports) => ports.every((port) => marked.has(port))).flat())
  return { side, count, patched, hidden, jacks }
}

export function deviceGroups(graph: PortBox['graph'], device: InputDevice | OutputDevice, cables: CableEnds[], marks: HiddenPort[]): PortGroup[] {
  const box: PortBox = { graph, kind: 'device', id: device.id }
  // Both device rows carry the same fields; the input graph's helper synthesises either.
  const profile = inputDeviceProfile(device as InputDevice)
  return [
    portGroup(box, 'in', device.input_port_count, cables, marks, profile),
    portGroup(box, 'out', device.output_port_count, cables, marks, profile),
    portGroup(box, 'link', device.link_port_count ?? 0, cables, marks, profile),
  ]
}

/** Every list of jacks a selected box offers to hide; none for a box that offers it not at all. */
export function boxGroups(
  box: PortBox,
  rig: { stageboxes: Stagebox[]; stageMultis: StageMulti[]; devices: (InputDevice | OutputDevice)[]; consoles: Console[] },
  cables: CableEnds[],
  marks: HiddenPort[],
): PortGroup[] {
  if (box.kind === 'device') {
    const device = rig.devices.find((candidate) => candidate.id === box.id)
    return device ? deviceGroups(box.graph, device, cables, marks).filter((group) => group.count > 0) : []
  }
  const count = passThroughCount(box, rig, cables)
  // A stagebox's keys follow the jacks of the side this graph draws.
  const stagebox = box.kind === 'stagebox' ? rig.stageboxes.find((candidate) => candidate.id === box.id) : undefined
  const profile = stagebox ? stageboxProfile(stagebox) : undefined
  return count > 0 ? [portGroup(box, 'both', count, cables, marks, profile, box.graph === 'input' ? 'in' : 'out')] : []
}

function passThroughCount({ graph, kind, id }: PortBox, rig: { stageboxes: Stagebox[]; stageMultis: StageMulti[]; consoles: Console[] }, cables: CableEnds[]): number {
  if (kind === 'stagebox') {
    const box = rig.stageboxes.find((candidate) => candidate.id === id)
    return (graph === 'input' ? box?.input_count : box?.output_count) ?? 0
  }
  if (kind === 'stage_multi') {
    // Its channels on the input graph, its returns on the output graph.
    const multi = rig.stageMultis.find((candidate) => candidate.id === id)
    return (graph === 'input' ? multi?.channels : multi?.returns) ?? 0
  }
  const desk = rig.consoles.find((candidate) => candidate.id === id)
  if (!desk) return 0
  if (kind === 'console_aux') return auxJackCount(desk, cables)
  return graph === 'input' ? localInputCount(desk, cables) : localOutputCount(desk, cables)
}

/** The jacks a panel draws, each saying whether hidden ones are missing just above it. */
export function drawnPorts(group: PortGroup): { port: number; gap: boolean }[] {
  const drawn: { port: number; gap: boolean }[] = []
  for (let port = 0; port < group.count; port++) {
    if (group.hidden.has(port)) continue
    const above = drawn[drawn.length - 1]
    drawn.push({ port, gap: above !== undefined && port - above.port > 1 })
  }
  return drawn
}

/**
 * Whether a free jack is out of sight. A half-made cable must not hang on one: there would
 * be nothing to click to cancel it, and finishing it would patch a jack nobody can see.
 */
export function isPortHidden(graph: PortBox['graph'], port: { kind: string; id: number; port: number; direction: 'in' | 'out' }, marks: HiddenPort[]): boolean {
  const link = port.kind === 'device_link'
  const side: PortSide = link ? 'link' : port.kind === 'device' ? port.direction : 'both'
  return marks.some(
    (mark) => mark.graph === graph && mark.kind === (link ? 'device' : port.kind) && mark.ref_id === port.id && mark.side === side && mark.port === port.port,
  )
}

/** What a panel's footer says about its hidden jacks; undefined when there are none. */
export function hiddenSummary(groups: PortGroup[]): { count: number; all: boolean } | undefined {
  const count = groups.reduce((sum, group) => sum + group.hidden.size, 0)
  if (count === 0) return undefined
  return { count, all: count === groups.reduce((sum, group) => sum + group.count, 0) }
}

/** The stored marks with one change made to them. */
export function applyPortChange(marks: HiddenPort[], change: PortChange): HiddenPort[] {
  const { graph, kind, ref_id } = change
  const touched = (mark: HiddenPort) =>
    mark.graph === graph && mark.kind === kind && mark.ref_id === ref_id && change.ports.some((port) => port.side === mark.side && port.port === mark.port)
  const rest = marks.filter((mark) => !touched(mark))
  return change.hidden ? [...rest, ...change.ports.map((port) => ({ graph, kind, ref_id, ...port }))] : rest
}

/** Zero-based ports as a person reads them: `2-5, 8`. */
export function portSpans(ports: Iterable<number>): string {
  const spans: [number, number][] = []
  for (const port of [...ports].sort((a, b) => a - b)) {
    const last = spans[spans.length - 1]
    if (last && last[1] === port - 1) last[1] = port
    else spans.push([port, port])
  }
  return spans.map(([from, to]) => (from === to ? `${from + 1}` : `${from + 1}-${to + 1}`)).join(', ')
}
