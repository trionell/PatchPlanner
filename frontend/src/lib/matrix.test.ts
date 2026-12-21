import { describe, expect, it } from 'vitest'
import type { Console, InputCable, InputChannel, InputDevice, InputSource, Stagebox } from '../types'
import { applyPlan, cableChanges, hasEffects, makePatch, originOf, refusal, missedAlong, newGroups, nextFit, patchPoints, pickItem, planMove, pointColor, readPatch, samePatch, sideEffects, tableOf, unpatchPoints, writePatch, type Patch } from './matrix'
import { boxAtTap, buildAxis, fitCell, hiddenLines, linesOf, nameScroll, scrollTo, stepCell, stillShift } from './matrixAxis'
import { buildInputMatrix, buildOutputMatrix, isEmptyMatrix, type PatchCable } from './matrixModel'
import { accept, blockWords, bothOnLine, boxOver, carryBlock, dropBlock, hold, IDLE_SESSION, leaveHalf, patchRun, planOf, pressSquare, stepBlock, unpatchBlock } from './matrixSession'
import { GENERIC } from '../hooks/useDeskModels'

const source = (id: number, name: string, over: Partial<InputSource> = {}): InputSource => ({ id, event_id: 1, name, kind: 'line', phantom_power: false, connector_type: 'xlr', width: 'mono', position_x: 0, position_y: 0, ...over })
const channel = (id: number, n: number, name: string, over: Partial<InputChannel> = {}) => ({ id, event_id: 1, channel_number: n, channel_name: name, console_id: 1, width: 'mono', mixer_behavior: 'stereo_channel', ...over }) as InputChannel
const desk = { id: 1, event_id: 1, name: 'FOH', role: 'foh', input_count: 32, output_count: 8, local_input_count: 8, local_output_count: 8, desk_model: 'generic', bus_mode: '', aux_socket_count: 0 } as Console
const box = { id: 5, event_id: 1, name: 'Stagebox L', input_count: 8, output_count: 8 } as Stagebox
const di = { id: 7, event_id: 1, name: 'Bass DI', input_port_count: 1, input_connector_type: 'jack', output_port_count: 1, output_connector_type: 'xlr', link_port_count: 1, link_connector_type: 'jack' } as InputDevice

/* Eight mono channels and a stereo pair; six sources on jacks 1–6, each on its channel. */
const names = ['Kick', 'Snare', 'Hat', 'Tom', 'Bass', 'Talkback']
const sources = [...names.map((name, i) => source(i + 1, name)), source(9, 'Laptop', { width: 'stereo', jacks: 1 })]
const channels = [...names.map((name, i) => channel(i + 1, i + 1, name)), channel(7, 7, 'Spare'), channel(8, 8, 'Synth', { width: 'stereo' }), channel(9, 9, 'Last')]

let id = 0
const cable = (from_kind: string, from_id: number, from_port: number, to_kind: string, to_id: number, to_port: number, over: Partial<PatchCable> = {}) =>
  ({ id: ++id, event_id: 1, from_kind, from_id, from_port, to_kind, to_id, to_port, ...over }) as PatchCable

function seed(): PatchCable[] {
  id = 0
  return [...names.map((_, i) => cable('source', i + 1, 0, 'stagebox', 5, i, { cable_item_id: 50 })), ...names.map((_, i) => cable('stagebox', 5, i, 'channel', i + 1, 0))]
}

function rig(cables: PatchCable[], over: Partial<Parameters<typeof buildInputMatrix>[0]> = {}) {
  const model = buildInputMatrix({ sources, channels, devices: [di], stageboxes: [box], stageMultis: [], consoles: [desk], cables, hiddenPorts: [], modelOf: () => GENERIC, ...over })
  return { model, patch: readPatch(model, cables), desk: tableOf(model, 'desk'), cab: tableOf(model, 'cab') }
}
const jack = (n: number) => `stagebox:5>${n - 1}`
const into = (n: number) => `stagebox:5<${n - 1}`
const ch = (n: number, side = 0) => `channel:${n}<${side}`
const src = (n: number) => `source:${n}>0`
const routes = (patch: Patch, from: number, to: number) => patch.points.filter((p) => p.to.startsWith('channel') && Number(p.to.split(/[:<]/)[1]) >= from && Number(p.to.split(/[:<]/)[1]) <= to)
const groups = (patch: Patch, from: number, to: number) => new Set(routes(patch, from, to).map((p) => p.group))
const at = (patch: Patch, to: string) => patch.points.find((p) => p.to === to)?.from

