import { describe, expect, it } from 'vitest'
import type { InventoryItem } from '../../../types'
import { halfLandedY, jackPortsOf, pickableItems } from './cableEnds'

const hp = { kind: 'stagebox', id: 1, port: 4, direction: 'out' as const, label: 'HP 1', jack: { width: 'stereo' as const, role: 'L' as const, label: 'HP 1' } }
const leg = (id: number, pair: number, fromPort: number, shape: 'y' | 'stereo' = 'y') => ({
  id,
  pair_id: pair,
  shape,
  from_kind: 'stagebox',
  from_id: 1,
  from_port: fromPort,
  to_kind: 'device',
  to_id: 7,
  to_port: id,
})

describe('cableEnds', () => {
  it('reads a stereo jack as both its ports, and a mono port as itself', () => {
    expect(jackPortsOf(hp)).toEqual([4, 5])
    expect(jackPortsOf({ ...hp, jack: { ...hp.jack, role: 'R' }, port: 5 })).toEqual([4, 5])
    expect(jackPortsOf({ ...hp, jack: undefined })).toEqual([4])
  })

  it('reads a multi line carrying both sides as its one port twice', () => {
    const line = { kind: 'stage_multi', id: 3, port: 2, direction: 'out' as const, label: 'Loom Ret 3', jack: { width: 'stereo' as const, label: 'Out 3', shared: true } }
    expect(jackPortsOf(line)).toEqual([2, 2])
    // A Y off the line with R not landed is still found on it.
    expect(halfLandedY(line, [{ ...leg(10, 10, 2), from_kind: 'stage_multi', from_id: 3 }])?.id).toBe(10)
  })

  it('finds the Y whose R is not landed, and only that', () => {
    expect(halfLandedY(hp, [leg(10, 10, 4)])?.id).toBe(10)
    expect(halfLandedY(hp, [leg(10, 10, 4), leg(11, 10, 5)])).toBeUndefined()
    expect(halfLandedY(hp, [leg(10, 10, 4, 'stereo')])).toBeUndefined()
    expect(halfLandedY(hp, [leg(10, 10, 6)])).toBeUndefined()
  })

  it('lists only Y cables for a Y, or every cable when none is marked', () => {
    const cable = { id: 1, name: 'XLR 5 m' } as InventoryItem
    const y = { id: 2, name: 'TRS–2 XLR', profile: { kind: 'ycable', inputs: [], outputs: [], links: [], routes: [] } } as unknown as InventoryItem
    expect(pickableItems([cable, y], 'y')).toEqual([y])
    expect(pickableItems([cable], 'y')).toEqual([cable])
    expect(pickableItems([cable, y], 'stereo')).toEqual([cable, y])
  })
})
