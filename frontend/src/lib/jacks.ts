import type { ConnectorProfile, JackRoute, JackRun } from '../types'

/**
 * Connector profiles (device-jacks). A port is one signal; a jack is one
 * physical connector holding one port (mono) or two (stereo, L then R). A side
 * of a box is a list of runs, and the box's port counts follow from them.
 * backend/internal/domain/jacks.go is the same model in Go; both test suites
 * read lib/jackProfiles.fixture.json so they cannot drift.
 */

export type JackSide = 'in' | 'out' | 'link'

export interface Jack {
  side: JackSide
  /** Jack index within the side, from 0. */
  index: number
  name: string
  /** 0 when the name is used by this jack alone. */
  number: number
  connector: string
  width: 'mono' | 'stereo'
  /** Port indices within the side: one, or L then R. */
  ports: number[]
}

function runsOf(profile: ConnectorProfile, side: JackSide): JackRun[] {
  if (side === 'in') return profile.inputs
  if (side === 'out') return profile.outputs
  return profile.links
}

/** A side's jacks in order. Runs sharing a name continue one numbering; a name used by one jack carries no number. */
export function jacksOf(profile: ConnectorProfile, side: JackSide): Jack[] {
  const runs = runsOf(profile, side)
  const totals = new Map<string, number>()
  for (const run of runs) totals.set(run.name, (totals.get(run.name) ?? 0) + run.count)
  const seen = new Map<string, number>()
  const jacks: Jack[] = []
  let port = 0
  for (const run of runs) {
    for (let i = 0; i < run.count; i++) {
      const n = (seen.get(run.name) ?? 0) + 1
      seen.set(run.name, n)
      const ports = run.width === 'stereo' ? [port, port + 1] : [port]
      port += ports.length
      jacks.push({ side, index: jacks.length, name: run.name, number: totals.get(run.name) === 1 ? 0 : n, connector: run.connector, width: run.width, ports })
    }
  }
  return jacks
}

/** The jack as printed: "Out 3", "In", "HP 1". */
export function jackLabel(jack: Jack): string {
  return jack.number === 0 ? jack.name : `${jack.name} ${jack.number}`
}

/** One port of a jack: "Out 1 L" on a stereo jack, the jack's label on a mono one. */
export function portLabel(jack: Jack, port: number): string {
  if (jack.width !== 'stereo') return jackLabel(jack)
  return `${jackLabel(jack)} ${port === jack.ports[1] ? 'R' : 'L'}`
}

export function portCount(profile: ConnectorProfile, side: JackSide): number {
  return runsOf(profile, side).reduce((n, run) => n + (run.width === 'stereo' ? 2 : 1) * run.count, 0)
}

export function jackForPort(profile: ConnectorProfile, side: JackSide, port: number): Jack | undefined {
  return jacksOf(profile, side).find((jack) => jack.ports.includes(port))
}

export function isStereoPort(profile: ConnectorProfile | undefined, side: JackSide, port: number): boolean {
  return profile ? jackForPort(profile, side, port)?.width === 'stereo' : false
}

/** The input port feeding an output or link port, if any. */
export function feeder(profile: ConnectorProfile, to: 'out' | 'link', port: number): number | undefined {
  return profile.routes.find((r) => r.to === to && r.port === port)?.from
}

/** The output and link ports one input port feeds, outputs first, each in port order. */
export function fedBy(profile: ConnectorProfile, input: number): JackRoute[] {
  return profile.routes
    .filter((r) => r.from === input)
    .sort((a, b) => (a.to === b.to ? a.port - b.port : a.to === 'out' ? -1 : 1))
}

export type RoutingPreset = 'channel' | 'thru-link' | 'one-to-all'

export const ROUTING_PRESETS: { id: RoutingPreset; label: string }[] = [
  { id: 'channel', label: 'Channel per channel' },
  { id: 'thru-link', label: 'Thru + link' },
  { id: 'one-to-all', label: 'One in to every out' },
]

/**
 * The routes a preset gives a profile. Pairing mono inputs into stereo
 * outputs, splitting a stereo input onto mono outputs and channel per channel
 * are one map, port N to port N, which is why there is one preset for them.
 */
export function presetRoutes(profile: ConnectorProfile, preset: RoutingPreset): JackRoute[] {
  const ins = portCount(profile, 'in')
  const outs = portCount(profile, 'out')
  const links = portCount(profile, 'link')
  if (ins === 0) return []
  const routes: JackRoute[] = []
  if (preset === 'one-to-all') {
    for (let p = 0; p < outs; p++) routes.push({ to: 'out', port: p, from: 0 })
    for (let p = 0; p < links; p++) routes.push({ to: 'link', port: p, from: 0 })
    return routes
  }
  for (let p = 0; p < Math.min(ins, outs); p++) routes.push({ to: 'out', port: p, from: p })
  if (preset === 'thru-link') {
    for (let p = 0; p < Math.min(ins, links); p++) routes.push({ to: 'link', port: p, from: p })
  }
  return routes
}