describe('the matrix model', () => {
  it('puts each cable in one table and names a jack by what is on it', () => {
    const { model, patch, desk: into, cab } = rig(seed())
    expect(cab.rows.map((b) => b.name)).toEqual(['Sources', 'Bass DI'])
    expect(cab.cols.map((b) => b.name)).toEqual(['Bass DI', 'Stagebox L', 'LOCAL'])
    expect(into.rows.map((b) => b.name)).toEqual(['Stagebox L', 'LOCAL'])
    expect(into.cols.map((b) => b.name)).toEqual(['FOH'])
    expect(patch.points).toHaveLength(12)
    expect(model.lines.get(jack(3))?.name).toBe('Stagebox L 3')
    expect(model.lines.get(ch(8, 1))).toMatchObject({ shape: 'pair', role: 'R', pair: 'Synth' })
    expect(model.lines.get('source:9>0')).toMatchObject({ shape: 'jack', ports: [0, 1] })
    expect(isEmptyMatrix(model)).toBe(false)
  })

  it('colours a square by the channel it reaches, and not when it reaches none', () => {
    const cables = [...seed(), cable('source', 9, 0, 'console_local', 1, 0)]
    const { patch } = rig(cables, { channels: channels.map((c) => (c.id === 1 ? { ...c, color: '#ef4444' } : c)) })
    expect(pointColor(patch, { from: src(1), to: into(1) })).toBe('#ef4444')
    expect(pointColor(patch, { from: src(9), to: 'console_local:1<0' })).toBeUndefined()
  })

  it('runs outputs desk first and leaves the input sockets out', () => {
    const output = { id: 3, event_id: 1, output_number: 1, output_name: 'Main', output_type: 'foh', width: 'stereo' as const, console_id: 1 }
    const model = buildOutputMatrix({ outputs: [output], devices: [], stageboxes: [box], stageMultis: [], consoles: [desk], cables: [], hiddenPorts: [] })
    expect(model.tables.map((t) => t.name)).toEqual(['Out of the desk', 'Stage cabling'])
    expect(model.lines.get('mixer:3>1')).toMatchObject({ name: 'Main R', role: 'R', many: true })
  })

  it('offers a multi its returns on the output side, and leaves one without returns out', () => {
    const at = { event_id: 1, length_m: 30, connector_type: 'xlr', position_x: 0, position_y: 0, input_position_x: 0, input_position_y: 0 }
    const loom = { ...at, id: 7, name: 'Loom', channels: 24, returns: 8 }
    const sendsOnly = { ...at, id: 8, name: 'Sends', channels: 12, returns: 0 }
    const output = buildOutputMatrix({ outputs: [], devices: [], stageboxes: [box], stageMultis: [loom, sendsOnly], consoles: [desk], cables: [], hiddenPorts: [] })
    const boxes = output.tables.flatMap((t) => [...t.rows, ...t.cols])
    const multi = boxes.find((b) => b.key === 'stage_multi:7')
    expect(multi?.in).toHaveLength(8)
    expect(multi?.out).toHaveLength(8)
    expect(multi?.name).toBe('Loom')
    expect(multi?.in[2].name).toBe('Loom Ret 3')
    expect(boxes.some((b) => b.key === 'stage_multi:8')).toBe(false)
    const input = buildInputMatrix({ sources: [], channels: [], devices: [], stageboxes: [], stageMultis: [loom], consoles: [desk], cables: [], hiddenPorts: [], modelOf: () => GENERIC })
    expect(input.tables.flatMap((t) => t.rows).find((b) => b.key === 'stage_multi:7')?.out).toHaveLength(24)
  })
})

