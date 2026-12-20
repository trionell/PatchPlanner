import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { GENERIC } from '../../../hooks/useDeskModels'
import type { AudioPatchResponse, InputCable, InputChannel, InputSource, Stagebox } from '../../../types'
import type { Effects } from '../../../lib/matrix'
import { MatrixQuestion } from './MatrixQuestion'
import { MatrixView } from './MatrixView'

const channel = (id: number, name: string) => ({ id, event_id: 1, channel_number: id, channel_name: name, console_id: 1, width: 'mono', mixer_behavior: 'stereo_channel', color: '#3b82f6' }) as InputChannel
const source = (id: number, name: string) => ({ id, event_id: 1, name, kind: 'mic', connector_type: 'xlr', phantom_power: false, width: 'mono', position_x: 0, position_y: 0 }) as InputSource
const route = (id: number, jack: number, to: number) => ({ id, event_id: 1, from_kind: 'stagebox', from_id: 5, from_port: jack, to_kind: 'channel', to_id: to, to_port: 0 }) as InputCable

const EMPTY: AudioPatchResponse = { stageboxes: [], stage_multis: [], input_sources: [], input_channels: [], input_devices: [], input_cables: [], outputs: [], output_devices: [], output_cables: [], consoles: [], mixes: [], routes: [], hidden_ports: [] }
const FILLED: AudioPatchResponse = {
  ...EMPTY,
  stageboxes: [{ id: 5, event_id: 1, name: 'Stagebox L', input_count: 8, output_count: 8 } as Stagebox],
  input_sources: [source(1, 'Bass')],
  input_channels: [channel(1, 'Bass clean'), channel(2, 'Bass dirty')],
  input_cables: [{ ...route(1, 0, 1), from_kind: 'source', from_id: 1, to_kind: 'stagebox', to_id: 5 }, route(2, 0, 1), route(3, 0, 2)],
}

function render(data: AudioPatchResponse, readOnly = false) {
  const client = new QueryClient()
  client.setQueryData(['desk-models'], [GENERIC])
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MatrixView eventId={1} graph="input" data={data} cableItems={[]} itemLabelById={new Map()} search="" readOnly={readOnly} onOpenRig={readOnly ? undefined : () => {}} title="Audio inputs" actions={[]} onBack={() => {}} />
    </QueryClientProvider>,
  )
}

describe('MatrixView', () => {
  it('names both tables with their counts and opens on the stage', () => {
    const markup = render(FILLED)
    expect(markup).toMatch(/Stage cabling<span[^>]*>1 cable</)
    expect(markup).toMatch(/Into the desk<span[^>]*>2 routes</)
    expect(markup).toContain('data-row="source:1&gt;0"')
    expect(markup).toContain('Click a square to patch it.')
  })

  it('tells a viewer only how to read', () => {
    const markup = render(FILLED, true)
    expect(markup).toContain('Point at a square to read it.')
    expect(markup).not.toContain('Click a square to patch it.')
  })

  it('offers the Rig for an empty event, and a viewer nothing', () => {
    expect(render(EMPTY)).toContain('Open Rig')
    const viewer = render(EMPTY, true)
    expect(viewer).toContain('Nothing to patch yet.')
    expect(viewer).not.toContain('<button')
  })
})

const NO_EFFECTS: Effects = { what: 'channel', removed: [], moved: [], changed: [], items: [], gone: [] }

describe('MatrixQuestion', () => {
  const effects = { ...NO_EFFECTS, removed: ['a → b'], moved: [], changed: ['1', '2', '3', '4', '5'], items: [{ id: 7, count: 2 }] }
  const ask = (roomy: boolean) => renderToStaticMarkup(<MatrixQuestion question={{ effects, verb: 'Move 5, remove 1' }} itemLabel={() => 'XLR 5 m'} onAccept={() => {}} onBack={() => {}} roomy={roomy} />)

  it('shows three of a kind and folds the rest, and leaves out a word with nothing under it', () => {
    const markup = ask(false)
    expect(markup).toContain('and 2 more')
    expect(markup).toContain('loses 2 × XLR 5 m')
    expect(markup).not.toContain('Moved')
    expect(markup).toContain('Move 5, remove 1')
  })

  it('gives a thumb 44 px answers', () => {
    expect(ask(true).match(/h-11/g)?.length).toBeGreaterThanOrEqual(2)
  })
})

describe('the matrix in a hand', () => {
  it('aims with a tap and patches with a button, which no viewer is given', async () => {
    const { HandBar } = await import('./HandBar')
    const { useMatrix } = await import('../../../hooks/useMatrix')
    const { buildInputMatrix } = await import('../../../lib/matrixModel')
    const { buildAxis } = await import('../../../lib/matrixAxis')
    const model = buildInputMatrix({ sources: FILLED.input_sources, channels: FILLED.input_channels, devices: [], stageboxes: FILLED.stageboxes, stageMultis: [], consoles: [], cables: FILLED.input_cables, hiddenPorts: [], modelOf: () => GENERIC })
    const Bar = ({ readOnly }: { readOnly: boolean }) => {
      const m = useMatrix({ eventId: 1, model, cables: FILLED.input_cables, readOnly, hand: true, saver: { apply: async () => [], stored: () => {}, refresh: () => {} } })
      const view = { folded: new Set<string>(), opened: new Set<string>(), search: '' }
      const desk = model.tables.find((table) => table.id === 'desk')!
      m.table = desk
      const aim = { from: 'stagebox:5>0', to: 'channel:2<0' }
      return <HandBar m={m} plan={null} aim={aim} box={null} selecting={false} named={null} info="" cols={buildAxis(m.patch, desk.cols, 'in', view)} rows={buildAxis(m.patch, desk.rows, 'out', view)} searching={false} itemLabel={() => ''} onStopSelecting={() => {}} onGoTo={() => {}} onPickFor={() => {}} onShowHidden={() => {}} />
    }
    const html = (readOnly: boolean) => renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><Bar readOnly={readOnly} /></QueryClientProvider>)
    expect(html(false)).toContain('Stagebox L 1 → ')
    expect(html(false)).toMatch(/h-11[^>]*>Unpatch</)
    expect(html(true)).not.toContain('Unpatch')
  })
})
