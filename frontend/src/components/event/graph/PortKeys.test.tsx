import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { HiddenPort } from '../../../types'
import { drawnPorts, hiddenSummary, portGroup, type PortBox } from '../../../lib/hiddenPorts'
import { NodeShell } from './NodeShell'
import { PortKeys } from './PortKeys'
import { PORT_GAP, PORT_KEY_HIDDEN, PORT_KEY_PATCHED } from './tokens'
import { SplitPortRow } from './PortRow'

const box: PortBox = { graph: 'input', kind: 'stage_multi', id: 1 }
const cables = [{ from_kind: 'source', from_id: 1, from_port: 0, to_kind: 'stage_multi', to_id: 1, to_port: 0 }]
const marksOf = (...ports: number[]): HiddenPort[] => ports.map((port) => ({ graph: 'input', kind: 'stage_multi', ref_id: 1, side: 'both', port }))
const occurrences = (html: string, part: string) => html.split(part).length - 1

function keys(marks: HiddenPort[], readOnly = false, of: PortBox = box): string {
  return renderToStaticMarkup(
    <PortKeys box={of} groups={[portGroup(of, 'both', 12, cables, marks)]} marks={marks} colorOf={() => undefined} onChange={() => {}} readOnly={readOnly} />,
  )
}

describe('PortKeys', () => {
  it('has one key for a stereo jack, numbered by jack', () => {
    const grid = {
      kind: 'stagebox' as const,
      inputs: [{ count: 8, connector: 'xlr', width: 'mono' as const, name: 'In' }],
      outputs: [
        { count: 4, connector: 'xlr', width: 'mono' as const, name: 'Out' },
        { count: 2, connector: 'trs', width: 'stereo' as const, name: 'HP' },
      ],
      links: [],
      routes: [],
    }
    const sb: PortBox = { graph: 'output', kind: 'stagebox', id: 2 }
    const marks: HiddenPort[] = [{ graph: 'output', kind: 'stagebox', ref_id: 2, side: 'both', port: 6 }]
    const html = renderToStaticMarkup(
      <PortKeys box={sb} groups={[portGroup(sb, 'both', 8, [], marks, grid, 'out')]} marks={marks} colorOf={() => undefined} onChange={() => {}} readOnly={false} />,
    )
    expect(occurrences(html, 'role="checkbox"')).toBe(6)
    // HP 1 is the fifth jack, so its key is 5, not 5–6.
    expect(html).toContain('aria-label="Jack 5"')
    expect(html).toContain('aria-label="Jack 6"')
    expect(html).not.toContain('Jack 7')
    // One side of a stereo jack marked is not the jack hidden.
    expect(html).toContain('6 of 6 shown')
  })

  it('has a key a jack, a patched one locked, a hidden one unchecked', () => {
    const html = keys(marksOf(2, 3))
    expect(occurrences(html, 'role="checkbox"')).toBe(12)
    expect(html).toContain('aria-label="Jack 1, patched, always shown"')
    expect(occurrences(html, 'aria-disabled="true"')).toBe(1)
    expect(occurrences(html, 'aria-checked="false"')).toBe(2)
    expect(html).toContain('10 of 12 shown')
    // One of each in the legend too.
    expect(occurrences(html, PORT_KEY_HIDDEN)).toBe(3)
    expect(occurrences(html, PORT_KEY_PATCHED)).toBe(2)
  })

  it('has one Tab stop, and buttons that are off when there is nothing to do', () => {
    expect(occurrences(keys([]), 'tabindex="0"')).toBe(1)
    expect(keys([])).toMatch(/<button[^>]* disabled=""[^>]*>Show all/)
    expect(keys(marksOf(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11))).toMatch(/<button[^>]* disabled=""[^>]*>Hide unpatched/)
  })

  it('says which graph it changes only for a box that can be on both with other jacks', () => {
    expect(keys([])).toContain('Changes the Inputs graph only.')
    expect(keys([], false, { ...box, kind: 'stagebox' })).not.toContain('graph only')
  })

  it('gives a viewer the numbers and no control, and nothing when nothing is hidden', () => {
    const html = keys(marksOf(2, 3, 4, 8), true)
    expect(html).toContain('4 of 12, all unpatched')
    expect(html).toContain('3-5, 9')
    expect(html).not.toContain('<button')
    expect(keys([], true)).toBe('')
  })
})

describe('a panel with hidden jacks', () => {
  const panel = (count: number, marks: HiddenPort[]) => {
    const group = portGroup(box, 'both', count, cables, marks)
    const port = (direction: 'in' | 'out', number: number) => ({ kind: 'stage_multi', id: 1, port: number, direction, label: '' })
    const wiring = { isConnected: () => false, isPending: () => false, colorOf: () => undefined, keyOf: () => '', onPortClick: () => {}, onPortPointerDown: () => {}, registerPort: () => () => {} }
    return renderToStaticMarkup(
      <NodeShell x={0} y={0} width={200} title="Multi" hidden={hiddenSummary([group])}>
        {drawnPorts(group).map((row) => (
          <SplitPortRow key={row.port} inPort={port('in', row.port)} outPort={port('out', row.port)} label={`#${row.port + 1}`} gap={row.gap} wiring={wiring} />
        ))}
      </NodeShell>,
    )
  }

  it('counts them in the footer and rules a line where the numbers jump', () => {
    const html = panel(5, marksOf(1, 2))
    expect(html).toContain('2 hidden')
    expect(html).not.toContain('#2<')
    expect(occurrences(html, PORT_GAP.replaceAll('&', '&amp;').replaceAll("'", '&#x27;'))).toBe(1)
  })

  it('looks as it always has when nothing is hidden', () => {
    expect(panel(5, [])).not.toContain('hidden')
  })
})
