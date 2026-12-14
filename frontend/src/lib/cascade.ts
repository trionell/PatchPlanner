import type { AudioPatchOutput, DeskModel, InputChannel, RowMove, StripPool } from '../types'
import { poolOf, stripWidth } from './deskStrips'

/**
 * Putting a row on a number another row holds (Slice 50).
 *
 * One planner for typing and dragging, and the only one: the server checks the result
 * and not the method, so what a drag previews is what a save writes.
 *
 * Every number here is a strip. `w` is how many the row covers — 2 for a stereo pair on
 * X32 · M32, and for an old linked row on Generic.
 */
export interface LaneRow {
  id: number
  name: string
  n: number
  w: number
}

/** A save refused for a number the planner did not type: someone else moved the row. */
export const LIST_CHANGED = 'The list changed while this was open. Nothing was saved. Save again to keep your edits.'

/** The rows that share a run of numbers: one desk's channels, its aux inputs, or its outputs. */
export interface Lane {
  rows: LaneRow[]
  /** The last number, `Infinity` where the model sets none. */
  cap: number
  /** X32 · M32: a two-strip row starts on an odd number. */
  pairs: boolean
  prefix: 'Ch' | 'Aux' | 'Out'
  noun: 'channel' | 'output'
}

export type Mover = Pick<LaneRow, 'id' | 'name' | 'w'>

export interface CascadePlan {
  moves: Map<number, number>
  /** The order could not be kept: single channels pass the pairs in the way. */
  over: boolean
}

export function channelLane(model: DeskModel, channels: InputChannel[], pool: StripPool): Lane {
  return {
    rows: sortRows(
      channels
        .filter((channel) => poolOf(channel) === pool)
        .map((channel) => ({ id: channel.id, name: channel.channel_name || 'an unnamed channel', n: channel.channel_number, w: stripWidth(model, channel) })),
    ),
    cap: pool === 'aux' ? model.aux_in : model.engine === 'generic' ? Infinity : model.strips,
    pairs: model.engine === 'x32',
    prefix: pool === 'aux' ? 'Aux' : 'Ch',
    noun: 'channel',
  }
}

/** No model limits outputs, and a stereo output takes one number. */
export function outputLane(outputs: AudioPatchOutput[]): Lane {
  return {
    rows: sortRows(outputs.map((output) => ({ id: output.id, name: output.output_name || 'an unnamed output', n: output.output_number, w: 1 }))),
    cap: Infinity,
    pairs: false,
    prefix: 'Out',
    noun: 'output',
  }
}

const sortRows = (rows: LaneRow[]) => rows.sort((a, b) => a.n - b.n || a.id - b.id)
const covers = (row: { n: number; w: number }, s: number) => row.n <= s && s < row.n + row.w
const legal = (lane: Lane, w: number, to: number) => to >= 1 && to + w - 1 <= lane.cap && !(lane.pairs && w === 2 && to % 2 === 0)

/**
 * Who moves where when `me` takes `to`, or null when nothing makes room.
 *
 * The others keep their order and move only as far as they must, soaking up free numbers:
 * toward the number `me` left and never past it, then higher, then lower, and for a pair
 * landing on two singles one each way. A pair that would start on an even number goes one
 * further, which is what leaves a channel empty. Only when all of that fails do singles
 * step over pairs.
 */
