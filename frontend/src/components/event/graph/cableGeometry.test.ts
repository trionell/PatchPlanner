import { describe, expect, it } from 'vitest'
import { drawCables, type CableEnds } from './cableGeometry'

const cable = (id: number, a: [number, number], b: [number, number], extra: Partial<CableEnds<string>> = {}): CableEnds<string> => ({
  id,
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
  style: 'amber',
  ...extra,
})

describe('drawCables', () => {
  it('draws a stereo cable between two stereo jacks as one line', () => {
    const { lines } = drawCables([
      cable(1, [100, 50], [300, 80], { pairId: 1, shape: 'stereo' }),
      cable(2, [100, 50], [300, 80], { pairId: 1, shape: 'stereo' }),
    ])
    expect(lines).toHaveLength(1)
  })

  it('draws a desk pair into one stereo jack as two lines that join', () => {
    const { lines } = drawCables([
      cable(1, [100, 50], [300, 80], { pairId: 1, shape: 'stereo' }),
      cable(2, [100, 72], [300, 80], { pairId: 1, shape: 'stereo' }),
    ])
    expect(lines).toHaveLength(2)
  })

  it('draws a Y as a trunk to a fork and a tagged leg to each mono jack', () => {
    const { lines, tags, rings } = drawCables([
      cable(1, [100, 50], [300, 40], { pairId: 1, shape: 'y' }),
      cable(2, [100, 50], [320, 200], { pairId: 1, shape: 'y' }),
    ])
    expect(lines.map((l) => l.key)).toEqual(['g1:trunk', 'g1:0', 'g1:1'])
    // The fork sits 56 px short of the nearer leg's jack, level between the two.
    expect(lines[0].d).toMatch(/ 244 120$/)
    expect(tags.map((t) => t.text)).toEqual(['L', 'R'])
    expect(rings).toEqual([])
  })

  it('ends a Y with R not landed in an open ring', () => {
    const { lines, tags, rings } = drawCables([cable(1, [100, 50], [300, 40], { pairId: 1, shape: 'y' })])
    expect(lines.map((l) => l.key)).toEqual(['g1:trunk', 'g1:0', 'g1:stub'])
    expect(rings).toHaveLength(1)
    expect(tags.map((t) => t.text)).toEqual(['L', 'R not landed'])
  })

  it('forks leftward when the stereo end is a stereo input channel', () => {
    const { lines } = drawCables([
      cable(1, [100, 40], [400, 90], { pairId: 1, shape: 'y' }),
      cable(2, [120, 140], [400, 90], { pairId: 1, shape: 'y' }),
    ])
    // Fork 56 px past the further-right mono jack, toward the channel.
    expect(lines[0].d).toMatch(/^M 176 90 /)
  })

  it('draws a plain cable as one line', () => {
    expect(drawCables([cable(1, [0, 0], [200, 0])]).lines).toHaveLength(1)
  })
})
