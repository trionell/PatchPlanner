import { describe, expect, it } from 'vitest'
import { applyMove, moveToLine, moveToPlace } from './sourceOrder'

const list = [{ id: 4 }, { id: 9 }, { id: 2 }, { id: 7 }]
const ids = (move: ReturnType<typeof moveToLine>) => (move ? applyMove(list, move).map((source) => source.id) : null)

describe('source order', () => {
  it('drops on the line between two rows', () => {
    expect(ids(moveToLine(list, 4, 3))).toEqual([9, 2, 4, 7])
    expect(ids(moveToLine(list, 7, 0))).toEqual([7, 4, 9, 2])
    expect(ids(moveToLine(list, 4, 4))).toEqual([9, 2, 7, 4])
  })

  it('is no move on either side of the held row', () => {
    expect(moveToLine(list, 9, 1)).toBeNull()
    expect(moveToLine(list, 9, 2)).toBeNull()
  })

  it('is no move when the held source was deleted', () => {
    for (const line of [0, 1, 4]) expect(moveToLine(list, 1, line)).toBeNull()
  })

  it('puts a source at exactly the place asked for', () => {
    for (const { id } of list)
      for (const place of [1, 2, 3, 4]) {
        const move = moveToPlace(list, id, place)
        const after = move ? applyMove(list, move) : list
        expect(after.findIndex((source) => source.id === id)).toBe(place - 1)
      }
  })

  it('reads a place past the end as last and below 1 as first', () => {
    expect(ids(moveToPlace(list, 9, 99))).toEqual([4, 2, 7, 9])
    expect(ids(moveToPlace(list, 9, -3))).toEqual([9, 4, 2, 7])
    expect(moveToPlace(list, 7, 99)).toBeNull()
  })

  it('changes nothing when applied again, or when the neighbour is gone', () => {
    const move = { id: 4, beforeId: 7 }
    const once = applyMove(list, move)
    expect(applyMove(once, move)).toEqual(once)
    expect(applyMove(list, { id: 4, beforeId: 1 })).toBe(list)
  })
})