describe('moving a block', () => {
  it('moves routes down one jack past their own squares', () => {
    const { patch } = rig(seed())
    const held = groups(patch, 2, 5)
    const plan = planMove(patch, held, { end: 'from', by: 1 }, false)
    expect(plan.bad).toBeUndefined()
    expect(plan.way).toEqual([])
    const { next, effects } = applyPlan(patch, plan)
    expect([2, 3, 4, 5].map((n) => at(next, ch(n)))).toEqual([3, 4, 5, 6].map(jack))
    /* Talkback's jack now feeds two, so its own route stays. */
    expect(at(next, ch(6))).toBe(jack(6))
    expect(effects.removed).toEqual([])
    /* The plugs stayed, so every moved channel hears the next jack's source. */
    expect(effects.changed).toHaveLength(4)
    expect(effects.changed[0]).toBe('ch 2 Snare gets Hat instead of Snare')
  })

  it('offers the other side, and names the first channel that goes wrong without it', () => {
    const { patch } = rig(seed())
    const session = stepBlock(patch, hold({ groups: [...groups(patch, 2, 5)], unasked: [] }), 'from', 1, false)
    const plan = planOf(patch, session)!
    expect(blockWords(patch, session, plan)).toMatchObject({ before: 'Stagebox L 2–5', after: 'Stagebox L 3–6', stays: 'still into ch 2–5', behind: 4, behindNoun: 'cable', count: 4, also: '4 channels change source' })
    expect(missedAlong(patch, plan, session.move)).toBe(' Without them, ch 2 Snare gets Hat.')
  })

  it('takes the plugs along, and says what that removes', () => {
    const { patch, desk: table } = rig(seed())
    const session = { ...stepBlock(patch, hold({ groups: [...groups(patch, 2, 5)], unasked: [] }), 'from', 1, false), along: true }
    const plan = planOf(patch, session)
    expect(plan?.extra.map((p) => p.to)).toEqual([3, 4, 5, 6].map(into))
    const { session: asked, save } = dropBlock(patch, table, session)
    expect(save).toBeUndefined()
    expect(asked.ask?.verb).toBe('Move 8, remove 1')
    expect(asked.ask?.effects).toMatchObject({
      removed: ['Talkback → Stagebox L 6'],
      moved: ['4 cables, Stagebox L 2–5 → Stagebox L 3–6'],
      changed: ['ch 6 Talkback gets Bass instead of Talkback'],
      items: [{ id: 50, count: 1 }],
    })
    const next = accept(asked).save?.next as Patch
    expect(at(next, ch(2))).toBe(jack(3))
    expect(at(next, into(3))).toBe(src(2))
  })

  it('stops at the last jack and refuses half a pair', () => {
    const { patch } = rig(seed())
    let session = hold({ groups: [...groups(patch, 5, 6)], unasked: [] })
    session = stepBlock(patch, session, 'from', 1, false)
    session = stepBlock(patch, session, 'from', 1, false)
    expect(session.move.by).toBe(2)
    const stopped = stepBlock(patch, session, 'from', 1, false)
    expect(stopped.move.by).toBe(2)
    expect(stopped.note).toBe('Stagebox L ends at 8. The block stops here.')
    const pair = planMove(patch, groups(patch, 6, 6), { end: 'to', by: 2 }, false)
    expect(pair.bad).toContain('Synth takes L and R together, so a mono route cannot land there.')
    expect(nextFit(patch, groups(patch, 6, 6), { end: 'to', by: 2 }, false)).toBe(4)
  })

  it('never moves while a search hides lines', () => {
    const { patch } = rig(seed())
    const session = stepBlock(patch, hold({ groups: [...groups(patch, 1, 2)], unasked: [] }), 'from', 1, true)
    expect(session.move.by).toBe(0)
    expect(session.note).toContain('Clear the search')
  })

  it('carries a block to another box only whole', () => {
    const { patch } = rig(seed())
    const session = hold({ groups: [...groups(patch, 1, 3)], unasked: [] })
    const hanging = carryBlock(patch, session, { end: 'from', by: 6, box: 'console_local:1' })
    expect(planOf(patch, hanging)?.bad).toContain('Drag on until the whole block is on LOCAL.')
    const landed = carryBlock(patch, session, { end: 'from', by: 2, box: 'console_local:1' })
    expect(planOf(patch, landed)?.bad).toBeUndefined()
    expect(planOf(patch, landed)?.moved[0].from).toBe('console_local:1>2')
    expect(blockWords(patch, landed, planOf(patch, landed)!).after).toBe('LOCAL 3–5')
  })

  it('will not carry a plug whose jack has another shape on the far side', () => {
    const profile = { kind: 'stagebox' as const, inputs: [{ count: 4, connector: 'xlr', width: 'mono' as const, name: 'In' }, { count: 2, connector: 'trs', width: 'stereo' as const, name: 'Line' }], outputs: [], links: [], routes: [] }
    const { patch } = rig(seed(), { stageboxes: [{ ...box, profile } as Stagebox] })
    const plan = planMove(patch, groups(patch, 4, 4), { end: 'from', by: 1 }, true)
    expect(plan.bad).toContain('cannot follow')
  })
})

