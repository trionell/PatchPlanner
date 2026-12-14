import { describe, expect, it } from 'vitest'
import { dropNote, dropNumber, landingLine, laneGaps, moveQuestion, planMove, type Lane, type LaneRow } from './cascade'

const row = (n: number, w = 1, name = `r${n}`, id = n): LaneRow => ({ id, name, n, w })
const x32 = (rows: LaneRow[], cap = 32): Lane => ({ rows, cap, pairs: true, prefix: 'Ch', noun: 'channel' })
const lv1 = (rows: LaneRow[], cap = 16): Lane => ({ rows, cap, pairs: false, prefix: 'Ch', noun: 'channel' })
const outs = (rows: LaneRow[]): Lane => ({ rows, cap: Infinity, pairs: false, prefix: 'Out', noun: 'output' })
const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => row(from + i))
const moved = (lane: Lane, id: number, to: number, w = 1) => {
  const plan = planMove(lane, { id, name: 'me', w }, to)
  return plan && { over: plan.over, moves: Object.fromEntries(plan.moves) }
}
/** The mockup's M32: pairs on 5, 13 and 23, 19–22 free. */
const stage = () => x32([...run(1, 4), row(5, 2, 'OH L/R'), ...run(7, 12), row(13, 2, 'Keys L/R'), ...run(15, 18), row(23, 2, 'Tracks'), row(25)])
const full = () => x32([...run(1, 4), row(5, 2, 'OH L/R'), ...run(7, 32)])

describe('planMove', () => {
  it('closes the gap on a full LV1, both ways', () => {
    expect(moved(lv1(run(1, 16)), 3, 12)?.moves).toEqual(Object.fromEntries(run(4, 12).map((r) => [r.id, r.n - 1])))
    expect(moved(lv1(run(1, 16)), 12, 3)?.moves).toEqual(Object.fromEntries(run(3, 11).map((r) => [r.id, r.n + 1])))
  })

  it('stops at the first free number', () => {
    expect(moved(lv1([...run(1, 5), ...run(7, 10)]), 1, 9)?.moves).toEqual({ 7: 6, 8: 7, 9: 8 })
  })

  it('keeps the order past a pair and leaves a channel empty', () => {
    expect(moved(stage(), 3, 12)).toEqual({ over: false, moves: { 12: 13, 13: 15, 15: 17, 16: 18, 17: 19, 18: 20 } })
    expect(moved(stage(), 3, 14)).toEqual({ over: false, moves: { 13: 15, 15: 17, 16: 18, 17: 19, 18: 20 } })
  })

  it('moves singles by two for a pair', () => {
    expect(moved(stage(), 5, 9, 2)).toEqual({ over: false, moves: { 7: 5, 8: 6, 9: 7, 10: 8 } })
  })

  it('pushes lower when only lower numbers are free, on LV1 too', () => {
    expect(moved(lv1(run(3, 16)), 99, 5)?.moves).toEqual({ 5: 4, 4: 3, 3: 2 })
  })

  it('steps over a pair only when the desk is full', () => {
    expect(moved(full(), 3, 12)).toEqual({ over: true, moves: { 4: 3, 7: 4, 8: 7, 9: 8, 10: 9, 11: 10, 12: 11 } })
    expect(moved(lv1(run(1, 16)), 99, 5)).toBeNull()
  })

  it('moves a stored duplicate as one, and splits it when one of the two is the mover', () => {
    const lane = outs([row(5), row(6, 1, 'a', 61), row(6, 1, 'b', 62), row(7), row(9)])
    expect(moved(lane, 9, 5)?.moves).toEqual({ 5: 6, 61: 7, 62: 7, 7: 8 })
    expect(moved(lane, 61, 7)?.moves).toEqual({ 7: 8 })
  })

  it('pushes a linked Generic row just far enough, with no odd start', () => {
    const lane: Lane = { ...lv1([row(1), row(2, 2), row(4), row(9)]), cap: Infinity }
    expect(moved(lane, 9, 2)?.moves).toEqual({ 2: 3, 4: 5 })
    expect(moved(lane, 9, 3)?.moves).toEqual({ 2: 4, 4: 6 })
  })

  it('holds on every 8-strip X32 layout, against brute force', () => {
    const blocks = [[], [[0, 2]], [[0, 1]], [[1, 1]], [[0, 1], [1, 1]]]
    let steps = 0
    for (let code = 0; code < 5 ** 4; code++) {
      const rows = [0, 1, 2, 3].flatMap((b) => blocks[Math.floor(code / 5 ** b) % 5].map(([s, w]) => row(b * 2 + 1 + s, w)))
      const movers = [...rows, row(99, 1, 'in', 99), row(99, 2, 'in', 99)]
      for (const me of movers) {
        const others = rows.filter((r) => r.id !== me.id)
        for (let to = 1; to + me.w - 1 <= 8; to += me.w) {
          const plan = planMove(x32(rows, 8), me, to)
          const possible = orderFits(others, to, me.w)
          if (!plan) {
            expect(possible).toBe(false)
            continue
          }
          const after = others.map((r) => ({ ...r, n: plan.moves.get(r.id) ?? r.n }))
          const strips = [{ n: to, w: me.w }, ...after].flatMap((r) => (r.w === 2 ? [r.n, r.n + 1] : [r.n]))
          const ok =
            new Set(strips).size === strips.length &&
            strips.every((s) => s >= 1 && s <= 8) &&
            after.every((r) => r.w === 1 || r.n % 2 === 1) &&
            (plan.over ? !possible : after.every((r, i) => i === 0 || after[i - 1].n < r.n))
          if (!ok) throw new Error(`${JSON.stringify(rows)} · ${me.id} → ${to}: ${JSON.stringify([...plan.moves])}`)
          if (plan.over) steps++
        }
      }
    }
    expect(steps).toBeGreaterThan(0)
  })
})

