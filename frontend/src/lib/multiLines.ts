/**
 * A stage multi line is passive copper, so it carries whatever is cabled
 * into it (stage-multi-stereo-lines): a one-connector stereo jack's stereo cable
 * lands both its rows on the one line, and the line's far end sends a stereo
 * cable or a Y on from that one port. The backend's domain.MultiLineWidth is
 * the same rule.
 */

export type LineWidth = 'unset' | 'mono' | 'stereo'

interface LineCable {
  id: number
  pair_id?: number | null
  shape?: 'stereo' | 'y' | null
  from_kind: string
  from_id: number
  from_port: number
  to_kind: string
  to_id: number
  to_port: number
}

/**
 * The width of line `port` on stage multi `id`. The signal's source decides
 * it: the cable into the line, never the one out of it. A stereo cable in
 * makes it stereo; any other row in is mono, including a Y leg that lands on
 * the line. With nothing cabled in it is unset, and the line sends on as mono
 * until it is fed.
 */
export function multiLineWidth(cables: LineCable[], id: number, port: number): LineWidth {
  let width: LineWidth = 'unset'
  for (const c of cables) {
    if (c.to_kind !== 'stage_multi' || c.to_id !== id || c.to_port !== port) continue
    if (c.shape === 'stereo') return 'stereo'
    width = 'mono'
  }
  return width
}

/** Why an unfed line cannot send on a stereo cable or a Y. */
export const unfedLine = (label: string) => `Nothing is cabled into ${label} yet. A line takes its width from the source that feeds it: cable the source into ${label} first.`

/** A row's side: L for a group's first row, R for its second, undefined for a plain cable. */
export function legRole(cable: { id: number; pair_id?: number | null }): 'L' | 'R' | undefined {
  if (cable.pair_id == null) return undefined
  return cable.pair_id === cable.id ? 'L' : 'R'
}

/**
 * The rows on one port that carry the side a walk arrived on. Only a stage
 * multi line carrying a stereo cable holds both sides of one group on a port.
 * Arriving on a side, a row of the other side is never taken, even when the
 * side's own row is missing (a Y leaving the line with R not landed): that
 * side ends there. Plain rows always stay.
 */
export function sameSide<C extends { id: number; pair_id?: number | null }>(rows: C[], role: 'L' | 'R' | undefined): C[] {
  if (!role) return rows
  return rows.filter((row) => {
    const side = legRole(row)
    return side === undefined || side === role
  })
}
