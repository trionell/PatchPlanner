import { describe, expect, it } from 'vitest'
import type { ConnectorProfile, OutputDevice, Stagebox, StageMulti } from '../../types'
import { duplicateData, duplicateStagebox, duplicateStageMulti } from './rigCopy'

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
    const copy = duplicateData(pack, 'IEM 2', 1)
    expect(copy.inventory_item_id).toBe(7)
    expect(copy.owned_item_id).toBeUndefined()
    expect(copy.profile).toEqual(edited)
    expect(copy.profile).not.toBe(edited)
    expect([copy.input_port_count, copy.output_port_count, copy.link_port_count]).toEqual([2, 2, 0])
    expect(copy.input_connector_type).toBe('xlr')
    expect(copy.link_connector_type).toBeUndefined()
  })

  it('keeps an owned item', () => {
    const copy = duplicateData({ ...pack, inventory_item_id: undefined, owned_item_id: 3 }, 'IEM 2', 0)
    expect(copy.owned_item_id).toBe(3)
    expect(copy.inventory_item_id).toBeUndefined()
  })

  it('takes the given name and staggers by index, not the original\'s spot', () => {
    const copy = duplicateData(pack, 'IEM 3', 4)
    expect(copy.name).toBe('IEM 3')
    expect([copy.position_x, copy.position_y]).toEqual([640, 220])
  })
})

const boxJacks: ConnectorProfile = { ...edited, kind: 'stagebox', routes: [] }
const box: Stagebox = {
  id: 9, event_id: 1, name: 'SB 1', model: 'SD-Rack', input_count: 2, output_count: 2, connection_type: 'madi',
  owned_item_id: 5, profile: boxJacks, position_x: 900, position_y: 900, input_position_x: 10, input_position_y: 10,
}

describe('duplicateStagebox (device-duplicate)', () => {
  it('keeps the box as it is, as a separate profile, placed on both canvases', () => {
    const copy = duplicateStagebox(box, 'SB 2', 1)
    expect(copy).toEqual({
      event_id: 1, name: 'SB 2', model: 'SD-Rack', input_count: 2, output_count: 2, connection_type: 'madi',
      inventory_item_id: undefined, owned_item_id: 5, profile: boxJacks,
      position_x: 640, position_y: 60, input_position_x: 640, input_position_y: 60,
    })
    expect(copy.profile).not.toBe(boxJacks)
  })
})

describe('duplicateStageMulti (device-duplicate)', () => {
  it('keeps the multi as it is, placed on both canvases', () => {
    const multi: StageMulti = {
      id: 3, event_id: 1, name: 'Multi A', length_m: 30, channels: 24, connector_type: 'xlr', inventory_item_id: 12,
      show_in_output_graph: true, position_x: 0, position_y: 0, input_position_x: 0, input_position_y: 0,
    }
    expect(duplicateStageMulti(multi, 'Multi A 2', 3)).toEqual({
      event_id: 1, name: 'Multi A 2', length_m: 30, channels: 24, connector_type: 'xlr', inventory_item_id: 12,
      show_in_output_graph: true, position_x: 420, position_y: 220, input_position_x: 420, input_position_y: 220,
    })
  })
})
