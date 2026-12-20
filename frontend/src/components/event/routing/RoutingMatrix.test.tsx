import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GENERIC } from '../../../hooks/useDeskModels'
import type { RoutingTable } from '../../../lib/deskRouting'
import type { Console, DeskMix, DeskModel, InputChannel } from '../../../types'
import { RoutingMatrix } from './RoutingMatrix'

beforeEach(() => {
  ;(globalThis as { window?: unknown }).window = { matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }), localStorage: { getItem: () => null, setItem: () => {} } }
})
afterEach(() => {
  delete (globalThis as { window?: unknown }).window
})

const M32: DeskModel = {
  ...GENERIC,
  key: 'm32',
  label: 'M32',
  engine: 'x32',
  stereo: 'linked',
  strips: 32,
  buses: 16,
  matrix: 6,
  route_rules: { channel: { main: 'yes', subgroup: 'yes', monitor: 'yes', matrix: 'no' }, subgroup: { main: 'yes', matrix: 'yes' }, main: { matrix: 'yes' } } as DeskModel['route_rules'],
}
const desk = { id: 1, event_id: 1, name: 'FOH' } as Console
const mix = (id: number, kind: DeskMix['kind'], slot: number, name: string): DeskMix => ({ id, event_id: 1, console_id: 1, kind, slot, width: 'mono', name })
const channel = (id: number, name: string) => ({ id, event_id: 1, channel_number: id, channel_name: name, width: 'mono', mixer_behavior: 'stereo_channel', console_id: 1, strip_pool: 'channel' }) as InputChannel

function render(table: RoutingTable, mixes: DeskMix[], readOnly: boolean) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <RoutingMatrix
        eventId={1}
        desk={desk}
        model={M32}
        channels={[channel(9, 'Kick')]}
        mixes={mixes}
        routes={[]}
        table={table}
        onTable={() => {}}
        search=""
        readOnly={readOnly}
        onSaveMix={() => {}}
        onDelete={() => {}}
        title="Desk Routing"
        actions={[]}
        onBack={() => {}}
      />
    </QueryClientProvider>,
  )
}

describe('RoutingMatrix', () => {
  it('has no channel rows in an X32 Matrices table', () => {
    const html = render('matrices', [mix(1, 'matrix', 1, 'Mtx 1'), mix(2, 'main', 1, 'LR'), mix(3, 'subgroup', 1, 'Drums')], false)
    expect(html).not.toContain('Kick')
    expect(html).toContain('LR')
    expect(html).toContain('Drums')
  })

  it('makes a mix head a button for an editor and a label for a viewer', () => {
    const mixes = [mix(4, 'monitor', 3, 'Wedge 1')]
    expect(render('monitors', mixes, false)).toMatch(/<button[^>]*data-col="mix:4&lt;0"/)
    const viewer = render('monitors', mixes, true)
    expect(viewer).toContain('Wedge 1')
    expect(viewer).not.toMatch(/<button[^>]*data-col=/)
  })

  it('flags a mix past its pool as over', () => {
    const html = render('matrices', [mix(1, 'matrix', 7, 'Mtx 7'), mix(2, 'main', 1, 'LR')], true)
    expect(html).toMatch(/text-red-400[^>]*>[\s\S]*Mtx 7[\s\S]*over/)
  })

  it('shows its own table and no tabs of the matrix’s own', () => {
    const html = render('subgroups', [mix(3, 'subgroup', 1, 'Drums'), mix(4, 'monitor', 1, 'Wedge 1')], false)
    expect(html).toContain('Drums')
    expect(html).not.toContain('Wedge 1')
    expect(html).not.toContain('aria-label="Table"')
  })
})
