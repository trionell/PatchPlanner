import { describe, expect, it } from 'vitest'
import type { ConnectorProfile, OutputDevice } from '../../types'
import { duplicateData } from './deviceCopy'

// A body pack whose jacks were changed after placing: a stereo in, and routing of its own.
const edited: ConnectorProfile = {
  kind: 'device',
  inputs: [{ count: 1, connector: 'xlr', width: 'stereo', name: 'In' }],
  outputs: [{ count: 2, connector: 'jack_trs', width: 'mono', name: 'Out' }],
  links: [],
  routes: [{ to: 'out', port: 0, from: 1 }, { to: 'out', port: 1, from: 0 }],
}
const pack: OutputDevice = {
  id: 4, event_id: 1, name: 'IEM 1', inventory_item_id: 7,
  input_port_count: 2, input_connector_type: 'xlr', output_port_count: 2, output_connector_type: 'jack_trs',
  link_port_count: 0, position_x: 900, position_y: 500, profile: edited,
}

describe('duplicateData (device-duplicate)', () => {
  it('keeps the item and the device\'s own jacks, as a separate object', () => {
    const copy = duplicateData(pack, ['IEM 1'], 1)
    expect(copy.inventory_item_id).toBe(7)
    expect(copy.owned_item_id).toBeUndefined()
    expect(copy.profile).toEqual(edited)
    expect(copy.profile).not.toBe(edited)
    expect([copy.input_port_count, copy.output_port_count, copy.link_port_count]).toEqual([2, 2, 0])
    expect(copy.input_connector_type).toBe('xlr')
    expect(copy.link_connector_type).toBeUndefined()
  })

  it('keeps an owned item', () => {
    const copy = duplicateData({ ...pack, inventory_item_id: undefined, owned_item_id: 3 }, [], 0)
    expect(copy.owned_item_id).toBe(3)
    expect(copy.inventory_item_id).toBeUndefined()
  })

  it('names the copy past every taken name and staggers it by index', () => {
    const copy = duplicateData(pack, ['IEM 1', 'IEM 2'], 4)
    expect(copy.name).toBe('IEM 3')
    expect([copy.position_x, copy.position_y]).toEqual([640, 220])
  })
})
