import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { InputSource } from '../../types'
import { OrderInput } from './InputFlowInspector'
import { SourcesNode } from './InputGraphCanvas'

const source = (id: number, name: string, width: InputSource['width'] = 'mono'): InputSource => ({
  id, event_id: 1, name, kind: 'line', phantom_power: false, connector_type: 'xlr', width, position_x: 0, position_y: 0,
})

function panel(onMove?: () => void): string {
  return renderToStaticMarkup(
    <SourcesNode
      x={0}
      y={0}
      sources={[source(5, 'Keys', 'stereo'), source(2, 'Kick')]}
      cables={[]}
      pendingPort={() => false}
      onPortClick={() => {}}
      onPortPointerDown={() => {}}
      registerPort={() => () => {}}
      colorContext={{ channels: [], devices: [], stageboxes: [], stageMultis: [], cables: [] }}
      micLabel={() => 'xlr'}
      onMove={onMove}
    />,
  )
}

describe('source order', () => {
  it('lists the sources as given, one grip a row, a stereo source included', () => {
    const html = panel(() => {})
    expect(html.indexOf('Keys')).toBeLessThan(html.indexOf('Kick'))
    expect(html.match(/cursor-grab/g)).toHaveLength(2)
  })

  it('has no grip where the order cannot be dragged', () => {
    expect(panel()).not.toContain('cursor-grab')
  })

  it('shows the place and the count, and a viewer cannot change it', () => {
    const html = renderToStaticMarkup(<OrderInput place={3} count={8} disabled onPlace={() => {}} />)
    expect(html).toContain('value="3"')
    expect(html).toContain('of 8')
    expect(html).toContain('disabled=""')
  })
})