/* One per row of the approved table (mockup §05). */
describe('what asks', () => {
  const effects = (cables: PatchCable[], act: (patch: Patch) => { effects: ReturnType<typeof sideEffects> }) => act(rig(cables).patch).effects

  it('a free point, a second channel on a jack and a run do not', () => {
    expect(hasEffects(effects(seed(), (p) => patchPoints(p, [[{ from: jack(7), to: ch(7), shape: 'mono' }]])))).toBe(false)
    expect(hasEffects(effects(seed(), (p) => patchPoints(p, [[{ from: jack(5), to: ch(7), shape: 'mono' }]])))).toBe(false)
    expect(hasEffects(effects(seed(), (p) => patchPoints(p, [[{ from: jack(7), to: ch(7), shape: 'mono' }], [{ from: jack(8), to: ch(9), shape: 'mono' }]])))).toBe(false)
  })

  it('a first source does not', () => {
    const cables = seed().filter((c) => c.from_id !== 5 || c.from_kind !== 'source')
    expect(hasEffects(effects(cables, (p) => patchPoints(p, [[{ from: src(5), to: into(5), shape: 'mono' }]])))).toBe(false)
  })

  it('a cable moved onto another one’s square does, and names it', () => {
    // Stagebox L 1 feeds ch 1 and ch 2; the ch 2 route moved left lands on ch 1's.
    const cables = [...seed().filter((c) => c.to_kind !== 'channel' || c.to_id > 2), cable('stagebox', 5, 0, 'channel', 1, 0), cable('stagebox', 5, 0, 'channel', 2, 0)]
    const { patch, desk: table } = rig(cables)
    const mine = patch.points.find((p) => p.to === ch(2))!
    const step = dropBlock(patch, table, stepBlock(patch, hold({ groups: [mine.group], unasked: [] }), 'to', -1, false))
    expect(step.session.ask?.effects.removed).toEqual(['Stagebox L 1 → ch 1 Kick'])
  })

  it('a taken channel does, and names the route', () => {
    expect(effects(seed(), (p) => patchPoints(p, [[{ from: jack(7), to: ch(1), shape: 'mono' }]]))).toMatchObject({ removed: ['Stagebox L 1 → ch 1 Kick'], changed: [], items: [] })
  })

  it('a taken jack does, with the item and the channel', () => {
    expect(effects(seed(), (p) => patchPoints(p, [[{ from: src(2), to: into(1), shape: 'mono' }]]))).toMatchObject({
      removed: ['Kick → Stagebox L 1'],
      changed: ['ch 1 Kick gets Snare instead of Kick'],
      items: [{ id: 50, count: 1 }],
    })
  })

  it('a from-port that takes one cable does', () => {
    const cables = [...seed(), cable('device', 7, 0, 'stagebox', 5, 6)]
    expect(effects(cables, (p) => patchPoints(p, [[{ from: 'device:7>0', to: into(8), shape: 'mono' }]])).removed).toEqual(['Bass DI Out → Stagebox L 7'])
  })

  it('unpatching a lone route does not; with an item or a listener it does', () => {
    const { patch } = rig(seed())
    const route = patch.points.find((p) => p.to === ch(1))!
    expect(hasEffects(unpatchPoints(patch, new Set([route.id])).effects)).toBe(false)
    const plug = patch.points.find((p) => p.to === into(1))!
    expect(unpatchPoints(patch, new Set([plug.id])).effects).toMatchObject({ removed: [], changed: ['ch 1 Kick loses Kick'], items: [{ id: 50, count: 1 }] })
  })

  it('a plug behind two channels names both', () => {
    const cables = [...seed(), cable('stagebox', 5, 4, 'channel', 7, 0)]
    const { patch } = rig(cables)
    const plug = patch.points.find((p) => p.to === into(5))!
    expect(unpatchPoints(patch, new Set([plug.id])).effects.changed).toEqual(['ch 5 Bass loses Bass', 'ch 7 Spare loses Bass'])
  })

  it('one leg of a pair does, both do not', () => {
    const cables = [...seed(), cable('stagebox', 5, 6, 'channel', 8, 0, { id: 90, pair_id: 90, shape: 'y' }), cable('stagebox', 5, 7, 'channel', 8, 1, { id: 91, pair_id: 90, shape: 'y' })]
    const { patch } = rig(cables)
    const [l, r] = ['r90', 'r91']
    expect(unpatchPoints(patch, new Set([l])).effects.removed).toEqual(['Stagebox L 8 → ch 9 Synth R'].map((s) => s.replace('ch 9', patch.model.lines.get(ch(8, 1))!.name.split(' Synth')[0])))
    expect(hasEffects(unpatchPoints(patch, new Set([l, r])).effects)).toBe(false)
  })

  it('moving to free channels does not, onto taken ones does', () => {
    const { patch } = rig(seed())
    expect(hasEffects(applyPlan(patch, planMove(patch, groups(patch, 6, 6), { end: 'to', by: 1 }, false)).effects)).toBe(false)
    expect(applyPlan(patch, planMove(patch, groups(patch, 5, 5), { end: 'to', by: 1 }, false)).effects.removed).toEqual(['Stagebox L 6 → ch 6 Talkback'])
  })

  it('moving a plug away from a channel does', () => {
    const { patch } = rig(seed())
    const plug = new Set(patch.points.filter((p) => p.to === into(6)).map((p) => p.group))
    expect(applyPlan(patch, planMove(patch, plug, { end: 'to', by: 1 }, false)).effects.changed).toEqual(['ch 6 Talkback loses Talkback'])
  })

  it('picking over an item loses the old one; a first pick loses nothing', () => {
    const { patch } = rig(seed())
    const all = new Set(patch.units.keys())
    expect(pickItem(patch, all, 60).effects.items).toEqual([{ id: 50, count: 6 }])
    expect(pickItem(patch, all, 50).effects.items).toEqual([])
    expect(pickItem(patch, all, 60).next.points.filter((p) => p.item === 60)).toHaveLength(6)
  })
})

