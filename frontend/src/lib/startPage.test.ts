import { describe, expect, it } from 'vitest'
import {
  DAY_FACTORS, formatSum, LINE_ART, OPENING_PATCH, orderTotal, patchOrder, patchStatus, plug, RIG,
} from './startPage'

const VOCAL = 5
const cables = (patch: Parameters<typeof patchOrder>[0]) => patchOrder(patch)[0].quantity

describe('the patch', () => {
  it('opens with one gap, the vocal', () => {
    expect(patchStatus(OPENING_PATCH, null)).toBe('Vocal has no input. Plug it in.')
    expect(cables(OPENING_PATCH)).toBe(5)
  })

  it('closes the gap and bills the cable', () => {
    const patch = plug(OPENING_PATCH, VOCAL, 6)
    expect(patchStatus(patch, null)).toBe('Every source reaches the desk')
    expect(cables(patch)).toBe(6)
  })

  it('gives a taken input to the new source and unplugs the old one', () => {
    const patch = plug(OPENING_PATCH, VOCAL, 0)
    expect(patch).toEqual([null, 1, 2, 3, 4, 0])
    expect(patchStatus(patch, null)).toBe('Kick has no input. Plug it in.')
  })

  it('unplugs one source and leaves other gaps alone', () => {
    const patch = plug(OPENING_PATCH, 1, null)
    expect(patch).toEqual([0, null, 2, 3, 4, null])
    expect(patchStatus(patch, null)).toBe('2 sources have no input')
  })

  it('asks for an input while a source is picked', () => {
    expect(patchStatus(OPENING_PATCH, VOCAL)).toBe('Now pick an input for Vocal')
  })
})

describe('the rig', () => {
  it('has no overlapping address, no shared id, and fits one universe', () => {
    RIG.slice(1).forEach((fixture, i) => expect(fixture.address).toBe(RIG[i].address + RIG[i].channels))
    expect(new Set(RIG.map((fixture) => fixture.id)).size).toBe(RIG.length)
    const last = RIG[RIG.length - 1]
    expect(last.address + last.channels - 1).toBeLessThanOrEqual(512)
  })
})

describe('the order', () => {
  it('costs more for each day, and less per day', () => {
    for (let days = 2; days <= DAY_FACTORS.length; days++) {
      expect(orderTotal(days)).toBeGreaterThan(orderTotal(days - 1))
      expect(orderTotal(days) / days).toBeLessThan(orderTotal(days - 1) / (days - 1))
    }
  })

  it('totals three days as the page shows it', () => {
    expect(formatSum(orderTotal(3))).toBe('8\u00a0816')
    expect(formatSum(518)).toBe('518')
  })
})

it('draws every background with finite numbers', () => {
  for (const paths of Object.values(LINE_ART)) {
    expect(paths.length).toBeGreaterThan(10)
    expect(paths.join('')).not.toMatch(/NaN|Infinity/)
  }
})