function routeKey(r: JackRoute): string {
  return `${r.to}:${r.port}<-${r.from}`
}

function sameRoutes(a: JackRoute[], b: JackRoute[]): boolean {
  const left = a.map(routeKey).sort()
  const right = b.map(routeKey).sort()
  return left.length === right.length && left.every((key, i) => key === right[i])
}

/** Which preset a profile's routing is, or 'custom'. */
export function recognizePreset(profile: ConnectorProfile): RoutingPreset | 'custom' {
  for (const { id } of ROUTING_PRESETS) {
    if (sameRoutes(profile.routes, presetRoutes(profile, id))) return id
  }
  return 'custom'
}

/** Sets one square of the matrix: `from` feeds (to, port), replacing any other feeder; from null clears it. */
export function setRoute(profile: ConnectorProfile, to: 'out' | 'link', port: number, from: number | null): JackRoute[] {
  const rest = profile.routes.filter((r) => !(r.to === to && r.port === port))
  return from === null ? rest : [...rest, { to, port, from }]
}

/**
 * The profile a box stored before profiles reads as: one mono run per side
 * named In, Out or Link, and the routing the signal walks used to guess.
 * Mirrors domain.SynthesizeProfile; the server returns this already, so the
 * client only needs it for a box it has not saved yet.
 */
export function synthesizeProfile(
  kind: 'device' | 'stagebox',
  counts: { in: number; inConn?: string; out: number; outConn?: string; link?: number; linkConn?: string },
): ConnectorProfile {
  const run = (count: number, connector: string | undefined, name: string): JackRun[] =>
    count > 0 ? [{ count, connector: connector || 'xlr', width: 'mono', name }] : []
  const profile: ConnectorProfile = { kind, inputs: run(counts.in, counts.inConn, 'In'), outputs: run(counts.out, counts.outConn, 'Out'), links: [], routes: [] }
  if (kind === 'stagebox') return profile
  const links = counts.link ?? 0
  profile.links = run(links, counts.linkConn, 'Link')
  if (counts.in === 0) return profile
  for (let o = 0; o < counts.out; o++) profile.routes.push({ to: 'out', port: o, from: counts.in === counts.out ? o : 0 })
  for (let l = 0; l < links; l++) profile.routes.push({ to: 'link', port: l, from: l < counts.in ? l : 0 })
  return profile
}

/** The side counts and first connectors a profile implies, for the legacy count fields. */
export function profileCounts(profile: ConnectorProfile) {
  const first = (runs: JackRun[]) => runs[0]?.connector ?? ''
  return {
    input_port_count: portCount(profile, 'in'),
    input_connector_type: first(profile.inputs),
    output_port_count: portCount(profile, 'out'),
    output_connector_type: first(profile.outputs),
    link_port_count: portCount(profile, 'link'),
    link_connector_type: first(profile.links),
  }
}

/** A profile as compared: sides and routes in one order, so two equal profiles serialise equally. */
export function canonicalProfile(profile: ConnectorProfile): string {
  const routes = [...profile.routes].sort((a, b) => routeKey(a).localeCompare(routeKey(b)))
  return JSON.stringify({ kind: profile.kind, inputs: profile.inputs, outputs: profile.outputs, links: profile.links, routes })
}

/**
 * What a placed copy changed against its item, as the form lists it: each jack
 * whose connector, width or name differs, a side whose jack count differs, and
 * the routing. Empty when they match — "differs" is derived, never stored.
 */
export function profileDifferences(placed: ConnectorProfile, item: ConnectorProfile): string[] {
  const out: string[] = []
  const sideNames: Record<JackSide, string> = { in: 'Inputs', out: 'Outputs', link: 'Links' }
  for (const side of ['in', 'out', 'link'] as JackSide[]) {
    const a = jacksOf(placed, side)
    const b = jacksOf(item, side)
    if (a.length !== b.length) {
      out.push(`${sideNames[side]}: ${a.length} jacks here, ${b.length} in the catalog`)
      continue
    }
    a.forEach((jack, i) => {
      const other = b[i]
      if (jack.connector !== other.connector || jack.width !== other.width || jack.name !== other.name) out.push(jackLabel(jack))
    })
  }
  if (!sameRoutes(placed.routes, item.routes)) out.push('Routing')
  return out
}