describe('a click', () => {
  it('patches, unpatches and leaves a refused square alone', () => {
    const { patch, desk: table, cab } = rig(seed())
    expect(pressSquare(patch, table, IDLE_SESSION, jack(5), ch(7)).save?.text).toBe('Stagebox L 5 now feeds ch 5 Bass and ch 7 Spare.')
    expect(pressSquare(patch, table, IDLE_SESSION, jack(5), ch(5)).save?.text).toBe('Unpatched Stagebox L 5 → ch 5 Bass.')
    expect(pressSquare(patch, cab, IDLE_SESSION, src(5), into(7)).save?.text).toContain('No cable picked for the rental order yet.')
    expect(pressSquare(patch, cab, { ...IDLE_SESSION, block: { groups: [], unasked: [] } }, src(5), into(7))).toEqual({ session: IDLE_SESSION })
  })

  it('answers its own question when the same square is clicked again, and drops it for another', () => {
    const { patch, desk: table } = rig(seed())
    const asked = pressSquare(patch, table, IDLE_SESSION, jack(7), ch(1))
    expect(asked.save).toBeUndefined()
    expect(asked.session.ask?.verb).toBe('Replace')
    const again = pressSquare(patch, table, asked.session, jack(7), ch(1))
    expect(again.save).toBe(asked.session.ask?.save)
    expect(again.session.ask).toBeNull()
    expect(pressSquare(patch, table, asked.session, jack(8), ch(1))).toEqual({ session: IDLE_SESSION })
  })

  it('makes a Y from a stereo jack, L then R', () => {
    const { patch, cab } = rig(seed())
    const first = pressSquare(patch, cab, IDLE_SESSION, src(9), 'console_local:1<2')
    expect(first.save).toBeUndefined()
    expect(pressSquare(patch, cab, first.session, src(9), 'console_local:1<2').session.note).toContain('jack of its own')
    const second = pressSquare(patch, cab, first.session, src(9), 'console_local:1<3')
    const batch = cableChanges(seed(), writePatch(second.save!.next, patch, seed()))
    expect(batch.add).toEqual([
      {
        shape: 'y',
        cable_item_id: undefined,
        legs: [
          { from_kind: 'source', from_id: 9, from_port: 0, to_kind: 'console_local', to_id: 1, to_port: 2 },
          { from_kind: 'source', from_id: 9, from_port: 1, to_kind: 'console_local', to_id: 1, to_port: 3 },
        ],
      },
    ])
    expect(leaveHalf(patch, cab, first.session).save?.next.points.filter((p) => p.shape === 'y')).toHaveLength(1)
  })

  it('lands R on a half Y and keeps its item', () => {
    const cables = [...seed(), cable('source', 9, 0, 'console_local', 1, 0, { id: 90, pair_id: 90, shape: 'y', cable_item_id: 77 })]
    const { patch, cab } = rig(cables)
    const step = pressSquare(patch, cab, IDLE_SESSION, src(9), 'console_local:1<1')
    expect(step.session.ask).toBeNull()
    const batch = cableChanges(cables, writePatch(step.save!.next, patch, cables))
    expect(batch.remove).toEqual([90])
    expect(batch.add[0]).toMatchObject({ shape: 'y', cable_item_id: 77 })
    expect(batch.add[0].legs.map((l) => l.to_port)).toEqual([0, 1])
  })

  it('changes one side of a stereo channel and keeps the other', () => {
    const cables = [...seed(), cable('stagebox', 5, 6, 'channel', 8, 0, { id: 90, pair_id: 90, shape: 'y' }), cable('stagebox', 5, 7, 'channel', 8, 1, { id: 91, pair_id: 90, shape: 'y' })]
    const { patch, desk: table } = rig(cables)
    const { save, session } = pressSquare(patch, table, IDLE_SESSION, 'console_local:1>0', ch(8, 1))
    const next = (save ?? session.ask?.save)!.next
    expect(at(next, ch(8, 0))).toBe(jack(7))
    expect(at(next, ch(8, 1))).toBe('console_local:1>0')
  })
})

