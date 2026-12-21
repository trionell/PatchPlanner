import { channelPorts, inputDeviceProfile, isCablelessEdge, nodeName, type PortRef } from './inputGraph'
import { feeder } from './jacks'
import { stageboxProfile } from './outputGraph'
import { legRole, sameSide } from './multiLines'
import { misleadingJackLabel } from './signalFlow'
import type { Console, InputCable, InputChannel, InputDevice, InputSource, StageMulti, Stagebox } from '../types'

/** One hop in a channel's signal chain, ordered Source → … → Channel. */
export interface FlowHop {
  label: string
  kind: 'source' | 'cable' | 'stagebox' | 'multi' | 'device'
  missing: boolean
  /**
   * The node this hop passes through and the port it leaves by (Slice 23) —
   * what makes a hop addressable, so the sheet's chain cell can offer to
   * repatch this hop and nothing else. `label` stays exactly as it was, so
   * the print sheets are unaffected.
   */
  node?: { kind: PortRef['kind']; id: number; port: number }
  /** The cable this hop arrived through, for the per-hop picker. */
  cableId?: number
}

/** One full backward-walked path from one Channel port to a Source (or a gap). */
export interface InputPathFlow {
  /** "L"/"R" when the channel is stereo (each side traced independently); undefined on mono. */
  sideLabel?: string
  hops: FlowHop[]
  /** The ultimate origin Source's own plain name (no cable label) — undefined when this path is a gap. */
  sourceName?: string
}

/** View-model for one input channel: every path reachable backward from its port(s). */
export interface InputChannelFlow {
  channelNumber: number
  channelName: string
  paths: InputPathFlow[]
  /** True when at least one port has nothing at all feeding it (research.md R8/FR-022). */
  hasGap: boolean
}

export interface InputFlowContext {
  sources: InputSource[]
  /** The event's desks, so a hop through a local jack can name the console. */
  consoles?: Console[]
  channels: InputChannel[]
  devices: InputDevice[]
  stageboxes: Stagebox[]
  stageMultis: StageMulti[]
  cables: InputCable[]
  /** Catalog item labels (name — description), for resolving cable_item_id. */
  itemLabelById: Map<number, string>
}

/**
 * A processing node's input-side port feeding a given output-side port:
 * Stagebox/Stage-Multi are always same-index pass-throughs (data-model.md);
 * a Device's is whatever its routing says (device-jacks), and undefined when
 * nothing feeds that output — the chain ends at the device.
 */
function upstreamPort(kind: PortRef['kind'], id: number, outputPort: number, context: InputFlowContext): number | undefined {
  if (kind === 'device') {
    const device = context.devices.find((d) => d.id === id)
    return device ? feeder(inputDeviceProfile(device), 'out', outputPort) : undefined
  }
  return outputPort
}

/** The jack a hop leaves its box by, where the plain number would mislead: "DI › Out 1 L". */
function leavingJack(kind: PortRef['kind'], id: number, port: number, context: InputFlowContext): string | undefined {
  if (kind === 'device') {
    const device = context.devices.find((d) => d.id === id)
    return device ? misleadingJackLabel(inputDeviceProfile(device), 'out', port) : undefined
  }
  if (kind === 'stagebox') {
    const stagebox = context.stageboxes.find((sb) => sb.id === id)
    return stagebox ? misleadingJackLabel(stageboxProfile(stagebox), 'in', port) : undefined
  }
  return undefined
}

/**
 * Walks input_cables backward from one Channel port — to whichever edge
 * targets it, to that edge's origin, recursing until a Source (research.md
 * R8) — rather than the Output graph's forward walk from the Mixer. A
 * to-port carries at most one cable, except a stage multi line carrying a
 * stereo cable's two sides; the walk keeps to the side it arrived on there
 * (stage-multi-stereo-lines), so this is always a single linear chain.
 */
function walkBackwardFromPort(port: PortRef, context: InputFlowContext): { hops: FlowHop[]; sourceName?: string } {
  const hops: FlowHop[] = []
  let cursorKind: PortRef['kind'] = port.kind
  let cursorId = port.id
  let cursorPort = port.port
  let sourceName: string | undefined
  let role: 'L' | 'R' | undefined

  for (let depth = 0; depth < 32; depth++) {
    const into = context.cables.filter((c) => c.to_kind === cursorKind && c.to_id === cursorId && c.to_port === cursorPort)
    const cable = sameSide(into, role)[0]
    // A link is a thru for another box, never a channel's signal path: a chain
    // does not pass through one (device-jacks).
    if (!cable || cable.from_kind === 'device_link') break
    const originName = nodeName(cable.from_kind, cable.from_id, context)
    const cableLabel = cable.cable_item_id
      ? context.itemLabelById.get(cable.cable_item_id) ?? `Item #${cable.cable_item_id}`
      : isCablelessEdge(cable.from_kind, cable.to_kind)
        ? 'built-in'
        : undefined
    // A desk's own jack reads as its back panel names it (`FOH aux in 3`); the
    // hop on from it is always desk routing, so "built-in" would say nothing.
    const jack = cable.from_kind === 'console_local' ? 'local in' : cable.from_kind === 'console_aux' ? 'aux in' : undefined
    const leaving = leavingJack(cable.from_kind, cable.from_id, cable.from_port, context)
    hops.unshift({
      label: jack
        ? `${originName} ${jack} ${cable.from_port + 1}`
        : `${originName}${leaving ? ` › ${leaving}` : ''}${cableLabel ? ` — ${cableLabel}` : ''}`,
      kind: cable.from_kind === 'source' ? 'source' : cable.from_kind === 'device' ? 'device' : cable.from_kind === 'stage_multi' ? 'multi' : 'stagebox',
      missing: false,
      node: { kind: cable.from_kind, id: cable.from_id, port: cable.from_port },
      cableId: cable.id,
    })
    if (cable.from_kind === 'source') {
      sourceName = originName
      break
    }
    const upstream = upstreamPort(cable.from_kind, cable.from_id, cable.from_port, context)
    if (upstream === undefined) break
    cursorPort = upstream
    role = legRole(cable)
    cursorKind = cable.from_kind
    cursorId = cable.from_id
  }

  return { hops, sourceName }
}

/** Derives every path for one input channel — one per port (2 for stereo), mirroring buildOutputChannelFlow's presentation but walking backward instead of forward. */
export function buildInputChannelFlow(channel: InputChannel, context: InputFlowContext): InputChannelFlow {
  const ports = channelPorts(channel)
  const paths: InputPathFlow[] = ports.map((port) => {
    const { hops, sourceName } = walkBackwardFromPort(port, context)
    return { sideLabel: ports.length > 1 ? port.label : undefined, hops, sourceName }
  })
  return {
    channelNumber: channel.channel_number,
    channelName: channel.channel_name ?? '',
    paths,
    hasGap: paths.some((p) => p.hops.length === 0),
  }
}

/** All channels' flows, sorted by channel number (same order as the Channels table). */
export function buildInputChannelFlows(channels: InputChannel[], context: InputFlowContext): InputChannelFlow[] {
  return [...channels].sort((a, b) => a.channel_number - b.channel_number).map((channel) => buildInputChannelFlow(channel, context))
}
