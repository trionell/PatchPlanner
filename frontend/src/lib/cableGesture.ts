import { unfedLine } from './multiLines'

/**
 * The cable click machine both flow canvases share (device-jacks D7). Pure: a
 * state and an event in, the next state and at most one thing to post out.
 * Nothing reaches the server until a cable is whole, so a cancelled Y leaves
 * no rows behind.
 *
 * An end is what one click picks:
 * - a mono port, one signal;
 * - a stereo jack, one connector carrying L and R;
 * - a channel pair, a desk's stereo output or a stereo input channel — two
 *   dots, either of which picks both.
 *
 * A mono port meets a mono port with a plain cable. A stereo jack or a pair
 * meets a stereo jack with a stereo cable. A stereo end meets mono ports only
 * through a Y, landed leg by leg: L first, then R or "leave R not landed" —
 * except a stereo jack on the receiving side, which a mono output never feeds:
 * the split runs from the stereo end outward, so mono into it needs a device.
 *
 * A stage multi line takes its width from the source cabled into it
 * (stage-multi-stereo-lines). One carrying L+R is a stereo jack whose two
 * ports are the same port. One with nothing cabled in yet is a mono end marked
 * `line`: a stereo jack's click onto it lands a Y's L leg as ever, and a
 * second click on the same line instead runs both sides into it as one stereo
 * cable. Out of it, it is mono until its source is in.
 */

export interface GestureEnd {
  kind: string
  id: number
  direction: 'in' | 'out'
  /** One port, or L then R. */
  ports: number[]
  shape: 'mono' | 'jack' | 'pair'
  /** How the end reads in a refusal or the status line: "Drum phones In", "HP amp In 3". */
  label: string
  /** A stage multi line with nothing cabled into it yet: its source may be either width. */
  line?: boolean
}

export interface CableLegEnds {
  from_kind: string
  from_id: number
  from_port: number
  to_kind: string
  to_id: number
  to_port: number
}

export type GestureState =
  | { mode: 'idle' }
  | { mode: 'pending'; from: GestureEnd }
  /** A Y with its L leg chosen, waiting for R. Nothing is posted yet. */
  | { mode: 'yPendingR'; stereo: GestureEnd; left: GestureEnd }

export type GestureEvent =
  | { type: 'click'; end: GestureEnd }
  /** "Leave R not landed": post the Y with its L leg alone. */
  | { type: 'leave' }
  /** "Carry L+R on <line>": the empty multi line L is on takes both sides, one stereo cable. */
  | { type: 'oneLine' }
  /** Esc, "Cancel the Y", or a click on empty canvas. */
  | { type: 'cancel' }

export type GestureEffect =
  | { type: 'single'; leg: CableLegEnds }
  | { type: 'group'; shape: 'stereo' | 'y'; legs: CableLegEnds[] }
  | { type: 'refuse'; message: string }

export const IDLE: GestureState = { mode: 'idle' }

function isStereo(end: GestureEnd): boolean {
  return end.shape !== 'mono'
}

function sameEnd(a: GestureEnd, b: GestureEnd): boolean {
  return a.kind === b.kind && a.id === b.id && a.direction === b.direction && a.ports.join() === b.ports.join()
}

/** One leg between two ports, written from the out side. */
function leg(a: GestureEnd, aPort: number, b: GestureEnd, bPort: number): CableLegEnds {
  const [from, fromPort, to, toPort] = a.direction === 'out' ? [a, aPort, b, bPort] : [b, bPort, a, aPort]
  return { from_kind: from.kind, from_id: from.id, from_port: fromPort, to_kind: to.kind, to_id: to.id, to_port: toPort }
}

/** The Y's legs: its stereo end's L to the first mono port, R to the second. */
function yLegs(stereo: GestureEnd, left: GestureEnd, right?: GestureEnd): CableLegEnds[] {
  const legs = [leg(stereo, stereo.ports[0], left, left.ports[0])]
  if (right) legs.push(leg(stereo, stereo.ports[1], right, right.ports[0]))
  return legs
}

/** Whether a Y waiting for R may instead run both sides into the empty multi line its L is on. */
export function carriesBoth(state: GestureState): boolean {
  return state.mode === 'yPendingR' && !!state.left.line && state.stereo.shape === 'jack'
}

/** A stereo cable between a stereo jack and one multi line: L and R both on the line's one port. */
function oneLine(stereo: GestureEnd, line: GestureEnd): CableLegEnds[] {
  return [leg(stereo, stereo.ports[0], line, line.ports[0]), leg(stereo, stereo.ports[1], line, line.ports[0])]
}

