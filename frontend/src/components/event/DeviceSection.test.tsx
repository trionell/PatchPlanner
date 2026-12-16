import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ConnectorProfile, InventoryItem, OutputDevice } from '../../types'
import { DeviceSection } from './DeviceSection'

const catalog: ConnectorProfile = {
  kind: 'device',
  inputs: [{ count: 2, connector: 'xlr', width: 'mono', name: 'In' }],
  outputs: [{ count: 1, connector: 'xlr', width: 'stereo', name: 'Out' }],
  links: [],
  routes: [{ to: 'out', port: 0, from: 0 }, { to: 'out', port: 1, from: 1 }],
}
const item = { id: 7, name: 'HP amp 8ch', category_id: 1, quantity_available: 2, price_ex_vat: 150, discontinued: false, profile: catalog } as InventoryItem
const stagebox = { ...item, id: 8, name: 'StageGrid 1000', profile: { ...catalog, kind: 'stagebox' as const, routes: [] } }

function render(device: OutputDevice, readOnly = false): string {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <DeviceSection<OutputDevice>
        eventId={1}
        label="Processing devices"
        addNoun="Device"
        tag="on outputs"
        devices={[device]}
        audioItems={[item, stagebox]}
        ownedItems={[]}
        connectorVocabulary="preamp_connectors"
        minInputs={0}
        withOutputs
        onCreate={() => {}}
        onUpdate={async () => {}}
        onDelete={() => {}}
        readOnly={readOnly}
      />
    </QueryClientProvider>,
  )
}

const placed: OutputDevice = {
  id: 1, event_id: 1, name: 'Phones amp', inventory_item_id: 7,
  input_port_count: 2, output_port_count: 2, link_port_count: 0, position_x: 0, position_y: 0,
  profile: catalog,
}

describe('DeviceSection (device-jacks)', () => {
  it('says nothing while the copy matches its item', () => {
    const html = render(placed)
    expect(html).not.toContain('differs from catalog')
    expect(html).toContain('2 XLR')
    expect(html).toContain('1 XLR st')
    expect(html).toContain('Channel per channel')
  })

  it('says when the placed copy stopped matching', () => {
    const html = render({ ...placed, profile: { ...catalog, outputs: [{ count: 1, connector: 'jack_trs', width: 'stereo', name: 'Out' }] } })
    expect(html).toContain('differs from catalog')
  })
})

describe('DeviceSection (device-duplicate)', () => {
  it('offers Duplicate beside Edit to a planner', () => {
    const html = render(placed)
    expect(html).toContain('>Duplicate</button>')
    expect(html.indexOf('>Duplicate<')).toBeLessThan(html.indexOf('>Edit<'))
  })

  it('hides Duplicate when the event is read-only', () => {
    const html = render(placed, true)
    expect(html).not.toContain('Duplicate')
    expect(html).not.toContain('>Edit<')
  })
})
