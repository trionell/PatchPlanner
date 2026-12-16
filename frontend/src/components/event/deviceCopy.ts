import { profileCounts, synthesizeProfile } from '../../lib/jacks'
import { nextCopyName } from '../../lib/utils'
import type { ConnectorProfile } from '../../types'
import type { DeviceDraftData, DeviceRow } from './DeviceSection'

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

/**
 * What Duplicate sends to create (device-duplicate): the item and the jacks as
 * this device has them, never its cables — a jack holds one cable. `taken` is
 * every name in the list, and `index` the list's length, both counting copies
 * still on their way to the server.
 */
export function duplicateData(device: DeviceRow, taken: string[], index: number): DeviceDraftData {
  const profile = rowProfile(device)
  const counts = profileCounts(profile)
  return {
    ...counts,
    name: nextCopyName(device.name, taken),
    inventory_item_id: device.inventory_item_id,
    owned_item_id: device.owned_item_id,
    input_connector_type: counts.input_connector_type || undefined,
    output_connector_type: counts.output_connector_type || undefined,
    link_connector_type: counts.link_connector_type || undefined,
    profile: structuredClone(profile),
    // The add form's stagger, so repeated copies do not stack on one spot.
    position_x: 420 + (index % 3) * 220,
    position_y: 60 + Math.floor(index / 3) * 160,
  }
}
