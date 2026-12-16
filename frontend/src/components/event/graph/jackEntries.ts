import type { GraphPort } from './PortDot'

/**
 * A column of ports as jacks: a stereo jack's two ports are one entry, a mono
 * port its own. Ports without a jack (a desk's channel, a stage multi) stay one
 * entry each.
 */
export function jackEntries<P extends GraphPort>(ports: P[]): { port: P; mate?: P }[] {
  const entries: { port: P; mate?: P }[] = []
  for (const port of ports) {
    const last = entries[entries.length - 1]
    if (port.jack?.width === 'stereo' && last && !last.mate && last.port.jack?.width === 'stereo' && last.port.jack.index === port.jack.index) {
      last.mate = port
      continue
    }
    entries.push({ port })
  }
  return entries
}
