/**
 * Which boxes a cable may join at all, before jacks and widths are asked
 * about. Mirrors the server's joinRefusal in api/cable_rules.go.
 *
 * A stagebox, LOCAL and the AUX sockets are each two things: physical jacks on
 * one side and the desk's own routing on the other. On the output graph their
 * in side is the desk's sends; on the input graph their out side is the desk's
 * channels. That side is reached only by the desk, and only as routing. The
 * desk reaches nothing else, so a device is always fed through one of them.
 */

export type FlowGraphName = 'input' | 'output'

export interface RuleEnd {
  kind: string
  direction: 'in' | 'out'
  label: string
}

/** The kinds whose desk side is routing, per graph. */
const DESK_SIDE: Record<FlowGraphName, string[]> = {
  output: ['stagebox', 'console_local'],
  input: ['stagebox', 'console_local', 'console_aux'],
}

/** Why a cable between these two ends cannot exist, or undefined when it can. */
export function joinRefusal(graph: FlowGraphName, a: RuleEnd, b: RuleEnd): string | undefined {
  if (a.direction === b.direction) return undefined
  const [from, to] = a.direction === 'out' ? [a, b] : [b, a]
  if (graph === 'output') {
    const desk = from.kind === 'mixer'
    const deskSide = DESK_SIDE.output.includes(to.kind)
    if (desk && !deskSide) return `The desk reaches ${to.label} only through LOCAL or a stagebox: route the output to one of them, then cable from its jack.`
    if (!desk && deskSide) return `${to.label} is the desk's side of the box, reached by routing a desk output. ${from.label} is cabled into a jack instead.`
    return undefined
  }
  const deskSide = DESK_SIDE.input.includes(from.kind)
  const channel = to.kind === 'channel'
  if (channel && !deskSide) return `A channel is fed through LOCAL, AUX or a stagebox: ${from.label} is cabled into a jack on one of them.`
  if (!channel && deskSide) return `${from.label} is the desk's side of the box: it is routed to a channel, never cabled.`
  return undefined
}
