import type { InventoryItem } from '../../../types'
import type { GesturePort } from './useCableGesture'

/**
 * The ports one click on this dot stands for: both sides of a stereo jack, else
 * the one. A stage multi line carrying L+R is a stereo jack on one port, so its
 * two sides are that port twice (stage-multi-stereo-lines).
 */
export function jackPortsOf(port: GesturePort): number[] {
  if (port.jack?.width !== 'stereo') return [port.port]
  if (port.jack.shared) return [port.port, port.port]
  const l = port.jack.role === 'R' ? port.port - 1 : port.port
  return [l, l + 1]
}

interface CableRow {
  id: number
  pair_id?: number
  shape?: 'stereo' | 'y'
  from_kind: string
  from_id: number
  from_port: number
  to_kind: string
  to_id: number
  to_port: number
}

/**
 * The one leg of a Y whose stereo end is this jack and whose R is not landed —
 * what a click on the jack takes up again. Undefined for anything else.
 */
export function halfLandedY<C extends CableRow>(port: GesturePort, cables: C[], isPair = false): C | undefined {
  // A desk's stereo output or a stereo input channel is a pair: its two dots
  // are the Y's stereo end, as a stereo jack's two ports are.
  if (port.jack?.width !== 'stereo' && !isPair) return undefined
  const ports = isPair ? [0, 1] : jackPortsOf(port)
  const onJack = (cable: C) =>
    port.direction === 'out'
      ? cable.from_kind === port.kind && cable.from_id === port.id && ports.includes(cable.from_port)
      : cable.to_kind === port.kind && cable.to_id === port.id && ports.includes(cable.to_port)
  const leg = cables.find((cable) => cable.shape === 'y' && onJack(cable))
  if (!leg) return undefined
  return cables.filter((cable) => cable.pair_id === leg.pair_id).length === 1 ? leg : undefined
}

/** A Y's picker lists the items marked Y cable, or every cable when none is marked. */
export function pickableItems(items: InventoryItem[], shape: 'stereo' | 'y' | 'mono'): InventoryItem[] {
  if (shape !== 'y') return items
  const marked = items.filter((item) => item.profile?.kind === 'ycable')
  return marked.length > 0 ? marked : items
}

/** Hue is the run a cable carries; the dash says what kind of link it is (Slice 23). */
export interface CableStyle {
  hasItem: boolean
  /** Routing, not a cable: a desk or network hop. */
  network: boolean
  color?: string
}

export function cableStroke(style: CableStyle, zoom: number) {
  return {
    stroke: style.color ?? (style.hasItem || style.network ? '#f59e0b' : '#71717a'),
    strokeWidth: 2 / zoom,
    strokeDasharray: style.network ? `${7 / zoom} ${3 / zoom}` : style.hasItem ? undefined : `${4 / zoom} ${3 / zoom}`,
  }
}
