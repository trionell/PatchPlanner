import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Parses a select/input value into a number, or undefined for empty/invalid. */
export function toOptionalNumber(value: string): number | undefined {
  if (!value) return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

/** Formats a DMX address range, e.g. start 1 + 16 channels → "1–16". */
export function formatDMXRange(start?: number, count?: number): string {
  if (!start) return '—'
  const safeCount = count && count > 0 ? count : 1
  const end = start + safeCount - 1
  return safeCount > 1 ? `${start}–${end}` : `${start}`
}

/** Parses "12/6" or "16/8" style in/out counts from an inventory item description. */
export function parseInOut(description: string): { inputs: number; outputs: number } | null {
  const match = description.match(/(\d+)\s*\/\s*(\d+)/)
  if (match) return { inputs: parseInt(match[1]), outputs: parseInt(match[2]) }
  return null
}

/** Parses a channel count from an item description: "N/M" (larger wins) or "N ch"/"N kanal". */
export function parseChannels(description: string): number | null {
  const inOut = parseInOut(description)
  if (inOut) return Math.max(inOut.inputs, inOut.outputs) || inOut.inputs
  const chMatch = description.match(/(\d+)\s*(?:ch|kanal)/i)
  if (chMatch) return parseInt(chMatch[1])
  return null
}

/**
 * A stage multi's pairs from its catalog text, name and description together
 * (catalogs write "EWI 16/4 30m" in the name): "24/8" is 24 channels
 * and 8 returns; a bare channel count leaves returns unstated, so the form
 * keeps whatever it had.
 */
export function parseMultiPairs(description: string): { channels: number; returns?: number } | null {
  const inOut = parseInOut(description)
  if (inOut) return { channels: inOut.inputs, returns: inOut.outputs }
  const channels = parseChannels(description)
  return channels === null ? null : { channels }
}

/**
 * Display label for a catalog item: name plus the distinguishing
 * description ("Mikrofonkabel — 4m") — many items share a bare name.
 */
export function itemLabel(item: { name: string; description?: string }): string {
  return item.description ? `${item.name} — ${item.description}` : item.name
}

/** Legacy pre-catalog cable display: vocabulary label plus typed length. */
export function legacyCableText(cableType: string, lengthM: number | undefined, labelFor: (value: string) => string): string {
  const base = labelFor(cableType)
  return lengthM && lengthM > 0 ? `${base} ${lengthM} m` : base
}

/**
 * Inline style tinting a badge with a channel-strip color; undefined for
 * uncolored so the element keeps its default look. Dark text keeps every
 * palette color readable.
 */
export function busTint(color?: string): { backgroundColor: string; color: string } | undefined {
  return color ? { backgroundColor: color, color: '#18181b' } : undefined
}

/** A whole count of 0 or more, or null for anything else — never a silent 0 (D8). */
export function parseCount(text: string): number | null {
  if (text.trim() === '') return null
  const value = Number(text)
  return Number.isInteger(value) && value >= 0 ? value : null
}

/**
 * The name a duplicate takes: "IEM 1" → "IEM 2", "Body pack" → "Body pack 2",
 * skipping any name in `taken`. Counting from the original's own number means
 * duplicating one device ten times fills 2…11 in order (device-duplicate).
 */
export function nextCopyName(name: string, taken: string[]): string {
  const used = new Set(taken)
  const match = /^(.*?)(\d+)$/.exec(name)
  const prefix = match ? match[1] : `${name} `
  const width = match ? match[2].length : 1
  // BigInt, because a serial-number name runs past 2^53 and Number would round it.
  let n = match ? BigInt(match[2]) + 1n : 2n
  while (used.has(`${prefix}${String(n).padStart(width, '0')}`)) n++
  return `${prefix}${String(n).padStart(width, '0')}`
}
