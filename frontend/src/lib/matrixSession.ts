import {
  applyPlan,
  behindBlock,
  briefEffects,
  cableName,
  changeSide,
  countCables,
  feedNames,
  hasEffects,
  inTable,
  isBillable,
  isMoved,
  mateOf,
  patchPoints,
  planMove,
  plural,
  rangeName,
  refusal,
  unpatchPoints,
  type Change,
  type Effects,
  type Move,
  type NewPoint,
  type Patch,
  type Plan,
  type Point,
} from './matrix'
import type { Axis } from './matrixAxis'
import type { Line, MatrixTable } from './matrixModel'

/**
 * What the planner is in the middle of, and what each act does to it. Pure, as the
 * cable click machine is: a state and an act in, the next state and at most one
 * save out. The desk and the phone share it, and differ only in how an act is made.
 */

export interface Block {
  groups: string[]
  /** Squares of a selected cable that were outside the box: they move too, but were not asked for. */
  unasked: string[]
}

export interface Session {
  block: Block | null
  move: Move
  along: boolean
  /** A Y with L chosen, waiting for R. Nothing is saved yet. */
  half: { from: string; to: string; stereo: string; left: string; end: 'from' | 'to'; note?: string } | null
  /** `at` is the square a click asked from, so a second click there answers it. */
  ask: (Question & { save: Save; at?: string }) | null
  /** Why something did not happen; amber. */
  note: string
  /** What just happened. */
  message: string
}

export interface Question {
  effects: Effects
  /** The accepting button: "Replace", "Move 39, remove 1". */
  verb: string
  legs?: NewPoint[]
}

export interface Save {
  next: Patch
  text: string
}

export interface Step {
  session: Session
  save?: Save
}

const STILL: Move = { end: 'from', by: 0 }
export const IDLE_SESSION: Session = { block: null, move: STILL, along: false, half: null, ask: null, note: '', message: '' }

const line = (patch: Patch, id: string) => patch.model.lines.get(id) as Line
export const says = (message: string): Session => ({ ...IDLE_SESSION, message })

/** One action, at most one question: it saves unless it changes something else too. */
function attempt(session: Session, change: Change, verb: string, text: string): Step {
  const save = { next: change.next, text }
  if (!hasEffects(change.effects)) return { session: { ...session, ask: null, half: null, note: '', message: '' }, save }
  return { session: { ...session, half: null, note: '', message: '', ask: { effects: change.effects, verb, legs: change.legs, save } } }
}

export function accept(session: Session): Step {
  return session.ask ? { session: { ...session, ask: null }, save: session.ask.save } : { session }
}

/** Back from a question to where it was asked; otherwise out of whatever is held. */
export function back(session: Session): Session {
  return session.ask ? { ...session, ask: null, note: '' } : IDLE_SESSION
}

/* ---- one square ---- */

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

function patchAs(patch: Patch, table: MatrixTable, session: Session, cables: NewPoint[][], onto?: string): Step {
  const change = patchPoints(patch, cables, onto)
  const legs = cables.flat()
  const billable = legs.some((leg) => isBillable(patch, leg)) && !onto
  const one = cables.length === 1
  const feeds = one && cables[0].length === 1 ? feedNames(change.next, legs[0].from) : []
  const done = feeds.length > 1 ? `${line(patch, legs[0].from).name} now feeds ${list(feeds)}.` : `Patched ${one ? cableName(patch, legs) : plural(cables.length, table.noun)}.`
  const unpicked = !billable ? '' : one ? ' No cable picked for the rental order yet.' : ' None has a cable picked for the rental order yet.'
  return attempt(session, change, change.effects.removed.length > 0 ? 'Replace' : 'Patch', done + unpicked)
}

/** What a click on a square does, which is also what the phone's button does to the aimed one. */
export function pressSquare(patch: Patch, table: MatrixTable, session: Session, from: string, to: string): Step {
  const at = `${from} ${to}`
  // The same square again is the question's button, where the mouse already is.
  if (session.ask?.at === at) return accept(session)
  if (session.block || session.ask) return { session: IDLE_SESSION }
  const step = pressOne(patch, table, session, from, to)
  return step.session.ask ? { ...step, session: { ...step.session, ask: { ...step.session.ask, at } } } : step
}

