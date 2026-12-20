import type { DeskMix, DeskModel, DeskRoute, InputChannel, MixKind } from '../types'
import { ROUTING_TABLES, TABLE_KIND, mixLabel, mixOver, mixesOfKind, ruleOf, slotWidth, tableLabel, type RoutingTable } from './deskRouting'
import { poolOf, stripLabel } from './deskStrips'
import type { CableBatch } from './matrix'
import { finish, portKey, type Box, type Line, type MatrixModel, type MatrixTable, type PatchCable } from './matrixModel'

/**
 * Desk Routing as the audio Matrix draws it (desk-routing-matrix D2, D5): a table
 * per kind of mix, its mixes across and what may feed them down. A route is read
 * as a cable row (D1), so the Matrix reads, moves and saves it as it does a cable.
 */

/** The kinds of mix that may feed another, in the order their rows come. */
const SOURCE_KINDS: MixKind[] = ['main', 'subgroup', 'monitor', 'fx', 'matrix']

const tableOfKind = (kind: MixKind) => ROUTING_TABLES.find((table) => table !== 'recorder' && TABLE_KIND[table] === kind) as Exclude<RoutingTable, 'recorder'>

const slotText = (model: DeskModel, mix: DeskMix) => (slotWidth(model, mix) === 2 ? `${mix.slot}–${mix.slot + 1}` : `${mix.slot}`)

function mixLine(model: DeskModel, mix: DeskMix, box: string, dir: 'out' | 'in', index: number): Line {
  return {
    id: portKey('mix', mix.id, dir, 0),
    box,
    dir,
    index,
    kind: 'mix',
    ref: mix.id,
    ports: [0],
    shape: 'mono',
    num: slotText(model, mix),
    label: mixLabel(mix),
    name: mixLabel(mix),
    color: mix.color,
    many: dir === 'out',
    gathers: dir === 'in',
    warn: dir === 'in' && mixOver(model, mix),
    hidden: false,
  }
}

const box = (key: string, name: string, kind: Box['kind'], out: Line[], into: Line[]): Box => ({
  key,
  name,
  kind,
  out,
  in: into,
  smallOut: false,
  smallIn: false,
  forward: () => [],
  back: () => undefined,
})

export interface RoutingDesk {
  model: DeskModel
  channels: InputChannel[]
  mixes: DeskMix[]
  routes: DeskRoute[]
}

export function buildRoutingMatrix({ model, channels, mixes, routes }: RoutingDesk): MatrixModel {
  const byId = new Map(mixes.map((mix) => [mix.id, mix]))
  const tables: MatrixTable[] = []
  for (const kind of ['main', 'subgroup', 'monitor', 'fx', 'matrix', 'dca', 'mute'] as MixKind[]) {
    const columns = mixesOfKind(mixes, kind)
    if (columns.length === 0) continue
    const table = tableOfKind(kind)
    const rows: Box[] = []
    if (ruleOf(model, 'channel', kind) !== 'no') {
      // An LV1 matrix keeps its channel rows to those in use (Slice 48 §05); "N hidden" shows the rest.
      const fold = kind === 'matrix' && model.engine === 'lv1'
      const key = fold ? 'strips:folded' : 'strips'
      rows.push(
        box(
          key,
          'Channels',
          'strips',
          channels.map((channel, index): Line => {
            const num = stripLabel(model, channel)
            const own = channel.channel_name || 'unnamed'
            return {
              id: portKey('channel', channel.id, 'out', 0),
              box: key,
              dir: 'out',
              index,
              kind: 'channel',
              ref: channel.id,
              ports: [0],
              shape: 'mono',
              num,
              count: poolOf(channel) === 'aux' ? undefined : channel.channel_number,
              label: own,
              name: `ch ${num} ${own}`,
              lead: 'ch',
              color: channel.color,
              many: true,
              hidden: fold,
            }
          }),
          [],
        ),
      )
    }
    for (const source of SOURCE_KINDS) {
      const feeding = mixesOfKind(mixes, source)
      if (ruleOf(model, source, kind) === 'no' || feeding.length === 0) continue
      const key = `from:${source}`
      rows.push(box(key, tableLabel(tableOfKind(source), model), 'mixes', feeding.map((mix, index) => mixLine(model, mix, key, 'out', index)), []))
    }
    const key = `to:${kind}`
    const cols = [box(key, tableLabel(table, model), 'mixes', [], columns.map((mix, index) => mixLine(model, mix, key, 'in', index)))]
    tables.push({ id: table, name: tableLabel(table, model), noun: 'route', rows, cols, corner: { row: 'Source', col: 'Mix' } })
  }

  const matrix = finish('routing', tables)
  matrix.refuse = (from, to) => {
    const dst = byId.get(to.ref)
    if (!dst) return undefined
    const src = from.kind === 'mix' ? byId.get(from.ref) : undefined
    if (src && src.id === dst.id) return 'A mix cannot feed itself.'
    const rule = ruleOf(model, src ? src.kind : 'channel', dst.kind)
    if (rule === 'no') return `${mixLabel(dst)} cannot take ${src ? mixLabel(src) : 'a channel'} on ${model.label}.`
    if (rule === 'forward' && (src?.slot ?? 0) >= dst.slot) return 'A group feeds only the groups after it.'
    return undefined
  }
  const limit = model.engine === 'lv1' ? 12 : 0
  if (limit > 0) {
    const count = (patch: { points: { to: string }[] }) => {
      const counts = new Map<number, number>()
      for (const point of patch.points) {
        const line = matrix.lines.get(point.to)
        if (line?.kind === 'mix' && byId.get(line.ref)?.kind === 'matrix') counts.set(line.ref, (counts.get(line.ref) ?? 0) + 1)
      }
      // Routes the matrix does not draw (a stereo mix's R side) count too.
      for (const route of routes) if (route.dst_kind === 'mix' && route.src_port !== 0 && byId.get(route.dst_id)?.kind === 'matrix') counts.set(route.dst_id, (counts.get(route.dst_id) ?? 0) + 1)
      return counts
    }
    /* Only a matrix this save gives more sources is refused: one already over, as a model switch
       can leave it, must stay editable and be emptied one route at a time. */
    matrix.check = (next, before) => {
      const was = count(before)
      for (const [id, n] of count(next)) {
        if (n > limit && n > (was.get(id) ?? 0)) return `An ${model.label} matrix takes ${limit} sources; ${mixLabel(byId.get(id) as DeskMix)} would have ${n}. Nothing was saved.`
      }
      return undefined
    }
  }
  return matrix
}

