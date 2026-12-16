import { describe, expect, it } from 'vitest'
import { gestureAccepts, gestureStatus, gestureStep, IDLE, type GestureEnd, type GestureState } from './cableGesture'

const mono = (kind: string, id: number, port: number, direction: 'in' | 'out', label = `${kind} ${port + 1}`): GestureEnd => ({
  kind,
  id,
  direction,
  ports: [port],
  shape: 'mono',
  label,
})
const jack = (kind: string, id: number, l: number, direction: 'in' | 'out', label = `${kind} jack`): GestureEnd => ({
  kind,
  id,
  direction,
  ports: [l, l + 1],
  shape: 'jack',
  label,
})
const pair = (id: number): GestureEnd => ({ kind: 'mixer', id, direction: 'out', ports: [0, 1], shape: 'pair', label: 'Drums' })

function run(...events: Parameters<typeof gestureStep>[1][]) {
  let state: GestureState = IDLE
  const effects = []
  for (const event of events) {
    const next = gestureStep(state, event)
    state = next.state
    if (next.effect) effects.push(next.effect)
  }
  return { state, effects }
}

describe('cableGesture', () => {
  it('joins two mono ports with a plain cable, from either end', () => {
    const { state, effects } = run({ type: 'click', end: mono('device', 2, 0, 'in') }, { type: 'click', end: mono('stagebox', 1, 3, 'out') })
    expect(state).toEqual(IDLE)
    expect(effects).toEqual([{ type: 'single', leg: { from_kind: 'stagebox', from_id: 1, from_port: 3, to_kind: 'device', to_id: 2, to_port: 0 } }])
  })

  it('joins two stereo jacks with one stereo cable, L to L and R to R', () => {
    const { effects } = run({ type: 'click', end: jack('device', 1, 2, 'out') }, { type: 'click', end: jack('device', 2, 0, 'in') })
    expect(effects).toEqual([
      {
        type: 'group',
        shape: 'stereo',
        legs: [
          { from_kind: 'device', from_id: 1, from_port: 2, to_kind: 'device', to_id: 2, to_port: 0 },
          { from_kind: 'device', from_id: 1, from_port: 3, to_kind: 'device', to_id: 2, to_port: 1 },
        ],
      },
    ])
  })

  it('lands a desk stereo output on a stereo jack as a stereo cable', () => {
    const { effects } = run({ type: 'click', end: pair(7) }, { type: 'click', end: jack('stagebox', 1, 4, 'in') })
    expect(effects[0]).toMatchObject({ type: 'group', shape: 'stereo' })
  })

  it('builds a Y leg by leg and posts nothing until it is whole', () => {
    const first = run({ type: 'click', end: pair(7) }, { type: 'click', end: mono('stagebox', 1, 4, 'in', 'SB 1 send 5') })
    expect(first.state.mode).toBe('yPendingR')
    expect(first.effects).toEqual([])
    expect(gestureStatus(first.state)).toBe('Y cable from Drums: L is on SB 1 send 5. Click a mono jack for R.')
    // Into a stagebox's sends it is routing, and the line says so.
    expect(gestureStatus(first.state, true)).toBe('Routing Drums: L is on SB 1 send 5. Click a slot for R.')

    // R on another stagebox altogether.
    const next = gestureStep(first.state, { type: 'click', end: mono('stagebox', 2, 0, 'in') })
    expect(next.state).toEqual(IDLE)
    expect(next.effect).toEqual({
      type: 'group',
      shape: 'y',
      legs: [
        { from_kind: 'mixer', from_id: 7, from_port: 0, to_kind: 'stagebox', to_id: 1, to_port: 4 },
        { from_kind: 'mixer', from_id: 7, from_port: 1, to_kind: 'stagebox', to_id: 2, to_port: 0 },
      ],
    })
  })

  it('refuses a mono output into a stereo jack, from either click order', () => {
    const message =
      "Click is mono and Gtr phones In is a stereo jack. A stereo jack takes a stereo cable from a stereo jack or a desk's stereo output; to feed it from mono, put a device between them."
    const click = mono('source', 3, 0, 'out', 'Click')
    const phones = jack('device', 4, 0, 'in', 'Gtr phones In')
    expect(run({ type: 'click', end: click }, { type: 'click', end: phones })).toEqual({ state: IDLE, effects: [{ type: 'refuse', message }] })
    expect(run({ type: 'click', end: phones }, { type: 'click', end: click })).toEqual({ state: IDLE, effects: [{ type: 'refuse', message }] })
  })

  it('starts a Y from a mono source toward a stereo input channel', () => {
    const channel: GestureEnd = { kind: 'channel', id: 9, direction: 'in', ports: [0, 1], shape: 'pair', label: 'Keys' }
    const { state } = run({ type: 'click', end: mono('source', 3, 0, 'out') }, { type: 'click', end: channel })
    expect(state).toMatchObject({ mode: 'yPendingR', stereo: { id: 9 }, left: { id: 3 } })
  })

  it('leaves R not landed, or cancels without posting', () => {
    const pending = run({ type: 'click', end: jack('device', 1, 0, 'out') }, { type: 'click', end: mono('device', 2, 0, 'in') })
    expect(gestureStep(pending.state, { type: 'leave' }).effect).toEqual({
      type: 'group',
      shape: 'y',
      legs: [{ from_kind: 'device', from_id: 1, from_port: 0, to_kind: 'device', to_id: 2, to_port: 0 }],
    })
    expect(gestureStep(pending.state, { type: 'cancel' })).toEqual({ state: IDLE })
  })

  it('refuses a stereo jack as a Y leg and keeps the Y open', () => {
    const pending = run({ type: 'click', end: jack('device', 1, 0, 'out') }, { type: 'click', end: mono('device', 2, 0, 'in') })
    const step = gestureStep(pending.state, { type: 'click', end: jack('device', 5, 0, 'in', 'Drum phones In') })
    expect(step.state).toBe(pending.state)
    expect(step.effect).toEqual({ type: 'refuse', message: "A Y cable's legs are mono, and Drum phones In is a stereo jack." })
    expect(gestureAccepts(pending.state, jack('device', 5, 0, 'in'))).toBe(false)
    expect(gestureAccepts(pending.state, mono('device', 6, 0, 'in'))).toBe(true)
  })

  it('puts the cable down on a second click of the same end, and restarts on the same side', () => {
    const a = mono('device', 1, 0, 'out')
    expect(run({ type: 'click', end: a }, { type: 'click', end: a }).state).toEqual(IDLE)
    const b = mono('device', 1, 1, 'out')
    expect(run({ type: 'click', end: a }, { type: 'click', end: b }).state).toEqual({ mode: 'pending', from: b })
  })
})