export function planMove(lane: Lane, me: Mover, to: number): CascadePlan | null {
  // Rows stored on one number travel as one group.
  const groups: { n: number; w: number; ids: number[] }[] = []
  for (const row of lane.rows) {
    if (row.id === me.id) continue
    const last = groups[groups.length - 1]
    if (last && last.n === row.n) {
      last.ids.push(row.id)
      last.w = Math.max(last.w, row.w)
    } else groups.push({ n: row.n, w: row.w, ids: [row.id] })
  }

  const end = to + me.w - 1
  const hit = groups.map((group, index) => (group.n <= end && group.n + group.w > to ? index : -1)).filter((index) => index >= 0)
  if (hit.length === 0) return { moves: new Map(), over: false }
  const first = hit[0]
  const last = hit[hit.length - 1]
  const keeping = (moves: Map<number, number>): CascadePlan => ({ moves, over: false })

  const higher = (from: number, before?: Map<number, number>) => {
    const moves = new Map(before)
    let next = end + 1
    for (const group of groups.slice(from)) {
      if (group.n >= next) break
      const n = lane.pairs && group.w === 2 && next % 2 === 0 ? next + 1 : next
      if (n + group.w - 1 > lane.cap) return null
      group.ids.forEach((id) => moves.set(id, n))
      next = n + group.w
    }
    return moves
  }
  const lower = (from: number, floor: number) => {
    const moves = new Map<number, number>()
    let top = to - 1
    for (let i = from; i >= 0; i--) {
      const group = groups[i]
      if (group.n + group.w - 1 <= top) break
      let n = top - group.w + 1
      if (lane.pairs && group.w === 2 && n % 2 === 0) n--
      if (n < floor) return null
      group.ids.forEach((id) => moves.set(id, n))
      top = n - 1
    }
    return moves
  }

  const from = leftNumber(lane, me)
  if (from != null && from < to) {
    const closed = lower(last, from)
    if (closed) return keeping(closed)
  }
  // A row that came down the list leaves its number above, so higher is toward it.
  const up = higher(first)
  if (up) return keeping(up)
  const down = lower(last, 1)
  if (down) return keeping(down)
  for (let split = first + 1; split <= last; split++) {
    const below = lower(split - 1, 1)
    const both = below && higher(split, below)
    if (both) return keeping(both)
  }
  const passed = lane.pairs ? stepOver(lane, me, to) : null
  return passed && { moves: passed, over: true }
}

/** The number `me` leaves behind, if it leaves one: not another desk's, past the end, or shared. */
function leftNumber(lane: Lane, me: Mover): number | null {
  const own = lane.rows.find((row) => row.id === me.id)
  if (!own || own.n < 1 || own.n > lane.cap) return null
  return lane.rows.some((row) => row.id !== me.id && covers(row, own.n)) ? null : own.n
}

/** The last resort on X32 · M32: pairs move by whole blocks or not at all, and singles hop over them. */
function stepOver(lane: Lane, me: Mover, to: number): Map<number, number> | null {
  const at = new Map<number, LaneRow[]>()
  for (const row of lane.rows) {
    if (row.id === me.id) continue
    for (let s = row.n; s < row.n + row.w; s++) at.set(s, [...(at.get(s) ?? []), row])
  }
  const inRange = (s: number) => s >= 1 && s <= lane.cap
  const free = (s: number) => inRange(s) && !at.has(s)
  const hasPair = (s: number) => (at.get(s) ?? []).some((row) => row.w === 2)
  const blockOf = (s: number) => (s % 2 ? s : s - 1)
  const moves = new Map<number, number>()
  const put = (s: number, n: number) => (at.get(s) ?? []).forEach((row) => moves.set(row.id, n))

  const from = leftNumber(lane, me)
  const left = from != null && from !== to && (me.w === 2 ? free(blockOf(from)) && free(blockOf(from) + 1) : true)
  const dir = left && from < to ? -1 : 1

  if (me.w === 2) {
    let block = to
    while (!(free(block) && free(block + 1))) {
      const next = block + 2 * dir
      if (!inRange(next) || !inRange(next + 1)) return null
      for (const s of [block, block + 1]) (at.get(s) ?? []).forEach((row) => row.n === s && moves.set(row.id, s + 2 * dir))
      block = next
    }
    return moves
  }

  const push = (start: number) => {
    let s = start
    while (!free(s)) {
      let next = s + dir
      while (inRange(next) && hasPair(next)) next += dir
      if (!inRange(next)) return false
      put(s, next)
      s = next
    }
    return true
  }
  if (!hasPair(to)) return push(to) ? moves : null

  // A single on a pair: the pairs give way by one block, and the singles they land on
  // take what is left over.
  let block = blockOf(to)
  const other = to === block ? block + 1 : block
  while (hasPair(block)) {
    const next = block + 2 * dir
    if (!inRange(next) || !inRange(next + 1)) return null
    ;(at.get(block) ?? []).forEach((row) => row.w === 2 && moves.set(row.id, next))
    block = next
  }
  const near = dir === 1 ? block : block + 1
  const far = dir === 1 ? block + 1 : block
  put(near, other)
  if (at.has(near) && at.has(far)) return push(far) ? moves : null
  put(far, other)
  return moves
}