function sideSummary(runs: JackRun[]): string {
  const mono = runs.filter((r) => r.width === 'mono').reduce((n, r) => n + r.count, 0)
  const stereo = runs.filter((r) => r.width === 'stereo').reduce((n, r) => n + r.count, 0)
  if (stereo === 0) return String(mono)
  if (mono === 0) return `${stereo} st`
  return `${mono} + ${stereo} st`
}

/** The catalog sheet's Jacks column: "16 → 8 st" for a device, "8 / 4 + 2 st" for a stagebox, "Y" for a Y cable. */
export function profileSummary(profile: ConnectorProfile | undefined): string {
  if (!profile) return ''
  if (profile.kind === 'ycable') return 'Y cable'
  if (profile.kind === 'stagebox') return `${sideSummary(profile.inputs)} / ${sideSummary(profile.outputs)}`
  const links = profile.links.length > 0 ? ` · ${sideSummary(profile.links)} link` : ''
  return `${sideSummary(profile.inputs)} → ${sideSummary(profile.outputs)}${links}`
}

/**
 * Where each jack row of a device sits, in rows from the top of its port
 * column. A device with only mono jacks keeps both sides racked. With a stereo
 * jack, the side with fewer rows follows its routing: each row sits level with
 * the centre of the rows it is routed to, at least one row below the one above
 * it, in jack order. The longer side keeps the rack, so the node is no taller.
 */
export function jackRowOffsets(profile: ConnectorProfile): { in: number[]; out: number[]; link: number[] } {
  const ins = jacksOf(profile, 'in')
  const outs = jacksOf(profile, 'out')
  const links = jacksOf(profile, 'link')
  const rack = (n: number, start = 0) => Array.from({ length: n }, (_, i) => start + i)
  const racked = { in: rack(ins.length), out: rack(outs.length), link: rack(links.length, outs.length) }
  const anyStereo = [...ins, ...outs, ...links].some((j) => j.width === 'stereo')
  if (!anyStereo || profile.kind !== 'device') return racked

  const inJackOfPort = (port: number) => ins.findIndex((j) => j.ports.includes(port))
  const outRows = outs.length + links.length
  if (outRows < ins.length) {
    // The outputs follow their inputs.
    const place = (jacks: Jack[], to: 'out' | 'link') =>
      jacks.map((jack) => {
        const rows = jack.ports.map((p) => feeder(profile, to, p)).filter((f): f is number => f !== undefined).map(inJackOfPort).filter((r) => r >= 0)
        return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : Number.NaN
      })
    const wanted = [...place(outs, 'out'), ...place(links, 'link')]
    const rows = settleRows(wanted)
    return { in: racked.in, out: rows.slice(0, outs.length), link: rows.slice(outs.length) }
  }
  if (ins.length < outRows) {
    // The inputs follow what they feed.
    const outRowOf = (to: 'out' | 'link', port: number) => {
      const list = to === 'out' ? outs : links
      const i = list.findIndex((j) => j.ports.includes(port))
      return i < 0 ? -1 : to === 'out' ? i : outs.length + i
    }
    const wanted = ins.map((jack) => {
      const rows = jack.ports.flatMap((p) => fedBy(profile, p).map((r) => outRowOf(r.to, r.port))).filter((r) => r >= 0)
      return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : Number.NaN
    })
    return { in: settleRows(wanted), out: racked.out, link: racked.link }
  }
  return racked
}

/** Places rows at their wanted positions, in order, at least one row apart; an unrouted row follows the one above. */
function settleRows(wanted: number[]): number[] {
  const rows: number[] = []
  for (const want of wanted) {
    const floor = rows.length ? rows[rows.length - 1] + 1 : 0
    rows.push(Number.isNaN(want) ? floor : Math.max(floor, want))
  }
  return rows
}

/**
 * The devices nothing is cabled to: the canvas's gap (device-jacks D8). A
 * device using some of its ports is not a gap — partial use is the norm — and
 * an unwired link never makes one. Both graphs pass their own devices and
 * cables; a link cable counts as wiring the device it leaves.
 */
export function unwiredDevices<D extends { id: number }>(
  devices: D[],
  cables: { from_kind: string; from_id: number; to_kind: string; to_id: number }[],
): D[] {
  const wired = new Set<number>()
  for (const cable of cables) {
    if (cable.from_kind === 'device' || cable.from_kind === 'device_link') wired.add(cable.from_id)
    if (cable.to_kind === 'device') wired.add(cable.to_id)
  }
  return devices.filter((device) => !wired.has(device.id))
}
