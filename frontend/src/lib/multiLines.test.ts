import { describe, expect, it } from 'vitest'
import { carriesBoth, gestureAccepts, gestureStatus, gestureStep, IDLE, type GestureEnd, type GestureState } from './cableGesture'
import { legRole, multiLineWidth, sameSide, unfedLine } from './multiLines'
import type { InputCable, OutputCable } from '../types'

// stage-multi-stereo-lines: a multi line carries what is cabled into it.

const row = (id: number, from: [string, number, number], to: [string, number, number], shape?: 'stereo' | 'y', pair_id?: number) => ({
  id,
  from_kind: from[0],
  from_id: from[1],
  from_port: from[2],
  to_kind: to[0],
  to_id: to[1],
  to_port: to[2],
  shape,
  pair_id,
})

describe('multiLineWidth', () => {
  const into = (shape?: 'stereo' | 'y') => row(1, ['device', 1, 0], ['stage_multi', 9, 2], shape)
  const from = (shape?: 'stereo' | 'y') => row(1, ['stage_multi', 9, 2], ['device', 1, 0], shape)
  it.each([
    ['no cable', [], 'unset'],
    ['a cable on another line', [row(1, ['device', 1, 0], ['stage_multi', 9, 3], 'stereo')], 'unset'],
    ['a plain cable in', [into()], 'mono'],
    ['a plain cable out decides nothing', [from()], 'unset'],
    ['a stereo cable in', [into('stereo')], 'stereo'],
    ['a stereo cable out decides nothing', [from('stereo')], 'unset'],
    ['a Y leaving the line decides nothing', [from('y')], 'unset'],
    ['the cable in decides, whatever leaves', [from('stereo'), into()], 'mono'],
    ['a Y leg landing on the line', [into('y')], 'mono'],
  ] as const)('%s', (_, cables, want) => {
    expect(multiLineWidth([...cables], 9, 2)).toBe(want)
  })
})

describe('sameSide', () => {
  it('keeps the side a walk arrived on, and everything on a plain arrival', () => {
    const l = row(4, ['stage_multi', 9, 2], ['device', 5, 0], 'stereo', 4)
    const r = row(5, ['stage_multi', 9, 2], ['device', 5, 1], 'stereo', 4)
    expect(legRole(l)).toBe('L')
    expect(legRole(r)).toBe('R')
    expect(sameSide([l, r], 'R')).toEqual([r])
    expect(sameSide([l, r], undefined)).toEqual([l, r])
  })

  it('ends a side whose own row is missing, rather than taking the other side', () => {
    // A Y leaves the line with R not landed: R reaches nothing, never L's wedge.
    const l = row(4, ['stage_multi', 9, 2], ['device', 5, 0], 'y', 4)
    const plain = row(7, ['stage_multi', 9, 2], ['device', 6, 0])
    expect(sameSide([l], 'R')).toEqual([])
    expect(sameSide([plain], 'R')).toEqual([plain])
  })
})

