import { describe, expect, it } from 'vitest'
import type { HiddenPort, OutputDevice, PortChange, PortSide, StageMulti } from '../types'
import { applyPortChange, boxGroups, deviceGroups, jackKeys, drawnPorts, hiddenSummary, isPortHidden, portGroup, portSpans } from './hiddenPorts'

const mark = (port: number, side: PortSide = 'both', kind: HiddenPort['kind'] = 'stagebox', graph: HiddenPort['graph'] = 'input'): HiddenPort => ({ graph, kind, ref_id: 1, side, port })
const cable = (from_kind: string, from_id: number, from_port: number, to_kind: string, to_id: number, to_port: number) => ({ from_kind, from_id, from_port, to_kind, to_id, to_port })
const box = { graph: 'input', kind: 'stagebox', id: 1 } as const

describe('portGroup', () => {
  it('draws a patched jack whatever is stored, with a cable on either side', () => {
    const cables = [cable('source', 5, 0, 'stagebox', 1, 2), cable('stagebox', 1, 4, 'channel', 9, 0)]
    const group = portGroup(box, 'both', 8, cables, [1, 2, 3, 4, 5].map((port) => mark(port)))
    expect([...group.patched].sort()).toEqual([2, 4])
    expect([...group.hidden].sort()).toEqual([1, 3, 5])
  })

  it('takes only its own marks: this box, this graph, within the count', () => {
    const marks = [mark(1), mark(9), mark(2, 'both', 'stagebox', 'output'), mark(3, 'both', 'stage_multi'), { ...mark(4), ref_id: 2 }]
    expect([...portGroup(box, 'both', 8, [], marks).hidden]).toEqual([1])
  })
})

describe('deviceGroups', () => {
  it('keeps ins, outs and links apart, on both graphs (input-graph DIs have links since device-jacks)', () => {
    const device = { id: 1, input_port_count: 2, output_port_count: 2, link_port_count: 1 } as OutputDevice
    const marks = [mark(0, 'in', 'device', 'output'), mark(1, 'out', 'device', 'output'), mark(0, 'link', 'device', 'output')]
    const groups = deviceGroups('output', device, [cable('device_link', 1, 0, 'device', 2, 0), cable('device', 1, 0, 'device', 3, 0)], marks)
    expect(groups.map((group) => [group.side, [...group.hidden], [...group.patched]])).toEqual([
      ['in', [0], []],
      ['out', [1], [0]],
      ['link', [], [0]],
    ])
    expect(deviceGroups('input', device, [], []).map((group) => group.side)).toEqual(['in', 'out', 'link'])
  })

  it('makes a stereo jack one key that hides only with both its ports', () => {
    const hpAmp = {
      id: 1,
      input_port_count: 4,
      output_port_count: 4,
      link_port_count: 0,
      profile: {
        kind: 'device',
        inputs: [{ count: 4, connector: 'xlr', width: 'mono', name: 'In' }],
        outputs: [{ count: 2, connector: 'trs', width: 'stereo', name: 'Out' }],
        links: [],
        routes: [],
      },
    } as unknown as OutputDevice
    const marks = [mark(0, 'out', 'device', 'output'), mark(1, 'out', 'device', 'output'), mark(2, 'out', 'device', 'output')]
    const out = deviceGroups('output', hpAmp, [], marks)[1]
    expect(out.jacks).toEqual([[0, 1], [2, 3]])
    expect(jackKeys(out)).toEqual([
      { ports: [0, 1], hidden: true, patched: false },
      { ports: [2, 3], hidden: false, patched: false },
    ])
    expect([...out.hidden]).toEqual([0, 1])
  })
})

describe('drawnPorts and hiddenSummary', () => {
  it('marks a gap where the numbers jump, and none before the first row', () => {
    const group = portGroup(box, 'both', 6, [], [mark(0), mark(2), mark(3)])
    expect(drawnPorts(group)).toEqual([
      { port: 1, gap: false },
      { port: 4, gap: true },
      { port: 5, gap: false },
    ])
    expect(hiddenSummary([group])).toEqual({ count: 3, all: false })
  })

  it('says when every jack is hidden, and nothing when none is', () => {
    expect(hiddenSummary([portGroup(box, 'both', 2, [], [mark(0), mark(1)])])).toEqual({ count: 2, all: true })
    expect(hiddenSummary([portGroup(box, 'both', 2, [], [])])).toBeUndefined()
  })
})

describe('applyPortChange', () => {
  const change = (hidden: boolean, ...ports: number[]): PortChange => ({ graph: 'input', kind: 'stagebox', ref_id: 1, hidden, ports: ports.map((port) => ({ side: 'both', port })) })

  it('hides and shows, leaves other boxes alone, and applied twice is applied once', () => {
    const other = { ...mark(1), ref_id: 2 }
    const once = applyPortChange([other, mark(1)], change(true, 1, 2))
    expect(once).toEqual([other, mark(1), mark(2)])
    expect(applyPortChange(once, change(true, 1, 2))).toEqual(once)
    expect(applyPortChange(once, change(false, 1))).toEqual([other, mark(2)])
  })
})

describe('isPortHidden', () => {
  it('knows a jack by its side and its graph', () => {
    const port = (kind: string, direction: 'in' | 'out') => ({ kind, id: 1, port: 2, direction })
    expect(isPortHidden('input', port('stagebox', 'in'), [mark(2)])).toBe(true)
    expect(isPortHidden('input', port('stagebox', 'out'), [mark(2)])).toBe(true)
    expect(isPortHidden('output', port('stagebox', 'out'), [mark(2)])).toBe(false)
    expect(isPortHidden('output', port('device', 'in'), [mark(2, 'out', 'device', 'output')])).toBe(false)
    expect(isPortHidden('output', port('device_link', 'out'), [mark(2, 'link', 'device', 'output')])).toBe(true)
    expect(isPortHidden('output', port('device', 'out'), [mark(2, 'link', 'device', 'output')])).toBe(false)
  })
})

describe('portSpans', () => {
  it('reads as the numbers on the panel', () => {
    expect(portSpans(new Set([7, 4, 5, 6, 0]))).toBe('1, 5-8')
  })
})

describe('boxGroups for a stage multi (stage-multi-returns)', () => {
  const loom: StageMulti = { id: 1, event_id: 1, name: 'Loom', length_m: 30, channels: 24, returns: 8, connector_type: 'xlr', position_x: 0, position_y: 0, input_position_x: 0, input_position_y: 0 }
  const rig = { stageboxes: [], stageMultis: [loom], devices: [], consoles: [] }
  it('offers its channels on the input graph and its returns on the output graph', () => {
    expect(boxGroups({ graph: 'input', kind: 'stage_multi', id: 1 }, rig, [], []).map((group) => group.count)).toEqual([24])
    expect(boxGroups({ graph: 'output', kind: 'stage_multi', id: 1 }, rig, [], []).map((group) => group.count)).toEqual([8])
  })
})
