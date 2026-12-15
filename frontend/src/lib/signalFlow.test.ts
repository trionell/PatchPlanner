import { describe, expect, it } from 'vitest'
import type { AudioPatchOutput, Console, OutputCable, OutputDevice, StageMulti, Stagebox } from '../types'
import { buildOutputChannelFlow, buildOutputChannelFlows, type OutputFlowContext } from './signalFlow'

const stageboxes: Stagebox[] = [
  { id: 1, event_id: 1, name: 'SB Stage L', model: '', input_count: 16, output_count: 8, connection_type: 'analog', position_x: 0, position_y: 0, input_position_x: 0, input_position_y: 0 },
]
const stageMultis: StageMulti[] = [
  { id: 5, event_id: 1, name: 'Multi A', length_m: 30, channels: 12, connector_type: 'harting', position_x: 0, position_y: 0, input_position_x: 0, input_position_y: 0, show_in_output_graph: true },
]

function output(overrides: Partial<AudioPatchOutput>): AudioPatchOutput {
  return { id: 1, event_id: 1, output_number: 1, output_name: 'Main', output_type: 'foh', width: 'mono', ...overrides }
}

function device(overrides: Partial<OutputDevice>): OutputDevice {
  return {
    id: 1, event_id: 1, name: 'Device', input_port_count: 0, output_port_count: 0, link_port_count: 0, position_x: 0, position_y: 0,
    ...overrides,
  }
}

function cable(overrides: Partial<OutputCable>): OutputCable {
  return {
    id: 1, event_id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 1, to_port: 0,
    ...overrides,
  }
}

const consoles: Console[] = [
  {
    id: 3, event_id: 1, name: 'FOH · SD10', role: 'foh', input_count: 96, output_count: 48,
    local_input_count: 8, local_output_count: 4,
    position_x: 0, position_y: 0, input_position_x: 0, input_position_y: 0,
    local_position_x: 260, local_position_y: 320, local_input_position_x: 260, local_input_position_y: 320, aux_socket_count: 0, aux_input_position_x: 260, aux_input_position_y: 900, desk_model: 'generic', bus_mode: '',
  },
]

function outputContext(devices: OutputDevice[], cables: OutputCable[]): OutputFlowContext {
  return {
    stageboxes,
    stageMultis,
    devices,
    cables,
    consoles,
    itemLabelById: new Map([[77, 'Behringer P2'], [401, 'Speakon Cable — 10m'], [402, 'Speakon Cable — 5m']]),
  }
}

