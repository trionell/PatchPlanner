import { profileCounts, synthesizeProfile } from '../../lib/jacks'
import type { ConnectorProfile, Stagebox, StageMulti } from '../../types'
import type { DeviceDraftData, DeviceRow } from './DeviceSection'

/**
 * What Duplicate sends to create in the Rig drawer (device-duplicate). Every
 * copy keeps its item and its jacks as they are on this row, never its cables
 * — a jack holds one cable — and lands on the add form's stagger at `index`,
 * so repeated copies do not stack on one spot.
 */

const stagger = (index: number) => ({
  x: 420 + (index % 3) * 220,
  y: 60 + Math.floor(index / 3) * 160,
})

/** A device's profile, or the one its counts imply. */
export function rowProfile(device: DeviceRow): ConnectorProfile {
  return (
    device.profile ??
    synthesizeProfile('device', {
      in: device.input_port_count,
      inConn: device.input_connector_type,
      out: device.output_port_count,
      outConn: device.output_connector_type,
      link: device.link_port_count ?? 0,
      linkConn: device.link_connector_type,
    })
  )
}

export function duplicateData(device: DeviceRow, name: string, index: number): DeviceDraftData {
  const profile = rowProfile(device)
  const counts = profileCounts(profile)
  const at = stagger(index)
  return {
    ...counts,
    name,
    inventory_item_id: device.inventory_item_id,
    owned_item_id: device.owned_item_id,
    input_connector_type: counts.input_connector_type || undefined,
    output_connector_type: counts.output_connector_type || undefined,
    link_connector_type: counts.link_connector_type || undefined,
    profile: structuredClone(profile),
    position_x: at.x,
    position_y: at.y,
  }
}

/** A stagebox sits on both canvases, so both placements take the stagger. */
export function duplicateStagebox(box: Stagebox, name: string, index: number): Omit<Stagebox, 'id'> {
  const at = stagger(index)
  return {
    event_id: box.event_id,
    name,
    model: box.model,
    input_count: box.input_count,
    output_count: box.output_count,
    connection_type: box.connection_type,
    inventory_item_id: box.inventory_item_id,
    owned_item_id: box.owned_item_id,
    profile: box.profile && structuredClone(box.profile),
    position_x: at.x,
    position_y: at.y,
    input_position_x: at.x,
    input_position_y: at.y,
  }
}

/** `index` counts the stageboxes too, as the add form does, so a copy doesn't open under one. */
export function duplicateStageMulti(multi: StageMulti, name: string, index: number): Omit<StageMulti, 'id'> {
  const at = stagger(index)
  return {
    event_id: multi.event_id,
    name,
    length_m: multi.length_m,
    channels: multi.channels,
    connector_type: multi.connector_type,
    inventory_item_id: multi.inventory_item_id,
    show_in_output_graph: multi.show_in_output_graph,
    position_x: at.x,
    position_y: at.y,
    input_position_x: at.x,
    input_position_y: at.y,
  }
}