/* ---- routes as cable rows (D1) ---- */

/** The desk's routes the Matrix edits, as the rows it reads. */
export function routeRows(routes: DeskRoute[]): PatchCable[] {
  return routes
    .filter((route) => route.dst_kind === 'mix')
    .map((route) => ({
      id: route.id,
      event_id: 0,
      from_kind: route.src_kind as PatchCable['from_kind'],
      from_id: route.src_id,
      from_port: route.src_port,
      to_kind: 'mix',
      to_id: route.dst_id,
      to_port: route.dst_port,
    }))
}

const asRoute = (consoleId: number, row: Pick<PatchCable, 'from_kind' | 'from_id' | 'from_port' | 'to_kind' | 'to_id' | 'to_port'> & { id?: number }): DeskRoute => ({
  id: row.id ?? 0,
  console_id: consoleId,
  src_kind: row.from_kind as DeskRoute['src_kind'],
  src_id: row.from_id,
  src_port: row.from_port,
  dst_kind: row.to_kind as DeskRoute['dst_kind'],
  dst_id: row.to_id,
  dst_port: row.to_port,
})

/**
 * A cable batch as the routes it changes. A stereo mix's R side is not drawn, so it
 * goes where its L side goes: out with it, or on to the mix it moved to.
 */
export function routeBatch(consoleId: number, batch: CableBatch) {
  const byId = new Map(batch.seen.map((row) => [row.id, row]))
  const twinOf = (row: PatchCable | undefined) =>
    row && row.from_kind === 'mix' && row.from_port === 0 ? batch.seen.find((other) => other.from_kind === 'mix' && other.from_id === row.from_id && other.from_port === 1 && other.to_id === row.to_id) : undefined
  const remove = new Set(batch.remove)
  const set = [...batch.set]
  for (const id of batch.remove) {
    const twin = twinOf(byId.get(id))
    if (twin) remove.add(twin.id)
  }
  for (const row of batch.set) {
    const twin = twinOf(byId.get(row.id))
    if (!twin) continue
    if (row.from_kind === 'mix' && row.from_id === twin.from_id) set.push({ ...twin, to_id: row.to_id })
    else remove.add(twin.id)
  }
  return {
    seen: batch.seen.map((row) => asRoute(consoleId, row)),
    remove: [...remove],
    set: set.map((row) => asRoute(consoleId, row)),
    add: batch.add.flatMap((cable) =>
      cable.legs.map((leg) => ({ src_kind: leg.from_kind as DeskRoute['src_kind'], src_id: leg.from_id, src_port: leg.from_port, dst_kind: leg.to_kind as DeskRoute['dst_kind'], dst_id: leg.to_id, dst_port: leg.to_port })),
    ),
  }
}