describe('buildOutputChannelFlow', () => {
  it('traces a multi-hop path through two devices, in order, with device and cable labels', () => {
    const amp = device({ id: 9, name: 'Amp', input_port_count: 1, output_port_count: 1 })
    const speaker = device({ id: 10, name: 'Speaker', input_port_count: 1 })
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 9, to_port: 0, cable_item_id: 401 }),
      cable({ id: 2, from_kind: 'device', from_id: 9, from_port: 0, to_kind: 'device', to_id: 10, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([amp, speaker], cables))
    expect(flow.paths).toHaveLength(1)
    // toMatchObject, not toEqual: a node hop also carries the addressable
    // node/cableId fields the sheet's chain cell clicks on (Slice 23).
    expect(flow.paths[0].hops).toMatchObject([
      { label: 'Speakon Cable — 10m', kind: 'cable', missing: false },
      { label: 'Amp ch 1', kind: 'device', missing: false, node: { kind: 'device', port: 0 } },
      { label: 'Speaker ch 1', kind: 'device', missing: false, node: { kind: 'device', port: 0 } },
    ])
    expect(flow.hasGap).toBe(false)
  })

  it('renders a stage-multi hand-off in the middle with no gap for its (always cable-less) input side', () => {
    const speaker = device({ id: 10, name: 'Speaker', input_port_count: 1 })
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'stage_multi', to_id: 5, to_port: 0 }),
      cable({ id: 2, from_kind: 'stage_multi', from_id: 5, from_port: 0, to_kind: 'device', to_id: 10, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([speaker], cables))
    expect(flow.paths[0].hops).toMatchObject([
      { label: 'Multi A ch 1', kind: 'multi', missing: false, node: { kind: 'stage_multi', port: 0 } },
      { label: 'Speaker ch 1', kind: 'device', missing: false },
    ])
    expect(flow.hasGap).toBe(false)
  })

  it('does not call a device using some of its inputs a gap (device-jacks D8)', () => {
    // A distro declares 2 inputs and only 1 is wired: partial use is normal.
    const distro = device({ id: 11, name: 'Distro', input_port_count: 2 })
    const cables = [cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 11, to_port: 0 })]
    const flow = buildOutputChannelFlow(output({}), outputContext([distro], cables))
    expect(flow.hasGap).toBe(false)
  })

  // The event-1 shape: a stereo LR through a 2-in/2-out amplifier, each side
  // carrying on to its own speaker. The walk used to branch from either input
  // to *both* outputs, so the sheet printed two Left chains and two Right ones
  // and neither could be told from the other.
  it('carries channel N to channel N through a device with matching port counts', () => {
    const amp = device({ id: 12, name: 'LR Amplifier', input_port_count: 2, output_port_count: 2 })
    const speakerL = device({ id: 10, name: 'Speaker L', input_port_count: 1 })
    const speakerR = device({ id: 11, name: 'Speaker R', input_port_count: 1 })
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 12, to_port: 0 }),
      cable({ id: 2, from_kind: 'mixer', from_id: 1, from_port: 1, to_kind: 'device', to_id: 12, to_port: 1 }),
      cable({ id: 3, from_kind: 'device', from_id: 12, from_port: 0, to_kind: 'device', to_id: 10, to_port: 0 }),
      cable({ id: 4, from_kind: 'device', from_id: 12, from_port: 1, to_kind: 'device', to_id: 11, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({ width: 'stereo' }), outputContext([amp, speakerL, speakerR], cables))

    expect(flow.paths).toHaveLength(2)
    expect(flow.paths[0]).toMatchObject({
      sideLabel: 'Main L',
      hops: [{ label: 'LR Amplifier ch 1' }, { label: 'Speaker L ch 1' }],
    })
    expect(flow.paths[1]).toMatchObject({
      sideLabel: 'Main R',
      hops: [{ label: 'LR Amplifier ch 2' }, { label: 'Speaker R ch 1' }],
    })
  })

  it('still fans out through a device that has more outputs than inputs', () => {
    // One in, two out is a splitter: the signal really does reach both.
    const splitter = device({ id: 12, name: 'Splitter', input_port_count: 1, output_port_count: 2 })
    const speakerA = device({ id: 10, name: 'Speaker A', input_port_count: 1 })
    const speakerB = device({ id: 11, name: 'Speaker B', input_port_count: 1 })
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 12, to_port: 0 }),
      cable({ id: 2, from_kind: 'device', from_id: 12, from_port: 0, to_kind: 'device', to_id: 10, to_port: 0 }),
      cable({ id: 3, from_kind: 'device', from_id: 12, from_port: 1, to_kind: 'device', to_id: 11, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([splitter, speakerA, speakerB], cables))

    expect(flow.paths).toHaveLength(2)
    expect(flow.paths.map((path) => path.hops[path.hops.length - 1].label)).toEqual(['Speaker A ch 1', 'Speaker B ch 1'])
  })

  it('carries a link-out on regardless of which input the signal arrived at', () => {
    // A sub's link is a copy of its whole input, not a channel-per-channel
    // jack — so the same-index rule must not reach it. The hop says it left by
    // the link (device-jacks); a box with one link jack calls it "Link".
    const sub = device({ id: 15, name: 'Sub L 1', input_port_count: 1, link_port_count: 1 })
    const next = device({ id: 16, name: 'Sub L 2', input_port_count: 1 })
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 15, to_port: 0 }),
      cable({ id: 2, from_kind: 'device_link', from_id: 15, from_port: 0, to_kind: 'device', to_id: 16, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([sub, next], cables))

    expect(flow.paths).toHaveLength(1)
    expect(flow.paths[0].hops).toMatchObject([{ label: 'Sub L 1 ch 1 › Link' }, { label: 'Sub L 2 ch 1' }])
  })

  it('treats an unconnected mixer port as direct, not a gap', () => {
    const flow = buildOutputChannelFlow(output({}), outputContext([], []))
    expect(flow.paths).toEqual([{ sideLabel: undefined, hops: [{ label: 'Direct to output', kind: 'direct', missing: false }] }])
    expect(flow.hasGap).toBe(false)
  })

  it('traces a stereo channel\'s two independent paths', () => {
    const speakerL = device({ id: 10, name: 'Speaker L', input_port_count: 1 })
    const speakerR = device({ id: 11, name: 'Speaker R', input_port_count: 1 })
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 10, to_port: 0 }),
      cable({ id: 2, from_kind: 'mixer', from_id: 1, from_port: 1, to_kind: 'device', to_id: 11, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({ width: 'stereo' }), outputContext([speakerL, speakerR], cables))
    expect(flow.paths).toHaveLength(2)
    expect(flow.paths[0]).toMatchObject({ sideLabel: 'Main L', hops: [{ label: 'Speaker L ch 1', kind: 'device', missing: false, cableId: 1 }] })
    expect(flow.paths[1]).toMatchObject({ sideLabel: 'Main R', hops: [{ label: 'Speaker R ch 1', kind: 'device', missing: false, cableId: 2 }] })
  })

  it('branches into multiple paths when a device fans out to more than one destination', () => {
    const distro = device({ id: 9, name: 'Distro', input_port_count: 1, output_port_count: 2 })
    const speakerL = device({ id: 10, name: 'Speaker L', input_port_count: 1 })
    const speakerR = device({ id: 11, name: 'Speaker R', input_port_count: 1 })
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 9, to_port: 0 }),
      cable({ id: 2, from_kind: 'device', from_id: 9, from_port: 0, to_kind: 'device', to_id: 10, to_port: 0 }),
      cable({ id: 3, from_kind: 'device', from_id: 9, from_port: 1, to_kind: 'device', to_id: 11, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([distro, speakerL, speakerR], cables))
    expect(flow.paths).toHaveLength(2)
    expect(flow.paths.map((p) => p.hops.at(-1)?.label).sort()).toEqual(['Speaker L ch 1', 'Speaker R ch 1'])
  })

  it('treats a stagebox as a straight pass-through: only the matching output channel continues, not the box\'s other unrelated channels', () => {
    const speaker = device({ id: 10, name: 'Speaker', input_port_count: 1 })
    const otherDest = device({ id: 11, name: 'Unrelated dest', input_port_count: 1 })
    const cables = [
      // This channel: mixer -> stagebox ch 3 (index 2) -> speaker.
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'stagebox', to_id: 1, to_port: 2 }),
      cable({ id: 2, from_kind: 'stagebox', from_id: 1, from_port: 2, to_kind: 'device', to_id: 10, to_port: 0 }),
      // A totally different channel also passing through the same
      // stagebox, on a different jack — must not leak into this path.
      cable({ id: 3, from_kind: 'stagebox', from_id: 1, from_port: 5, to_kind: 'device', to_id: 11, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([speaker, otherDest], cables))
    expect(flow.paths).toHaveLength(1)
    expect(flow.paths[0].hops).toMatchObject([
      { label: 'SB Stage L ch 3', kind: 'stagebox', missing: false, node: { kind: 'stagebox', port: 2 } },
      { label: 'Speaker ch 1', kind: 'device', missing: false },
    ])
    expect(flow.hasGap).toBe(false)
  })

  it('a mixer port fans out to more than one physical destination at once (local out and a stagebox jack)', () => {
    const localSpeaker = device({ id: 10, name: 'Local speaker', input_port_count: 1 })
    const monitor = device({ id: 11, name: 'Monitor', input_port_count: 1 })
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 10, to_port: 0 }),
      cable({ id: 2, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'stagebox', to_id: 1, to_port: 0 }),
      cable({ id: 3, from_kind: 'stagebox', from_id: 1, from_port: 0, to_kind: 'device', to_id: 11, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([localSpeaker, monitor], cables))
    expect(flow.paths).toHaveLength(2)
    expect(flow.paths.map((p) => p.hops.at(-1)?.label).sort()).toEqual(['Local speaker ch 1', 'Monitor ch 1'])
  })

  it('continues a path through a destination device\'s link-out ports, daisy-chaining sub -> sub -> top', () => {
    const sub1 = device({ id: 20, name: 'Sub 1', input_port_count: 1, link_port_count: 1 })
    const sub2 = device({ id: 21, name: 'Sub 2', input_port_count: 1, link_port_count: 1 })
    const top = device({ id: 22, name: 'Top', input_port_count: 1 })
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 20, to_port: 0 }),
      cable({ id: 2, from_kind: 'device_link', from_id: 20, from_port: 0, to_kind: 'device', to_id: 21, to_port: 0, cable_item_id: 401 }),
      cable({ id: 3, from_kind: 'device_link', from_id: 21, from_port: 0, to_kind: 'device', to_id: 22, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([sub1, sub2, top], cables))
    expect(flow.paths).toHaveLength(1)
    expect(flow.paths[0].hops).toMatchObject([
      { label: 'Sub 1 ch 1 › Link', kind: 'device', missing: false },
      { label: 'Speakon Cable — 10m', kind: 'cable', missing: false },
      { label: 'Sub 2 ch 1 › Link', kind: 'device', missing: false },
      { label: 'Top ch 1', kind: 'device', missing: false },
    ])
    expect(flow.hasGap).toBe(false)
  })
})