function pressOne(patch: Patch, table: MatrixTable, session: Session, from: string, to: string): Step {
  const quiet: Session = { ...session, message: '', note: '' }
  const f = line(patch, from)
  const t = line(patch, to)
  const hit = patch.points.find((point) => point.from === from && point.to === to)
  if (hit) {
    return attempt({ ...quiet, half: null }, unpatchPoints(patch, new Set([hit.id])), 'Unpatch', `Unpatched ${cableName(patch, patch.units.get(hit.group) as Point[])}.`)
  }
  const bad = refusal(patch, f, t)
  if (bad) return { session: { ...quiet, note: session.half ? bad : '' } }
  if (f.shape === 'mono' && t.shape === 'mono') return patchAs(patch, table, quiet, [[{ from, to, shape: 'mono' }]])
  if (f.shape !== 'mono' && t.shape !== 'mono') {
    if (f.shape === 'jack' && t.shape === 'jack') return patchAs(patch, table, quiet, [[{ from, to, shape: 'stereo' }]])
    const pair = f.shape === 'pair' ? f : t
    const sides = pair.role === 'L' ? [pair, mateOf(patch, pair)] : [mateOf(patch, pair), pair]
    return patchAs(patch, table, quiet, [sides.map((side): NewPoint => ({ from: f === pair ? side.id : from, to: t === pair ? side.id : to, shape: 'stereo', role: side.role }))])
  }

  /* Stereo meets mono: a Y, L first. */
  const end = f.shape !== 'mono' ? 'from' : 'to'
  const stereo = end === 'from' ? f : t
  const mono = end === 'from' ? t : f
  const left = stereo.role === 'R' ? mateOf(patch, stereo) : stereo
  const right = stereo.shape === 'pair' ? mateOf(patch, left) : stereo
  const leg = (side: Line, role: 'L' | 'R', other: string): NewPoint => (end === 'from' ? { from: side.id, to: other, shape: 'y', role } : { from: other, to: side.id, shape: 'y', role })

  if (session.half) {
    const half = session.half
    if (half.end !== end || half.stereo !== left.id || (stereo.shape === 'pair' && stereo.role !== 'R')) {
      return { session: { ...quiet, note: `Pick R on the same line.` } }
    }
    /* The same empty multi line again: both sides ride it, one stereo cable. */
    if (mono.id === half.left && mono.line && stereo.shape === 'jack') return patchAs(patch, table, quiet, [[{ from: half.from, to: half.to, shape: 'stereo' }]])
    if (mono.id === half.left) return { session: { ...quiet, note: 'The R leg needs a jack of its own; L is already on this one.' } }
    return patchAs(patch, table, quiet, [[leg(left, 'L', half.left), leg(right, 'R', mono.id)]])
  }
  if (end === 'to' && stereo.shape === 'pair') {
    const legs = changeSide(patch, stereo, from)
    if (legs === 'same') return { session: { ...quiet, note: `${mateOf(patch, stereo).label} is already on ${f.name}. The R leg needs a jack of its own.` } }
    if (legs) return patchAs(patch, table, quiet, [legs])
  }
  const open = patch.points.find((point) => point.shape === 'y' && point[end] === left.id && patch.units.get(point.group)?.length === 1)
  /* A desk output may feed several, so a click on its L line starts another Y. */
  if (open && !(stereo.shape === 'pair' && stereo.role === 'L')) return patchAs(patch, table, quiet, [[leg(right, 'R', mono.id)]], open.group)
  if (stereo.role === 'R') return { session: { ...quiet, note: `L goes first: ${left.label}, then R.` } }
  return { session: { ...quiet, half: { from, to, stereo: left.id, left: mono.id, end } } }
}

/** Whether a Y waiting for R may instead run both sides into the empty multi line its L is on. */
export function halfCarriesBoth(patch: Patch, half: NonNullable<Session['half']>): boolean {
  return !!line(patch, half.left).line && line(patch, half.stereo).shape === 'jack'
}

