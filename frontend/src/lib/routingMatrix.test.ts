import { describe, expect, it } from 'vitest'
import { GENERIC } from '../hooks/useDeskModels'
import type { DeskMix, DeskModel, DeskRoute, InputChannel } from '../types'
import { cableChanges, readPatch, tableOf, writePatch } from './matrix'
import { buildAxis } from './matrixAxis'
import { boxOver, dropBlock, hold, IDLE_SESSION, patchRun, pressSquare, stepBlock } from './matrixSession'
import { buildRoutingMatrix, routeBatch, routeRows } from './routingMatrix'

const rules = (x32: boolean) =>
  ({
    channel: { main: 'yes', subgroup: 'yes', monitor: 'yes', fx: 'yes', matrix: x32 ? 'no' : 'yes', dca: 'yes', mute: 'yes' },
    subgroup: { main: 'yes', subgroup: x32 ? 'no' : 'forward', matrix: 'yes', mute: 'yes' },
    main: { matrix: 'yes', mute: 'yes' },
  }) as DeskModel['route_rules']

const M32: DeskModel = { ...GENERIC, key: 'm32', label: 'M32', engine: 'x32', stereo: 'linked', strips: 32, buses: 16, matrix: 6, route_rules: rules(true) }
const LV1: DeskModel = { ...GENERIC, key: 'lv1_64', label: 'LV1 64', engine: 'lv1', stereo: 'strip', strips: 64, groups: 8, matrix: 8, route_rules: rules(false) }

const mix = (id: number, kind: DeskMix['kind'], slot: number, name = `${kind} ${slot}`): DeskMix => ({ id, event_id: 1, console_id: 1, kind, slot, width: 'mono', name })
const channel = (id: number, name = `In ${id}`) => ({ id, event_id: 1, channel_number: id, channel_name: name, width: 'mono', mixer_behavior: 'stereo_channel', console_id: 1, strip_pool: 'channel' }) as InputChannel
const route = (id: number, src: number, dst: number, kind: 'channel' | 'mix' = 'channel'): DeskRoute => ({ id, console_id: 1, src_kind: kind, src_id: src, src_port: 0, dst_kind: 'mix', dst_id: dst, dst_port: 0 })

const channels = Array.from({ length: 8 }, (_, i) => channel(i + 1, ['Kick', 'Snare', 'Hat', 'Tom', 'Bass', 'Gtr', 'Keys', 'Vox'][i]))
const ch = (n: number) => `channel:${n}>0`
const to = (id: number) => `mix:${id}<0`
const from = (id: number) => `mix:${id}>0`

function desk(model: DeskModel, mixes: DeskMix[], routes: DeskRoute[], list = channels) {
  const matrix = buildRoutingMatrix({ model, channels: list, mixes, routes })
  const rows = routeRows(routes)
  return { matrix, rows, patch: readPatch(matrix, rows) }
}

