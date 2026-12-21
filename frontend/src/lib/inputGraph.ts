import { profilePortRefs, stageboxPorts, stageMultiPorts, type PortJack } from './outputGraph'
import { fedBy, synthesizeProfile } from './jacks'
import type { ConnectorProfile, Console, InputCable, InputChannel, InputDevice, InputSource, StageMulti, Stagebox } from '../types'

/** A single port on an input-graph node — the addressable unit a cable connects to/from. */
export interface PortRef {
  kind: InputCable['from_kind'] | InputCable['to_kind']
  id: number
  port: number
  direction: 'in' | 'out'
  /** Short label shown next to the port dot, e.g. "Lead Vox", "In 1". */
  label: string
  /** The jack this port belongs to (device-jacks); see outputGraph's PortRef. */
  jack?: PortJack
  /** See outputGraph's PortRef. */
  line?: boolean
}

/** A device's profile, or the one its counts imply when it has none yet. */
export function inputDeviceProfile(device: InputDevice): ConnectorProfile {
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

/** Whether a stereo source plugs in by one stereo jack (a laptop) rather than two mono jacks (keys). */
export function isOneJackSource(source: InputSource): boolean {
  return source.width === 'stereo' && source.jacks === 1
}

/** The canvas zone a node lives in — Sources/Processing/Channels. */
export type Zone = 'sources' | 'processing' | 'channels'

/** A Source's ports: 1, or 2 independent ports when width is 'stereo' (e.g. a laptop's single stereo jack). Output-only — a Source has no input side. */
export function sourcePorts(source: InputSource): PortRef[] {
  if (source.width === 'stereo') {
    // A one-jack stereo source is one stereo jack: two ports, one connector.
    const jack = (role: 'L' | 'R'): PortJack | undefined =>
      isOneJackSource(source) ? { side: 'out', index: 0, width: 'stereo', label: source.name, role } : undefined
    return [
      { kind: 'source' as const, id: source.id, port: 0, direction: 'out' as const, label: `${source.name} L`, jack: jack('L') },
      { kind: 'source' as const, id: source.id, port: 1, direction: 'out' as const, label: `${source.name} R`, jack: jack('R') },
    ]
  }
  return [{ kind: 'source' as const, id: source.id, port: 0, direction: 'out' as const, label: source.name }]
}

/** A Channel's ports: 1, or 2 independent ports when width is 'stereo' (mirrors sourcePorts/mixerPorts) — input-only, a Channel has no output side. */
export function channelPorts(channel: InputChannel): PortRef[] {
  const name = channel.channel_name || `Ch ${channel.channel_number}`
  if (channel.width === 'stereo') {
    return [
      { kind: 'channel' as const, id: channel.id, port: 0, direction: 'in' as const, label: `${name} L` },
      { kind: 'channel' as const, id: channel.id, port: 1, direction: 'in' as const, label: `${name} R` },
    ]
  }
  return [{ kind: 'channel' as const, id: channel.id, port: 0, direction: 'in' as const, label: name }]
}

/** A Device's ports on each side from its profile, links included — a DI's thru (device-jacks). */
export function devicePorts(device: InputDevice): { inputs: PortRef[]; outputs: PortRef[]; links: PortRef[] } {
  const profile = inputDeviceProfile(device)
  return {
    inputs: profilePortRefs(profile, 'in', 'device' as const, device.id, 'in'),
    outputs: profilePortRefs(profile, 'out', 'device' as const, device.id, 'out'),
    links: profilePortRefs(profile, 'link', 'device_link' as const, device.id, 'out'),
  }
}

/**
 * A desk's own jacks on the input graph (Slice 23): `local_input_count`
 * physical sockets, each a pass-through pair — a real cable lands on the in
 * side, and the out side is the desk's own (cableless) hop to a channel. The
 * same shape a stagebox has here, which is why a direct-into-the-desk run
 * needed no new cabling rule.
 */
export function consoleLocalPorts(desk: Console, count: number = desk.local_input_count): { inputs: PortRef[]; outputs: PortRef[] } {
  // Distinct labels per side (Slice 24). The side a cable lands on keeps the
  // "local in" wording the sheet and the printed sheets already use; the other
  // says which way the desk's own routing goes, so the two columns of the
  // pass-through cannot be mistaken for each other.
  const make = (direction: 'in' | 'out', prefix: string) =>
    Array.from({ length: count }, (_, i) => ({
      kind: 'console_local' as const,
      id: desk.id,
      port: i,
      direction,
      label: `${prefix} ${i + 1}`,
    }))
  return { inputs: make('in', 'Local in'), outputs: make('out', 'To desk') }
}

/**
 * A desk's rear aux in sockets (D9): the same pass-through pair as a local jack,
 * a port kind of its own so no local count takes them in. Only an X32 · M32 with
 * a jack panel has any; `aux_socket_count` comes from its model.
 */
export function consoleAuxPorts(desk: Console, count: number = desk.aux_socket_count): { inputs: PortRef[]; outputs: PortRef[] } {
  const make = (direction: 'in' | 'out', prefix: string) =>
    Array.from({ length: count }, (_, i) => ({
      kind: 'console_aux' as const,
      id: desk.id,
      port: i,
      direction,
      label: `${prefix} ${i + 1}`,
    }))
  return { inputs: make('in', 'Aux in'), outputs: make('out', 'Aux to desk') }
}

/**
 * A node's zone: Source always source-role; Channel always destination-role;
 * everything the signal passes *through* — stagebox, stage multi, device, and
 * since Slice 24 the desk's own jack panel — is processing-role. Never a stored
 * flag.
 *
 * `console_local` moved out of `channels` when the jacks became their own
 * two-sided node: they sit between the stage and the channel strips, which is
 * where the planner looks for something signal passes through.
 */
export function nodeZone(kind: PortRef['kind']): Zone {
  if (kind === 'source') return 'sources'
  if (kind === 'channel') return 'channels'
  return 'processing'
}

interface ResolveContext {
  sources: InputSource[]
  channels: InputChannel[]
  devices: InputDevice[]
  stageboxes: Stagebox[]
  stageMultis: StageMulti[]
  consoles?: Console[]
  /** The cables, so a multi line knows whether it carries L+R (stage-multi-stereo-lines). */
  cables?: InputCable[]
}

/**
 * Resolves a bare (kind, id, port, direction) tuple — e.g. decoded from a
 * DOM element's data attribute during a drag-and-drop cable gesture —
 * back into a full PortRef with its label. Undefined if the node no
 * longer exists or the port index isn't currently valid for it.
 */
export function resolvePortRef(
  kind: PortRef['kind'],
  id: number,
  port: number,
  direction: 'in' | 'out',
  context: ResolveContext,
): PortRef | undefined {
  if (kind === 'source') {
    const source = context.sources.find((s) => s.id === id)
    if (!source) return undefined
    return sourcePorts(source).find((p) => p.port === port)
  }
  if (kind === 'channel') {
    const channel = context.channels.find((c) => c.id === id)
    if (!channel) return undefined
    return channelPorts(channel).find((p) => p.port === port)
  }
  if (kind === 'stagebox') {
    const stagebox = context.stageboxes.find((sb) => sb.id === id)
    if (!stagebox) return undefined
    const { inputs, outputs } = stageboxPorts(stagebox, stagebox.input_count, 'in')
    const found = (direction === 'in' ? inputs : outputs).find((p) => p.port === port)
    return found ? { ...found, kind } : undefined
  }
  if (kind === 'stage_multi') {
    const stageMulti = context.stageMultis.find((sm) => sm.id === id)
    if (!stageMulti) return undefined
    const { inputs, outputs } = stageMultiPorts(stageMulti, 'input', context.cables)
    const found = (direction === 'in' ? inputs : outputs).find((p) => p.port === port)
    return found ? { ...found, kind } : undefined
  }
  if (kind === 'console_local') {
    const desk = context.consoles?.find((c) => c.id === id)
    if (!desk) return undefined
    const { inputs, outputs } = consoleLocalPorts(desk)
    return (direction === 'in' ? inputs : outputs).find((p) => p.port === port)
  }
  if (kind === 'console_aux') {
    const desk = context.consoles?.find((c) => c.id === id)
    if (!desk) return undefined
    const { inputs, outputs } = consoleAuxPorts(desk)
    return (direction === 'in' ? inputs : outputs).find((p) => p.port === port)
  }
  const device = context.devices.find((d) => d.id === id)
  if (!device) return undefined
  const { inputs, outputs, links } = devicePorts(device)
  if (kind === 'device_link') return links.find((p) => p.port === port)
  return (direction === 'in' ? inputs : outputs).find((p) => p.port === port)
}

export function isPortConnected(
  kind: PortRef['kind'],
  id: number,
  port: number,
  direction: 'in' | 'out',
  cables: InputCable[],
): boolean {
  return cables.some((cable) =>
    direction === 'out'
      ? cable.from_kind === kind && cable.from_id === id && cable.from_port === port
      : cable.to_kind === kind && cable.to_id === id && cable.to_port === port,
  )
}

/** Every cable attached to a specific port — plural because a Source port can fan out to more than one destination. */
export function cablesAtPort(
  kind: PortRef['kind'],
  id: number,
  port: number,
  direction: 'in' | 'out',
  cables: InputCable[],
): InputCable[] {
  return cables.filter((cable) =>
    direction === 'out'
      ? cable.from_kind === kind && cable.from_id === id && cable.from_port === port
      : cable.to_kind === kind && cable.to_id === id && cable.to_port === port,
  )
}

/** The cable (if any) attached to a specific port — for kinds other than source, a port carries at most one. */
export function cableAtPort(
  kind: PortRef['kind'],
  id: number,
  port: number,
  direction: 'in' | 'out',
  cables: InputCable[],
): InputCable | undefined {
  return cablesAtPort(kind, id, port, direction, cables)[0]
}

/** A node kind's display name, for labels and the picker. */
export function nodeKindLabel(kind: PortRef['kind']): string {
  switch (kind) {
    case 'source': return 'Source'
    case 'stagebox': return 'Stagebox'
    case 'stage_multi': return 'Stage multi'
    case 'device':
    case 'device_link': return 'Device'
    case 'channel': return 'Channel'
    case 'console_local': return 'Console jack'
    case 'console_aux': return 'Aux socket'
  }
}

/** A node's display name, resolving against whichever collection it belongs to. */
export function nodeName(kind: PortRef['kind'], id: number, context: ResolveContext): string {
  switch (kind) {
    case 'source':
      return context.sources.find((s) => s.id === id)?.name ?? `#${id}`
    case 'channel': {
      const channel = context.channels.find((c) => c.id === id)
      return channel ? channel.channel_name || `Ch ${channel.channel_number}` : `#${id}`
    }
    case 'stagebox':
      return context.stageboxes.find((sb) => sb.id === id)?.name ?? `#${id}`
    case 'stage_multi':
      return context.stageMultis.find((sm) => sm.id === id)?.name ?? `#${id}`
    case 'device':
    case 'device_link':
      return context.devices.find((d) => d.id === id)?.name ?? `#${id}`
    case 'console_local':
    case 'console_aux': {
      const desk = context.consoles?.find((c) => c.id === id)
      return desk ? desk.name || 'Console' : `#${id}`
    }
  }
}

/**
 * Whether an edge is never a separately rentable physical cable
 * (research.md R5, revised): a Stage Multi's own body IS the cable for
 * its entire run, so anything leaving its output side — to a Channel, a
 * Stagebox, another Stage Multi, or a Processing device — is always
 * built-in, regardless of destination. A Stagebox has no such integrated
 * run; only its desk-side hop into a Channel is a logical slot
 * assignment rather than a physical cable — a hop to anything else (a
 * device, another Stagebox/Stage-Multi) is a real, separately billable
 * cable.
 */
export function isCablelessEdge(fromKind: PortRef['kind'], toKind: PortRef['kind']): boolean {
  if (fromKind === 'stage_multi') return true
  // A desk's local jack behaves exactly as a stagebox does: the cable into
  // the jack is real and billable, the hop from that jack to a channel is the
  // desk's own routing (Slice 23).
  if ((fromKind === 'console_local' || fromKind === 'console_aux') && toKind === 'channel') return true
  return fromKind === 'stagebox' && toKind === 'channel'
}

/**
 * Two ports are compatible ends of a cable: opposite directions, and the
 * graph's kind rules. A port that `feedsSeveral` may already carry a cable
 * and still accept another — every other port stays one-cable-per-port,
 * checked by the caller via isPortConnected.
 */
export function portsConnectable(a: PortRef, b: PortRef): boolean {
  if (a.direction === b.direction) return false
  const outPort = a.direction === 'out' ? a : b
  const inPort = a.direction === 'out' ? b : a
  const validFromKinds: PortRef['kind'][] = ['source', 'stagebox', 'stage_multi', 'device', 'device_link', 'console_local', 'console_aux']
  const validToKinds: PortRef['kind'][] = ['stagebox', 'stage_multi', 'device', 'channel', 'console_local', 'console_aux']
  return validFromKinds.includes(outPort.kind) && validToKinds.includes(inPort.kind)
}

/**
 * Whether a port may feed several at once: a source (double-patching, FR-006),
 * and the desk's side of a stagebox, LOCAL or AUX jack, which a desk may route to
 * as many channels as it likes (matrix-view).
 */
export function feedsSeveral(port: Pick<PortRef, 'kind' | 'direction'>): boolean {
  return port.kind === 'source' || (port.direction === 'out' && (port.kind === 'stagebox' || port.kind === 'console_local' || port.kind === 'console_aux'))
}

interface ColorContext {
  channels: InputChannel[]
  devices: InputDevice[]
  stageboxes: Stagebox[]
  stageMultis: StageMulti[]
  cables: InputCable[]
}

/**
 * The output-side ports carrying a given input-side port's signal onward, for
 * continuing a forward color trace: same index through a Stagebox or Stage
 * Multi (data-model.md's pass-through convention), and through a Device every
 * output its routing feeds from that input (device-jacks). Links are left out:
 * a link never reaches a channel.
 */
function pairedOutputPorts(kind: PortRef['kind'], id: number, inPort: number, context: ColorContext): number[] {
  if (kind === 'device') {
    const device = context.devices.find((d) => d.id === id)
    if (!device) return []
    return fedBy(inputDeviceProfile(device), inPort).filter((r) => r.to === 'out').map((r) => r.port)
  }
  return [inPort]
}

/**
 * Every Channel reachable by tracing input_cables forward from a given
 * output-side port — a Source's port may fan out into more than one
 * Channel (double-patching); every other kind's port leads to at most
 * one, since a to-port always carries a single cable.
 */
function reachableChannels(kind: PortRef['kind'], id: number, port: number, context: ColorContext, guard = new Set<string>()): InputChannel[] {
  const key = `${kind}:${id}:${port}`
  if (guard.has(key)) return []
  guard.add(key)
  const outgoing = context.cables.filter((c) => c.from_kind === kind && c.from_id === id && c.from_port === port)
  return outgoing.flatMap((cable) => {
    if (cable.to_kind === 'channel') {
      const channel = context.channels.find((c) => c.id === cable.to_id)
      return channel ? [channel] : []
    }
    return pairedOutputPorts(cable.to_kind, cable.to_id, cable.to_port, context).flatMap((nextPort) =>
      reachableChannels(cable.to_kind, cable.to_id, nextPort, context, guard),
    )
  })
}

/**
 * A port's derived display color (research.md R9/FR-018): a Channel
 * always shows its own stored color directly; every other port traces
 * forward to whichever Channel(s) it reaches — a single color when every
 * reachable Channel agrees, undefined (neutral) when none is reachable
 * yet or reachable Channels disagree. An 'in'-direction port on a
 * pass-through node (Stagebox/Stage-Multi/Device) resolves via the
 * output ports it feeds, so both dots of one physical port-pair always
 * match.
 */
export function derivedPortColor(port: PortRef, context: ColorContext): string | undefined {
  if (port.kind === 'channel') {
    return context.channels.find((c) => c.id === port.id)?.color
  }
  const channels =
    port.direction === 'out'
      ? reachableChannels(port.kind, port.id, port.port, context)
      : pairedOutputPorts(port.kind, port.id, port.port, context).flatMap((outPort) => reachableChannels(port.kind, port.id, outPort, context))
  if (channels.length === 0) return undefined
  const colors = new Set(channels.map((c) => c.color ?? ''))
  return colors.size === 1 ? [...colors][0] || undefined : undefined
}

/**
 * A Source row's single derived color (for the Sources table's left-edge
 * accent/tint, research.md R9) — the same agree-or-neutral rule as
 * derivedPortColor, but merged across every one of the Source's ports
 * (both sides of a stereo pair), since the table shows one row per
 * Source, not per port.
 */
export function derivedSourceColor(source: InputSource, context: ColorContext): string | undefined {
  const colors = sourcePorts(source).map((port) => derivedPortColor(port, context))
  const distinct = new Set(colors.filter((c): c is string => !!c))
  return distinct.size === 1 ? [...distinct][0] : undefined
}

/**
 * How many jacks the desk's panel draws: its count, or more when a cable is
 * still on a jack a model switch took away (Slice 47 D9). Those are kept and
 * drawn flagged over; no new cable can reach one, the server refuses it.
 */
export function localJackCount(desk: Console, cables: { from_kind: string; from_id: number; from_port: number; to_kind: string; to_id: number; to_port: number }[]): number {
  let highest = -1
  for (const cable of cables) {
    if (cable.from_kind === 'console_local' && cable.from_id === desk.id) highest = Math.max(highest, cable.from_port)
    if (cable.to_kind === 'console_local' && cable.to_id === desk.id) highest = Math.max(highest, cable.to_port)
  }
  return Math.max(desk.local_input_count, highest + 1)
}

/** How many aux sockets the desk's aux node draws — `localJackCount`'s rule for the sockets. */
export function auxJackCount(desk: Console, cables: { from_kind: string; from_id: number; from_port: number; to_kind: string; to_id: number; to_port: number }[]): number {
  let highest = -1
  for (const cable of cables) {
    if (cable.from_kind === 'console_aux' && cable.from_id === desk.id) highest = Math.max(highest, cable.from_port)
    if (cable.to_kind === 'console_aux' && cable.to_id === desk.id) highest = Math.max(highest, cable.to_port)
  }
  return Math.max(desk.aux_socket_count, highest + 1)
}
