import { legRole, sameSide } from './multiLines'
import type { AudioPatchOutput, ConnectorProfile, Console, OutputCable, OutputDevice, StageMulti, Stagebox } from '../types'
import { fedBy, jackForPort, portLabel, type JackSide } from './jacks'
import { consoleLocalPorts, devicePorts, isPortConnected, mixerPorts, nodeName, outputDeviceProfile, stageboxPorts, stageboxProfile, stageMultiPorts, type PortRef } from './outputGraph'

/** One hop in a channel's signal chain (input side: see inputSignalFlow.ts's own copy — the two graphs' node-kind sets differ). */
export interface FlowHop {
  label: string
  kind: 'source' | 'cable' | 'stagebox' | 'multi' | 'direct' | 'device' | 'route'
  /** True → rendered as a flagged gap, never silently omitted. */
  missing: boolean
  /** Secondary line, e.g. cable length. */
  detail?: string
  /**
   * The node this hop lands on and the port it lands on (Slice 23) — what
   * makes a hop addressable, so the sheet's chain cell can offer to repatch
   * this hop and nothing else. `label` is unchanged, so the print sheets and
   * the mobile list are unaffected.
   */
  node?: { kind: PortRef['kind']; id: number; port: number }
  /** The cable this hop arrived through, for the per-hop picker. */
  cableId?: number
}

export interface OutputFlowContext {
  stageboxes: Stagebox[]
  stageMultis: StageMulti[]
  devices: OutputDevice[]
  cables: OutputCable[]
  /**
   * The event's desks, so a hop through a local jack can name the console
   * rather than printing `#3`, and so the walk can continue past one
   * (Slice 24 R9).
   */
  consoles?: Console[]
  /** Catalog item labels (name — description), for resolving cable_item_id. */
  itemLabelById: Map<number, string>
}

/** One full trace from a mixer port to a dead end (a destination device, a stage-multi hand-off with nothing further wired, or simply nothing connected yet). */
export interface OutputPathFlow {
  /** "L"/"R" when the channel is stereo (each side traced independently); undefined on mono. */
  sideLabel?: string
  hops: FlowHop[]
}

/** View-model for one output channel: every path reachable from its mixer port(s) — more than one per side when a device fans out to several destinations. */
export interface OutputChannelFlow {
  outputNumber: number
  outputName: string
  paths: OutputPathFlow[]
  hasGap: boolean
}

/**
 * The jack a port belongs to, labelled, when its plain number would mislead —
 * a stereo jack, a renamed jack, a link (device-jacks). Undefined for a plain
 * mono "In N" / "Out N" jack numbered N, so a migrated rig reads as before.
 * backend/internal/service/audio_pdf_sections.go misleadingJackLabel is the
 * same rule for the PDF.
 */
export function misleadingJackLabel(profile: ConnectorProfile | undefined, side: JackSide, port: number): string | undefined {
  if (!profile) return undefined
  const jack = jackForPort(profile, side, port)
  if (!jack) return undefined
  const plain = side === 'in' ? 'In' : side === 'out' ? 'Out' : 'Link'
  // A side with one jack prints it unnumbered, "In"; as a port it is still In 1.
  const number = jack.number === 0 ? 1 : jack.number
  if (jack.width !== 'stereo' && jack.name === plain && number === port + 1) return undefined
  return portLabel(jack, port)
}

/**
 * Walks forward from one output-side port, following `to` → that node's
 * other `from` ports, branching into one array per downstream path when a
 * node fans out to more than one destination (contracts/output-graph-
 * api.md) — a mixer port can itself carry more than one cable (fan-out to
 * several physical destinations at once), so every match is its own
 * branch from the very first hop, not just further down the chain. An
 * unconnected starting port renders as "direct" — matching the input
 * side's "no routing = direct to console, not a gap" precedent,
 * generalized to any source's output side.
 */
