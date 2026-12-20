import { describe, expect, it } from 'vitest'
import { formatDMXRange, nextCopyName, parseChannels, parseCount, parseInOut, parseMultiPairs, toOptionalNumber } from './utils'

describe('toOptionalNumber', () => {
  it('parses numeric strings', () => {
    expect(toOptionalNumber('42')).toBe(42)
    expect(toOptionalNumber('3.5')).toBe(3.5)
  })
  it('returns undefined for empty or invalid input', () => {
    expect(toOptionalNumber('')).toBeUndefined()
    expect(toOptionalNumber('abc')).toBeUndefined()
  })
})

describe('formatDMXRange', () => {
  it('formats multi-channel ranges', () => {
    expect(formatDMXRange(1, 16)).toBe('1–16')
    expect(formatDMXRange(17, 4)).toBe('17–20')
  })
  it('formats single-channel fixtures without a range', () => {
    expect(formatDMXRange(5, 1)).toBe('5')
    expect(formatDMXRange(5, 0)).toBe('5')
  })
  it('shows a dash when unassigned', () => {
    expect(formatDMXRange(undefined, 8)).toBe('—')
    expect(formatDMXRange(0, 8)).toBe('—')
  })
})

describe('parseInOut', () => {
  it('parses stagebox in/out counts from descriptions', () => {
    expect(parseInOut('Stagebox 32/16 Dante')).toEqual({ inputs: 32, outputs: 16 })
    expect(parseInOut('12 / 6')).toEqual({ inputs: 12, outputs: 6 })
  })
  it('returns null when no pattern matches', () => {
    expect(parseInOut('Digital stagebox')).toBeNull()
  })
})

describe('parseChannels', () => {
  it('takes the larger side of an in/out pair', () => {
    expect(parseChannels('Multikabel 24/8')).toBe(24)
  })
  it('parses "N ch" and "N kanal" fallbacks', () => {
    expect(parseChannels('Multicore 16 ch')).toBe(16)
    expect(parseChannels('24 kanaler')).toBe(24)
  })
  it('returns null when nothing matches', () => {
    expect(parseChannels('Kabeltrumma')).toBeNull()
  })
})

// D8: a blank count used to be saved as 0 — `Number('') || 0`.
describe('parseCount', () => {
  it('reads a whole count of 0 or more', () => {
    expect(parseCount('18')).toBe(18)
    expect(parseCount('0')).toBe(0)
  })
  it('refuses a blank or unreadable value rather than calling it 0', () => {
    expect(parseCount('')).toBeNull()
    expect(parseCount('  ')).toBeNull()
    expect(parseCount('-1')).toBeNull()
    expect(parseCount('1.5')).toBeNull()
    expect(parseCount('abc')).toBeNull()
  })
})

describe('nextCopyName (device-duplicate)', () => {
  it('counts a trailing number up', () => {
    expect(nextCopyName('IEM 1', ['IEM 1'])).toBe('IEM 2')
  })
  it('skips numbers already used', () => {
    expect(nextCopyName('IEM 1', ['IEM 1', 'IEM 2', 'IEM 3'])).toBe('IEM 4')
  })
  it('fills 2 through 11 when one device is duplicated ten times', () => {
    const names = ['IEM 1']
    for (let i = 0; i < 10; i++) names.push(nextCopyName('IEM 1', names))
    expect(names).toEqual(Array.from({ length: 11 }, (_, i) => `IEM ${i + 1}`))
  })
  it('adds " 2" to a name without a number, then " 3"', () => {
    expect(nextCopyName('Body pack', ['Body pack'])).toBe('Body pack 2')
    expect(nextCopyName('Body pack', ['Body pack', 'Body pack 2'])).toBe('Body pack 3')
  })
  it('keeps zero padding and the absence of a space', () => {
    expect(nextCopyName('Pack 01', ['Pack 01'])).toBe('Pack 02')
    expect(nextCopyName('IEM1', ['IEM1'])).toBe('IEM2')
  })
  it('counts a long serial number exactly', () => {
    expect(nextCopyName('SN 123456789012345678901', [])).toBe('SN 123456789012345678902')
  })
})

describe('parseMultiPairs', () => {
  it('reads N/M as channels and returns', () => {
    expect(parseMultiPairs('Peavey 24/8 30m vinda. Multidon.')).toEqual({ channels: 24, returns: 8 })
  })
  it('leaves returns unstated for a bare channel count', () => {
    expect(parseMultiPairs('12 ch')).toEqual({ channels: 12 })
  })
  it('is null without a count', () => {
    expect(parseMultiPairs('10m')).toBeNull()
  })
})
