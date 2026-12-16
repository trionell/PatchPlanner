import { useCallback, useState } from 'react'
import { fedBy, jackRowOffsets } from '../../../lib/jacks'
import type { PortGroup } from '../../../lib/hiddenPorts'
import type { ConnectorProfile } from '../../../types'
import { jackEntries } from './jackEntries'
import type { GraphPort } from './PortDot'
import { PortRow, type PortWiring } from './PortRow'

/** One row pitch: an 18 px row and its 4 px gap (tokens §3). */
const PITCH = 22
const ROW = 18
// A device body's width before it has been laid out (server render, first paint).
const BODY_WIDTH = 200

interface Placed {
  port: GraphPort
  mate?: GraphPort
  row: number
  gap: boolean
  tag?: 'L' | 'R'
}

/**
 * A device's body drawn as its jacks (device-jacks D7, design "a device draws
 * its inside"): inputs on the left, outputs then links on the right, one row per
 * jack, and faint dashes from each input to everything it feeds.
 *
 * With a stereo jack, the side with fewer rows follows its routing — each row
 * level with the centre of the rows it is routed to — and the longer side keeps
 * the rack, so the node is no taller (`jackRowOffsets`). An all-mono device stays
 * racked on both sides. Once a jack is hidden the rows rack again, in order: a
 * routed layout with holes in it would put rows level with nothing.
 */
export function DeviceJacks({
  profile,
  inputs,
  outputs,
  links,
  groups,
  wiring,
}: {
  profile: ConnectorProfile
  inputs: GraphPort[]
  outputs: GraphPort[]
  links: GraphPort[]
  /** The hiding groups for in, out and link, in that order. */
  groups: PortGroup[]
  wiring: PortWiring
}) {
  const [inGroup, outGroup, linkGroup] = groups
  const visible = (group: PortGroup | undefined) => (entry: { port: GraphPort; mate?: GraphPort }) =>
    !group || ![entry.port, entry.mate].filter((p): p is GraphPort => !!p).every((p) => group.hidden.has(p.port))
  const ins = jackEntries(inputs).filter(visible(inGroup))
  const outs = jackEntries(outputs).filter(visible(outGroup))
  const lnks = jackEntries(links).filter(visible(linkGroup))
  const anyHidden = [inGroup, outGroup, linkGroup].some((group) => group && group.hidden.size > 0)

  const jackIndex = (entry: { port: GraphPort }, fallback: number) => entry.port.jack?.index ?? fallback
  const offsets = anyHidden ? null : jackRowOffsets(profile)
  const place = (entries: { port: GraphPort; mate?: GraphPort }[], side: 'in' | 'out' | 'link', start: number): Placed[] =>
    entries.map((entry, i) => {
      const index = jackIndex(entry, entry.port.port)
      const before = i > 0 ? jackIndex(entries[i - 1], entries[i - 1].port.port) : -1
      return {
        ...entry,
        row: offsets ? offsets[side][index] ?? start + i : start + i,
        // Hidden jacks are missing above this one.
        gap: index - before > 1 && i > 0,
      }
    })
  const left = place(ins, 'in', 0)
  const right = [...place(outs, 'out', 0), ...place(lnks, 'link', outs.length)]

  // L/R tags: where a mono port pairs into a stereo jack or a stereo jack splits
  // onto mono ports, the mono end says which side it carries.
  const stereoSides = (ports: GraphPort[]) => new Map(ports.filter((p) => p.jack?.width === 'stereo').map((p) => [p.port, p.jack!.role]))
  const outStereo = stereoSides(outputs)
  const linkStereo = stereoSides(links)
  const inStereo = stereoSides(inputs)
  for (const entry of left) {
    if (entry.mate) continue
    const route = fedBy(profile, entry.port.port).find((r) => (r.to === 'out' ? outStereo : linkStereo).has(r.port))
    if (route) entry.tag = (route.to === 'out' ? outStereo : linkStereo).get(route.port)
  }
  for (const entry of right) {
    if (entry.mate) continue
    const to = entry.port.kind === 'device_link' ? 'link' : 'out'
    const from = profile.routes.find((r) => r.to === to && r.port === entry.port.port)?.from
    if (from !== undefined && inStereo.has(from)) entry.tag = inStereo.get(from)
  }

  const [width, setWidth] = useState(BODY_WIDTH)
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (node && node.offsetWidth > 0) setWidth(node.offsetWidth)
  }, [])

  const rowOf = (placed: Placed[], port: number) => placed.find((entry) => entry.port.port === port || entry.mate?.port === port)?.row
  const dashes = new Map<string, { y1: number; y2: number }>()
  for (const route of profile.routes) {
    const y1 = rowOf(left, route.from)
    const side = right.filter((entry) => (route.to === 'link') === (entry.port.kind === 'device_link'))
    const y2 = rowOf(side, route.port)
    if (y1 === undefined || y2 === undefined) continue
    dashes.set(`${y1}:${y2}`, { y1: y1 * PITCH + ROW / 2, y2: y2 * PITCH + ROW / 2 })
  }

  const rows = Math.max(0, ...left.map((entry) => entry.row + 1), ...right.map((entry) => entry.row + 1))
  const height = rows > 0 ? rows * PITCH - (PITCH - ROW) : 0

  // The dashes run between the two columns' names, at 34 % and 66 % of the
  // body; a path needs pixels, so the body measures itself once it is laid out.
  const x1 = width * 0.34
  const x2 = width * 0.66
  const bend = (x2 - x1) / 2

  return (
    <div ref={measure} className="relative" style={{ height }}>
      {/* Behind the rows: 1 px zinc-500 at 75 %, dashed 3 3, curved as a cable is. */}
      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        {[...dashes.entries()].map(([key, { y1, y2 }]) => (
          <path
            key={key}
            d={`M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`}
            fill="none"
            stroke="#71717a"
            strokeOpacity={0.75}
            strokeWidth={1}
            strokeDasharray="3 3"
          />
        ))}
      </svg>
      {left.map((entry) => (
        <div key={`in:${entry.port.port}`} className="absolute left-0 w-1/2" style={{ top: entry.row * PITCH }}>
          <PortRow port={entry.port} mate={entry.mate} label={entry.mate ? entry.port.jack?.label : entry.port.label} tag={entry.tag} gap={entry.gap} wiring={wiring} align="left" />
        </div>
      ))}
      {right.map((entry) => (
        <div key={`${entry.port.kind}:${entry.port.port}`} className="absolute right-0 w-1/2" style={{ top: entry.row * PITCH }}>
          <PortRow port={entry.port} mate={entry.mate} label={entry.mate ? entry.port.jack?.label : entry.port.label} tag={entry.tag} gap={entry.gap} wiring={wiring} align="right" />
        </div>
      ))}
    </div>
  )
}