/** "Carry L+R on <line>": both sides into the one empty multi line, a stereo cable. */
export function bothOnLine(patch: Patch, table: MatrixTable, session: Session): Step {
  const half = session.half
  if (!half || !halfCarriesBoth(patch, half)) return { session }
  return patchAs(patch, table, session, [[{ from: half.from, to: half.to, shape: 'stereo' }]])
}

export function leaveHalf(patch: Patch, table: MatrixTable, session: Session): Step {
  if (!session.half) return { session }
  return patchAs(patch, table, session, [[{ from: session.half.from, to: session.half.to, shape: 'y', role: 'L' }]])
}

/** The line while a Y waits for R. */
export function halfText(patch: Patch, half: NonNullable<Session['half']>, verb: 'Click' | 'Aim at'): { lead: string; stereo: string; rest: string } {
  const stereo = line(patch, half.stereo)
  const routing = !isBillable(patch, half)
  const where = stereo.shape === 'pair' ? (routing ? 'a square on the R line' : 'a mono jack on the R line') : 'a mono jack'
  const left = line(patch, half.left)
  const again = left.line && stereo.shape === 'jack' ? `, or the same square again to run both sides on ${left.name}` : ''
  return { lead: routing ? 'Routing' : 'Y cable from', stereo: stereo.pair ?? stereo.name, rest: `: L is on ${left.name}. ${verb} ${where} for R${again}.` }
}

/* ---- a box ---- */

export interface BoxHit {
  /** In lines: the corner, and how many across and down. */
  x: number
  y: number
  w: number
  h: number
  block: Block | null
  /** Empty squares, patched one to one from the top left corner. */
  run: { from: string; to: string }[]
  text: string
}

/** What a box over these positions means, its corners included. */
export function boxOver(patch: Patch, table: MatrixTable, cols: Axis, rows: Axis, a: { x: number; y: number }, b: { x: number; y: number }, searching: boolean): BoxHit | null {
  const within = (axis: Axis, p: number, q: number) => axis.items.filter((item) => item.line && item.pos >= Math.min(p, q) && item.pos <= Math.max(p, q))
  const across = within(cols, a.x, b.x)
  const down = within(rows, a.y, b.y)
  if (across.length === 0 || down.length === 0) return null
  const to = new Set(across.map((item) => (item.line as Line).id))
  const from = new Set(down.map((item) => (item.line as Line).id))
  const inside = (point: Point) => from.has(point.from) && to.has(point.to)
  const groups = new Set(patch.points.filter(inside).map((point) => point.group))
  const rect = { x: across[0].pos, y: down[0].pos, w: across[across.length - 1].pos + 1 - across[0].pos, h: down[down.length - 1].pos + 1 - down[0].pos }
  if (groups.size > 0) {
    const unasked = patch.points.filter((point) => groups.has(point.group) && !inside(point)).map((point) => point.id)
    return { ...rect, block: { groups: [...groups], unasked }, run: [], text: `Selects ${plural(groups.size, table.noun)}` }
  }
  if (searching) return { ...rect, block: null, run: [], text: 'Clear the search to patch a run: it hides lines between these.' }
  /* A mix takes many sources and a source feeds many mixes, so a box fills, less what can never join (D4). */
  if (across.every((item) => item.line?.gathers) && down.every((item) => item.line?.many)) {
    const run = down.flatMap((row) => across.flatMap((col) => (refusal(patch, row.line as Line, col.line as Line) ? [] : [{ from: (row.line as Line).id, to: (col.line as Line).id }])))
    const text = run.length === 0 ? 'Nothing here can be routed.' : `${rangeName(patch, run.map((leg) => leg.from))} → ${rangeName(patch, run.map((leg) => leg.to))}: patches ${run.length}`
    return { ...rect, block: null, run, text }
  }
  const run = Array.from({ length: Math.min(across.length, down.length) }, (_, i) => ({ from: (down[i].line as Line).id, to: (across[i].line as Line).id }))
  const text = `${rangeName(patch, run.map((leg) => leg.from))} → ${rangeName(patch, run.map((leg) => leg.to))}: patches ${run.length} one to one`
  return { ...rect, block: null, run, text }
}

