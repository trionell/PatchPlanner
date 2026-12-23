/**
 * The arithmetic behind the start page's examples. Everything here is made up —
 * a six-line patch, a short order — but the numbers are worked out rather than
 * typed, so a drawing cannot disagree with the text beside it.
 */

// --- The patch ---------------------------------------------------------------

export interface DemoSource {
  name: string
  mic: string
  color: string
}

export const SOURCES: DemoSource[] = [
  { name: 'Kick', mic: 'Beta 91A', color: '#ef4444' },
  { name: 'Snare', mic: 'SM57', color: '#ef4444' },
  { name: 'Bass', mic: 'DI box', color: '#3b82f6' },
  { name: 'Guitar', mic: 'e609', color: '#22c55e' },
  { name: 'Keys', mic: 'DI box', color: '#a855f7' },
  { name: 'Vocal', mic: 'Beta 58A', color: '#f59e0b' },
]

export const INPUT_COUNT = 8

/** The stagebox input each source is plugged into, counted from 0; null is unplugged. */
export type DemoPatch = readonly (number | null)[]

/** Everything is patched but the vocal: the gap is what there is to do. */
export const OPENING_PATCH: DemoPatch = [0, 1, 2, 3, 4, null]

/** An input holds one source, so plugging into a taken one unplugs what was there. */
export function plug(patch: DemoPatch, source: number, input: number | null): DemoPatch {
  return patch.map((current, i) => {
    if (i === source) return input
    return input != null && current === input ? null : current
  })
}

export interface OrderLine {
  item: string
  quantity: number
}

export function patchOrder(patch: DemoPatch): OrderLine[] {
  const mics = new Map<string, number>()
  for (const { mic } of SOURCES) mics.set(mic, (mics.get(mic) ?? 0) + 1)
  return [
    { item: 'XLR cable, 10 m', quantity: patch.filter((input) => input != null).length },
    ...[...mics].map(([item, quantity]) => ({ item, quantity })),
    { item: 'Stagebox, 8 in', quantity: 1 },
  ]
}

export function patchStatus(patch: DemoPatch, armed: number | null): string {
  if (armed != null) return `Now pick an input for ${SOURCES[armed].name}`
  const gaps = SOURCES.filter((_, i) => patch[i] == null)
  if (gaps.length === 0) return 'Every source reaches the desk'
  if (gaps.length === 1) return `${gaps[0].name} has no input. Plug it in.`
  return `${gaps.length} sources have no input`
}

// --- The rig -----------------------------------------------------------------

export interface DemoFixture {
  id: number
  kind: 'wash' | 'spot'
  address: number
  channels: number
}

/** Six washes and six spots, alternating along the truss, addressed end to end. */
export const RIG: DemoFixture[] = (() => {
  const rig: DemoFixture[] = []
  let address = 1
  for (let i = 0; i < 12; i++) {
    const kind = i % 2 ? 'spot' : 'wash'
    const channels = kind === 'spot' ? 24 : 14
    rig.push({ id: (kind === 'spot' ? 201 : 101) + Math.floor(i / 2), kind, address, channels })
    address += channels
  }
  return rig
})()

// --- The order ---------------------------------------------------------------

/** What a number of days costs, in day prices: the step-down card a supplier uses. */
export const DAY_FACTORS = [1, 1.5, 1.8, 2, 2.2, 2.4, 2.5]

export interface RentalLine {
  item: string
  quantity: number
  dayPrice: number
  /** What the supplier has, given only where the order asks for more. */
  stock?: number
}

export const RENTAL: RentalLine[] = [
  { item: 'XLR cable, 10 m', quantity: 24, dayPrice: 12 },
  { item: 'Vocal mic, Beta 58A', quantity: 6, dayPrice: 60, stock: 4 },
  { item: 'DI box', quantity: 4, dayPrice: 45 },
  { item: 'Stagebox, 32 in', quantity: 1, dayPrice: 650 },
  { item: 'LED wash', quantity: 6, dayPrice: 180 },
  { item: 'Spot, moving head', quantity: 6, dayPrice: 390 },
]

/** Whole crowns, so the total is the sum of the lines as they are shown. */
export function lineSum(line: RentalLine, days: number): number {
  return Math.round(line.quantity * line.dayPrice * DAY_FACTORS[days - 1])
}

export const orderTotal = (days: number) =>
  RENTAL.reduce((total, line) => total + lineSum(line, days), 0)

/** 8816 → "8 816", with a space that does not break. */
export const formatSum = (value: number) =>
  String(value).replace(/\B(?=(\d{3})+$)/g, '\u00a0')

// --- The line drawings ---------------------------------------------------------

export type LineArtKind = 'cables' | 'sound' | 'rays' | 'coil' | 'eq'

const times = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i))

/** A curve through `steps + 1` points, `at` running from 0 to 1. */
function trace(steps: number, at: (t: number) => [number, number]): string {
  return `M${times(steps + 1, (i) => at(i / steps).map((v) => v.toFixed(1)).join(' ')).join('L')}`
}

/** Paths in an 800 × 600 box, one family of thin lines per section's subject. */
export const LINE_ART: Record<LineArtKind, string[]> = {
  cables: times(17, (i) => {
    const k = (i - 8) / 8
    return trace(60, (t) => [
      -20 + 840 * t,
      300 +
        Math.sin(t * 5.2 + 0.4 + k * 0.35) * (95 + k * 30) +
        k * (110 + 170 * Math.pow(Math.abs(t - 0.46) * 1.5, 1.6)),
    ])
  }),
  sound: times(17, (i) => {
    const r = 60 + i * 46
    return trace(60, (t) => {
      const a = Math.PI * (0.3 + 1.4 * t)
      return [800 + r * Math.cos(a), 330 - r * Math.sin(a) * 0.92]
    })
  }),
  rays: times(23, (i) => {
    const a = (i - 11) * 0.088
    return trace(1, (t) => [250 + (30 + 900 * t) * Math.sin(a), -60 + (30 + 900 * t) * Math.cos(a)])
  }),
  coil: times(15, (i) => {
    const q = i / 14
    return trace(72, (t) => {
      const a = t * Math.PI * 2 + i * 0.5
      return [
        500 + Math.cos(a) * (120 + q * 190) + Math.sin(i * 2.1) * 9,
        300 + Math.sin(a) * (96 + q * 165) + Math.cos(i * 1.7) * 9,
      ]
    })
  }),
  eq: times(15, (i) => {
    const centre = 0.1 + i * 0.058
    const gain = (i % 2 ? -1 : 1) * (60 + ((i * 37) % 70))
    const width = 0.05 + ((i * 13) % 9) / 90
    return trace(90, (t) => [
      -10 + 820 * t,
      300 + (i - 7) * 13 - gain * Math.exp(-(((t - centre) / width) ** 2)),
    ])
  }),
}
