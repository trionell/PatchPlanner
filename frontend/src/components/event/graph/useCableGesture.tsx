import { useEffect, useRef, useState, type ReactNode } from 'react'
import { jackPortsOf } from './cableEnds'
import { carriesBoth, gestureAccepts, gestureStatus, gestureStep, IDLE, type CableLegEnds, type GestureEnd, type GestureState } from '../../../lib/cableGesture'

/** What both canvases' PortRefs have in common. */
export interface GesturePort {
  kind: string
  id: number
  port: number
  direction: 'in' | 'out'
  label: string
  jack?: { width: 'mono' | 'stereo'; role?: 'L' | 'R'; label: string; shared?: boolean }
  /** A stage multi line with nothing on it yet (stage-multi-stereo-lines). */
  line?: boolean
}

const bare = (label: string) => label.replace(/ [LR]$/, '')

/**
 * The end one click picks (device-jacks D7). A stereo jack is both its ports;
 * a channel pair — a desk's stereo output, a stereo input channel — is both of
 * its dots; anything else is the one port.
 */
export function gestureEnd(port: GesturePort, isPair: boolean, box?: string): GestureEnd {
  const base = { kind: port.kind, id: port.id, direction: port.direction }
  // "HP amp Out 1", not "Out 1": the status line and the picker name the box.
  const named = (label: string) => (box && !label.startsWith(box) ? `${box} ${label}` : label)
  if (port.jack?.width === 'stereo') {
    return { ...base, ports: jackPortsOf(port), shape: 'jack', label: named(bare(port.label)) }
  }
  if (isPair) return { ...base, ports: [0, 1], shape: 'pair', label: named(bare(port.label)) }
  return { ...base, ports: [port.port], shape: 'mono', label: named(port.label), ...(port.line ? { line: true } : {}) }
}

/** A Y left with R not landed, being taken up again from its stereo jack. */
interface Landing {
  firstLegId: number
  stereo: GestureEnd
  /** Where L is, for the status line. */
  leftLabel: string
}

/**
 * The click gesture of one flow canvas: the pure machine in `cableGesture`, plus
 * the one state it leaves to its caller — taking up a half-landed Y's R leg —
 * and the status line with Leave and Cancel. Nothing is posted until a cable is
 * whole; the canvas does the posting through the callbacks.
 */