export const hold = (block: Block): Session => ({ ...IDLE_SESSION, block })

/** Patches a run, or nothing at all when one of its squares cannot be. */
export function patchRun(patch: Patch, table: MatrixTable, session: Session, run: { from: string; to: string }[]): Step {
  const cables: NewPoint[][] = []
  for (let i = 0; i < run.length; i++) {
    const { from, to } = run[i]
    const f = line(patch, from)
    const t = line(patch, to)
    const bad = refusal(patch, f, t)
    if (bad) return { session: { ...IDLE_SESSION, note: `Nothing patched. ${bad}` } }
    if (f.shape === 'mono' && t.shape === 'mono') {
      cables.push([{ from, to, shape: 'mono' }])
      continue
    }
    if (f.shape === 'jack' && t.shape === 'jack') {
      cables.push([{ from, to, shape: 'stereo' }])
      continue
    }
    const end = f.shape === 'pair' ? 'from' : 'to'
    const pair = end === 'from' ? f : t
    const next = run[i + 1]
    if (pair.shape === 'pair' && pair.role === 'L' && (end === 'from' ? t : f).shape === 'mono' && next?.[end] === mateOf(patch, pair).id && line(patch, next[end === 'from' ? 'to' : 'from']).shape === 'mono') {
      cables.push([
        { from, to, shape: 'y', role: 'L' },
        { ...next, shape: 'y', role: 'R' },
      ])
      i++
      continue
    }
    const stereo = f.shape !== 'mono' ? f : t
    return { session: { ...IDLE_SESSION, note: `Nothing patched. ${stereo.name} is stereo, and this run would give it one side. Patch it by itself, or draw the box over both its sides.` } }
  }
  return patchAs(patch, table, session, cables)
}

/* ---- a held block ---- */

const groupsOf = (session: Session) => new Set(session.block?.groups)

export function planOf(patch: Patch, session: Session): Plan | null {
  return session.block ? planMove(patch, groupsOf(session), session.move, session.along) : null
}

/** One step with an arrow. The block stops at the end of its box and never leaves it. */
export function stepBlock(patch: Patch, session: Session, end: 'from' | 'to', by: 1 | -1, searching: boolean): Session {
  if (!session.block) return session
  if (searching) return { ...session, note: SEARCHING }
  const was = session.move.end === end && !session.move.box ? session.move.by : 0
  const move: Move = { end, by: was + by }
  const plan = planMove(patch, groupsOf(session), move, session.along)
  if (!plan.moved.some((point) => point.off)) return { ...session, move, ask: null, note: '' }
  return { ...session, move: { end, by: was }, ask: null, note: `${(plan.bad ?? '').replace(/, so .*/, '')}. The block stops here.` }
}

export const SEARCHING = 'Clear the search to move a block: it hides lines the block would land on.'

/** Where a drag has the block: in its box, or over another. */
export function carryBlock(patch: Patch, session: Session, move: Move): Session {
  if (!session.block) return session
  const over = move.box && planMove(patch, groupsOf(session), move, session.along).moved.some((point) => point.off) ? move.box : undefined
  return { ...session, move: { ...move, over }, ask: null, note: '' }
}

const nounOf = (patch: Patch, points: Point[]) => {
  const nouns = new Set(points.map((point) => patch.model.tables.find((table) => inTable(patch, table, point))?.noun ?? 'cable'))
  return nouns.size > 1 ? 'line' : [...nouns][0]
}

export function dropBlock(patch: Patch, table: MatrixTable, session: Session): Step {
  const plan = planOf(patch, session)
  if (!plan || !session.block || plan.bad || !isMoved(session.move)) return { session }
  const change = applyPlan(patch, plan, new Set(session.block.unasked))
  const n = session.block.groups.length
  const extra = countCables(plan.extra)
  const removed = change.effects.removed.length
  const { end } = session.move
  const text =
    `Moved ${plural(n, table.noun)}${extra ? ` and ${plural(extra, nounOf(patch, plan.extra))} behind them` : ''} to ${rangeName(patch, plan.moved.map((point) => point[end]))}.` +
    (removed ? ` Removed ${removed}.` : '')
  return attempt(session, change, `Move ${n + extra}${removed ? `, remove ${removed}` : ''}`, text)
}