/** Whether the others fit around `to` in their own order, whichever side each falls. */
function orderFits(others: LaneRow[], to: number, w: number): boolean {
  const pack = (rows: LaneRow[], from: number, last: number) => {
    let next = from
    for (const r of rows) {
      if (r.w === 2 && next % 2 === 0) next++
      next += r.w
    }
    return next - 1 <= last
  }
  return Array.from({ length: others.length + 1 }, (_, k) => k).some((k) => pack(others.slice(0, k), 1, to - 1) && pack(others.slice(k), to + w, 8))
}

describe('moveQuestion', () => {
  const ask = (lane: Lane, id: number, to: number, w = 1) => moveQuestion(lane, { id, name: 'Snare top', w }, to)

  it('names the holder, the empty channel and why, and the number it left', () => {
    const question = ask(stage(), 3, 12)!
    expect(question.taken).toBe("Ch 12 is r12's.")
    expect(question.text).toBe(
      '6 channels move to make room for Snare top. Ch 14 stays empty so Keys L/R starts on an odd number. Ch 3, where it was, stays empty.',
    )
    expect(question.runs).toEqual([{ from: '12', to: '13' }, { from: '13–18', to: '15–20' }])
    expect(question.moves[1]).toEqual({ id: 13, from: 13, number: 15 })
  })

  it('gives the other reason when it lands on half a pair', () => {
    expect(ask(stage(), 3, 14)!.text).toContain('Ch 13 stays empty so Keys L/R can stay a pair.')
  })

  it('says nothing of its old number when that was taken up', () => {
    expect(ask(lv1(run(1, 16)), 3, 12)!.text).toBe('9 channels move to make room for Snare top.')
  })

  it('says the order cannot be kept, and over which pair', () => {
    const question = ask(full(), 3, 12)!
    expect(question.over).toBe(true)
    expect(question.text).toBe('The order cannot be kept without a free channel. 7 channels can move if they step over OH L/R (5–6).')
  })

  it('asks nothing for a free number, and leaves an illegal one to the server', () => {
    expect(ask(stage(), 3, 19)).toBeNull()
    expect(ask(stage(), 3, 33)).toBeNull()
    expect(ask(stage(), 5, 8, 2)).toBeNull()
  })
})

describe('dragging', () => {
  const lane = stage()
  const at = (id: number) => lane.rows.find((r) => r.id === id)!

  it('offers the free numbers, and to a pair only where a pair fits', () => {
    expect(laneGaps(lane, at(3)).map((gap) => [gap.n, gap.text, gap.row])).toEqual([
      [19, '19–22 free', 18],
      [26, '26–32 free', 25],
    ])
    expect(laneGaps(lane, at(5)).map((gap) => gap.n)).toEqual([19, 27])
    expect(laneGaps(outs([row(2), row(3)]), row(3)).map((gap) => gap.text)).toEqual(['1 free', '4 up free'])
    // A row past the desk's end does not add numbers the desk lacks.
    expect(laneGaps(x32([row(1), row(29), row(35)]), row(1)).map((gap) => gap.text)).toEqual(['2–28 free', '30–32 free'])
  })

  it('gives the row dropped on its number, and a pair its block', () => {
    expect(dropNumber(lane, at(3), at(12))).toBe(12)
    expect(dropNumber(lane, at(3), at(13))).toBe(14)
    expect(dropNumber(lane, at(16), at(13))).toBe(13)
    expect(dropNumber(lane, at(5), at(10))).toBe(9)
    expect(dropNumber(lane, at(3), at(3))).toBeNull()
  })

  it('draws the line between the new neighbours and says what stays empty', () => {
    const plan = planMove(lane, at(3), 12)!
    expect(landingLine(lane, at(3), 12, plan)).toEqual({ row: 11, side: 'bottom' })
    expect(dropNote(lane, at(3), 12, plan)).toBe('moves 6 · 14 stays empty')
    expect(dropNote(full(), at(3), 12, planMove(full(), at(3), 12)!)).toBe('steps over OH L/R (5–6) · asks first')
  })
})
