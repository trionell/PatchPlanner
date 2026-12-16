/**
 * Cable lines from measured port centres (device-jacks D7). Pure, so the
 * shapes are tested from points rather than from a DOM:
 *
 * - a lone cable is one curve;
 * - a stereo group whose two legs share both dots — stereo jack to stereo jack
 *   — is one curve, since both rows are one physical cable;
 * - a stereo group from a desk's two dots into one jack is two curves that join;
 * - a Y from a stereo jack is one curve from that jack to a fork, then one leg
 *   to each mono jack, tagged L and R; a Y with R not landed ends that leg in
 *   an open ring tagged `R not landed`;
 * - a Y from a pair — a desk's stereo output or a stereo input channel, two
 *   dots — has no single end to fork from, so each leg runs from its own dot.
 */

export interface Point {
  x: number
  y: number
}

export interface CableEnds<Style> {
  id: number
  pairId?: number
  shape?: 'stereo' | 'y'
  /** A Y's stereo end: `b` for a stereo input channel, `a` (the default) otherwise. */
  stereoEnd?: 'a' | 'b'
  /** The out end and the in end. */
  a: Point
  b: Point
  style: Style
}

export interface DrawnLine<Style> {
  key: string
  d: string
  style: Style
}
export interface DrawnTag {
  key: string
  x: number
  y: number
  text: string
  anchor: 'start' | 'end'
}
export interface DrawnRing<Style> {
  key: string
  x: number
  y: number
  style: Style
}

/** A cable's S-curve. `reach` is the least horizontal pull at each end; a Y's short legs take none. */
export function curve(a: Point, b: Point, reach = 60): string {
  const dx = Math.max(reach, Math.abs(b.x - a.x) / 2)
  return `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`
}

const same = (p: Point, q: Point) => Math.abs(p.x - q.x) < 0.5 && Math.abs(p.y - q.y) < 0.5

export function drawCables<Style>(cables: CableEnds<Style>[]): { lines: DrawnLine<Style>[]; tags: DrawnTag[]; rings: DrawnRing<Style>[] } {
  const lines: DrawnLine<Style>[] = []
  const tags: DrawnTag[] = []
  const rings: DrawnRing<Style>[] = []
  const groups = new Map<string, CableEnds<Style>[]>()
  for (const cable of cables) {
    const key = cable.pairId != null && cable.shape ? `g${cable.pairId}` : `c${cable.id}`
    groups.set(key, [...(groups.get(key) ?? []), cable])
  }
  for (const [key, legs] of groups) {
    const style = legs[0].style
    if (legs[0].shape === 'y') {
      drawY(key, legs, style, lines, tags, rings)
      continue
    }
    if (legs.length === 2 && same(legs[0].a, legs[1].a) && same(legs[0].b, legs[1].b)) {
      lines.push({ key, d: curve(legs[0].a, legs[0].b), style })
      continue
    }
    legs.forEach((leg) => lines.push({ key: `${key}:${leg.id}`, d: curve(leg.a, leg.b), style }))
  }
  return { lines, tags, rings }
}

function drawY<Style>(key: string, legs: CableEnds<Style>[], style: Style, lines: DrawnLine<Style>[], tags: DrawnTag[], rings: DrawnRing<Style>[]) {
  // The canvas says which end is stereo: two legs sharing an end is not enough,
  // since a pair's L and R are two dots.
  const stereoIsIn = legs[0].stereoEnd === 'b'
  const hub = stereoIsIn ? legs[0].b : legs[0].a
  const tips = legs.map((leg) => (stereoIsIn ? leg.a : leg.b))
  const half = legs.length === 1
  // Rightward from an out end, leftward from an in end.
  const dir = stereoIsIn ? -1 : 1
  const hubs = legs.map((leg) => (stereoIsIn ? leg.b : leg.a))
  if (legs.length === 2 && !same(hubs[0], hubs[1])) {
    // A pair: L and R already leave from dots of their own, so no fork.
    tips.forEach((tip, i) => {
      lines.push({ key: `${key}:${i}`, d: dir > 0 ? curve(hubs[i], tip) : curve(tip, hubs[i]), style })
      tags.push({ key: `${key}:t${i}`, x: tip.x - 10 * dir, y: tip.y - 5, text: i === 0 ? 'L' : 'R', anchor: dir > 0 ? 'end' : 'start' })
    })
    return
  }
  const nearest = dir > 0 ? Math.min(...tips.map((t) => t.x)) : Math.max(...tips.map((t) => t.x))
  const forkX = dir > 0 ? Math.max(hub.x + 24, nearest - 56) : Math.min(hub.x - 24, nearest + 56)
  const forkY = half ? tips[0].y + 10 : (tips[0].y + tips[1].y) / 2
  const fork = { x: forkX, y: forkY }
  const join = (p: Point, q: Point, reach?: number) => (dir > 0 ? curve(p, q, reach) : curve(q, p, reach))
  lines.push({ key: `${key}:trunk`, d: join(hub, fork), style })
  tips.forEach((tip, i) => {
    lines.push({ key: `${key}:${i}`, d: join(fork, tip, 0), style })
    tags.push({ key: `${key}:t${i}`, x: tip.x - 10 * dir, y: tip.y - 5, text: i === 0 ? 'L' : 'R', anchor: dir > 0 ? 'end' : 'start' })
  })
  if (half) {
    // Down and back from the fork, so the open end stays clear of the node its L
    // leg lands on: lines are drawn under the nodes.
    const stub = { x: fork.x - 6 * dir, y: fork.y + 22 }
    lines.push({ key: `${key}:stub`, d: `M ${fork.x} ${fork.y} L ${stub.x} ${stub.y}`, style })
    rings.push({ key: `${key}:ring`, x: stub.x, y: stub.y + 3.5, style })
    tags.push({ key: `${key}:open`, x: stub.x - 8 * dir, y: stub.y + 7, text: 'R not landed', anchor: dir > 0 ? 'end' : 'start' })
  }
}