describe('a run through the desk\'s own sockets', () => {
  const amp = device({ id: 9, name: 'Amp', input_port_count: 1 })

  it('continues past a local jack to what the cable reaches', () => {
    // The walker used to fall through to the stagebox branch here, look the desk
    // up among the stageboxes, find nothing, and stop — so a bus routed to a
    // local out and cabled onward read as ending at the desk (Slice 24 R9).
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'console_local', to_id: 3, to_port: 0 }),
      cable({ id: 2, from_kind: 'console_local', from_id: 3, from_port: 0, to_kind: 'device', to_id: 9, to_port: 0, cable_item_id: 401 }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([amp], cables))
    expect(flow.paths).toHaveLength(1)
    expect(flow.paths[0].hops).toMatchObject([
      { label: 'FOH · SD10 local out 1', node: { kind: 'console_local', id: 3, port: 0 } },
      { label: 'Speakon Cable — 10m', kind: 'cable' },
      { label: 'Amp ch 1', kind: 'device' },
    ])
  })

  it('reads the same as the equivalent run through a stagebox', () => {
    // The parity SC-005 rests on: same number of hops, same one cable, so the
    // rental order cannot differ between the two ways of reaching the amp.
    const viaDesk = buildOutputChannelFlow(output({}), outputContext([amp], [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'console_local', to_id: 3, to_port: 0 }),
      cable({ id: 2, from_kind: 'console_local', from_id: 3, from_port: 0, to_kind: 'device', to_id: 9, to_port: 0, cable_item_id: 401 }),
    ]))
    const viaStagebox = buildOutputChannelFlow(output({}), outputContext([amp], [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'stagebox', to_id: 1, to_port: 0 }),
      cable({ id: 2, from_kind: 'stagebox', from_id: 1, from_port: 0, to_kind: 'device', to_id: 9, to_port: 0, cable_item_id: 401 }),
    ]))
    expect(viaDesk.paths[0].hops).toHaveLength(viaStagebox.paths[0].hops.length)
    expect(viaDesk.paths[0].hops.filter((hop) => hop.kind === 'cable')).toHaveLength(1)
    expect(viaStagebox.paths[0].hops.filter((hop) => hop.kind === 'cable')).toHaveLength(1)
  })

  it('stops at the jack when nothing is cabled out of it, without claiming a gap', () => {
    const cables = [cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'console_local', to_id: 3, to_port: 2 })]
    const flow = buildOutputChannelFlow(output({}), outputContext([], cables))
    expect(flow.paths[0].hops).toMatchObject([{ label: 'FOH · SD10 local out 3' }])
    // A desk's unused sockets are capacity, not a forgotten patch — the same
    // exemption a stagebox's spare jacks have.
    expect(flow.hasGap).toBe(false)
  })
})