export function useCableGesture<P extends GesturePort>({
  isPair,
  boxName,
  onSingle,
  onGroup,
  onLand,
  onRefuse,
  refusal,
  routing,
}: {
  isPair: (port: P) => boolean
  /** Whether a Y between these ends is the desk's routing rather than a cable, for the status line. */
  routing?: (stereo: GestureEnd, left: GestureEnd) => boolean
  /** Why two boxes are never joined at all (cableRules), checked before shapes. */
  refusal?: (a: GestureEnd, b: GestureEnd) => string | undefined
  /** The name of the box a port is on, where its own label does not say. */
  boxName?: (port: P) => string | undefined
  /** Two mono ends: the canvas's own one-cable path, from the out side. */
  onSingle: (from: P, to: P) => void
  /** A stereo or Y cable, with what the picker says it connects: [from, to]. */
  onGroup: (shape: 'stereo' | 'y', legs: CableLegEnds[], labels: [string, string]) => void
  onLand: (firstLegId: number, leg: CableLegEnds) => void
  onRefuse: (message: string) => void
}) {
  const [state, setState] = useState<GestureState>(IDLE)
  const [landing, setLanding] = useState<Landing | null>(null)
  // The port the gesture started from, for the single-cable path, which wants PortRefs.
  const fromPort = useRef<P | null>(null)

  const cancel = () => {
    setState(IDLE)
    setLanding(null)
    fromPort.current = null
  }

  const open = state.mode !== 'idle' || landing !== null
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  function click(port: P) {
    const end = gestureEnd(port, isPair(port), boxName?.(port))
    if (landing) {
      if (end.shape !== 'mono') {
        onRefuse(`A Y cable's legs are mono, and ${end.label} is a stereo jack.`)
        return
      }
      if (end.kind === landing.stereo.kind && end.id === landing.stereo.id) {
        cancel()
        return
      }
      if (end.direction === landing.stereo.direction) return
      const refused = refusal?.(landing.stereo, end)
      if (refused) {
        onRefuse(refused)
        return
      }
      const [a, aPort, b, bPort] =
        landing.stereo.direction === 'out' ? [landing.stereo, landing.stereo.ports[1], end, end.ports[0]] : [end, end.ports[0], landing.stereo, landing.stereo.ports[1]]
      onLand(landing.firstLegId, { from_kind: a.kind, from_id: a.id, from_port: aPort, to_kind: b.kind, to_id: b.id, to_port: bPort })
      cancel()
      return
    }
    advance(state, port)
  }

  function advance(from: GestureState, port: P): GestureState {
    const end = gestureEnd(port, isPair(port), boxName?.(port))
    // The other end this click would join: the held one, or a Y's stereo end.
    const held = from.mode === 'pending' ? from.from : from.mode === 'yPendingR' ? from.stereo : undefined
    const refused = held && held.direction !== end.direction ? refusal?.(held, end) : undefined
    if (refused) {
      // A refused second click ends a plain gesture; a Y keeps waiting for a better R.
      if (from.mode === 'pending') {
        setState(IDLE)
        fromPort.current = null
      }
      onRefuse(refused)
      return from.mode === 'pending' ? IDLE : from
    }
    const next = gestureStep(from, { type: 'click', end })
    setState(next.state)
    if (next.state.mode === 'pending') fromPort.current = port
    const effect = next.effect
    if (!effect) return next.state
    if (effect.type === 'refuse') onRefuse(effect.message)
    else if (effect.type === 'single') {
      const other = fromPort.current
      fromPort.current = null
      if (other) onSingle(other.direction === 'out' ? other : port, other.direction === 'out' ? port : other)
    } else {
      const labels: [string, string] =
        from.mode === 'yPendingR'
          ? [from.stereo.label, from.left.label === end.label ? end.label : `${from.left.label} and ${end.label}`]
          : from.mode === 'pending'
            ? [from.from.label, end.label]
            : [end.label, end.label]
      onGroup(effect.shape, effect.legs, labels)
    }
    return next.state
  }

  /** A drag from one port released on another: both clicks at once, from idle. */
  function drop(start: P, target: P) {
    setLanding(null)
    fromPort.current = null
    advance(advance(IDLE, start), target)
  }

  function leave() {
    if (state.mode !== 'yPendingR') return
    const labels: [string, string] = [state.stereo.label, state.left.label]
    const next = gestureStep(state, { type: 'leave' })
    setState(next.state)
    if (next.effect?.type === 'group') onGroup(next.effect.shape, next.effect.legs, labels)
  }

  /** "Carry L+R on <line>": both sides into the one empty multi line, a stereo cable. */
  function bothOnLine() {
    if (state.mode !== 'yPendingR') return
    const labels: [string, string] = [state.stereo.label, state.left.label]
    const next = gestureStep(state, { type: 'oneLine' })
    setState(next.state)
    if (next.effect?.type === 'group') onGroup(next.effect.shape, next.effect.legs, labels)
  }

  /** Clicking the stereo jack of a Y with R not landed takes R up again; `left` is where L is. */
  function resume(firstLegId: number, port: P, left: P | undefined) {
    setState(IDLE)
    setLanding({ firstLegId, stereo: gestureEnd(port, isPair(port), boxName?.(port)), leftLabel: left ? gestureEnd(left, false, boxName?.(left)).label : 'its jack' })
  }

  /** Whether a port is part of what the gesture holds. */
  function isPending(port: GesturePort): boolean {
    const holds = (end: GestureEnd) => end.kind === port.kind && end.id === port.id && end.direction === port.direction && end.ports.includes(port.port)
    if (landing) return holds(landing.stereo)
    if (state.mode === 'pending') return holds(state.from)
    if (state.mode === 'yPendingR') return holds(state.stereo) || holds(state.left)
    return false
  }

  function accepts(port: P): boolean {
    const end = gestureEnd(port, isPair(port), boxName?.(port))
    const held = landing ? landing.stereo : state.mode === 'pending' ? state.from : state.mode === 'yPendingR' ? state.stereo : undefined
    if (held && held.direction !== end.direction && refusal?.(held, end)) return false
    return gestureAccepts(state, end)
  }

  const button = 'rounded border border-amber-500/40 px-1.5 py-0.5 text-[11px] text-amber-200 hover:bg-amber-500/10'
  let status: ReactNode = null
  if (landing) {
    status = (
      <>
        Y cable from {landing.stereo.label}: L is on {landing.leftLabel}. Click a mono jack for R.{' '}
        <button type="button" className={button} onClick={cancel}>Stop</button>
      </>
    )
  } else if (state.mode === 'yPendingR') {
    status = (
      <>
        {gestureStatus(state, routing?.(state.stereo, state.left))}{' '}
        {carriesBoth(state) && (
          <>
            <button type="button" className={button} onClick={bothOnLine}>Carry L+R on {state.left.label}</button>{' '}
          </>
        )}
        <button type="button" className={button} onClick={leave}>Leave R not landed</button>{' '}
        <button type="button" className={button} onClick={cancel}>{routing?.(state.stereo, state.left) ? 'Cancel' : 'Cancel the Y'}</button>
      </>
    )
  } else if (state.mode === 'pending') {
    status = <>{gestureStatus(state)} Click it again to put it down.</>
  }

  return { click, drop, cancel, leave, resume, isPair, isPending, accepts, status, open, pendingFrom: state.mode === 'pending' ? state.from : null }
}
