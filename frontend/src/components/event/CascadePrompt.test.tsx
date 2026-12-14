import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { moveQuestion, type Lane } from '../../lib/cascade'
import { CascadePrompt } from './CascadePrompt'

const lane = (count: number, cap = 32): Lane => ({
  rows: Array.from({ length: count }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}`, n: i + 1, w: 1 })),
  cap,
  pairs: true,
  prefix: 'Ch',
  noun: 'channel',
})
const me = (id: number) => ({ id, name: 'Snare', w: 1 })
const html = (question: ReturnType<typeof moveQuestion>, roomy = false) =>
  renderToStaticMarkup(<CascadePrompt question={question!} roomy={roomy} onAccept={() => {}} onBack={() => {}} />)

describe('CascadePrompt', () => {
  it('names up to three moves, with no list to unfold', () => {
    const out = html(moveQuestion(lane(5), me(2), 5))
    expect(out).toContain('Ch 5 is Row 5&#x27;s.')
    expect(out).toContain('Row 3')
    expect(out).toContain('Make room · moves 3')
    expect(out).not.toContain('<details>')
  })

  it('writes four and up as ranges, the names folded', () => {
    const out = html(moveQuestion(lane(8), me(2), 8))
    expect(out).toContain('3–8')
    expect(out).toContain('Show all 6')
  })

  it('never calls stepping over making room', () => {
    const full = lane(8, 8)
    full.rows = full.rows.filter((row) => row.n !== 6).map((row) => (row.n === 5 ? { ...row, w: 2, name: 'OH' } : row))
    const out = html(moveQuestion(full, me(3), 8))
    expect(out).toContain('Step over · moves')
    expect(out).toContain('OH (5–6)')
    expect(out).not.toContain('Make room')
  })

  it('gives 44 px answers on the phone', () => {
    expect(html(moveQuestion(lane(5), me(2), 5), true).match(/h-11/g)).toHaveLength(2)
  })
})