function walkFromPort(port: PortRef, context: OutputFlowContext, role?: 'L' | 'R'): FlowHop[][] {
  const nameContext = {
    outputs: [],
    stageboxes: context.stageboxes,
    stageMultis: context.stageMultis,
    devices: context.devices,
    consoles: context.consoles,
  }
  // A stage multi line carrying a stereo cable sends both sides on from one
  // port; `role` is the side the walk arrived on, and only it continues
  // (stage-multi-stereo-lines).
  const outgoing = sameSide(
    context.cables.filter((c) => c.from_kind === port.kind && c.from_id === port.id && c.from_port === port.port),
    role,
  )
  if (outgoing.length === 0) return [[{ label: 'Direct to output', kind: 'direct', missing: false }]]

  return outgoing.flatMap((cable) => {
    const stepHops: FlowHop[] = []
    if (cable.cable_item_id) {
      stepHops.push({ label: context.itemLabelById.get(cable.cable_item_id) ?? `Item #${cable.cable_item_id}`, kind: 'cable', missing: false })
    }
    const destName = nodeName(cable.to_kind, cable.to_id, nameContext)
    const device = cable.to_kind === 'device' ? context.devices.find((d) => d.id === cable.to_id) : undefined
    const stagebox = cable.to_kind === 'stagebox' ? context.stageboxes.find((sb) => sb.id === cable.to_id) : undefined
    // A stereo or renamed device input names itself, "Drum phones In L"; a
    // stagebox send that lands on such a jack says which, "SB ch 5 › HP 1 L".
    const deviceIn = device ? misleadingJackLabel(outputDeviceProfile(device), 'in', cable.to_port) : undefined
    const boxJack = stagebox ? misleadingJackLabel(stageboxProfile(stagebox), 'out', cable.to_port) : undefined
    stepHops.push({
      // A desk's own socket is named as such rather than as a channel of the
      // desk: "FOH · SD10 local out 1" is what is written on the desk, and what
      // the sheets and the printed signal flow have to say (Slice 24 FR-016).
      label:
        cable.to_kind === 'console_local'
          ? `${destName} local out ${cable.to_port + 1}`
          : cable.to_kind === 'stage_multi'
            ? `${destName} Ret ${cable.to_port + 1}`
            : deviceIn
            ? `${destName} ${deviceIn}`
              : `${destName} ch ${cable.to_port + 1}${boxJack ? ` › ${boxJack}` : ''}`,
      kind: cable.to_kind === 'stage_multi' ? 'multi' : cable.to_kind === 'device' ? 'device' : 'stagebox',
      missing: false,
      node: { kind: cable.to_kind, id: cable.to_id, port: cable.to_port },
      cableId: cable.id,
    })

    // A stage multi, a stagebox, or a desk's own jack panel is a straight
    // pass-through — input index N is physically the same jack as output
    // index N, so only that one port continues.
    //
    // A device continues through every output and link port its routing
    // feeds from the input the cable landed on, and only those (device-jacks).
    // The three guesses this replaced — same index when the counts match, fan
    // out to everything when they do not, every link always — are what a
    // migrated device's synthesised routing says, so an old rig walks as it
    // did. A hop that leaves by a jack other than the same plain number says
    // which: "HP amp ch 1 › Out 1 L", "Sub 1 ch 1 › Link 1".
    //
    // console_local needs its own branch (Slice 24, research.md R9): before
    // this it fell through to the stagebox case, looked itself up among the
    // stageboxes, found nothing, and yielded no continuation — so a bus routed
    // to a local out and cabled onward to an amplifier read as ending at the
    // desk.
    const connectedOut = (p: PortRef) => isPortConnected(p.kind, p.id, p.port, 'out', context.cables)
    const sameJack = (p: PortRef) => p.port === cable.to_port && connectedOut(p)
    let outPorts: PortRef[] = []
    if (device) {
      const profile = outputDeviceProfile(device)
      const ports = devicePorts(device)
      outPorts = fedBy(profile, cable.to_port)
        .map((route) => (route.to === 'out' ? ports.outputs : ports.links).find((p) => p.port === route.port))
        .filter((p): p is PortRef => p !== undefined && connectedOut(p))
      if (outPorts.length === 0) return [stepHops]
      const deviceHop = stepHops[stepHops.length - 1]
      return outPorts.flatMap((outPort) => {
        const side: JackSide = outPort.kind === 'device_link' ? 'link' : 'out'
        // A link is never the same plain number — it is another side of the box.
        const leaving =
          side === 'link'
            ? outPort.label
            : misleadingJackLabel(profile, side, outPort.port) ?? (outPort.port !== cable.to_port ? `Out ${outPort.port + 1}` : undefined)
        const hops = leaving ? [...stepHops.slice(0, -1), { ...deviceHop, label: `${deviceHop.label} › ${leaving}` }] : stepHops
        return walkFromPort(outPort, context).map((branch) => [...hops, ...branch])
      })
    } else if (cable.to_kind === 'stage_multi') {
      const multi = context.stageMultis.find((sm) => sm.id === cable.to_id)
      if (multi) outPorts = stageMultiPorts(multi, 'output').outputs.filter(sameJack)
    } else if (cable.to_kind === 'console_local') {
      const desk = context.consoles?.find((c) => c.id === cable.to_id)
      if (desk) outPorts = consoleLocalPorts(desk).outputs.filter(sameJack)
    } else if (stagebox) {
      outPorts = stageboxPorts(stagebox).outputs.filter(sameJack)
    }
    if (outPorts.length === 0) return [stepHops]
    const side = cable.to_kind === 'stage_multi' ? legRole(cable) : undefined
    return outPorts.flatMap((outPort) => walkFromPort(outPort, context, side).map((branch) => [...stepHops, ...branch]))
  })
}

/** Derives every path for one output channel — mirrors buildChannelFlow's presentation but over the cable graph instead of fixed source/cable/path fields (Slice 11, replaces the Slice 10 chain walk). */
export function buildOutputChannelFlow(output: AudioPatchOutput, context: OutputFlowContext): OutputChannelFlow {
  const ports = mixerPorts([output])
  const paths: OutputPathFlow[] = ports.flatMap((port) =>
    walkFromPort(port, context).map((hops) => ({ sideLabel: ports.length > 1 ? port.label : undefined, hops })),
  )
  return {
    outputNumber: output.output_number,
    outputName: output.output_name ?? '',
    paths,
    // A device using some of its ports is not a gap (device-jacks D8); an
    // unwired device is flagged on the canvas, not in its chains.
    hasGap: paths.some((path) => path.hops.some((hop) => hop.missing)),
  }
}

/** All output channels' flows, sorted by output number (same order as the outputs tab). */
export function buildOutputChannelFlows(outputs: AudioPatchOutput[], context: OutputFlowContext): OutputChannelFlow[] {
  return [...outputs]
    .sort((a, b) => a.output_number - b.output_number)
    .map((output) => buildOutputChannelFlow(output, context))
}