describe('Desk Routing as a matrix', () => {
  it('makes a table per kind of mix, with what may feed it as rows', () => {
    const { matrix } = desk(M32, [mix(1, 'main', 1, 'LR'), mix(2, 'subgroup', 1, 'Drums'), mix(3, 'matrix', 1, 'Mtx 1')], [])
    expect(matrix.tables.map((table) => table.id)).toEqual(['mains', 'subgroups', 'matrices'])
    // An X32 matrix takes buses and the mains, not channels.
    expect(tableOf(matrix, 'matrices').rows.map((box) => box.name)).toEqual(['Mains', 'Subgroups'])
    expect(tableOf(matrix, 'subgroups').rows.map((box) => box.name)).toEqual(['Channels'])
  })

  it('hatches the LV1 groups triangle and says why', () => {
    const { patch } = desk(LV1, [mix(1, 'subgroup', 1, 'Drums'), mix(2, 'subgroup', 2, 'Band')], [])
    const refuse = patch.model.refuse!
    const line = (id: string) => patch.model.lines.get(id)!
    expect(refuse(line(from(1)), line(to(2)))).toBeUndefined()
    expect(refuse(line(from(2)), line(to(1)))).toBe('A group feeds only the groups after it.')
    expect(refuse(line(from(1)), line(to(1)))).toBe('A mix cannot feed itself.')
  })

  it('routes a click at once, as one route into the batch', () => {
    const { matrix, rows, patch } = desk(M32, [mix(10, 'monitor', 1, 'Wedge 1')], [])
    const table = tableOf(matrix, 'monitors')
    const step = pressSquare(patch, table, IDLE_SESSION, ch(3), to(10))
    expect(step.session.ask).toBeNull()
    const batch = routeBatch(1, cableChanges(rows, writePatch(step.save!.next, patch, rows)))
    expect(batch.add).toEqual([{ src_kind: 'channel', src_id: 3, src_port: 0, dst_kind: 'mix', dst_id: 10, dst_port: 0 }])
    expect(batch.remove).toEqual([])
  })

  it('fills a box down a column, since a mix takes many sources', () => {
    const { matrix, patch } = desk(M32, [mix(10, 'subgroup', 1, 'Drums'), mix(11, 'subgroup', 2, 'Band')], [route(1, 2, 10)])
    const table = tableOf(matrix, 'subgroups')
    const view = { folded: new Set<string>(), opened: new Set<string>(), search: '' }
    const cols = buildAxis(patch, table.cols, 'in', view)
    const rows = buildAxis(patch, table.rows, 'out', view)
    const x = cols.at.get(to(10))!
    // ch 1–4 down Drums: ch 2 is already on it, so the box over it holds it instead.
    const held = boxOver(patch, table, cols, rows, { x, y: rows.at.get(ch(1))! }, { x, y: rows.at.get(ch(4))! }, false)
    expect(held?.block?.groups).toHaveLength(1)
    const box = boxOver(patch, table, cols, rows, { x, y: rows.at.get(ch(5))! }, { x: x + 1, y: rows.at.get(ch(8))! }, false)!
    expect(box.run).toHaveLength(8)
    expect(box.text).toBe('ch 5–8 → Drums, Band: patches 8')
    const step = patchRun(patch, table, IDLE_SESSION, box.run)
    expect(step.session.ask).toBeNull()
    expect(step.save!.next.points).toHaveLength(9)
  })

  it('moves monitor sends one mix over without asking, keeping the rows', () => {
    const routes = [1, 2, 3, 4].map((n) => route(n, n, 10))
    const { matrix, rows, patch } = desk(M32, [mix(10, 'monitor', 1, 'Mon 1'), mix(11, 'monitor', 2, 'Mon 2')], routes)
    const table = tableOf(matrix, 'monitors')
    const session = stepBlock(patch, hold({ groups: patch.points.map((point) => point.group), unasked: [] }), 'to', 1, false)
    const step = dropBlock(patch, table, session)
    expect(step.session.ask).toBeNull()
    const batch = routeBatch(1, cableChanges(rows, writePatch(step.save!.next, patch, rows)))
    expect(batch.set.map((r) => [r.id, r.dst_id])).toEqual([[1, 11], [2, 11], [3, 11], [4, 11]])
    expect(batch.add).toEqual([])
  })

  it('merges a route landing on its twin, without asking', () => {
    const { matrix, patch } = desk(M32, [mix(10, 'monitor', 1, 'Mon 1'), mix(11, 'monitor', 2, 'Mon 2')], [route(1, 1, 10), route(2, 1, 11)])
    const table = tableOf(matrix, 'monitors')
    const mine = patch.points.find((point) => point.to === to(10))!
    const step = dropBlock(patch, table, stepBlock(patch, hold({ groups: [mine.group], unasked: [] }), 'to', 1, false))
    expect(step.session.ask).toBeNull()
    expect(step.save!.next.points.map((point) => [point.from, point.to])).toEqual([[ch(1), to(11)]])
  })

  it('keeps a mix’s other sources when a route moves onto it', () => {
    const { matrix, patch } = desk(M32, [mix(10, 'monitor', 1, 'Mon 1'), mix(11, 'monitor', 2, 'Mon 2')], [route(1, 1, 10), route(2, 2, 11)])
    const table = tableOf(matrix, 'monitors')
    const mine = patch.points.find((point) => point.to === to(10))!
    const step = dropBlock(patch, table, stepBlock(patch, hold({ groups: [mine.group], unasked: [] }), 'to', 1, false))
    expect(step.session.ask).toBeNull()
    expect(step.save!.next.points.filter((point) => point.to === to(11))).toHaveLength(2)
  })

  it('merges a mix row moved onto a route already there', () => {
    // Drums → LR one row down is Band → LR, which is already there: one route is left, and nothing asks.
    const { matrix, patch } = desk(LV1, [mix(1, 'main', 1, 'LR'), mix(2, 'subgroup', 1, 'Drums'), mix(3, 'subgroup', 2, 'Band')], [route(1, 2, 1, 'mix'), route(2, 3, 1, 'mix')])
    const table = tableOf(matrix, 'mains')
    const mine = patch.points.find((point) => point.from === from(2))!
    const step = dropBlock(patch, table, stepBlock(patch, hold({ groups: [mine.group], unasked: [] }), 'from', 1, false))
    expect(step.session.ask).toBeNull()
    expect(step.save!.next.points.map((point) => point.from)).toEqual([from(3)])
  })

  it('keeps an LV1 matrix to twelve sources', () => {
    const many = Array.from({ length: 13 }, (_, i) => channel(i + 1))
    const routes = many.slice(0, 12).map((c, i) => route(i + 1, c.id, 20))
    const { matrix, patch } = desk(LV1, [mix(20, 'matrix', 1, 'Mtx 1')], routes, many)
    const step = pressSquare(patch, tableOf(matrix, 'matrices'), IDLE_SESSION, ch(13), to(20))
    expect(matrix.check?.(step.save!.next, patch)).toBe('An LV1 64 matrix takes 12 sources; Mtx 1 would have 13. Nothing was saved.')
    expect(matrix.check?.(patch, patch)).toBeUndefined()
  })

  it('hides LV1 matrix channels not in use, and only there', () => {
    const { matrix, patch } = desk(LV1, [mix(20, 'matrix', 1, 'Mtx 1'), mix(21, 'subgroup', 1, 'Drums')], [route(1, 3, 20)])
    const view = { folded: new Set<string>(), opened: new Set<string>(), search: '' }
    const shown = buildAxis(patch, tableOf(matrix, 'matrices').rows, 'out', view)
    expect(shown.groups[0].hidden).toBe(7)
    expect(shown.at.has(ch(3))).toBe(true)
    expect(buildAxis(patch, tableOf(matrix, 'subgroups').rows, 'out', view).groups[0].hidden).toBe(0)
  })

  it('lets a matrix already past twelve be emptied, and other mixes be saved', () => {
    const many = Array.from({ length: 14 }, (_, i) => channel(i + 1))
    const routes = many.slice(0, 13).map((c, i) => route(i + 1, c.id, 20))
    const { matrix, patch } = desk(LV1, [mix(20, 'matrix', 1, 'Mtx 1'), mix(21, 'matrix', 2, 'Mtx 2')], routes, many)
    const table = tableOf(matrix, 'matrices')
    const off = pressSquare(patch, table, IDLE_SESSION, ch(1), to(20))
    expect(matrix.check?.(off.save!.next, patch)).toBeUndefined()
    const other = pressSquare(patch, table, IDLE_SESSION, ch(14), to(21))
    expect(matrix.check?.(other.save!.next, patch)).toBeUndefined()
    const more = pressSquare(patch, table, IDLE_SESSION, ch(14), to(20))
    expect(matrix.check?.(more.save!.next, patch)).toMatch(/would have 14/)
  })

  it('takes a stereo mix’s R side where its L side goes', () => {
    const r = (id: number, port: number, dst: number): DeskRoute => ({ ...route(id, 30, dst, 'mix'), src_port: port })
    const mixes = [{ ...mix(30, 'subgroup', 1, 'Drums'), width: 'stereo' as const }, mix(1, 'main', 1, 'LR'), mix(2, 'main', 2, 'Mono')]
    const { matrix, rows, patch } = desk(LV1, mixes, [r(1, 0, 1), r(2, 1, 1)])
    const table = tableOf(matrix, 'mains')
    const gone = pressSquare(patch, table, IDLE_SESSION, from(30), to(1))
    expect(routeBatch(1, cableChanges(rows, writePatch(gone.save!.next, patch, rows))).remove.sort()).toEqual([1, 2])
    const held = hold({ groups: patch.points.map((point) => point.group), unasked: [] })
    const moved = dropBlock(patch, table, stepBlock(patch, held, 'to', 1, false))
    const batch = routeBatch(1, cableChanges(rows, writePatch(moved.save!.next, patch, rows)))
    expect(batch.set.map((x) => [x.id, x.src_port, x.dst_id])).toEqual([[1, 0, 2], [2, 1, 2]])
  })

  it('gives a column box too narrow for its name a column of its own', () => {
    const view = { folded: new Set<string>(), opened: new Set<string>(), search: '' }
    const cols = (n: number) => {
      const { matrix, patch } = desk(M32, Array.from({ length: n }, (_, i) => mix(10 + i, 'monitor', i + 1, `Mon ${i + 1}`)), [])
      return buildAxis(patch, tableOf(matrix, 'monitors').cols, 'in', view)
    }
    // One mix is 20 px, and "Monitors" needs four lines.
    const one = cols(1)
    expect(one.groups[0].named).toBe(true)
    expect(one.items.map((item) => (item.head ? 'head' : item.line?.id))).toEqual(['head', to(10)])
    expect(cols(4).groups[0].named).toBe(false)
    expect(cols(4).size).toBe(4)
  })
})