describe('the gesture on a multi line', () => {
  const amp: GestureEnd = { kind: 'device', id: 1, direction: 'out', ports: [0, 1], shape: 'jack', label: 'HP amp Out 1' }
  const phones: GestureEnd = { kind: 'device', id: 5, direction: 'in', ports: [0, 1], shape: 'jack', label: 'IEM In' }
  const emptyIn: GestureEnd = { kind: 'stage_multi', id: 9, direction: 'in', ports: [2], shape: 'mono', label: 'Loom Ret 3', line: true }
  const emptyOut: GestureEnd = { ...emptyIn, direction: 'out' }
  const stereoOut: GestureEnd = { kind: 'stage_multi', id: 9, direction: 'out', ports: [2, 2], shape: 'jack', label: 'Loom Ret 3' }
  const mono = (port: number): GestureEnd => ({ kind: 'device', id: 7, direction: 'in', ports: [port], shape: 'mono', label: `Amp In ${port + 1}` })

  function run(...ends: GestureEnd[]) {
    let state: GestureState = IDLE
    const effects = []
    for (const end of ends) {
      const next = gestureStep(state, { type: 'click', end })
      state = next.state
      if (next.effect) effects.push(next.effect)
    }
    return { state, effects }
  }

  it("lands a stereo jack's L on an empty line, and the same line again carries both sides", () => {
    const first = run(amp, emptyIn)
    expect(first.state.mode).toBe('yPendingR')
    expect(gestureStatus(first.state)).toContain('Loom Ret 3 again to run both sides on that one line')
    expect(gestureStatus(first.state, true)).toContain('Loom Ret 3 again to run both sides on that one line')
    expect(gestureAccepts(first.state, emptyIn)).toBe(true)
    const { state, effects } = run(amp, emptyIn, emptyIn)
    expect(state).toEqual(IDLE)
    expect(effects).toEqual([
      {
        type: 'group',
        shape: 'stereo',
        legs: [
          { from_kind: 'device', from_id: 1, from_port: 0, to_kind: 'stage_multi', to_id: 9, to_port: 2 },
          { from_kind: 'device', from_id: 1, from_port: 1, to_kind: 'stage_multi', to_id: 9, to_port: 2 },
        ],
      },
    ])
  })

  it('offers to carry L+R on the empty line, as a button, and only there', () => {
    const first = run(amp, emptyIn)
    expect(carriesBoth(first.state)).toBe(true)
    const both = gestureStep(first.state, { type: 'oneLine' })
    expect(both.state).toEqual(IDLE)
    expect(both.effect).toMatchObject({ type: 'group', shape: 'stereo', legs: [{ from_port: 0, to_port: 2 }, { from_port: 1, to_port: 2 }] })
    // L on a plain mono jack: a Y, nothing to carry both.
    const plain = run(amp, mono(0))
    expect(carriesBoth(plain.state)).toBe(false)
    expect(gestureStep(plain.state, { type: 'oneLine' })).toEqual({ state: plain.state })
  })

  it('still makes a Y onto two lines', () => {
    const other: GestureEnd = { ...emptyIn, ports: [3], label: 'Loom Ret 4' }
    const { effects } = run(amp, emptyIn, other)
    expect(effects).toMatchObject([{ type: 'group', shape: 'y', legs: [{ to_port: 2 }, { to_port: 3 }] }])
  })

  it('refuses a stereo cable out of a line nothing is cabled into yet', () => {
    expect(gestureAccepts({ mode: 'pending', from: emptyOut }, phones)).toBe(false)
    expect(run(emptyOut, phones).effects).toEqual([{ type: 'refuse', message: unfedLine(emptyOut.label) }])
  })

  it('sends a stereo line on as a stereo cable or a Y, both from its one port', () => {
    expect(run(stereoOut, phones).effects).toMatchObject([{ type: 'group', shape: 'stereo', legs: [{ from_port: 2, to_port: 0 }, { from_port: 2, to_port: 1 }] }])
    expect(run(stereoOut, mono(0), mono(1)).effects).toMatchObject([{ type: 'group', shape: 'y', legs: [{ from_port: 2, to_port: 0 }, { from_port: 2, to_port: 1 }] }])
  })

  it('keeps refusing mono into a receiving stereo jack when the mono end is not a line', () => {
    const plain: GestureEnd = { kind: 'stagebox', id: 3, direction: 'out', ports: [0], shape: 'mono', label: 'SB Out 1' }
    expect(gestureAccepts({ mode: 'pending', from: plain }, phones)).toBe(false)
  })
})