describe('a box', () => {
  const axes = (r: ReturnType<typeof rig>, search = '') => {
    const view = { folded: new Set<string>(), opened: new Set<string>(), search }
    return { cols: buildAxis(r.patch, r.desk.cols, 'in', view), rows: buildAxis(r.patch, r.desk.rows, 'out', view) }
  }
  const corner = (a: ReturnType<typeof axes>, r: string, c: string) => ({ x: a.cols.at.get(c)!, y: a.rows.at.get(r)! })

  it('selects patched points and patches a run over empty ones', () => {
    const r = rig(seed())
    const a = axes(r)
    expect(boxOver(r.patch, r.desk, a.cols, a.rows, corner(a, jack(2), ch(2)), corner(a, jack(5), ch(5)), false)).toMatchObject({ text: 'Selects 4 routes', w: 4, h: 4 })
    const empty = rig([])
    const b = axes(empty)
    const hit = boxOver(empty.patch, empty.desk, b.cols, b.rows, corner(b, jack(1), ch(1)), corner(b, jack(4), ch(4)), false)!
    expect(hit.text).toBe('Stagebox L 1–4 → ch 1–4: patches 4 one to one')
    expect(patchRun(empty.patch, empty.desk, IDLE_SESSION, hit.run).save?.next.points).toHaveLength(4)
  })

  it('refuses a run that would give a stereo channel one side', () => {
    const empty = rig([])
    const run = (legs: [number, string][]) => patchRun(empty.patch, empty.desk, IDLE_SESSION, legs.map(([n, to]) => ({ from: jack(n), to })))
    expect(run([[1, ch(7)], [2, ch(8)]]).session.note).toContain('Nothing patched. ')
    expect(run([[1, ch(7)], [2, ch(8)], [3, ch(8, 1)]]).save?.next.units.size).toBe(2)
  })

  it('says why a run cannot be patched while searching', () => {
    const empty = rig([])
    const a = axes(empty, 'spare')
    // The one channel left is too narrow for its box's name, so the name has column 0.
    const hit = boxOver(empty.patch, empty.desk, a.cols, a.rows, { x: 1, y: 1 }, { x: 1, y: 2 }, true)
    expect(hit?.run).toEqual([])
    expect(hit?.text).toContain('Clear the search')
  })

  it('unpatches only what the box was drawn over without asking', () => {
    const r = rig(seed())
    const step = unpatchBlock(r.patch, r.desk, hold({ groups: [...groups(r.patch, 1, 3)], unasked: [] }))
    expect(step.save?.text).toBe('Unpatched 3 routes.')
  })
})

describe('the save', () => {
  it('sends a shift as the rows that changed, and puts it back', () => {
    const cables = seed()
    const { patch } = rig(cables)
    const { next } = applyPlan(patch, planMove(patch, groups(patch, 2, 5), { end: 'from', by: 1 }, true))
    const after = writePatch(next, patch, cables)
    const batch = cableChanges(cables, after)
    expect(batch.set).toHaveLength(8)
    expect(batch.remove).toEqual([6])
    expect(batch.add).toEqual([])
    const undo = cableChanges(after, cables)
    expect(undo.set).toHaveLength(8)
    expect(undo.add).toEqual([{ shape: '', cable_item_id: 50, legs: [expect.objectContaining({ from_id: 6, to_port: 5 })] }])
    expect(samePatch(after, cables)).toBe(false)
    expect(samePatch(cables, [...cables].reverse())).toBe(true)
  })

  it('leaves a cable alone that it cannot draw', () => {
    const cables = [...seed(), cable('stagebox', 99, 0, 'channel', 7, 0)]
    const { patch } = rig(cables)
    expect(samePatch(writePatch(patch, patch, cables), cables)).toBe(true)
  })

  it('reads a stereo cable between stereo jacks as one square and writes both rows back', () => {
    const stereo = { kind: 'device' as const, inputs: [{ count: 1, connector: 'trs', width: 'stereo' as const, name: 'In' }], outputs: [], links: [], routes: [] }
    const amp = { ...di, id: 8, name: 'Amp', profile: stereo, input_port_count: 2, output_port_count: 0, link_port_count: 0 } as InputDevice
    const cables = [cable('source', 9, 0, 'device', 8, 0, { id: 90, pair_id: 90, shape: 'stereo' }), cable('source', 9, 1, 'device', 8, 1, { id: 91, pair_id: 90, shape: 'stereo' })]
    const { patch } = rig(cables, { devices: [amp] })
    expect(patch.points).toMatchObject([{ rows: [90, 91], shape: 'stereo' }])
    expect(samePatch(writePatch(patch, patch, cables), cables)).toBe(true)
  })

  it('finds the cables a save made', () => {
    expect(newGroups(seed(), [...seed(), cable('source', 5, 0, 'stagebox', 5, 7, { id: 70 })])).toEqual(['c70'])
  })

  it('starts from an empty patch', () => {
    const { model } = rig([])
    expect(writePatch(makePatch(model, []), makePatch(model, []), [])).toEqual([])
  })
})

