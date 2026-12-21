/**
 * A stage multi line is passive copper, so it carries whatever its cables
 * carry (stage-multi-stereo-lines): a one-connector stereo jack's stereo cable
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
 * The width of line `port` on stage multi `id`, read from the rows on either
 * end of it: a stereo cable makes it stereo, and so does a Y whose stereo end
 * is the line (the Y leaves from it). Any other row is mono, including a Y leg
 * that lands on the line.
 */
export function multiLineWidth(cables: LineCable[], id: number, port: number): LineWidth {
  let width: LineWidth = 'unset'
  for (const c of cables) {
    const from = c.from_kind === 'stage_multi' && c.from_id === id && c.from_port === port
    const to = c.to_kind === 'stage_multi' && c.to_id === id && c.to_port === port
    if (!from && !to) continue
    if (c.shape === 'stereo' || (c.shape === 'y' && from)) return 'stereo'
    width = 'mono'
  }
  return width
}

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