describe('the walks through a stereo line', () => {
  const multi = { id: 9, event_id: 1, name: 'Loom', length_m: 30, channels: 8, connector_type: 'xlr', position_x: 0, position_y: 0, input_position_x: 0, input_position_y: 0, returns: 4 }
  const pair = (id: number, l: number) => ({ id, pair_id: l, shape: 'stereo' as const, event_id: 1 })

  it('follows each side of a stereo line to its own side, forward', async () => {
    const { buildOutputChannelFlow } = await import('./signalFlow')
    const { derivedCableColor } = await import('./outputGraph')
    const amp = {
      id: 4, event_id: 1, name: 'HP amp', input_port_count: 2, output_port_count: 2, link_port_count: 0, position_x: 0, position_y: 0,
      profile: {
        kind: 'device' as const,
        inputs: [{ count: 2, connector: 'xlr', width: 'mono' as const, name: 'In' }],
        outputs: [{ count: 1, connector: 'xlr', width: 'stereo' as const, name: 'Out' }],
        links: [],
        routes: [{ to: 'out' as const, port: 0, from: 0 }, { to: 'out' as const, port: 1, from: 1 }],
      },
    }
    const iem = {
      id: 5, event_id: 1, name: 'IEM TX', input_port_count: 2, output_port_count: 0, link_port_count: 0, position_x: 0, position_y: 0,
      profile: { kind: 'device' as const, inputs: [{ count: 1, connector: 'xlr', width: 'stereo' as const, name: 'In' }], outputs: [], links: [], routes: [] },
    }
    const cables = [
      { ...row(1, ['mixer', 1, 0], ['device', 4, 0]), event_id: 1 },
      { ...row(2, ['mixer', 2, 0], ['device', 4, 1]), event_id: 1 },
      { ...row(3, ['device', 4, 0], ['stage_multi', 9, 2]), ...pair(3, 3) },
      { ...row(4, ['device', 4, 1], ['stage_multi', 9, 2]), ...pair(4, 3) },
      { ...row(5, ['stage_multi', 9, 2], ['device', 5, 0]), ...pair(5, 5) },
      { ...row(6, ['stage_multi', 9, 2], ['device', 5, 1]), ...pair(6, 5) },
    ] as unknown as OutputCable[]
    const context = { stageboxes: [], stageMultis: [multi], devices: [amp, iem], cables, itemLabelById: new Map<number, string>() }
    const left = buildOutputChannelFlow({ id: 1, event_id: 1, output_number: 1, output_name: 'Click', output_type: 'monitor', width: 'mono' }, context)
    const right = buildOutputChannelFlow({ id: 2, event_id: 1, output_number: 2, output_name: 'Track', output_type: 'monitor', width: 'mono' }, context)
    expect(left.paths).toHaveLength(1)
    expect(right.paths).toHaveLength(1)
    expect(left.paths[0].hops.map((hop) => hop.label)).toEqual(['HP amp ch 1 › Out L', 'Loom Ret 3', 'IEM TX In L'])
    expect(right.paths[0].hops.map((hop) => hop.label)).toEqual(['HP amp ch 2 › Out R', 'Loom Ret 3', 'IEM TX In R'])

    const colors = { outputs: [{ id: 1, color: '#f00' }, { id: 2, color: '#0f0' }], devices: [amp, iem], cables } as unknown as Parameters<typeof derivedCableColor>[1]
    expect(derivedCableColor(cables[4], colors)).toBe('#f00')
    expect(derivedCableColor(cables[5], colors)).toBe('#0f0')
  })

  it('follows each side back to its own source, backward', async () => {
    const { buildInputChannelFlow } = await import('./inputSignalFlow')
    const di = {
      id: 7, event_id: 1, name: 'Stereo DI', input_port_count: 2, output_port_count: 2, link_port_count: 0, position_x: 0, position_y: 0,
      profile: {
        kind: 'device' as const,
        inputs: [{ count: 2, connector: 'jack', width: 'mono' as const, name: 'In' }],
        outputs: [{ count: 1, connector: 'xlr', width: 'stereo' as const, name: 'Out' }],
        links: [],
        routes: [{ to: 'out' as const, port: 0, from: 0 }, { to: 'out' as const, port: 1, from: 1 }],
      },
    }
    const src = (id: number, name: string) => ({ id, event_id: 1, name, kind: 'line' as const, connector_type: 'jack', phantom_power: false, width: 'mono' as const, position_x: 0, position_y: 0 })
    const cables = [
      { ...row(1, ['source', 1, 0], ['device', 7, 0]), event_id: 1 },
      { ...row(2, ['source', 2, 0], ['device', 7, 1]), event_id: 1 },
      { ...row(3, ['device', 7, 0], ['stage_multi', 9, 4]), ...pair(3, 3) },
      { ...row(4, ['device', 7, 1], ['stage_multi', 9, 4]), ...pair(4, 3) },
      { ...row(5, ['stage_multi', 9, 4], ['channel', 11, 0]), event_id: 1, pair_id: 5, shape: 'y' as const },
      { ...row(6, ['stage_multi', 9, 4], ['channel', 12, 0]), event_id: 1, pair_id: 5, shape: 'y' as const },
    ] as unknown as InputCable[]
    const context = { sources: [src(1, 'Keys L'), src(2, 'Keys R')], channels: [], devices: [di], stageboxes: [], stageMultis: [multi], cables, itemLabelById: new Map<number, string>() }
    const channel = (id: number) => ({ id, event_id: 1, channel_number: id, channel_name: '', width: 'mono' as const, mixer_behavior: 'stereo_channel' as const })
    expect(buildInputChannelFlow(channel(11), context).paths[0].sourceName).toBe('Keys L')
    expect(buildInputChannelFlow(channel(12), context).paths[0].sourceName).toBe('Keys R')
  })
})