describe('the axes', () => {
  const hiddenPorts = [4, 5, 6, 7].map((port) => ({ graph: 'input' as const, kind: 'stagebox' as const, ref_id: 5, side: 'both' as const, port }))
  const view = { folded: new Set<string>(), opened: new Set<string>(), search: '' }

  it('leaves out the jacks Flow hides, except patched ones', () => {
    const { patch, desk: table } = rig(seed().filter((c) => (c.from_kind === 'stagebox' ? c.from_port : c.to_port) < 5) as InputCable[], { hiddenPorts })
    expect(hiddenLines(patch, table.rows[0], 'out').map((l) => l.num)).toEqual(['6', '7', '8'])
    const rows = buildAxis(patch, table.rows, 'out', view)
    expect(rows.groups[0]).toMatchObject({ hidden: 3, total: 8 })
    expect(buildAxis(patch, table.rows, 'out', { ...view, opened: new Set(['stagebox:5']) }).groups[0].hidden).toBe(0)
  })

  it('folds a box to one line and opens it for a search', () => {
    const { patch, desk: table } = rig(seed())
    const folded = { ...view, folded: new Set(['stagebox:5', 'desk:1']) }
    expect(buildAxis(patch, table.rows, 'out', folded).foldedAt.get('stagebox:5')).toBe(0)
    expect(buildAxis(patch, table.cols, 'in', folded).size).toBe(1)
    expect(buildAxis(patch, table.cols, 'in', { ...folded, search: 'bass' }).items.map((i) => (i.head ? 'head' : i.line?.name))).toEqual(['head', 'ch 5 Bass'])
  })

  it('fits the table and steps the zoom', () => {
    expect(fitCell(390, 600, 40, 60)).toBeCloseTo(8.65, 1)
    expect(stepCell(32, 8, 1)).toBe(44)
    expect(stepCell(44, 8, 1)).toBeUndefined()
    expect(stepCell(16, 8, -1)).toBe(8)
  })

  it('gives a box name 44 px without taking more than half a neighbour', () => {
    const { patch, desk: table } = rig(seed())
    const rows = buildAxis(patch, table.rows, 'out', view)
    const head = (at: number) => boxAtTap(rows, 'out', 32, at, false)?.box.name
    expect(head(16)).toBe('Stagebox L')
    expect(head(37)).toBe('Stagebox L')
    expect(head(39)).toBeUndefined()
    expect(boxAtTap(buildAxis(patch, table.cols, 'in', view), 'in', 32, 40, false)).toBeUndefined()
    expect(boxAtTap(buildAxis(patch, table.cols, 'in', view), 'in', 32, 40, true)?.box.name).toBe('FOH')
  })

  it('scrolls only when it has to', () => {
    expect(scrollTo(0, 100, 20, 40, 10)).toBe(0)
    expect(scrollTo(0, 100, 90, 110, 10)).toBe(20)
    expect(scrollTo(50, 100, 20, 40, 10)).toBe(10)
  })
})

describe('keeping the place', () => {
  const view = { folded: new Set<string>(), opened: new Set<string>(), search: '' }
  it('keeps the first line in view where it was when a box above it folds', () => {
    const { patch, cab } = rig(seed())
    const before = buildAxis(patch, cab.rows, 'out', view)
    const after = buildAxis(patch, cab.rows, 'out', { ...view, folded: new Set(['sources']) })
    const below = linesOf(before).find((line) => line.box !== 'sources')!
    expect(stillShift(before, after, before.at.get(below.id)!)).toBe(after.at.get(below.id)! - before.at.get(below.id)!)
    expect(stillShift(before, before, 3)).toBe(0)
  })

  it('keeps a folded name under the finger, and an open one where it was', () => {
    const { patch, desk } = rig(seed())
    const local = 'console_local:1'
    const folded = buildAxis(patch, desk.rows, 'out', { ...view, folded: new Set([local]) })
    const group = folded.groups.find((candidate) => candidate.box.key === local)!
    expect(group.folded).toBe(true)
    expect(nameScroll(folded, 'out', 32, { key: local, start: 40, tap: 50 })).toBe(group.start * 32 - 40)
    expect(nameScroll(folded, 'out', 32, { key: local, start: 0, tap: 116 })).toBe(group.start * 32 - 100)
    expect(nameScroll(folded, 'out', 32, { key: 'nothing', start: 0 })).toBeUndefined()
  })
})