/* ---------- what the question says ---------- */

export const span = (n: number, w: number) => (w > 1 ? `${n}–${n + w - 1}` : `${n}`)
const list = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)
const landed = (row: LaneRow, plan: CascadePlan) => plan.moves.get(row.id) ?? row.n

/** Strips a moved pair leaves empty, and whether the saved row landed on that pair. */
function emptied(lane: Lane, me: Mover, to: number, plan: CascadePlan): { s: number; pair: LaneRow; split: boolean }[] {
  if (plan.over || !lane.pairs) return []
  return lane.rows
    .filter((row) => row.id !== me.id && row.w === 2 && plan.moves.has(row.id))
    .flatMap((pair) =>
      [pair.n, pair.n + 1]
        .filter((s) => !taken(lane, me, to, plan, s))
        .map((s) => ({ s, pair, split: s + 1 === to || s === to + me.w })),
    )
    .sort((a, b) => a.s - b.s)
}

const taken = (lane: Lane, me: Mover, to: number, plan: CascadePlan, s: number) =>
  covers({ n: to, w: me.w }, s) || lane.rows.some((row) => row.id !== me.id && covers({ n: landed(row, plan), w: row.w }, s))

/** The strips the saved row left that nobody took. */
function leftEmpty(lane: Lane, me: Mover, to: number, plan: CascadePlan): string {
  const own = lane.rows.find((row) => row.id === me.id)
  if (!own) return ''
  const open = Array.from({ length: own.w }, (_, i) => own.n + i).filter((s) => s <= lane.cap && !taken(lane, me, to, plan, s))
  return open.length === 0 ? '' : span(open[0], open.length)
}

/** The pairs another channel ends up on the other side of. */
function passedPairs(lane: Lane, me: Mover, plan: CascadePlan): string {
  const rows = lane.rows.filter((row) => row.id !== me.id)
  const names = rows
    .filter((pair) => pair.w === 2 && rows.some((row) => row !== pair && (row.n - pair.n) * (landed(row, plan) - landed(pair, plan)) < 0))
    .map((pair) => `${pair.name} (${span(pair.n, 2)})`)
  return names.length > 2 ? `${names[0]} and ${names.length - 1} more pairs` : list(names)
}

export interface MoveQuestion {
  over: boolean
  /** "Ch 12 is Gtr Sara's." */
  taken: string
  /** What happens, and what stays empty. */
  text: string
  /** Every row that moves, in order. */
  list: { id: number; name: string; from: string; to: string }[]
  /** The same moves with neighbours that travel together written as one range. */
  runs: { from: string; to: string }[]
  moves: RowMove[]
}

/**
 * The question a save onto `to` raises, or null when it raises none: the number is free, or
 * it is not one this row could have, or nothing makes room. The last two are the server's
 * refusal to give, in its words and with its fix.
 */