describe('buildOutputChannelFlows', () => {
  it('sorts by output number and maps every output', () => {
    const flows = buildOutputChannelFlows(
      [output({ id: 2, output_number: 3 }), output({ id: 1, output_number: 1 })],
      outputContext([], []),
    )
    expect(flows.map((flow) => flow.outputNumber)).toEqual([1, 3])
  })
})

describe('device-jacks: chains follow routing and name a jack only where the number would mislead', () => {
  const hpAmp = device({
    id: 20,
    name: 'HP amp',
    input_port_count: 4,
    output_port_count: 4,
    profile: {
      kind: 'device',
      inputs: [{ count: 4, connector: 'xlr', width: 'mono', name: 'In' }],
      outputs: [{ count: 2, connector: 'trs', width: 'stereo', name: 'Out' }],
      links: [],
      routes: [0, 1, 2, 3].map((p) => ({ to: 'out' as const, port: p, from: p })),
    },
  })
  const phones = device({
    id: 21,
    name: 'Drum phones',
    input_port_count: 2,
    profile: { kind: 'device', inputs: [{ count: 1, connector: 'trs', width: 'stereo', name: 'In' }], outputs: [], links: [], routes: [] },
  })

  it('carries a desk output’s R side through HP amp In 2 to Out 1 R, and names the stereo jacks', () => {
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 1, to_kind: 'device', to_id: 20, to_port: 1 }),
      cable({ id: 2, from_kind: 'device', from_id: 20, from_port: 1, to_kind: 'device', to_id: 21, to_port: 1, pair_id: 2, shape: 'stereo' }),
      cable({ id: 3, from_kind: 'device', from_id: 20, from_port: 0, to_kind: 'device', to_id: 21, to_port: 0, pair_id: 2, shape: 'stereo' }),
    ]
    const flow = buildOutputChannelFlow(output({ width: 'stereo' }), outputContext([hpAmp, phones], cables))
    const right = flow.paths.find((p) => p.sideLabel === 'Main R')!
    expect(right.hops.map((h) => h.label)).toEqual(['HP amp ch 2 › Out 1 R', 'Drum phones In R'])
  })

  it('ends a chain at a device input that feeds nothing', () => {
    const unrouted = { ...hpAmp, id: 22, profile: { ...hpAmp.profile!, routes: [] } }
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 22, to_port: 0 }),
      cable({ id: 2, from_kind: 'device', from_id: 22, from_port: 0, to_kind: 'device', to_id: 21, to_port: 0, pair_id: 2, shape: 'stereo' }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([unrouted, phones], cables))
    expect(flow.paths[0].hops.map((h) => h.label)).toEqual(['HP amp ch 1'])
  })

  it('names a StageGrid headphone send by its jack', () => {
    const stageGrid: Stagebox = {
      ...stageboxes[0],
      id: 7,
      name: 'SB Stage L',
      output_count: 8,
      profile: {
        kind: 'stagebox',
        inputs: [{ count: 8, connector: 'xlr', width: 'mono', name: 'In' }],
        outputs: [{ count: 4, connector: 'xlr', width: 'mono', name: 'Out' }, { count: 2, connector: 'trs', width: 'stereo', name: 'HP' }],
        links: [],
        routes: [],
      },
    }
    const cables = [cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'stagebox', to_id: 7, to_port: 4 })]
    const flow = buildOutputChannelFlow(output({}), { ...outputContext([], cables), stageboxes: [stageGrid] })
    expect(flow.paths[0].hops[0].label).toBe('SB Stage L ch 5 › HP 1 L')
  })

  it('names the link a chain leaves by, and only the links that input feeds', () => {
    const sub = device({
      id: 23,
      name: 'Sub 1',
      input_port_count: 2,
      link_port_count: 2,
      profile: {
        kind: 'device',
        inputs: [{ count: 2, connector: 'xlr', width: 'mono', name: 'In' }],
        outputs: [],
        links: [{ count: 2, connector: 'xlr', width: 'mono', name: 'Link' }],
        routes: [{ to: 'link', port: 0, from: 0 }, { to: 'link', port: 1, from: 1 }],
      },
    })
    const top = device({ id: 24, name: 'Top', input_port_count: 1 })
    const top2 = device({ id: 25, name: 'Top 2', input_port_count: 1 })
    const cables = [
      cable({ id: 1, from_kind: 'mixer', from_id: 1, from_port: 0, to_kind: 'device', to_id: 23, to_port: 0 }),
      cable({ id: 2, from_kind: 'device_link', from_id: 23, from_port: 0, to_kind: 'device', to_id: 24, to_port: 0 }),
      cable({ id: 3, from_kind: 'device_link', from_id: 23, from_port: 1, to_kind: 'device', to_id: 25, to_port: 0 }),
    ]
    const flow = buildOutputChannelFlow(output({}), outputContext([sub, top, top2], cables))
    expect(flow.paths.map((p) => p.hops.map((h) => h.label))).toEqual([['Sub 1 ch 1 › Link 1', 'Top ch 1']])
  })
})