export function unpatchBlock(patch: Patch, table: MatrixTable, session: Session): Step {
  if (!session.block) return { session }
  const groups = groupsOf(session)
  const unasked = new Set(session.block.unasked)
  const ids = new Set(patch.points.filter((point) => groups.has(point.group) && !unasked.has(point.id)).map((point) => point.id))
  return attempt(session, unpatchPoints(patch, ids), `Unpatch ${groups.size}`, `Unpatched ${plural(groups.size, table.noun)}.`)
}

/** The boxes a block has ends in, whose hidden jacks are drawn while it is held. */
export function boxesOf(patch: Patch, block: Block | null): string[] {
  if (!block) return []
  const groups = new Set(block.groups)
  return [...new Set(patch.points.filter((point) => groups.has(point.group)).flatMap((point) => [line(patch, point.from).box, line(patch, point.to).box]))]
}

export interface BlockWords {
  /** "Stagebox L 5–24 → 6–25", then "still into ch 5–24". */
  before: string
  after?: string
  stays: string
  /** Cannot land, and why. */
  bad?: string
  /** What else changes: the sentence after "Also:". */
  also?: string
  behind: number
  behindNoun: string
  /** How many the button moves. */
  count: number
}

export function blockWords(patch: Patch, session: Session, plan: Plan): BlockWords {
  const { move } = session
  const block = session.block as Block
  const groups = new Set(block.groups)
  const other = move.end === 'from' ? 'to' : 'from'
  const mine = patch.points.filter((point) => groups.has(point.group))
  const moved = isMoved(move)
  const landed = plan.moved.filter((point) => !point.off)
  const effects = moved && !plan.bad ? applyPlan(patch, plan, new Set(block.unasked)).effects : undefined
  const fixed = rangeName(patch, mine.map((point) => point[other]))
  const behind = moved ? behindBlock(patch, groups, move.end) : []
  return {
    before: rangeName(patch, mine.map((point) => point[move.end])),
    after: moved ? rangeName(patch, landed.map((point) => point[move.end])) || '—' : undefined,
    stays: moved ? `${move.end === 'from' ? 'still into' : 'still from'} ${fixed}` : `${move.end === 'from' ? '→' : '←'} ${fixed}`,
    bad: moved ? plan.bad : undefined,
    also: effects && hasEffects(effects) ? briefEffects(effects) : undefined,
    behind: countCables(behind),
    behindNoun: behind.length ? nounOf(patch, behind) : 'cable',
    count: block.groups.length + countCables(plan.extra),
  }
}

export const directionWord = (end: 'from' | 'to', by: number) => (end === 'from' ? (by > 0 ? 'down' : 'up') : by > 0 ? 'right' : 'left')

/** Whether a held block is still where it was picked, after somebody else's change. */
export function blockKey(patch: Patch, block: Block): string {
  return block.groups.map((group) => `${group}:${(patch.units.get(group) ?? []).map((point) => `${point.from}-${point.to}`).join()}`).join(' ')
}

/**
 * A session over a patch that changed under it, by anybody. A question was about
 * the old patch, so it goes; a block stays held while its cables are where they were.
 */
export function reconcile(session: Session, was: Patch, now: Patch): Session {
  if (was === now) return session
  const half = session.half && now.model.lines.has(session.half.from) && now.model.lines.has(session.half.to) ? session.half : null
  if (session.block && blockKey(was, session.block) !== blockKey(now, session.block)) {
    return { ...IDLE_SESSION, note: 'The patch changed while the block was held, so it was let go.' }
  }
  return { ...session, half, ask: null }
}

export const STALE = 'The patch changed while this was open, so nothing was saved. Check it and try again.'
