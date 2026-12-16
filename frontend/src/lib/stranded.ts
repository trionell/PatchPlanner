import { ApiError } from '../api/client'
import { jackForPort, portLabel, type JackSide } from './jacks'
import type { ConnectorProfile } from '../types'

/** A cable as the stranding refusal returns it (device-jacks). */
export interface StrandedCable {
  from_kind: string
  from_id: number
  from_port: number
  to_kind: string
  to_id: number
  to_port: number
}

/** The cables a profile edit would strand, when the server refused it for that; otherwise undefined. */
export function strandedCables(error: unknown): StrandedCable[] | undefined {
  if (!(error instanceof ApiError) || error.status !== 409) return undefined
  const cables = (error.body as { cables?: StrandedCable[] } | undefined)?.cables
  return cables?.length ? cables : undefined
}

/** Whether an error is a stranding refusal, which a confirm answers rather than an error line. */
export function isStrandingRefusal(error: unknown): boolean {
  return strandedCables(error) !== undefined
}

/**
 * The jacks of one box the stranded cables sit on, named as they are drawn
 * now. `outSide` is which side of the box a cable leaving it starts from: a
 * device's outputs, or a stagebox's side on the graph the cable belongs to.
 */
export function strandedJacks(
  box: { kind: string; id: number },
  profile: ConnectorProfile,
  cables: StrandedCable[],
  sides: { from: JackSide; to: JackSide } = { from: 'out', to: 'in' },
): string[] {
  const names = new Set<string>()
  for (const cable of cables) {
    const fromKind = cable.from_kind === 'device_link' ? 'device' : cable.from_kind
    if (fromKind === box.kind && cable.from_id === box.id) {
      const side: JackSide = cable.from_kind === 'device_link' ? 'link' : sides.from
      const jack = jackForPort(profile, side, cable.from_port)
      names.add(jack ? portLabel(jack, cable.from_port) : `${side} ${cable.from_port + 1}`)
    }
    if (cable.to_kind === box.kind && cable.to_id === box.id) {
      const jack = jackForPort(profile, sides.to, cable.to_port)
      names.add(jack ? portLabel(jack, cable.to_port) : `${sides.to} ${cable.to_port + 1}`)
    }
  }
  return [...names]
}