export function moveQuestion(lane: Lane, me: Mover, to: number): MoveQuestion | null {
  if (!legal(lane, me.w, to)) return null
  const plan = planMove(lane, me, to)
  if (!plan || plan.moves.size === 0) return null

  const moving = lane.rows.filter((row) => plan.moves.has(row.id))
  const count = moving.length
  const nouns = `${count} ${lane.noun}${count === 1 ? '' : 's'}`
  const holders = lane.rows.filter((row) => row.id !== me.id && row.n < to + me.w && row.n + row.w > to)

  const said: string[] = []
  if (plan.over) {
    const used = lane.rows.reduce((sum, row) => sum + row.w, 0)
    said.push(`The order cannot be kept without ${used < lane.cap ? 'another' : 'a'} free channel. ${nouns} can move if they step over ${passedPairs(lane, me, plan)}.`)
  } else {
    said.push(`${nouns} ${count === 1 ? 'moves' : 'move'} to make room for ${me.name}.`)
    const holes = emptied(lane, me, to, plan)
    if (holes.length === 1) {
      said.push(`${lane.prefix} ${holes[0].s} stays empty so ${holes[0].pair.name} ${holes[0].split ? 'can stay a pair' : 'starts on an odd number'}.`)
    } else if (holes.length > 1) {
      const which = holes.length <= 4 ? ` (${holes.map((hole) => hole.s).join(', ')})` : ''
      said.push(`${holes.length} channels stay empty${which} so stereo pairs start on odd numbers.`)
    }
  }
  const left = leftEmpty(lane, me, to, plan)
  if (left) said.push(`${lane.prefix} ${left}, where it was, stays empty.`)

  const runs: { n: number; to: number; w: number }[] = []
  for (const row of moving) {
    const next = landed(row, plan)
    const last = runs[runs.length - 1]
    if (last && row.n < last.n + last.w && last.to - last.n === next - row.n) continue // stored on the same number
    if (last && last.n + last.w === row.n && last.to + last.w === next) last.w += row.w
    else runs.push({ n: row.n, to: next, w: row.w })
  }

  return {
    over: plan.over,
    taken: `${lane.prefix} ${span(to, me.w)} is ${list(holders.map((row) => `${row.name}'s`))}.`,
    text: said.join(' '),
    list: moving.map((row) => ({ id: row.id, name: row.name, from: span(row.n, row.w), to: span(landed(row, plan), row.w) })),
    runs: runs.map((run) => ({ from: span(run.n, run.w), to: span(run.to, run.w) })),
    moves: moving.map((row) => ({ id: row.id, from: row.n, number: landed(row, plan) })),
  }
}

/* ---------- dragging ---------- */

/** A run of free numbers, on the line between two rows: a place to drop. */
export interface LaneGap {
  /** The number a drop here gives: the first that fits. */
  n: number
  text: string
  row: number
  side: 'top' | 'bottom'
}

export function laneGaps(lane: Lane, me: LaneRow): LaneGap[] {
  const gaps: LaneGap[] = []
  const add = (start: number, stop: number, row: number, side: LaneGap['side']) => {
    const fits = (n: number) => legal(lane, me.w, n) && !covers(me, n) && !covers(me, n + me.w - 1)
    let n = start
    while (n + me.w - 1 <= stop && !fits(n)) {
      n++
      if (n > start + 4) return
    }
    if (n + me.w - 1 > stop) return
    gaps.push({ n, text: stop === Infinity ? `${n} up free` : `${span(n, stop - n + 1)} free`, row, side })
  }
  let end = 0
  lane.rows.forEach((row, index) => {
    if (index === 0 && row.n > 1) add(1, row.n - 1, row.id, 'top')
    end = Math.max(end, row.n + row.w - 1)
    const next = lane.rows[index + 1]
    add(end + 1, Math.min(lane.cap, next ? next.n - 1 : Infinity), row.id, 'bottom')
  })
  return gaps
}

/** The number a drop on `row` gives, or null when that is where `me` already is. */
export function dropNumber(lane: Lane, me: LaneRow, row: LaneRow): number | null {
  if (row.id === me.id) return null
  let to = row.n > me.n ? row.n + row.w - 1 : row.n
  if (lane.pairs && me.w === 2) to = row.n % 2 ? row.n : row.n - 1
  return to === me.n || !legal(lane, me.w, to) ? null : to
}

/** Where the line goes: between the neighbours the held row will have. */
export function landingLine(lane: Lane, me: Mover, to: number, plan: CascadePlan): { row: number; side: 'top' | 'bottom' } | null {
  const rows = lane.rows.filter((row) => row.id !== me.id).sort((a, b) => landed(a, plan) - landed(b, plan))
  if (rows.length === 0) return null
  const above = rows.filter((row) => landed(row, plan) < to).pop()
  return above ? { row: above.id, side: 'bottom' } : { row: rows[0].id, side: 'top' }
}

/** The few words on the drop line after the number. */
export function dropNote(lane: Lane, me: Mover, to: number, plan: CascadePlan): string {
  if (plan.moves.size === 0) return 'free'
  if (plan.over) return `steps over ${passedPairs(lane, me, plan)} · asks first`
  const holes = emptied(lane, me, to, plan)
  const empty = holes.length === 1 ? ` · ${holes[0].s} stays empty` : holes.length > 1 ? ` · ${holes.length} stay empty` : ''
  return `moves ${plan.moves.size}${empty}`
}