export function gestureStep(state: GestureState, event: GestureEvent): { state: GestureState; effect?: GestureEffect } {
  if (event.type === 'cancel') return { state: IDLE }

  if (event.type === 'oneLine') {
    if (state.mode !== 'yPendingR' || !carriesBoth(state)) return { state }
    return { state: IDLE, effect: { type: 'group', shape: 'stereo', legs: oneLine(state.stereo, state.left) } }
  }

  if (event.type === 'leave') {
    if (state.mode !== 'yPendingR') return { state }
    return { state: IDLE, effect: { type: 'group', shape: 'y', legs: yLegs(state.stereo, state.left) } }
  }

  const end = event.end

  if (state.mode === 'idle') return { state: { mode: 'pending', from: end } }

  if (state.mode === 'pending') {
    const from = state.from
    // The same end again puts the cable down; another end on the same side
    // starts over from there.
    if (sameEnd(from, end)) return { state: IDLE }
    if (from.direction === end.direction) return { state: { mode: 'pending', from: end } }

    if (!isStereo(from) && !isStereo(end)) {
      return { state: IDLE, effect: { type: 'single', leg: leg(from, from.ports[0], end, end.ports[0]) } }
    }
    if (isStereo(from) && isStereo(end)) {
      if (from.shape === 'pair' && end.shape === 'pair') {
        return {
          state: IDLE,
          effect: { type: 'refuse', message: 'A stereo cable runs from a stereo jack or into one; two stereo channels are not joined by a cable.' },
        }
      }
      return {
        state: IDLE,
        effect: { type: 'group', shape: 'stereo', legs: [leg(from, from.ports[0], end, end.ports[0]), leg(from, from.ports[1], end, end.ports[1])] },
      }
    }
    // Stereo meets mono: the only way is a Y, and this click is its L leg.
    const stereo = isStereo(from) ? from : end
    const left = isStereo(from) ? end : from
    // An empty multi line sends on as mono until its source is cabled in.
    if (stereo.shape === 'jack' && stereo.direction === 'in' && left.line) {
      return { state: IDLE, effect: { type: 'refuse', message: unfedLine(left.label) } }
    }
    if (stereo.shape === 'jack' && stereo.direction === 'in') {
      return {
        state: IDLE,
        effect: {
          type: 'refuse',
          message: `${left.label} is mono and ${stereo.label} is a stereo jack. A stereo jack takes a stereo cable from a stereo jack or a desk's stereo output; to feed it from mono, put a device between them.`,
        },
      }
    }
    return { state: { mode: 'yPendingR', stereo, left } }
  }

  // yPendingR: this click is the R leg.
  const { stereo, left } = state
  if (isStereo(end)) {
    return { state, effect: { type: 'refuse', message: `A Y cable's legs are mono, and ${end.label} is a stereo jack.` } }
  }
  if (end.direction !== left.direction) return { state }
  // The same empty multi line again: both sides ride it, one stereo cable.
  if (sameEnd(end, left) && left.line && stereo.shape === 'jack') {
    return { state: IDLE, effect: { type: 'group', shape: 'stereo', legs: oneLine(stereo, left) } }
  }
  if (sameEnd(end, left)) return { state, effect: { type: 'refuse', message: 'The R leg needs a jack of its own; L is already on this one.' } }
  return { state: IDLE, effect: { type: 'group', shape: 'y', legs: yLegs(stereo, left, end) } }
}

/**
 * What the canvas status line says while a gesture is open; undefined when idle.
 * `routing` says the Y lands on the desk's own sends or channels, which is
 * routing and not a cable, so the line says so.
 */
export function gestureStatus(state: GestureState, routing = false): string | undefined {
  if (state.mode === 'pending') {
    return isStereo(state.from)
      ? `${state.from.label}: click a stereo jack for a stereo cable, or a mono jack for a Y cable's L leg.`
      : `${state.from.label}: click a jack to cable it to.`
  }
  if (state.mode === 'yPendingR') {
    // Into a multi on the output graph is routing too, so either wording offers the one line.
    const again = state.left.line && state.stereo.shape === 'jack' ? `, or ${state.left.label} again to run both sides on that one line` : ''
    return routing
      ? `Routing ${state.stereo.label}: L is on ${state.left.label}. Click a slot for R${again}.`
      : `Y cable from ${state.stereo.label}: L is on ${state.left.label}. Click a mono jack for R${again}.`
  }
  return undefined
}

/**
 * Whether a port answers a pending gesture at all — what the canvas
 * highlights. A plain cable never reaches a stereo end and a stereo cable never
 * a mono one; both are answered by a Y, so every opposite-side port is a valid
 * second click except a second pair. Occupancy is the caller's to check.
 */
export function gestureAccepts(state: GestureState, end: GestureEnd): boolean {
  if (state.mode === 'idle') return true
  if (state.mode === 'pending') {
    const from = state.from
    if (end.direction === from.direction) return true
    if (from.shape === 'pair' && end.shape === 'pair') return false
    // A mono output never lands on a receiving stereo jack, from either click order.
    const monoIntoJack = (a: GestureEnd, b: GestureEnd) => a.shape === 'mono' && b.shape === 'jack' && b.direction === 'in'
    return !monoIntoJack(from, end) && !monoIntoJack(end, from)
  }
  const again = sameEnd(end, state.left) && !!state.left.line && state.stereo.shape === 'jack'
  return end.direction === state.left.direction && !isStereo(end) && (again || !sameEnd(end, state.left))
}
