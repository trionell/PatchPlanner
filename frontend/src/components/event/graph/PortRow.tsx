import type { PointerEvent as ReactPointerEvent } from 'react'
import { PortDot, type GraphPort } from './PortDot'
import { PORT_GAP, PORT_GAP_COLUMN, PORT_ROW, PORT_ROW_TEXT } from './tokens'

/** Everything a row needs to draw a port, supplied by whichever canvas owns it. */
/** Whether a port is part of what the cable gesture holds. */
export type PendingTest = (port: GraphPort) => boolean

export interface PortWiring {
  isConnected: (port: GraphPort) => boolean
  isPending: (port: GraphPort) => boolean
  colorOf: (port: GraphPort) => string | undefined
  keyOf: (port: GraphPort) => string
  onPortClick: (port: GraphPort) => void
  onPortPointerDown: (port: GraphPort, e: ReactPointerEvent) => void
  registerPort: (key: string) => (el: HTMLElement | null) => void
}

/**
 * One dot for one jack. A stereo jack's two ports share it: it is registered
 * under both keys, so a cable to either side ends on this one dot, and a click
 * on it is a click on the jack — reported as its L port, carrying the jack.
 */
function Dot({ port, mate, wiring }: { port: GraphPort; mate?: GraphPort; wiring: PortWiring }) {
  const key = wiring.keyOf(port)
  const ports = mate ? [port, mate] : [port]
  const register = (el: HTMLElement | null) => ports.forEach((p) => wiring.registerPort(wiring.keyOf(p))(el))
  return (
    <PortDot
      port={mate ? { ...port, label: port.jack?.label ?? port.label } : port}
      dataKey={key}
      connected={ports.some((p) => wiring.isConnected(p))}
      selected={ports.some((p) => wiring.isPending(p))}
      color={wiring.colorOf(port) ?? (mate ? wiring.colorOf(mate) : undefined)}
      onClick={() => wiring.onPortClick(port)}
      onPointerDown={(event) => wiring.onPortPointerDown(port, event)}
      registerRef={register}
      stereo={!!mate}
    />
  )
}


/**
 * One port on one side of a box — a mixer output, a channel strip, a device jack.
 *
 * Two gestures, one row (Slice 26 FR-009). The **dot** starts, completes or inspects
 * a cable, as it always has. The **label**, when the caller gives an `onSelect`,
 * opens the inspector on whatever the row stands for — which is the split the sources
 * rail already field-tested, and the only one that needs neither a modifier key nor a
 * second control. The dot's hit area is its own padded button and its pointer-down
 * stops propagation, so the two targets cannot be hit at once.
 *
 * Both new props are optional and unused by every existing call site, so a row
 * without them renders exactly as before.
 */
export function PortRow({
  port,
  label,
  wiring,
  align,
  dimmed,
  selected,
  gap,
  onSelect,
  mate,
  tag,
}: {
  port: GraphPort
  label?: string
  wiring: PortWiring
  align: 'left' | 'right'
  /** The R port of a stereo jack: the row is the jack, one ringed dot for both. */
  mate?: GraphPort
  /** L or R beside the name, where this mono port pairs into or splits from a stereo jack. */
  tag?: 'L' | 'R'
  dimmed?: boolean
  /** This row's subject is what the inspector is showing. */
  selected?: boolean
  /** Hidden jacks are missing just above this one. */
  gap?: boolean
  /** Given: the label becomes clickable. Absent: the label is inert text. */
  onSelect?: () => void
}) {
  const color = wiring.colorOf(port)
  const labelClass = `truncate ${selected ? 'font-semibold text-zinc-50' : ''}`
  return (
    <div
      className={`${PORT_ROW} transition-opacity ${align === 'right' ? 'flex-row-reverse text-right' : ''} ${color ? '' : PORT_ROW_TEXT} ${
        dimmed ? 'opacity-30' : ''
      } ${selected ? 'bg-amber-500/10' : ''} ${gap ? PORT_GAP_COLUMN : ''}`}
      style={color ? { color } : undefined}
    >
      <Dot port={port} mate={mate} wiring={wiring} />
      {onSelect ? (
        // `min-w-0 flex-1` so the label still truncates and the button spans the row's
        // free width — the whole label area is the target, not just the glyphs.
        <button type="button" onClick={onSelect} className={`min-w-0 flex-1 cursor-pointer ${labelClass} ${align === 'right' ? 'text-right' : 'text-left'}`}>
          {label ?? port.label}
        </button>
      ) : (
        <span className={labelClass}>{label ?? port.label}</span>
      )}
      {/* 4 px after the name, where the routing dash leaves (device-jacks). */}
      {tag && <span className="-mx-0.5 shrink-0 font-mono text-[10px] text-zinc-500">{tag}</span>}
    </div>
  )
}

/**
 * One row per jack of a pass-through: the incoming port on the left edge, the
 * outgoing port on the right (Slice 25 FR-028).
 *
 * This is the structural half of the restyle. A stagebox, a stage multi and a desk's
 * local panel are all pass-throughs, and index N in *is the same jack* as index N
 * out. Both canvases used to draw them as two independent columns of rows, so a pair
 * only lined up when the two columns happened to be the same length — true by luck,
 * not by construction. One row per index makes the pairing something you can read.
 */
export function SplitPortRow({
  inPort,
  outPort,
  label,
  wiring,
  dimmed,
  over,
  gap,
  inMate,
  outMate,
}: {
  inPort: GraphPort
  outPort: GraphPort
  /** The R ports of a stereo jack: the row is the jack, with one ringed dot per side. */
  inMate?: GraphPort
  outMate?: GraphPort
  /** Shown once, between the two dots — the jack's number, not each side's. */
  label: string
  wiring: PortWiring
  dimmed?: boolean
  /** A jack past its desk's count, kept from before a model switch (B2): red, with the word. */
  over?: boolean
  /** Hidden jacks are missing just above this one. */
  gap?: boolean
}) {
  // The two sides of one jack carry the same run, so either side's colour is the
  // jack's colour; the in side is the one that is always present.
  const color = wiring.colorOf(inPort) ?? wiring.colorOf(outPort)
  return (
    <div
      className={`${PORT_ROW} justify-between transition-opacity ${color ? '' : PORT_ROW_TEXT} ${dimmed ? 'opacity-30' : ''} ${gap ? PORT_GAP : ''}`}
      style={color ? { color } : undefined}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <Dot port={inPort} mate={inMate} wiring={wiring} />
        <span className={over ? 'truncate text-red-400' : 'truncate'}>
          {label}
          {over && <span className="ml-1 font-mono text-[10px]">over</span>}
        </span>
      </span>
      <Dot port={outPort} mate={outMate} wiring={wiring} />
    </div>
  )
}