describe('a stage multi line carrying L+R (stage-multi-stereo-lines)', () => {
  const loom = { id: 3, event_id: 1, name: 'Loom', length_m: 30, channels: 8, connector_type: 'xlr', returns: 0, position_x: 0, position_y: 0, input_position_x: 0, input_position_y: 0 }
  const line = (dir: '<' | '>', n: number) => `stage_multi:3${dir}${n - 1}`

  it('runs a stereo jack onto one empty line when the same square is pressed again', () => {
    const { patch, cab } = rig(seed(), { stageMultis: [loom] })
    const first = pressSquare(patch, cab, IDLE_SESSION, src(9), line('<', 5))
    expect(first.save).toBeUndefined()
    expect(first.session.half).not.toBeNull()
    const second = pressSquare(patch, cab, first.session, src(9), line('<', 5))
    // The bar's "Carry L+R on Loom 5" button does the same as the second press.
    expect(bothOnLine(patch, cab, first.session).save?.next.points).toEqual(second.save!.next.points)
    const batch = cableChanges(seed(), writePatch(second.save!.next, patch, seed()))
    expect(batch.add).toEqual([
      {
        shape: 'stereo',
        cable_item_id: undefined,
        legs: [
          { from_kind: 'source', from_id: 9, from_port: 0, to_kind: 'stage_multi', to_id: 3, to_port: 4 },
          { from_kind: 'source', from_id: 9, from_port: 1, to_kind: 'stage_multi', to_id: 3, to_port: 4 },
        ],
      },
    ])
  })

  it('refuses a stereo cable out of a line nothing is cabled into yet', () => {
    const { model, patch } = rig(seed(), { stageMultis: [loom] })
    const empty = model.lines.get(line('>', 6))!
    expect(empty).toMatchObject({ shape: 'mono', line: true })
    const amp = { ...model.lines.get('device:7<0')!, kind: 'device', shape: 'jack' as const, name: 'Amp In' }
    expect(refusal(patch, empty, amp)).toBe('Nothing is cabled into Loom 6 yet. A line takes its width from the source that feeds it: cable the source into Loom 6 first.')
  })

  it('walks R back to R through the line, when L and R come from different outputs', () => {
    const stereoOut = { kind: 'device' as const, inputs: [{ count: 2, connector: 'xlr', width: 'mono' as const, name: 'In' }], outputs: [{ count: 1, connector: 'xlr', width: 'stereo' as const, name: 'Out' }], links: [], routes: [{ from: 0, to: 'out', port: 0 }, { from: 1, to: 'out', port: 1 }] }
    const wedge = { kind: 'device' as const, inputs: [{ count: 1, connector: 'xlr', width: 'mono' as const, name: 'In' }], outputs: [], links: [], routes: [] }
    const amp = { id: 20, event_id: 1, name: 'Amp', profile: stereoOut, input_port_count: 2, output_port_count: 2, link_port_count: 0 }
    const wedges = [21, 22].map((id) => ({ id, event_id: 1, name: `Wedge ${id}`, profile: wedge, input_port_count: 1, output_port_count: 0, link_port_count: 0 }))
    const mix = (id: number, n: number) => ({ id, event_id: 1, output_number: n, output_name: `Mix ${n}`, output_type: 'monitor', width: 'mono' as const, console_id: 1 })
    const ret = (n: number) => `stage_multi:3>${n - 1}`
    const cables = [
      cable('mixer', 31, 0, 'device', 20, 0, { id: 90 }),
      cable('mixer', 32, 0, 'device', 20, 1, { id: 91 }),
      cable('device', 20, 0, 'stage_multi', 3, 2, { id: 92, pair_id: 92, shape: 'stereo' }),
      cable('device', 20, 1, 'stage_multi', 3, 2, { id: 93, pair_id: 92, shape: 'stereo' }),
      cable('stage_multi', 3, 2, 'device', 21, 0, { id: 94, pair_id: 94, shape: 'y' }),
      cable('stage_multi', 3, 2, 'device', 22, 0, { id: 95, pair_id: 94, shape: 'y' }),
    ]
    const model = buildOutputMatrix({ outputs: [mix(31, 1), mix(32, 2)], devices: [amp, ...wedges] as never, stageboxes: [], stageMultis: [{ ...loom, returns: 4 }], consoles: [desk], cables: cables as never, hiddenPorts: [] })
    const patch = readPatch(model, cables)
    expect(model.lines.get(ret(3))).toMatchObject({ shape: 'jack', ports: [2, 2] })
    expect(patch.points.filter((point) => point.from === ret(3)).map((point) => point.role)).toEqual(['L', 'R'])
    expect(originOf(patch, model.lines.get('device:21<0')!)?.name).toBe('Mix 1')
    expect(originOf(patch, model.lines.get('device:22<0')!)?.name).toBe('Mix 2')
  })

  it('reads a stereo line as one stereo jack and sends it on as a Y', () => {
    const cables = [
      ...seed(),
      cable('source', 9, 0, 'stage_multi', 3, 4, { id: 80, pair_id: 80, shape: 'stereo' }),
      cable('source', 9, 1, 'stage_multi', 3, 4, { id: 81, pair_id: 80, shape: 'stereo' }),
    ]
    const { model, patch, cab } = rig(cables, { stageMultis: [loom] })
    expect(model.lines.get(line('>', 5))).toMatchObject({ shape: 'jack', ports: [4, 4] })
    expect(model.lines.get(line('>', 6))).toMatchObject({ shape: 'mono', line: true })
    const into = patch.points.filter((point) => point.to === line('<', 5))
    expect(into).toHaveLength(1)
    expect(into[0]).toMatchObject({ shape: 'stereo', role: undefined, rows: [80, 81] })
    // The line reads as its L side, as the stereo jack feeding it does.
    expect(patch.feeds.get(line('<', 5))).toBe('source:9>0')

    const first = pressSquare(patch, cab, IDLE_SESSION, line('>', 5), 'console_local:1<2')
    const second = pressSquare(patch, cab, first.session, line('>', 5), 'console_local:1<3')
    const batch = cableChanges(cables, writePatch(second.save!.next, patch, cables))
    expect(batch.add).toEqual([
      {
        shape: 'y',
        cable_item_id: undefined,
        legs: [
          { from_kind: 'stage_multi', from_id: 3, from_port: 4, to_kind: 'console_local', to_id: 1, to_port: 2 },
          { from_kind: 'stage_multi', from_id: 3, from_port: 4, to_kind: 'console_local', to_id: 1, to_port: 3 },
        ],
      },
    ])
  })
})
